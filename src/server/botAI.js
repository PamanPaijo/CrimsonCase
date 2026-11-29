import {
  ACTION_CARDS,
  ASSUMPTION_MARKS,
  BOT_LEVELS,
  CATEGORIES,
  CLUE_BY_ID,
  CLUE_CARDS,
  GAME_CONFIG,
  PHASES,
  ROLES,
} from '../shared/constants.js';
import {
  accuseImposter,
  drawAction,
  getCurrentPlayer,
  guessCase,
  passPassiveFullHand,
  playAction,
  respondInvestigation,
  respondSearch,
} from './gameEngine.js';

function pickRandom(arr, rng = Math.random) {
  if (!arr.length) return null;
  return arr[Math.floor(rng() * arr.length)];
}

/**
 * Syncs bot's internal assumptions & lie-detection from its privateNotes and public logs.
 */
function analyzeBotKnowledge(room, bot) {
  // Ensure own hand is always eliminated
  for (const cid of bot.clueHand) {
    bot.assumptions[cid] = ASSUMPTION_MARKS.ELIMINATED;
  }

  // Parse public Search results
  for (const entry of room.logs) {
    const searchMatch = entry.message.match(/^Hasil Search "([^"]+)": Dipegang oleh (.+)\.$/);
    if (searchMatch) {
      const card = CLUE_CARDS.find((c) => c.name === searchMatch[1]);
      if (card) bot.assumptions[card.id] = ASSUMPTION_MARKS.ELIMINATED;
    }

    const emptySearchMatch = entry.message.match(/^Hasil Search "([^"]+)": Tidak ada pemain aktif lain yang memegangnya\.$/);
    if (emptySearchMatch) {
      const caseCard = CLUE_CARDS.find((c) => c.name === emptySearchMatch[1]);
      if (caseCard) {
        for (const card of CLUE_CARDS.filter((c) => c.category === caseCard.category)) {
          bot.assumptions[card.id] = card.id === caseCard.id
            ? ASSUMPTION_MARKS.CONFIRMED
            : ASSUMPTION_MARKS.ELIMINATED;
        }
      }
    }
  }

  // Track which clues the bot knows each player holds (for Imposter lie detection)
  const knownHeldByPlayer = new Map(); // playerId -> Set<clueId>
  const framedPlayers = new Set();

  for (const entry of room.logs) {
    if (entry.message.includes('memainkan Framed')) {
      for (const p of room.players) {
        if (entry.message.includes(p.name)) framedPlayers.add(p.id);
      }
    }
  }

  const confirmedCase = {};

  for (const note of bot.privateNotes) {
    // Peek Case
    const peekMatch = note.match(/^Peek Case: Kartu Kasus (Tersangka|Lokasi|Senjata) adalah (.+)!$/);
    if (peekMatch) {
      const card = CLUE_CARDS.find((c) => c.name === peekMatch[2]);
      if (card) {
        confirmedCase[card.category] = card.id;
        for (const c of CLUE_CARDS.filter((x) => x.category === card.category)) {
          bot.assumptions[c.id] =
            c.id === card.id ? ASSUMPTION_MARKS.CONFIRMED : ASSUMPTION_MARKS.ELIMINATED;
        }
      }
    }

    // Deteksi / Reveal Clue: "Deteksi: Budi memegang kartu \"Attic\"."
    const detMatch = note.match(/^(?:Deteksi|Reveal Clue): (.+?) memegang kartu "([^"]+)"\.$/);
    if (detMatch) {
      const target = room.players.find((p) => p.name === detMatch[1]);
      const card = CLUE_CARDS.find((c) => c.name === detMatch[2]);
      if (card) {
        bot.assumptions[card.id] = ASSUMPTION_MARKS.ELIMINATED;
        if (target && !framedPlayers.has(target.id)) {
          if (!knownHeldByPlayer.has(target.id)) knownHeldByPlayer.set(target.id, new Set());
          knownHeldByPlayer.get(target.id).add(card.id);
        }
      }
    }

    // Investigasi shown
    const invShowMatch = note.match(/^Hasil Investigasi \((.+?)\): Menunjukkan kartu "([^"]+)"\.$/);
    if (invShowMatch) {
      const card = CLUE_CARDS.find((c) => c.name === invShowMatch[2]);
      if (card) {
        bot.assumptions[card.id] = ASSUMPTION_MARKS.ELIMINATED;
      }
    }

    // Investigasi denied -> check if bot knows target holds one of the asked clues!
    const invNoneMatch = note.match(/^Hasil Investigasi \((.+?)\): Menyatakan TIDAK PUNYA \((.+)\)\.$/);
    if (invNoneMatch && bot.role === ROLES.DETECTIVE) {
      const target = room.players.find((p) => p.name === invNoneMatch[1]);
      if (target && !target.eliminated && !framedPlayers.has(target.id)) {
        const askedNames = invNoneMatch[2].split(',').map((s) => s.trim());
        const held = knownHeldByPlayer.get(target.id);
        if (held) {
          for (const name of askedNames) {
            const c = CLUE_CARDS.find((x) => x.name === name);
            if (c && held.has(c.id)) {
              return { suspectedLiarId: target.id, confirmedCase };
            }
          }
        }
      }
    }
  }

  return { suspectedLiarId: null, confirmedCase };
}

function getCategoryCandidates(bot) {
  const result = {};
  for (const cat of Object.values(CATEGORIES)) {
    const cards = CLUE_CARDS.filter((c) => c.category === cat);
    const confirmed = cards.find((c) => bot.assumptions[c.id] === ASSUMPTION_MARKS.CONFIRMED);
    if (confirmed) {
      result[cat] = [confirmed.id];
    } else {
      const remaining = cards
        .filter((c) => !bot.clueHand.includes(c.id) && bot.assumptions[c.id] !== ASSUMPTION_MARKS.ELIMINATED)
        .map((c) => c.id);
      result[cat] = remaining.length > 0 ? remaining : cards.map((c) => c.id);
    }
  }
  return result;
}

export function runBotPendingResponse(room, bot, rng = Math.random) {
  const pi = room.pendingInteraction;
  if (!pi) return false;

  if (pi.type === 'search' && pi.pendingResponderIds.includes(bot.id)) {
    respondSearch(room, bot.id);
    return true;
  }

  if (pi.type === 'investigasi' && pi.targetId === bot.id) {
    const heldMatches = pi.clueIds.filter((id) => bot.clueHand.includes(id));
    const hasAlibi = bot.actionHand.some((c) => c.type === 'alibi');
    const isImposter = bot.role === ROLES.IMPOSTER;

    if (isImposter && heldMatches.length > 0) {
      const lieChance =
        bot.botLevel === BOT_LEVELS.HARD ? 0.85 : bot.botLevel === BOT_LEVELS.MEDIUM ? 0.7 : 0.35;
      if (rng() < lieChance) {
        respondInvestigation(room, bot.id, { choice: 'none' });
        return true;
      }
    }

    if (bot.botLevel === BOT_LEVELS.HARD) {
      if (hasAlibi && heldMatches.length > 0 && rng() < 0.65) {
        respondInvestigation(room, bot.id, { choice: 'alibi' });
        return true;
      }
    } else if (bot.botLevel === BOT_LEVELS.MEDIUM) {
      if (hasAlibi && heldMatches.length > 0 && rng() < 0.5) {
        respondInvestigation(room, bot.id, { choice: 'alibi' });
        return true;
      }
    }

    if (heldMatches.length > 0) {
      respondInvestigation(room, bot.id, { choice: 'show', clueId: pickRandom(heldMatches, rng) });
    } else {
      respondInvestigation(room, bot.id, { choice: 'none' });
    }
    return true;
  }

  return false;
}

export function runBotTurn(room, bot, rng = Math.random) {
  if (room.phase !== PHASES.PLAYING || room.pendingInteraction) return false;
  const current = getCurrentPlayer(room);
  if (!current || current.id !== bot.id || bot.eliminated) return false;

  const { suspectedLiarId } = analyzeBotKnowledge(room, bot);

  // Hard/Medium bot: accuse caught Imposter immediately
  if (
    room.imposterMode &&
    bot.role === ROLES.DETECTIVE &&
    suspectedLiarId &&
    bot.botLevel !== BOT_LEVELS.EASY
  ) {
    accuseImposter(room, bot.id, suspectedLiarId);
    return true;
  }

  const candidates = getCategoryCandidates(bot);
  const totalCombinations =
    candidates[CATEGORIES.SUSPECT].length *
    candidates[CATEGORIES.LOCATION].length *
    candidates[CATEGORIES.WEAPON].length;

  // Guess Case if 100% certain (or Hard bot at >= 50% if >= 2 combinations)
  if (totalCombinations === 1) {
    guessCase(room, bot.id, {
      suspectId: candidates[CATEGORIES.SUSPECT][0],
      locationId: candidates[CATEGORIES.LOCATION][0],
      weaponId: candidates[CATEGORIES.WEAPON][0],
    });
    return true;
  }
  if (bot.botLevel === BOT_LEVELS.HARD && totalCombinations <= 2 && rng() < 0.45) {
    guessCase(room, bot.id, {
      suspectId: pickRandom(candidates[CATEGORIES.SUSPECT], rng),
      locationId: pickRandom(candidates[CATEGORIES.LOCATION], rng),
      weaponId: pickRandom(candidates[CATEGORIES.WEAPON], rng),
    });
    return true;
  }

  const playable = bot.actionHand.filter((c) => !ACTION_CARDS[c.type].passive);
  const others = room.players.filter((p) => !p.eliminated && p.id !== bot.id);

  // If hand full with only passive cards
  if (bot.actionHand.length >= GAME_CONFIG.MAX_ACTION_HAND && playable.length === 0) {
    passPassiveFullHand(room, bot.id, bot.actionHand[0].uid);
    return true;
  }

  // Decide whether to draw or play
  const mustPlay = bot.actionHand.length >= GAME_CONFIG.MAX_ACTION_HAND;
  const shouldDraw =
    !mustPlay &&
    (playable.length === 0 ||
      (bot.botLevel === BOT_LEVELS.EASY && rng() < 0.45) ||
      (bot.botLevel !== BOT_LEVELS.EASY && playable.length <= 1 && rng() < 0.25));

  if (shouldDraw) {
    drawAction(room, bot.id, rng);
    return true;
  }

  // Choose best playable card
  let chosenCard = null;
  if (bot.botLevel === BOT_LEVELS.EASY) {
    chosenCard = pickRandom(playable, rng);
  } else {
    const priority = [
      'double_action',
      'peek_case',
      'deteksi',
      'reveal_clue',
      'investigasi',
      'search',
      'steal_action',
      'skip_turn',
      'sabotage',
      'diversion',
      'framed',
      'switch_hands',
    ];
    for (const type of priority) {
      const found = playable.find((c) => {
        if (c.type !== type) return false;
        if (type === 'steal_action' || type === 'sabotage' || type === 'diversion') {
          return others.some((o) => o.actionHand.length > 0);
        }
        if (type === 'switch_hands') {
          return others.some((o) => o.actionHand.length > bot.actionHand.length);
        }
        return true;
      });
      if (found) {
        chosenCard = found;
        break;
      }
    }
    if (!chosenCard) chosenCard = playable[0];
  }

  const def = ACTION_CARDS[chosenCard.type];
  let targetPlayerId = null;
  if (def.needsTargetPlayer) {
    if (
      (chosenCard.type === 'steal_action' ||
        chosenCard.type === 'sabotage' ||
        chosenCard.type === 'diversion') &&
      others.some((o) => o.actionHand.length > 0)
    ) {
      const richTargets = others.filter((o) => o.actionHand.length > 0);
      targetPlayerId = pickRandom(richTargets, rng).id;
    } else if (chosenCard.type === 'switch_hands') {
      const sorted = [...others].sort((a, b) => b.actionHand.length - a.actionHand.length);
      targetPlayerId = sorted[0]?.id;
    } else {
      targetPlayerId = pickRandom(others, rng)?.id;
    }
  }

  let clueIds = [];
  if (def.clueSelectCount > 0) {
    const knownCaseIds = new Set(
      CLUE_CARDS
        .filter((c) => bot.assumptions[c.id] === ASSUMPTION_MARKS.CONFIRMED)
        .map((c) => c.id)
    );
    const pool = [
      ...candidates[CATEGORIES.SUSPECT],
      ...candidates[CATEGORIES.LOCATION],
      ...candidates[CATEGORIES.WEAPON],
    ];
    const uniquePool = [...new Set(pool)].filter((id) => !knownCaseIds.has(id));
    while (uniquePool.length < def.clueSelectCount) {
      const fallback = CLUE_CARDS.find((c) => !knownCaseIds.has(c.id) && !uniquePool.includes(c.id));
      if (!fallback) break;
      uniquePool.push(fallback.id);
    }
    const picked = [];
    const copy = [...uniquePool];
    for (let i = 0; i < def.clueSelectCount; i++) {
      const idx = Math.floor(rng() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    clueIds = picked;
  }

  const res = playAction(room, bot.id, { cardUid: chosenCard.uid, targetPlayerId, clueIds }, rng);
  if (res.error && !mustPlay) {
    drawAction(room, bot.id, rng);
  }
  return true;
}
