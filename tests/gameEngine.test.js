import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTION_CARDS,
  ASSUMPTION_MARKS,
  BOT_LEVELS,
  CATEGORIES,
  CLUE_CARDS,
  GAME_CONFIG,
  PHASES,
  ROLES,
} from '../src/shared/constants.js';
import { createActionDeck, createCaseAndClueHands } from '../src/server/deck.js';
import {
  accuseImposter,
  addBotPlayer,
  addHumanPlayer,
  createPlayer,
  createRoom,
  drawAction,
  eliminatePlayer,
  getClientView,
  getCurrentPlayer,
  guessCase,
  handleTimeout,
  playAction,
  respondInvestigation,
  respondSearch,
  setImposterMode,
  startGame,
} from '../src/server/gameEngine.js';
import { runBotPendingResponse, runBotTurn } from '../src/server/botAI.js';

function makeRoom(playerCount = 3, imposterMode = true) {
  const host = createPlayer({ id: 'p1', name: 'Andi', token: 't1' });
  const room = createRoom({ roomId: 'TEST01', hostPlayer: host });
  setImposterMode(room, 'p1', imposterMode);
  const names = ['Budi', 'Citra', 'Dewi', 'Eko', 'Fajar'];
  for (let i = 2; i <= playerCount; i++) {
    addHumanPlayer(room, { id: `p${i}`, name: names[i - 2], token: `t${i}` });
  }
  return room;
}

test('Deck counts: 30 clues (10 per category) and 40 action cards across 14 types', () => {
  assert.equal(CLUE_CARDS.length, 30);
  assert.equal(CLUE_CARDS.filter((c) => c.category === CATEGORIES.SUSPECT).length, 10);
  assert.equal(CLUE_CARDS.filter((c) => c.category === CATEGORIES.LOCATION).length, 10);
  assert.equal(CLUE_CARDS.filter((c) => c.category === CATEGORIES.WEAPON).length, 10);

  const actionTypes = Object.keys(ACTION_CARDS);
  assert.equal(actionTypes.length, 14);
  const totalActionCards = Object.values(ACTION_CARDS).reduce((sum, d) => sum + d.count, 0);
  assert.equal(totalActionCards, 40);
  assert.equal(createActionDeck().length, 40);
});

test('Case & clue dealing hides 3 unique Case Cards and deals remaining 27 clues', () => {
  for (const count of [2, 3, 4, 5, 6]) {
    const { caseCards, hands } = createCaseAndClueHands(count);
    const caseIds = new Set(Object.values(caseCards));
    assert.equal(caseIds.size, 3);
    const dealt = hands.flat();
    assert.equal(dealt.length, 27);
    for (const id of dealt) {
      assert.equal(caseIds.has(id), false);
    }
  }
});

test('Start game enforces minimum player counts by mode and auto-eliminates own hand in assumptions', () => {
  const roomImposter2 = makeRoom(2, true);
  assert.ok(startGame(roomImposter2, 'p1').error);

  const roomNoImp2 = makeRoom(2, false);
  assert.equal(startGame(roomNoImp2, 'p1').ok, true);
  assert.equal(roomNoImp2.players.every((p) => p.role === ROLES.DETECTIVE), true);

  const roomImp3 = makeRoom(3, true);
  assert.equal(startGame(roomImp3, 'p1').ok, true);
  assert.equal(roomImp3.players.filter((p) => p.role === ROLES.IMPOSTER).length, 1);
  assert.equal(roomImp3.players.filter((p) => p.role === ROLES.DETECTIVE).length, 2);

  for (const p of roomImp3.players) {
    assert.equal(p.actionHand.length, GAME_CONFIG.INITIAL_ACTION_CARDS);
    for (const cid of p.clueHand) {
      assert.equal(p.assumptions[cid], ASSUMPTION_MARKS.ELIMINATED);
    }
  }
});

test('Client view never leaks secret Case Cards, other players roles, or hands while playing', () => {
  const room = makeRoom(3, true);
  startGame(room, 'p1');
  const view = getClientView(room, 'p1');
  assert.equal(view.caseCards, null);
  for (const p of view.players) {
    if (p.id !== 'p1') {
      assert.equal(p.role, null);
    }
  }
});

test('Double Action adds +1 action quota and allows 2 more actions', () => {
  const room = makeRoom(3, true);
  startGame(room, 'p1');
  const cur = getCurrentPlayer(room);
  cur.actionHand = [{ uid: 'da1', type: 'double_action' }];
  const res = playAction(room, cur.id, { cardUid: 'da1' });
  assert.equal(res.ok, true);
  assert.equal(room.actionsRemaining, 2);
  assert.equal(getCurrentPlayer(room).id, cur.id);

  // Draw twice to consume the 2 actions
  assert.equal(drawAction(room, cur.id).ok, true);
  assert.equal(room.actionsRemaining, 1);
  assert.equal(drawAction(room, cur.id).ok, true);
  assert.notEqual(getCurrentPlayer(room).id, cur.id);
});

test('Investigasi: Detective must show match, Alibi blocks, Bluff lies, Imposter can deny even when holding', () => {
  const room = makeRoom(3, true);
  startGame(room, 'p1');
  const cur = getCurrentPlayer(room);
  const detectiveTarget = room.players.find((p) => p.id !== cur.id && p.role === ROLES.DETECTIVE);
  const imposter = room.players.find((p) => p.role === ROLES.IMPOSTER);

  // If current is imposter, advance turn to a detective for testing
  if (cur.id === imposter.id) {
    drawAction(room, cur.id);
  }
  const attacker = getCurrentPlayer(room);
  const detTarget = room.players.find((p) => p.id !== attacker.id && p.role === ROLES.DETECTIVE);
  const targetHeldClue = detTarget.clueHand[0];
  const unheldClues = CLUE_CARDS.filter((c) => !detTarget.clueHand.includes(c.id))
    .slice(0, 2)
    .map((c) => c.id);

  // Detective cannot deny when holding
  attacker.actionHand = [
    { uid: 'inv1', type: 'investigasi' },
    { uid: 'inv2', type: 'investigasi' },
    { uid: 'inv3', type: 'investigasi' },
  ];
  playAction(room, attacker.id, {
    cardUid: 'inv1',
    targetPlayerId: detTarget.id,
    clueIds: [targetHeldClue, ...unheldClues],
  });
  assert.ok(respondInvestigation(room, detTarget.id, { choice: 'none' }).error);

  // Detective uses Bluff
  detTarget.actionHand.push({ uid: 'bluff1', type: 'bluff' });
  const bluffRes = respondInvestigation(room, detTarget.id, {
    choice: 'bluff',
    clueId: unheldClues[0],
  });
  assert.equal(bluffRes.ok, true);
  assert.ok(bluffRes.attackerMessage.includes(CLUE_CARDS.find((c) => c.id === unheldClues[0]).name));

  // Wait until attacker's turn again and investigate Imposter with card Imposter holds
  while (getCurrentPlayer(room).id !== attacker.id) {
    drawAction(room, getCurrentPlayer(room).id);
  }
  const impHeld = imposter.clueHand[0];
  const impUnheld = CLUE_CARDS.filter((c) => !imposter.clueHand.includes(c.id))
    .slice(0, 2)
    .map((c) => c.id);

  playAction(room, attacker.id, {
    cardUid: 'inv2',
    targetPlayerId: imposter.id,
    clueIds: [impHeld, ...impUnheld],
  });
  const impLieRes = respondInvestigation(room, imposter.id, { choice: 'none' });
  assert.equal(impLieRes.ok, true);

  // Also test Alibi on Detective
  while (getCurrentPlayer(room).id !== attacker.id) {
    drawAction(room, getCurrentPlayer(room).id);
  }
  detTarget.actionHand.push({ uid: 'alibi1', type: 'alibi' });
  playAction(room, attacker.id, {
    cardUid: 'inv3',
    targetPlayerId: detTarget.id,
    clueIds: [targetHeldClue, ...unheldClues],
  });
  const alibiRes = respondInvestigation(room, detTarget.id, { choice: 'alibi' });
  assert.equal(alibiRes.ok, true);
  assert.ok(alibiRes.attackerMessage.includes('ALIBI'));
});

test('Search asks all other active players and reveals holders publicly', () => {
  const room = makeRoom(3, true);
  startGame(room, 'p1');
  const attacker = getCurrentPlayer(room);
  const others = room.players.filter((p) => p.id !== attacker.id);
  const targetClue = others[0].clueHand[0];

  attacker.actionHand = [{ uid: 's1', type: 'search' }];
  playAction(room, attacker.id, { cardUid: 's1', clueIds: [targetClue] });
  assert.equal(room.pendingInteraction.type, 'search');

  for (const o of others) {
    assert.equal(respondSearch(room, o.id).ok, true);
  }
  assert.equal(room.pendingInteraction, null);
  const lastLog = room.logs[room.logs.length - 1].message;
  assert.ok(lastLog.includes(others[0].name));
});

test('Disruption & Info cards: Peek, Deteksi, Steal, Sabotage, Skip Turn, Switch Hands, Framed', () => {
  const room = makeRoom(3, false);
  startGame(room, 'p1');
  const pA = getCurrentPlayer(room);
  const pB = room.players.find((p) => p.id !== pA.id);

  pA.actionHand = [
    { uid: 'pk', type: 'peek_case' },
    { uid: 'dt', type: 'deteksi' },
    { uid: 'st', type: 'steal_action' },
    { uid: 'sb', type: 'sabotage' },
    { uid: 'sk', type: 'skip_turn' },
  ];
  pB.actionHand = [
    { uid: 'x1', type: 'alibi' },
    { uid: 'x2', type: 'bluff' },
  ];

  // Peek Case
  const pkRes = playAction(room, pA.id, { cardUid: 'pk' });
  assert.ok(pkRes.privateResult.includes('Peek Case'));

  // Advance back to pA
  while (getCurrentPlayer(room).id !== pA.id) drawAction(room, getCurrentPlayer(room).id);
  const dtRes = playAction(room, pA.id, { cardUid: 'dt', targetPlayerId: pB.id });
  assert.ok(dtRes.privateResult.includes(pB.name));

  // Steal Action
  while (getCurrentPlayer(room).id !== pA.id) drawAction(room, getCurrentPlayer(room).id);
  const prevBCount = pB.actionHand.length;
  playAction(room, pA.id, { cardUid: 'st', targetPlayerId: pB.id });
  assert.equal(pB.actionHand.length, prevBCount - 1);

  // Sabotage
  while (getCurrentPlayer(room).id !== pA.id) drawAction(room, getCurrentPlayer(room).id);
  pB.actionHand.push({ uid: 'x3', type: 'search' });
  const beforeSab = pB.actionHand.length;
  playAction(room, pA.id, { cardUid: 'sb', targetPlayerId: pB.id });
  assert.equal(pB.actionHand.length, beforeSab - 1);

  // Skip Turn
  while (getCurrentPlayer(room).id !== pA.id) drawAction(room, getCurrentPlayer(room).id);
  const nextPlayer = room.players[(room.currentTurnIndex + 1) % room.players.length];
  playAction(room, pA.id, { cardUid: 'sk', targetPlayerId: nextPlayer.id });
  assert.notEqual(getCurrentPlayer(room).id, nextPlayer.id);

  // Switch Hands & Framed
  const cur = getCurrentPlayer(room);
  const other = room.players.find((p) => p.id !== cur.id);
  cur.actionHand = [{ uid: 'sw', type: 'switch_hands' }, { uid: 'keep1', type: 'alibi' }];
  other.actionHand = [{ uid: 'o1', type: 'peek_case' }];
  playAction(room, cur.id, { cardUid: 'sw', targetPlayerId: other.id });
  assert.deepEqual(cur.actionHand.map((c) => c.uid), ['o1']);
  assert.deepEqual(other.actionHand.map((c) => c.uid), ['keep1']);

  const cur2 = getCurrentPlayer(room);
  const other2 = room.players.find((p) => p.id !== cur2.id);
  const cur2HandBefore = [...cur2.clueHand];
  const other2HandBefore = [...other2.clueHand];
  cur2.actionHand = [{ uid: 'fr', type: 'framed' }];
  playAction(room, cur2.id, { cardUid: 'fr', targetPlayerId: other2.id });
  assert.equal(cur2.clueHand.length, cur2HandBefore.length);
  assert.equal(other2.clueHand.length, other2HandBefore.length);
  assert.notDeepEqual(cur2.clueHand, cur2HandBefore);
});

test('Guess Case win and 3-player Imposter win upon 1 wrong guess', () => {
  const room = makeRoom(3, true);
  startGame(room, 'p1');
  const det = room.players.find((p) => p.role === ROLES.DETECTIVE);
  const wrongSuspect = CLUE_CARDS.find(
    (c) => c.category === CATEGORIES.SUSPECT && c.id !== room.caseCards[CATEGORIES.SUSPECT]
  ).id;

  // 1 wrong guess in 3-player Imposter mode leaves 1 Detective -> Imposter wins!
  guessCase(room, det.id, {
    suspectId: wrongSuspect,
    locationId: room.caseCards[CATEGORIES.LOCATION],
    weaponId: room.caseCards[CATEGORIES.WEAPON],
  });
  assert.equal(room.phase, PHASES.ENDED);
  assert.equal(room.winner, 'imposter');

  // Correct guess ends immediately with winner
  const room2 = makeRoom(3, true);
  startGame(room2, 'p1');
  const det2 = room2.players.find((p) => p.role === ROLES.DETECTIVE);
  guessCase(room2, det2.id, {
    suspectId: room2.caseCards[CATEGORIES.SUSPECT],
    locationId: room2.caseCards[CATEGORIES.LOCATION],
    weaponId: room2.caseCards[CATEGORIES.WEAPON],
  });
  assert.equal(room2.phase, PHASES.ENDED);
  assert.equal(room2.winner, 'detective');
});

test('Accuse Imposter: Detective wins when right, Imposter cannot accuse', () => {
  const room = makeRoom(4, true);
  startGame(room, 'p1');
  const det = room.players.find((p) => p.role === ROLES.DETECTIVE);
  const imp = room.players.find((p) => p.role === ROLES.IMPOSTER);

  assert.ok(accuseImposter(room, imp.id, det.id).error);
  const res = accuseImposter(room, det.id, imp.id);
  assert.equal(res.ok, true);
  assert.equal(res.hit, true);
  assert.equal(room.phase, PHASES.ENDED);
  assert.equal(room.winner, 'detective');
});

test('No-Imposter mode ends with no winner when all players eliminated', () => {
  const room = makeRoom(2, false);
  startGame(room, 'p1');
  eliminatePlayer(room, 'p1', 'Test');
  assert.equal(room.phase, PHASES.PLAYING);
  eliminatePlayer(room, 'p2', 'Test');
  assert.equal(room.phase, PHASES.ENDED);
  assert.equal(room.winner, 'none');
});

test('Timeout forfeits turn after 60 seconds', () => {
  const room = makeRoom(2, false);
  startGame(room, 'p1');
  const first = getCurrentPlayer(room);
  const fired = handleTimeout(room, room.turnDeadline + 100);
  assert.equal(fired, true);
  assert.notEqual(getCurrentPlayer(room).id, first.id);
});

test('Full 6-bot simulation completes cleanly without deadlock', () => {
  const host = createPlayer({ id: 'h1', name: 'BotHost', token: 'th', isBot: true, botLevel: BOT_LEVELS.HARD });
  const room = createRoom({ roomId: 'BOTSIM', hostPlayer: host });
  addBotPlayer(room, 'h1', BOT_LEVELS.EASY);
  addBotPlayer(room, 'h1', BOT_LEVELS.MEDIUM);
  addBotPlayer(room, 'h1', BOT_LEVELS.HARD);
  addBotPlayer(room, 'h1', BOT_LEVELS.MEDIUM);
  addBotPlayer(room, 'h1', BOT_LEVELS.HARD);

  assert.equal(startGame(room, 'h1').ok, true);

  let steps = 0;
  while (room.phase === PHASES.PLAYING && steps < 600) {
    steps++;
    if (room.pendingInteraction) {
      const pi = room.pendingInteraction;
      if (pi.type === 'investigasi') {
        const t = room.players.find((p) => p.id === pi.targetId);
        runBotPendingResponse(room, t);
      } else if (pi.type === 'search') {
        const b = room.players.find((p) => pi.pendingResponderIds.includes(p.id));
        runBotPendingResponse(room, b);
      }
    } else {
      const cur = getCurrentPlayer(room);
      runBotTurn(room, cur);
    }
  }
  assert.equal(room.phase, PHASES.ENDED);
  assert.ok(['detective', 'imposter', 'none'].includes(room.winner));
});
