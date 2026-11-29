import { ACTION_CARDS, CATEGORIES, CLUE_CARDS } from '../shared/constants.js';

export function shuffle(array, rng = Math.random) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createCaseAndClueHands(playerCount, rng = Math.random) {
  const suspects = shuffle(
    CLUE_CARDS.filter((c) => c.category === CATEGORIES.SUSPECT),
    rng
  );
  const locations = shuffle(
    CLUE_CARDS.filter((c) => c.category === CATEGORIES.LOCATION),
    rng
  );
  const weapons = shuffle(
    CLUE_CARDS.filter((c) => c.category === CATEGORIES.WEAPON),
    rng
  );

  const caseCards = {
    [CATEGORIES.SUSPECT]: suspects[0].id,
    [CATEGORIES.LOCATION]: locations[0].id,
    [CATEGORIES.WEAPON]: weapons[0].id,
  };

  const remainingClues = shuffle(
    [...suspects.slice(1), ...locations.slice(1), ...weapons.slice(1)],
    rng
  );

  const hands = Array.from({ length: playerCount }, () => []);
  remainingClues.forEach((card, index) => {
    hands[index % playerCount].push(card.id);
  });

  return { caseCards, hands };
}

export function createActionDeck(rng = Math.random) {
  const deck = [];
  let seq = 1;
  for (const def of Object.values(ACTION_CARDS)) {
    for (let i = 0; i < def.count; i++) {
      deck.push({
        uid: `act_${seq++}_${def.type}`,
        type: def.type,
      });
    }
  }
  return shuffle(deck, rng);
}

export function drawActionCard(room, rng = Math.random) {
  if (room.actionDeck.length === 0) {
    if (room.actionDiscard.length === 0) {
      return null;
    }
    room.actionDeck = shuffle(room.actionDiscard, rng);
    room.actionDiscard = [];
  }
  return room.actionDeck.pop();
}
