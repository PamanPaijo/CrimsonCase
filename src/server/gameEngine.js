import {
  ACTION_CARDS,
  ASSUMPTION_MARKS,
  BOT_LEVELS,
  CATEGORIES,
  CLUE_BY_ID,
  CLUE_CARDS,
  GAME_CONFIG,
  GAME_MODES,
  PHASES,
  ROLES,
} from '../shared/constants.js';
import { createActionDeck, createCaseAndClueHands, drawActionCard, shuffle } from './deck.js';

const BOT_NAMES = [
  'Mara Voss',
  'Elias Crowe',
  'Nadia Bell',
  'Theo Marlowe',
  'Iris Wren',
  'Julian Cross',
  'Celeste Rowan',
  'Felix Ward',
  'Vera Nightingale',
  'Adrian Locke',
  'Beatrice Shaw',
  'Silas Reed',
  'Evelyn Frost',
  'Marcus Vale',
  'Clara Whitmore',
  'Oscar Finch',
  'Helena Graves',
  'Victor Sloane',
  'Daphne Quinn',
  'Arthur Blackwell',
  'June Mercer',
  'Gideon Pike',
  'Lydia Ashford',
  'Simon Hale',
  'Florence Beckett',
  'Roland Price',
  'Naomi Sterling',
  'Hugo Pembroke',
  'Amelia Knox',
  'Edgar Wells',
  'Ruby Sinclair',
];

function createLogEntry(message, kind = 'info', extra = {}) {
  return {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    message,
    kind,
    ...extra,
  };
}

function logModeAction(room, message, kind = 'disrupt') {
  if (getGameMode(room) !== GAME_MODES.TEAM_IMPOSTER) room.logs.push(createLogEntry(message, kind));
}

function getGameMode(room) {
  return room.gameMode || (room.imposterMode ? GAME_MODES.SOLO_IMPOSTER : GAME_MODES.NO_IMPOSTER);
}

function isTeamImposterMode(room) {
  return getGameMode(room) === GAME_MODES.TEAM_IMPOSTER;
}

export function createPlayer({ id, name, token, isBot = false, botLevel = null }) {
  return {
    id,
    name: name.trim(),
    token,
    isBot,
    botLevel,
    connected: !isBot,
    role: null,
    clueHand: [],
    actionHand: [],
    assumptions: {},
    privateNotes: [],
    eliminated: false,
    eliminatedReason: null,
    skipTurns: 0,
  };
}

export function createRoom({ roomId, hostPlayer }) {
  return {
    id: roomId,
    hostId: hostPlayer.id,
    phase: PHASES.LOBBY,
    gameMode: GAME_MODES.SOLO_IMPOSTER,
    imposterMode: true,
    players: [hostPlayer],
    caseCards: null,
    actionDeck: [],
    actionDiscard: [],
    currentTurnIndex: 0,
    actionsRemaining: 0,
    turnNumber: 0,
    turnDeadline: null,
    turnPausedRemainingMs: null,
    pendingInteraction: null,
    logs: [createLogEntry(`${hostPlayer.name} membuat ruangan Crimson Case.`, 'system')],
    winner: null,
    winReason: null,
    winningPlayerId: null,
    createdAt: Date.now(),
  };
}

export function addHumanPlayer(room, { id, name, token }) {
  if (room.phase !== PHASES.LOBBY) {
    return { error: 'Permainan sudah dimulai.' };
  }
  const trimmed = (name || '').trim().slice(0, 24);
  if (!trimmed) {
    return { error: 'Nama pemain tidak boleh kosong.' };
  }
  if (room.players.length >= GAME_CONFIG.MAX_PLAYERS) {
    return { error: `Ruangan penuh (maksimal ${GAME_CONFIG.MAX_PLAYERS} pemain).` };
  }
  if (room.players.some((p) => p.name.toLowerCase() === trimmed.toLowerCase())) {
    return { error: 'Nama tersebut sudah digunakan di ruangan ini.' };
  }
  const player = createPlayer({ id, name: trimmed, token, isBot: false });
  room.players.push(player);
  room.logs.push(createLogEntry(`${player.name} bergabung ke ruangan.`, 'system'));
  return { player };
}

export function addBotPlayer(room, hostId, level = BOT_LEVELS.MEDIUM) {
  if (room.hostId !== hostId) {
    return { error: 'Hanya host yang dapat menambahkan bot.' };
  }
  if (room.phase !== PHASES.LOBBY) {
    return { error: 'Tidak dapat menambah bot saat permainan berlangsung.' };
  }
  if (room.players.length >= GAME_CONFIG.MAX_PLAYERS) {
    return { error: `Maksimal ${GAME_CONFIG.MAX_PLAYERS} pemain dalam satu ruangan.` };
  }
  if (!Object.values(BOT_LEVELS).includes(level)) {
    return { error: 'Level bot tidak valid.' };
  }

  const usedNames = new Set(room.players.map((p) => p.name.toLowerCase()));
  const usedBotBaseNames = new Set(
    room.players
      .filter((p) => p.isBot)
      .map((p) => p.name.replace(/ \[(Easy|Medium|Hard)\]$/, '').toLowerCase())
  );
  const baseName = BOT_NAMES.find(
    (n) => !usedBotBaseNames.has(n.toLowerCase()) && !usedNames.has(n.toLowerCase())
  ) || `Bot ${room.players.filter((p) => p.isBot).length + 1}`;
  const levelLabel = level === 'easy' ? 'Easy' : level === 'hard' ? 'Hard' : 'Medium';
  let name = `${baseName} [${levelLabel}]`;
  let suffix = 2;
  while (usedNames.has(name.toLowerCase())) {
    name = `${baseName} ${suffix++} [${levelLabel}]`;
  }
  const bot = createPlayer({
    id: `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    token: null,
    isBot: true,
    botLevel: level,
  });
  room.players.push(bot);
  room.logs.push(createLogEntry(`${bot.name} ditambahkan sebagai bot.`, 'system'));
  return { player: bot };
}

export function removePlayerFromLobby(room, requesterId, targetId) {
  if (room.phase !== PHASES.LOBBY) {
    return { error: 'Hanya bisa menghapus pemain di lobi.' };
  }
  const idx = room.players.findIndex((p) => p.id === targetId);
  if (idx === -1) return { error: 'Pemain tidak ditemukan.' };
  const target = room.players[idx];
  if (requesterId !== room.hostId && requesterId !== targetId) {
    return { error: 'Hanya host yang bisa mengeluarkan pemain lain.' };
  }
  room.players.splice(idx, 1);
  room.logs.push(createLogEntry(`${target.name} keluar dari ruangan.`, 'system'));

  if (room.hostId === targetId) {
    const nextHuman = room.players.find((p) => !p.isBot);
    if (nextHuman) {
      room.hostId = nextHuman.id;
      room.logs.push(createLogEntry(`${nextHuman.name} menjadi host baru.`, 'system'));
    }
  }
  return { ok: true };
}

export function setGameMode(room, requesterId, gameMode) {
  if (room.hostId !== requesterId) {
    return { error: 'Hanya host yang dapat mengubah mode permainan.' };
  }
  if (room.phase !== PHASES.LOBBY) {
    return { error: 'Mode tidak bisa diubah setelah permainan dimulai.' };
  }
  if (!Object.values(GAME_MODES).includes(gameMode)) {
    return { error: 'Mode permainan tidak valid.' };
  }
  room.gameMode = gameMode;
  room.imposterMode = gameMode !== GAME_MODES.NO_IMPOSTER;
  const modeLabel = {
    [GAME_MODES.SOLO_IMPOSTER]: 'Imposter Perorangan',
    [GAME_MODES.TEAM_IMPOSTER]: 'Tim Detektif vs Imposter',
    [GAME_MODES.NO_IMPOSTER]: 'Tanpa Imposter',
  }[gameMode];
  room.logs.push(
    createLogEntry(`Mode diubah menjadi: ${modeLabel}.`, 'system')
  );
  return { ok: true };
}

export function setImposterMode(room, requesterId, enabled) {
  return setGameMode(
    room,
    requesterId,
    enabled ? GAME_MODES.SOLO_IMPOSTER : GAME_MODES.NO_IMPOSTER
  );
}

export function startGame(room, requesterId, rng = Math.random) {
  if (room.hostId !== requesterId) {
    return { error: 'Hanya host yang dapat memulai permainan.' };
  }
  if (room.phase !== PHASES.LOBBY) {
    return { error: 'Permainan sudah dimulai.' };
  }
  const gameMode = getGameMode(room);
  const minPlayers = gameMode === GAME_MODES.NO_IMPOSTER
    ? GAME_CONFIG.MIN_PLAYERS_NO_IMPOSTER
    : GAME_CONFIG.MIN_PLAYERS_IMPOSTER;
  if (room.players.length < minPlayers) {
    return {
      error: `Minimal ${minPlayers} pemain untuk mode ${
        gameMode === GAME_MODES.NO_IMPOSTER ? 'Tanpa Imposter' : 'Imposter'
      }.`,
    };
  }

  room.players = shuffle(room.players, rng);
  const { caseCards, hands } = createCaseAndClueHands(room.players.length, rng);
  room.caseCards = caseCards;
  room.actionDeck = createActionDeck(rng);
  room.actionDiscard = [];
  room.winner = null;
  room.winReason = null;
  room.winningPlayerId = null;
  room.pendingInteraction = null;

  let imposterIndex = -1;
  if (room.imposterMode) {
    imposterIndex = Math.floor(rng() * room.players.length);
  }

  room.players.forEach((player, idx) => {
    player.role = idx === imposterIndex ? ROLES.IMPOSTER : ROLES.DETECTIVE;
    player.clueHand = hands[idx];
    player.actionHand = [];
    for (let i = 0; i < GAME_CONFIG.INITIAL_ACTION_CARDS; i++) {
      const card = drawActionCard(room, rng);
      if (card) player.actionHand.push(card);
    }
    player.assumptions = {};
    for (const c of CLUE_CARDS) {
      player.assumptions[c.id] = player.clueHand.includes(c.id)
        ? ASSUMPTION_MARKS.ELIMINATED
        : ASSUMPTION_MARKS.NONE;
    }
    player.privateNotes = [
      `Peranmu: ${player.role === ROLES.IMPOSTER ? 'IMPOSTER (Pengkhianat)' : 'DETEKTIF'}.`,
      `Kamu memegang ${player.clueHand.length} kartu petunjuk yang otomatis dicoret di Buku Asumsi.`,
    ];
    player.eliminated = false;
    player.eliminatedReason = null;
    player.skipTurns = 0;
  });

  room.phase = PHASES.PLAYING;
  room.currentTurnIndex = 0;
  room.turnNumber = 1;
  room.actionsRemaining = 1;
  room.turnDeadline = Date.now() + GAME_CONFIG.TURN_DURATION_SEC * 1000;
  room.turnPausedRemainingMs = null;

  room.logs.push(
    createLogEntry(
      `Permainan dimulai! 3 Kartu Kasus disembunyikan, 27 petunjuk dibagikan ke ${room.players.length} pemain.`,
      'system'
    )
  );
  room.logs.push(
    createLogEntry(`Giliran #1: ${room.players[0].name} memulai penyelidikan.`, 'turn')
  );

  return { ok: true };
}

export function resetToLobby(room, requesterId) {
  if (room.hostId !== requesterId) {
    return { error: 'Hanya host yang dapat mereset ke lobi.' };
  }
  room.phase = PHASES.LOBBY;
  room.caseCards = null;
  room.actionDeck = [];
  room.actionDiscard = [];
  room.currentTurnIndex = 0;
  room.actionsRemaining = 0;
  room.turnNumber = 0;
  room.turnDeadline = null;
  room.turnPausedRemainingMs = null;
  room.pendingInteraction = null;
  room.winner = null;
  room.winReason = null;
  room.winningPlayerId = null;

  room.players = room.players.filter((p) => p.isBot || p.connected);
  for (const p of room.players) {
    p.role = null;
    p.clueHand = [];
    p.actionHand = [];
    p.assumptions = {};
    p.privateNotes = [];
    p.eliminated = false;
    p.eliminatedReason = null;
    p.skipTurns = 0;
  }
  if (!room.players.some((p) => p.id === room.hostId)) {
    const nextHuman = room.players.find((p) => !p.isBot);
    if (nextHuman) room.hostId = nextHuman.id;
  }
  room.logs.push(createLogEntry('Permainan kembali ke lobi.', 'system'));
  return { ok: true };
}

export function getCurrentPlayer(room) {
  if (room.phase !== PHASES.PLAYING) return null;
  return room.players[room.currentTurnIndex] || null;
}

function advanceTurn(room, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return;
  const count = room.players.length;
  for (let step = 1; step <= count * 2; step++) {
    const nextIdx = (room.currentTurnIndex + step) % count;
    const candidate = room.players[nextIdx];
    if (candidate.eliminated) continue;
    if (candidate.skipTurns > 0) {
      candidate.skipTurns -= 1;
      logModeAction(room, `${candidate.name} kehilangan giliran karena Skip Turn!`);
      continue;
    }
    room.currentTurnIndex = nextIdx;
    room.turnNumber += 1;
    room.actionsRemaining = 1;
    room.turnDeadline = now + GAME_CONFIG.TURN_DURATION_SEC * 1000;
    room.turnPausedRemainingMs = null;
    room.logs.push(createLogEntry(`Giliran #${room.turnNumber}: ${candidate.name}.`, 'turn'));
    return;
  }
}

function pauseTurnTimerForInteraction(room, now = Date.now()) {
  if (room.turnDeadline) {
    room.turnPausedRemainingMs = Math.max(5000, room.turnDeadline - now);
    room.turnDeadline = null;
  }
}

function resumeTurnTimerAfterInteraction(room, now = Date.now()) {
  if (room.actionsRemaining <= 0) {
    advanceTurn(room, now);
  } else {
    const remaining = room.turnPausedRemainingMs ?? GAME_CONFIG.TURN_DURATION_SEC * 1000;
    room.turnDeadline = now + Math.max(10000, remaining);
    room.turnPausedRemainingMs = null;
  }
}

export function checkWinConditions(room) {
  if (room.phase !== PHASES.PLAYING) return false;
  const active = room.players.filter((p) => !p.eliminated);
  if (active.length === 0) {
    room.phase = PHASES.ENDED;
    room.winner = 'none';
    room.winReason = 'Semua pemain tersingkir sebelum ada pemenang.';
    room.pendingInteraction = null;
    room.turnDeadline = null;
    room.logs.push(createLogEntry(room.winReason, 'win'));
    return true;
  }
  if (getGameMode(room) === GAME_MODES.SOLO_IMPOSTER && active.length === 1) {
    room.phase = PHASES.ENDED;
    room.winner = 'individual';
    room.winningPlayerId = active[0].id;
    room.winReason = `${active[0].name} bertahan sebagai pemain terakhir dan menang!`;
    room.pendingInteraction = null;
    room.turnDeadline = null;
    room.logs.push(createLogEntry(room.winReason, 'win'));
    return true;
  }
  return false;
}

export function eliminatePlayer(room, playerId, reason, now = Date.now()) {
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) return;
  player.eliminated = true;
  player.eliminatedReason = reason;
  room.logs.push(createLogEntry(
    isTeamImposterMode(room) ? `${player.name} tersingkir.` : `${player.name} tersingkir (${reason}).`,
    'danger'
  ));

  if (room.pendingInteraction) {
    const pi = room.pendingInteraction;
    if (pi.type === 'investigasi' && (pi.attackerId === playerId || pi.targetId === playerId)) {
      room.logs.push(createLogEntry('Investigasi dibatalkan karena pemain terkait tersingkir.', 'system'));
      room.pendingInteraction = null;
      if (!checkWinConditions(room) && getCurrentPlayer(room)?.id === playerId) {
        advanceTurn(room, now);
        return;
      }
      if (!checkWinConditions(room) && room.phase === PHASES.PLAYING) {
        resumeTurnTimerAfterInteraction(room, now);
      }
      return;
    }
    if (pi.type === 'search') {
      if (pi.attackerId === playerId) {
        room.pendingInteraction = null;
        if (!checkWinConditions(room)) {
          advanceTurn(room, now);
        }
        return;
      }
      pi.pendingResponderIds = pi.pendingResponderIds.filter((id) => id !== playerId);
      if (pi.pendingResponderIds.length === 0) {
        finalizeSearch(room, now);
      }
    }
  }

  if (checkWinConditions(room)) return;

  if (getCurrentPlayer(room)?.id === playerId) {
    advanceTurn(room, now);
  }
}

export function drawAction(room, playerId, rng = Math.random, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan belum aktif.' };
  if (room.pendingInteraction) return { error: 'Sedang menunggu jawaban Investigasi/Search.' };
  const current = getCurrentPlayer(room);
  if (!current || current.id !== playerId) return { error: 'Bukan giliranmu.' };
  if (room.actionsRemaining <= 0) return { error: 'Jatah aksimu sudah habis.' };

  if (current.actionHand.length >= GAME_CONFIG.MAX_ACTION_HAND) {
    return { error: `Tangan penuh (maksimal ${GAME_CONFIG.MAX_ACTION_HAND} kartu Aksi). Wajib memainkan kartu!` };
  }

  const card = drawActionCard(room, rng);
  if (!card) return { error: 'Tumpukan kartu Aksi habis.' };
  current.actionHand.push(card);
  room.actionsRemaining -= 1;
  room.logs.push(createLogEntry(`${current.name} mengambil 1 kartu Aksi dari tumpukan.`, 'action'));

  if (room.actionsRemaining <= 0) {
    advanceTurn(room, now);
  }
  return { ok: true, drawnCard: card };
}

export function passPassiveFullHand(room, playerId, discardCardUid, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan belum aktif.' };
  if (room.pendingInteraction) return { error: 'Sedang menunggu jawaban Investigasi/Search.' };
  const current = getCurrentPlayer(room);
  if (!current || current.id !== playerId) return { error: 'Bukan giliranmu.' };
  if (current.actionHand.length < GAME_CONFIG.MAX_ACTION_HAND) {
    return { error: 'Tangan belum penuh; silakan ambil atau mainkan kartu.' };
  }
  const hasPlayable = current.actionHand.some((c) => !ACTION_CARDS[c.type].passive);
  if (hasPlayable) {
    return { error: 'Kamu masih punya kartu Aksi yang bisa dimainkan.' };
  }
  const idx = current.actionHand.findIndex((c) => c.uid === discardCardUid);
  if (idx === -1) return { error: 'Pilih kartu bertahan untuk dibuang agar tidak macet.' };
  const [discarded] = current.actionHand.splice(idx, 1);
  room.actionDiscard.push(discarded);
  room.actionsRemaining = 0;
  room.logs.push(
    createLogEntry(`${current.name} membuang 1 kartu bertahan karena tangan penuh dan melewati giliran.`, 'action')
  );
  advanceTurn(room, now);
  return { ok: true };
}

export function playAction(
  room,
  playerId,
  { cardUid, targetPlayerId = null, clueIds = [] },
  rng = Math.random,
  now = Date.now()
) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan belum aktif.' };
  if (room.pendingInteraction) return { error: 'Sedang menunggu jawaban Investigasi/Search.' };
  const player = getCurrentPlayer(room);
  if (!player || player.id !== playerId) return { error: 'Bukan giliranmu.' };
  if (room.actionsRemaining <= 0) return { error: 'Jatah aksimu sudah habis.' };

  const cardIdx = player.actionHand.findIndex((c) => c.uid === cardUid);
  if (cardIdx === -1) return { error: 'Kartu Aksi tidak ditemukan di tanganmu.' };
  const card = player.actionHand[cardIdx];
  const def = ACTION_CARDS[card.type];
  if (!def) return { error: 'Jenis kartu Aksi tidak valid.' };
  if (def.passive) {
    return { error: `${def.name} adalah kartu bertahan pasif — jangan dimainkan di giliranmu.` };
  }

  let target = null;
  if (def.needsTargetPlayer) {
    target = room.players.find((p) => p.id === targetPlayerId && !p.eliminated);
    if (!target || target.id === player.id) {
      return { error: 'Pilih 1 pemain target lain yang masih aktif.' };
    }
  }

  const uniqueClues = [...new Set(clueIds || [])];
  if (def.clueSelectCount > 0) {
    if (uniqueClues.length !== def.clueSelectCount || uniqueClues.some((id) => !CLUE_BY_ID[id])) {
      return { error: `Pilih tepat ${def.clueSelectCount} nama petunjuk di Buku Asumsi.` };
    }
  }

  // Consume card to discard
  player.actionHand.splice(cardIdx, 1);
  room.actionDiscard.push(card);

  // Double Action does not use quota and grants +1 extra quota
  if (card.type === 'double_action') {
    room.actionsRemaining += 1;
    room.logs.push(
      createLogEntry(`${player.name} memainkan Double Action (+1 jatah aksi, total ${room.actionsRemaining}).`, 'speed')
    );
    const privateResult = 'Kamu mendapat +1 jatah aksi tambahan di giliran ini!';
    player.privateNotes.push(privateResult);
    return { ok: true, privateResult };
  }

  room.actionsRemaining -= 1;
  let privateResult = null;

  switch (card.type) {
    case 'investigasi': {
      const pi = {
        id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'investigasi',
        attackerId: player.id,
        targetId: target.id,
        clueIds: uniqueClues,
        deadline: now + GAME_CONFIG.RESPONSE_DURATION_SEC * 1000,
      };
      room.pendingInteraction = pi;
      pauseTurnTimerForInteraction(room, now);
      privateResult = `Investigasi dimulai: menunggu jawaban dari ${target.name}.`;
      player.privateNotes.push(privateResult);
      const askedNames = uniqueClues.map((id) => CLUE_BY_ID[id].name).join(', ');
      room.logs.push(createLogEntry(
        `${player.name} menginvestigasi ${target.name}. Petunjuk: ${askedNames}. Menunggu jawaban...`,
        'info',
        { publicNotice: true, investigatorId: player.id, targetId: target.id }
      ));
      return { ok: true, pending: true, privateResult };
    }

    case 'search': {
      const clueId = uniqueClues[0];
      const otherActives = room.players.filter((p) => !p.eliminated && p.id !== player.id);
      if (otherActives.length === 0) {
        room.logs.push(
          createLogEntry(`${player.name} memainkan Search (${CLUE_BY_ID[clueId].name}), tidak ada pemain lain.`, 'info')
        );
        break;
      }
      room.pendingInteraction = {
        id: `srch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'search',
        attackerId: player.id,
        clueId,
        pendingResponderIds: otherActives.map((p) => p.id),
        responses: {},
        deadline: now + GAME_CONFIG.RESPONSE_DURATION_SEC * 1000,
      };
      pauseTurnTimerForInteraction(room, now);
      privateResult = `Search dimulai untuk "${CLUE_BY_ID[clueId].name}". Menunggu jawaban pemain lain.`;
      player.privateNotes.push(privateResult);
      room.logs.push(
        createLogEntry(
          `${player.name} memainkan Search untuk petunjuk "${CLUE_BY_ID[clueId].name}". Menunggu pengakuan pemain lain...`,
          'info'
        )
      );
      return { ok: true, pending: true, privateResult };
    }

    case 'peek_case': {
      const catKeys = [CATEGORIES.SUSPECT, CATEGORIES.LOCATION, CATEGORIES.WEAPON];
      const chosenCat = catKeys[Math.floor(rng() * catKeys.length)];
      const secretId = room.caseCards[chosenCat];
      const clue = CLUE_BY_ID[secretId];
      const catLabel =
        chosenCat === CATEGORIES.SUSPECT
          ? 'Tersangka'
          : chosenCat === CATEGORIES.LOCATION
          ? 'Lokasi'
          : 'Senjata';
      privateResult = `Peek Case: Kartu Kasus ${catLabel} adalah ${clue.name}!`;
      player.privateNotes.push(privateResult);
      room.logs.push(createLogEntry(
        `${player.name} menggunakan Peek Case.`,
        'info',
        { publicNotice: true }
      ));
      break;
    }

    case 'deteksi':
    case 'reveal_clue': {
      if (target.clueHand.length === 0) {
        privateResult = `${def.name}: ${target.name} tidak memegang kartu petunjuk.`;
      } else {
        const revealedId = target.clueHand[Math.floor(rng() * target.clueHand.length)];
        const clue = CLUE_BY_ID[revealedId];
        privateResult = `${def.name}: ${target.name} memegang kartu "${clue.name}".`;
      }
      player.privateNotes.push(privateResult);
      if (isTeamImposterMode(room)) target.privateNotes.push(`${player.name} menggunakan ${def.name} kepadamu.`);
      logModeAction(room, `${player.name} memainkan ${def.name} kepada ${target.name} (hasil rahasia).`, 'info');
      break;
    }

    case 'steal_action': {
      if (target.actionHand.length === 0) {
        privateResult = `Steal Action: ${target.name} tidak memiliki kartu Aksi.`;
        logModeAction(room, `${player.name} mencoba Steal Action ke ${target.name}, tetapi tangannya kosong.`);
      } else {
        const stealIdx = Math.floor(rng() * target.actionHand.length);
        const [stolen] = target.actionHand.splice(stealIdx, 1);
        player.actionHand.push(stolen);
        const stolenDef = ACTION_CARDS[stolen.type];
        privateResult = `Steal Action: Kamu mencuri kartu "${stolenDef.name}" dari ${target.name}.`;
        player.privateNotes.push(privateResult);
        target.privateNotes.push(`${player.name} mencuri kartu "${stolenDef.name}" darimu.`);
        logModeAction(room, `${player.name} mencuri 1 kartu Aksi dari ${target.name} (kartu rahasia).`);
      }
      break;
    }

    case 'sabotage':
    case 'diversion': {
      if (target.actionHand.length === 0) {
        privateResult = `${def.name}: ${target.name} tidak memiliki kartu Aksi untuk dibuang.`;
        logModeAction(room, `${player.name} memainkan ${def.name} ke ${target.name}, tetapi tangannya sudah kosong.`);
      } else {
        const dropIdx = Math.floor(rng() * target.actionHand.length);
        const [dropped] = target.actionHand.splice(dropIdx, 1);
        room.actionDiscard.push(dropped);
        const droppedDef = ACTION_CARDS[dropped.type];
        privateResult = `${def.name}: ${target.name} membuang kartu "${droppedDef.name}".`;
        if (isTeamImposterMode(room)) {
          target.privateNotes.push(`${player.name} menggunakan ${def.name} kepadamu. Kartu Aksi "${droppedDef.name}" milikmu dibuang.`);
        }
        logModeAction(room, `${player.name} memainkan ${def.name}: ${target.name} membuang 1 kartu Aksi (${droppedDef.name}).`);
      }
      break;
    }

    case 'skip_turn': {
      target.skipTurns += 1;
      privateResult = `Skip Turn: ${target.name} akan kehilangan giliran berikutnya.`;
      if (isTeamImposterMode(room)) target.privateNotes.push(`${player.name} menggunakan Skip Turn kepadamu. Giliranmu berikutnya dilewati.`);
      logModeAction(room, `${player.name} memainkan Skip Turn kepada ${target.name}!`);
      break;
    }

    case 'switch_hands': {
      const temp = player.actionHand;
      player.actionHand = target.actionHand;
      target.actionHand = temp;
      privateResult = `Switch Hands: Seluruh kartu Aksi di tanganmu ditukar dengan milik ${target.name}.`;
      player.privateNotes.push(privateResult);
      target.privateNotes.push(`${player.name} menukar seluruh kartu Aksinya dengan milikmu.`);
      logModeAction(room, `${player.name} menukar seluruh kartu Aksi dengan ${target.name}!`);
      break;
    }

    case 'framed': {
      if (player.clueHand.length === 0 || target.clueHand.length === 0) {
        privateResult = 'Framed: Salah satu pemain tidak memiliki kartu petunjuk untuk ditukar.';
        logModeAction(room, `${player.name} memainkan Framed ke ${target.name}, tetapi pertukaran gagal.`);
      } else {
        const myIdx = Math.floor(rng() * player.clueHand.length);
        const theirIdx = Math.floor(rng() * target.clueHand.length);
        const myCardId = player.clueHand[myIdx];
        const theirCardId = target.clueHand[theirIdx];
        player.clueHand[myIdx] = theirCardId;
        target.clueHand[theirIdx] = myCardId;

        // Newly held card is guaranteed not to be the Case Card; auto-mark eliminated in player's book
        if (player.assumptions[theirCardId] === ASSUMPTION_MARKS.NONE) {
          player.assumptions[theirCardId] = ASSUMPTION_MARKS.ELIMINATED;
        }
        if (target.assumptions[myCardId] === ASSUMPTION_MARKS.NONE) {
          target.assumptions[myCardId] = ASSUMPTION_MARKS.ELIMINATED;
        }

        privateResult = `Framed: Kamu menukar "${CLUE_BY_ID[myCardId].name}" dan menerima "${CLUE_BY_ID[theirCardId].name}" dari ${target.name}.`;
        player.privateNotes.push(privateResult);
        target.privateNotes.push(
          `Framed: ${player.name} menukar kartumu — kamu memberi "${CLUE_BY_ID[theirCardId].name}" dan menerima "${CLUE_BY_ID[myCardId].name}".`
        );
        logModeAction(room, `${player.name} memainkan Framed dan menukar 1 kartu petunjuk dengan ${target.name} (kartu rahasia).`);
      }
      break;
    }
  }

  if (privateResult && player.privateNotes[player.privateNotes.length - 1] !== privateResult) {
    player.privateNotes.push(privateResult);
  }
  if (room.actionsRemaining <= 0) {
    advanceTurn(room, now);
  }
  return { ok: true, privateResult };
}

export function respondInvestigation(room, responderId, { choice, clueId = null }, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan belum aktif.' };
  const pi = room.pendingInteraction;
  if (!pi || pi.type !== 'investigasi') return { error: 'Tidak ada investigasi yang berlangsung.' };
  if (pi.targetId !== responderId) return { error: 'Bukan kamu yang diinvestigasi.' };

  const attacker = room.players.find((p) => p.id === pi.attackerId);
  const target = room.players.find((p) => p.id === pi.targetId);
  if (!attacker || !target) return { error: 'Pemain tidak ditemukan.' };

  const heldMatches = pi.clueIds.filter((id) => target.clueHand.includes(id));
  const unheldOptions = pi.clueIds.filter((id) => !target.clueHand.includes(id));

  let attackerMessage = '';
  let responderMessage = '';
  let publicMessage = '';

  if (choice === 'show') {
    if (!heldMatches.includes(clueId)) {
      return { error: 'Kamu harus memilih kartu yang benar-benar kamu pegang.' };
    }
    const name = CLUE_BY_ID[clueId].name;
    attackerMessage = `Hasil Investigasi (${target.name}): Menunjukkan kartu "${name}".`;
    responderMessage = `Kamu menunjukkan kartu "${name}" kepada ${attacker.name}.`;
    publicMessage = `${target.name} memiliki salah satu dari ${pi.clueIds.length} petunjuk yang ditanyakan ${attacker.name}.`;
  } else if (choice === 'alibi') {
    const alibiIdx = target.actionHand.findIndex((c) => c.type === 'alibi');
    if (alibiIdx === -1) return { error: 'Kamu tidak punya kartu Alibi.' };
    const [alibiCard] = target.actionHand.splice(alibiIdx, 1);
    room.actionDiscard.push(alibiCard);
    attackerMessage = `Hasil Investigasi (${target.name}): Menggunakan ALIBI — menolak menunjukkan kartu.`;
    responderMessage = `Kamu menggunakan kartu Alibi terhadap ${attacker.name}.`;
    publicMessage = `${target.name} menggunakan Alibi; tidak ada kartu yang ditunjukkan kepada ${attacker.name}.`;
  } else if (choice === 'none') {
    if (heldMatches.length > 0 && target.role !== ROLES.IMPOSTER) {
      return { error: 'Detektif yang memegang kartu yang cocok WAJIB menunjukkannya (atau pakai Alibi).' };
    }
    const askedNames = pi.clueIds.map((id) => CLUE_BY_ID[id].name).join(', ');
    attackerMessage = `Hasil Investigasi (${target.name}): Menyatakan TIDAK PUNYA (${askedNames}).`;
    responderMessage =
      heldMatches.length > 0
        ? `Sebagai Imposter, kamu berbohong dan menyatakan Tidak Punya kepada ${attacker.name}.`
        : `Kamu menyatakan Tidak Punya kepada ${attacker.name}.`;
    publicMessage = heldMatches.length > 0
      ? `${target.name} mengaku tidak memiliki petunjuk yang ditanyakan ${attacker.name}.`
      : `${target.name} tidak memiliki satu pun dari petunjuk yang ditanyakan ${attacker.name}.`;
  } else {
    return { error: 'Pilihan jawaban investigasi tidak valid.' };
  }

  room.logs.push(createLogEntry(publicMessage, 'info', {
    publicNotice: true,
    investigatorId: attacker.id,
    targetId: target.id,
  }));
  attacker.privateNotes.push(attackerMessage);
  target.privateNotes.push(responderMessage);
  room.pendingInteraction = null;
  resumeTurnTimerAfterInteraction(room, now);

  return {
    ok: true,
    attackerId: attacker.id,
    attackerMessage,
    responderId: target.id,
    responderMessage,
  };
}

export function respondSearch(room, responderId, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan belum aktif.' };
  const pi = room.pendingInteraction;
  if (!pi || pi.type !== 'search') return { error: 'Tidak ada Search yang berlangsung.' };
  if (!pi.pendingResponderIds.includes(responderId)) {
    return { error: 'Kamu tidak perlu menjawab Search ini atau sudah menjawab.' };
  }

  const player = room.players.find((p) => p.id === responderId);
  if (!player || player.eliminated) return { error: 'Pemain tidak valid.' };

  const hasCard = player.clueHand.includes(pi.clueId);
  pi.responses[responderId] = hasCard;
  pi.pendingResponderIds = pi.pendingResponderIds.filter((id) => id !== responderId);

  let completion = null;
  if (pi.pendingResponderIds.length === 0) {
    completion = finalizeSearch(room, now);
  }
  return { ok: true, hasCard, completed: room.pendingInteraction === null, ...(completion || {}) };
}

function finalizeSearch(room, now = Date.now()) {
  const pi = room.pendingInteraction;
  if (!pi || pi.type !== 'search') return;
  const clue = CLUE_BY_ID[pi.clueId];
  const holders = Object.entries(pi.responses)
    .filter(([, has]) => has)
    .map(([pid]) => room.players.find((p) => p.id === pid)?.name)
    .filter(Boolean);

  const message = holders.length > 0
    ? `Hasil Search "${clue.name}": Dipegang oleh ${holders.join(', ')}.`
    : `Hasil Search "${clue.name}": Tidak ada pemain aktif lain yang memegangnya.`;
  room.logs.push(createLogEntry(message, 'info'));
  const attacker = room.players.find((p) => p.id === pi.attackerId);
  if (attacker) attacker.privateNotes.push(message);

  room.pendingInteraction = null;
  resumeTurnTimerAfterInteraction(room, now);
  return { attackerId: pi.attackerId, message };
}

export function updateAssumption(room, playerId, clueId, mark) {
  if (room.phase === PHASES.LOBBY) return { error: 'Permainan belum dimulai.' };
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { error: 'Pemain tidak ditemukan.' };
  if (!CLUE_BY_ID[clueId]) return { error: 'Kartu petunjuk tidak valid.' };
  if (!Object.values(ASSUMPTION_MARKS).includes(mark)) {
    return { error: 'Tanda asumsi tidak valid.' };
  }
  player.assumptions[clueId] = mark;
  return { ok: true };
}

export function resetAssumptions(room, playerId) {
  if (room.phase === PHASES.LOBBY) return { error: 'Permainan belum dimulai.' };
  const player = room.players.find((p) => p.id === playerId);
  if (!player) return { error: 'Pemain tidak ditemukan.' };
  for (const c of CLUE_CARDS) {
    player.assumptions[c.id] = ASSUMPTION_MARKS.NONE;
  }
  return { ok: true };
}

export function guessCase(room, playerId, { suspectId, locationId, weaponId }, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan sedang tidak aktif.' };
  const player = room.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) return { error: 'Kamu sudah tersingkir dan tidak dapat menebak.' };

  if (
    CLUE_BY_ID[suspectId]?.category !== CATEGORIES.SUSPECT ||
    CLUE_BY_ID[locationId]?.category !== CATEGORIES.LOCATION ||
    CLUE_BY_ID[weaponId]?.category !== CATEGORIES.WEAPON
  ) {
    return { error: 'Pilih tepat 1 Tersangka, 1 Lokasi, dan 1 Senjata yang valid.' };
  }

  const guessNames = `${CLUE_BY_ID[suspectId].name}, ${CLUE_BY_ID[locationId].name}, ${CLUE_BY_ID[weaponId].name}`;
  const isCorrect =
    room.caseCards[CATEGORIES.SUSPECT] === suspectId &&
    room.caseCards[CATEGORIES.LOCATION] === locationId &&
    room.caseCards[CATEGORIES.WEAPON] === weaponId;

  if (isCorrect) {
    room.phase = PHASES.ENDED;
    const gameMode = getGameMode(room);
    room.winner = gameMode === GAME_MODES.SOLO_IMPOSTER
      ? 'individual'
      : player.role === ROLES.IMPOSTER
      ? 'imposter'
      : 'detective';
    room.winningPlayerId = player.id;
    room.winReason =
      gameMode === GAME_MODES.SOLO_IMPOSTER
        ? `${player.name} memecahkan kasus dengan benar dan menang sebagai pemain perorangan!`
        : player.role === ROLES.IMPOSTER
        ? `${player.name} (Imposter) berhasil memecahkan kasus (${guessNames})! Imposter menang!`
        : `${player.name} berhasil memecahkan kasus (${guessNames})! Tim Detektif menang!`;
    room.pendingInteraction = null;
    room.turnDeadline = null;
    room.logs.push(createLogEntry(room.winReason, 'win'));
    return { ok: true, correct: true };
  }

  const failedGuess = `Tebakan kasusmu salah: ${guessNames}. Kamu tersingkir.`;
  player.privateNotes.push(failedGuess);
  logModeAction(room, `${player.name} menebak kasus (${guessNames}) — SALAH!`, 'danger');
  eliminatePlayer(room, player.id, 'Salah menebak kasus', now);
  return { ok: true, correct: false };
}

export function accuseImposter(room, playerId, targetId, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return { error: 'Permainan sedang tidak aktif.' };
  if (!room.imposterMode) return { error: 'Mode Tanpa Imposter tidak memiliki Imposter.' };
  const accuser = room.players.find((p) => p.id === playerId);
  if (!accuser || accuser.eliminated) return { error: 'Kamu sudah tersingkir.' };
  if (accuser.role === ROLES.IMPOSTER) {
    return { error: 'Imposter tidak boleh menuduh Imposter!' };
  }
  const target = room.players.find((p) => p.id === targetId && !p.eliminated);
  if (!target || target.id === accuser.id) {
    return { error: 'Pilih 1 pemain lain yang masih aktif untuk dituduh.' };
  }

  if (target.role === ROLES.IMPOSTER) {
    if (getGameMode(room) === GAME_MODES.SOLO_IMPOSTER) {
      target.eliminated = true;
      target.eliminatedReason = `Tertangkap sebagai Imposter oleh ${accuser.name}`;
      room.phase = PHASES.ENDED;
      room.winner = 'individual';
      room.winningPlayerId = accuser.id;
      room.winReason = `${accuser.name} tepat menuduh ${target.name} sebagai Imposter dan menang!`;
      room.pendingInteraction = null;
      room.turnDeadline = null;
      room.logs.push(createLogEntry(room.winReason, 'win'));
      return { ok: true, hit: true };
    }
    target.eliminated = true;
    target.eliminatedReason = `Tertangkap sebagai Imposter oleh ${accuser.name}`;
    room.phase = PHASES.ENDED;
    room.winner = 'detective';
    room.winningPlayerId = accuser.id;
    room.winReason = `${accuser.name} tepat menuduh ${target.name} sebagai Imposter! Tim Detektif menang!`;
    room.pendingInteraction = null;
    room.turnDeadline = null;
    room.logs.push(createLogEntry(room.winReason, 'win'));
    return { ok: true, hit: true };
  }

  const failedAccusation = `Tuduhanmu kepada ${target.name} salah. Kamu tersingkir.`;
  accuser.privateNotes.push(failedAccusation);
  target.privateNotes.push(`${accuser.name} menuduhmu sebagai Imposter, tetapi tuduhannya salah.`);
  logModeAction(room, `${accuser.name} menuduh ${target.name} sebagai Imposter — SALAH!`, 'danger');
  eliminatePlayer(room, accuser.id, `Salah menuduh ${target.name} sebagai Imposter`, now);
  return { ok: true, hit: false };
}

export function handleTimeout(room, now = Date.now()) {
  if (room.phase !== PHASES.PLAYING) return false;

  if (room.pendingInteraction && now >= room.pendingInteraction.deadline) {
    const pi = room.pendingInteraction;
    if (pi.type === 'investigasi') {
      const target = room.players.find((p) => p.id === pi.targetId);
      if (target) {
        const heldMatches = pi.clueIds.filter((id) => target.clueHand.includes(id));
        if (heldMatches.length > 0) {
          respondInvestigation(room, target.id, { choice: 'show', clueId: heldMatches[0] }, now);
        } else {
          respondInvestigation(room, target.id, { choice: 'none' }, now);
        }
        return true;
      }
    } else if (pi.type === 'search') {
      for (const pid of [...pi.pendingResponderIds]) {
        respondSearch(room, pid, now);
      }
      return true;
    }
  }

  if (!room.pendingInteraction && room.turnDeadline && now >= room.turnDeadline) {
    const current = getCurrentPlayer(room);
    if (current) {
      room.logs.push(
        createLogEntry(`Waktu habis! Giliran ${current.name} hangus.`, 'system')
      );
      advanceTurn(room, now);
      return true;
    }
  }
  return false;
}

export function getClientView(room, viewerId) {
  const viewer = room.players.find((p) => p.id === viewerId) || null;
  const isEnded = room.phase === PHASES.ENDED;
  const current = getCurrentPlayer(room);

  let pendingForViewer = null;
  if (room.pendingInteraction) {
    const pi = room.pendingInteraction;
    if (pi.type === 'investigasi') {
      const attacker = room.players.find((p) => p.id === pi.attackerId);
      const target = room.players.find((p) => p.id === pi.targetId);
      pendingForViewer = {
        type: 'investigasi',
        attackerId: pi.attackerId,
        attackerName: attacker?.name || '',
        targetId: pi.targetId,
        targetName: target?.name || '',
        deadline: pi.deadline,
        isTarget: viewerId === pi.targetId,
        isAttacker: viewerId === pi.attackerId,
        clueIds: viewerId === pi.targetId || viewerId === pi.attackerId ? pi.clueIds : null,
      };
    } else if (pi.type === 'search') {
      const attacker = room.players.find((p) => p.id === pi.attackerId);
      pendingForViewer = {
        type: 'search',
        attackerId: pi.attackerId,
        attackerName: attacker?.name || '',
        clueId: pi.clueId,
        deadline: pi.deadline,
        needsMyResponse: pi.pendingResponderIds.includes(viewerId),
        pendingCount: pi.pendingResponderIds.length,
        hasCard: viewer ? viewer.clueHand.includes(pi.clueId) : false,
      };
    }
  }

  return {
    roomId: room.id,
    hostId: room.hostId,
    phase: room.phase,
    gameMode: getGameMode(room),
    imposterMode: room.imposterMode,
    teamMode: isTeamImposterMode(room),
    turnNumber: room.turnNumber,
    currentTurnPlayerId: current?.id || null,
    actionsRemaining: room.actionsRemaining,
    turnDeadline: room.turnDeadline,
    actionDeckCount: room.actionDeck.length,
    actionDiscardCount: room.actionDiscard.length,
    pendingInteraction: pendingForViewer,
    winner: room.winner,
    winReason: room.winReason,
    winningPlayerId: room.winningPlayerId,
    caseCards: isEnded ? room.caseCards : null,
    logs: room.logs.slice(-80),
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      botLevel: p.botLevel,
      connected: p.connected,
      eliminated: p.eliminated,
      eliminatedReason: isTeamImposterMode(room) && !isEnded && p.id !== viewerId ? null : p.eliminatedReason,
      clueCount: p.clueHand.length,
      actionCount: isTeamImposterMode(room) ? null : p.actionHand.length,
      skipTurns: isTeamImposterMode(room) ? null : p.skipTurns,
      role: isEnded || p.id === viewerId ? p.role : null,
    })),
    me: viewer
      ? {
          id: viewer.id,
          name: viewer.name,
          role: viewer.role,
          clueHand: viewer.clueHand,
          actionHand: viewer.actionHand,
          assumptions: viewer.assumptions,
          privateNotes: viewer.privateNotes.slice(-30),
          eliminated: viewer.eliminated,
          eliminatedReason: viewer.eliminatedReason,
        }
      : null,
  };
}
