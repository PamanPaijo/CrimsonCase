import {
  ACTION_CARDS,
  ASSUMPTION_MARKS,
  CATEGORIES,
  CATEGORY_LABELS,
  CLUE_BY_ID,
  CLUE_CARDS,
  GAME_CONFIG,
  GAME_MODES,
  PHASES,
  ROLES,
} from '/shared/constants.js';
import {
  actionCardEl,
  cardBackEl,
  clueCardEl,
  loadCardImages,
  renderCardGallery,
} from '/js/cards.js';
import { gameAudio } from '/js/audio.js';

const STORAGE_KEY = 'crimson_case_session';

// ---- Avatar & ikon (tema meja detektif) ----
const AVATAR_RINGS = ['#c0392b', '#d9a441', '#3c9a6a', '#4a8fb5', '#9b59b6', '#e67e22'];
function playerColor(g, playerId) {
  const idx = Math.max(0, g.players.findIndex((p) => p.id === playerId));
  return AVATAR_RINGS[idx % AVATAR_RINGS.length];
}
function avatarEl(g, p, { dot = true } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'avatar-wrap';
  if (dot && !p.isBot && p.connected === false) wrap.classList.add('offline');
  if (p.eliminated) wrap.classList.add('out');
  wrap.innerHTML = `${dot ? '<i class="avatar-dot"></i>' : ''}<div class="avatar" style="--ring:${playerColor(
    g,
    p.id
  )}"><svg><use href="#i-detective"/></svg></div>`;
  return wrap;
}
function iconSvg(id, cls = 'ico') {
  return `<svg class="${cls}"><use href="#${id}"/></svg>`;
}
const LOG_ICONS = {
  turn: 'i-fedora',
  info: 'i-search',
  disrupt: 'i-bolt',
  danger: 'i-warning',
  win: 'i-crown',
  system: 'i-info',
  secret: 'i-eye',
};
function logTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function logEntryEl(kind, message, ts) {
  const div = document.createElement('div');
  div.className = `log-entry ${kind}`;
  div.innerHTML = `${iconSvg(LOG_ICONS[kind] || 'i-info', 'log-ico')}<span class="log-msg"></span><span class="log-time">${logTime(ts)}</span>`;
  div.querySelector('.log-msg').textContent = message;
  return div;
}

const state = {
  session: null, // { roomId, playerId, token }
  ws: null,
  game: null,
  selectedCardUid: null,
  selectedTargetId: null,
  selectedClueIds: [],
  accuseTargetId: null,
  hideRole: false,
  gameOverShownForTurn: null,
  lastPrivateCount: null,
  lastPrivateNotice: null,
  seenPublicLogIds: null,
  pendingGameMode: null,
};

const $ = (id) => document.getElementById(id);

function activateMobileTab(target) {
  document.querySelectorAll('.mobile-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.tab === target);
  });
  document.querySelectorAll('.panel-col').forEach((panel) => {
    const isPlayersView = target === 'players' && panel.dataset.panel === 'actions';
    panel.classList.toggle('active', panel.dataset.panel === target || isPlayersView);
  });
  document.querySelector('.col-center')?.classList.toggle('players-tab-view', target === 'players');
}

function showToast(message, level = 'info') {
  if (level !== 'error') gameAudio.notify();
  const container = $('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${level}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4800);
}

function saveSession(session) {
  state.session = session;
  if (session) {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } else {
    sessionStorage.removeItem(STORAGE_KEY);
  }
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function sendWS(payload) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify(payload));
  } else {
    showToast('Koneksi terputus, mencoba menyambung ulang...', 'error');
  }
}

function connectWS() {
  if (!state.session) return;
  if (state.ws) {
    state.ws.onclose = null;
    state.ws.close();
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws`);
  state.ws = ws;

  ws.onopen = () => {
    ws.send(
      JSON.stringify({
        type: 'auth',
        roomId: state.session.roomId,
        playerId: state.session.playerId,
        token: state.session.token,
      })
    );
  };

  ws.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type === 'error') {
      if (state.pendingGameMode) {
        state.pendingGameMode = null;
        if (state.game?.phase === PHASES.LOBBY) renderLobby(state.game);
      }
      showToast(msg.message, 'error');
      if (msg.message.includes('Ruangan tidak ditemukan') || msg.message.includes('Sesi pemain tidak valid')) {
        saveSession(null);
        state.game = null;
        switchView('home');
      }
      return;
    }
    if (msg.type === 'toast') {
      showToast(msg.message, msg.level || 'info');
      return;
    }
    if (msg.type === 'state') {
      const prevPhase = state.game?.phase;
      state.game = msg.state;
      if (state.pendingGameMode && state.game.gameMode === state.pendingGameMode) {
        state.pendingGameMode = null;
      }
      const publicLogs = state.game.logs || [];
      if (state.seenPublicLogIds === null) {
        state.seenPublicLogIds = new Set(publicLogs.map((entry) => entry.id));
      } else {
        for (const entry of publicLogs) {
          if (!state.seenPublicLogIds.has(entry.id)) {
            state.seenPublicLogIds.add(entry.id);
            if (entry.publicNotice && entry.investigatorId !== state.game.me?.id && entry.targetId !== state.game.me?.id) {
              showToast(entry.message, 'info');
            }
          }
        }
        if (state.seenPublicLogIds.size > 160) {
          state.seenPublicLogIds = new Set(publicLogs.map((entry) => entry.id));
        }
      }
      const privateNotes = state.game.me?.privateNotes || [];
      const latestPrivateNote = privateNotes.length
        ? (typeof privateNotes[privateNotes.length - 1] === 'string'
          ? privateNotes[privateNotes.length - 1]
          : privateNotes[privateNotes.length - 1]?.message || '')
        : null;
      if (state.lastPrivateCount === null || privateNotes.length < state.lastPrivateCount) {
        state.lastPrivateCount = privateNotes.length;
        state.lastPrivateNotice = latestPrivateNote;
      } else {
        const hasNewNote = privateNotes.length > state.lastPrivateCount || latestPrivateNote !== state.lastPrivateNotice;
        if (hasNewNote && latestPrivateNote) showToast(latestPrivateNote, 'secret');
        state.lastPrivateCount = privateNotes.length;
        state.lastPrivateNotice = latestPrivateNote;
      }
      // Clear selection if turn changed or card gone
      if (
        state.selectedCardUid &&
        !state.game.me?.actionHand.some((c) => c.uid === state.selectedCardUid)
      ) {
        clearCardSelection();
      }
      if (state.game.phase === PHASES.PLAYING && prevPhase !== PHASES.PLAYING) {
        state.gameOverShownForTurn = null;
      }
      render();
    }
  };

  ws.onclose = () => {
    if (state.session) {
      setTimeout(connectWS, 1500);
    }
  };
}

function switchView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  $(`view-${viewName}`).classList.add('active');
}

function clearCardSelection() {
  state.selectedCardUid = null;
  state.selectedTargetId = null;
  state.selectedClueIds = [];
}

function calculateProbability(me) {
  if (!me) return { pct: '0.00%', detail: '1 ÷ (10×10×10)' };
  const counts = {};
  for (const cat of Object.values(CATEGORIES)) {
    const cards = CLUE_CARDS.filter((c) => c.category === cat);
    const hasConfirmed = cards.some((c) => me.assumptions[c.id] === ASSUMPTION_MARKS.CONFIRMED);
    if (hasConfirmed) {
      counts[cat] = 1;
    } else {
      counts[cat] = cards.filter(
        (c) =>
          !me.clueHand.includes(c.id) &&
          me.assumptions[c.id] !== ASSUMPTION_MARKS.ELIMINATED &&
          me.assumptions[c.id] !== ASSUMPTION_MARKS.SUSPECT
      ).length;
    }
  }
  const s = counts[CATEGORIES.SUSPECT];
  const l = counts[CATEGORIES.LOCATION];
  const w = counts[CATEGORIES.WEAPON];
  const denom = s * l * w;
  if (denom <= 0) {
    return { pct: '0.00%', detail: `1 ÷ (${s}×${l}×${w})` };
  }
  const pct = ((1 / denom) * 100).toFixed(2) + '%';
  return { pct, detail: `1 ÷ (${s}×${l}×${w})` };
}

function render() {
  const g = state.game;
  if (!g) {
    switchView('home');
    return;
  }

  if (g.phase === PHASES.LOBBY) {
    switchView('lobby');
    renderLobby(g);
    $('modal-gameover').classList.add('hidden');
    $('modal-investigation').classList.add('hidden');
    $('modal-search').classList.add('hidden');
    return;
  }

  switchView('game');
  renderGame(g);
}

function renderLobby(g) {
  const isHost = g.hostId === state.session.playerId;
  $('lobby-room-code').textContent = g.roomId;
  $('lobby-player-count').textContent = g.players.length;
  const gameMode = state.pendingGameMode || g.gameMode || (g.imposterMode ? GAME_MODES.SOLO_IMPOSTER : GAME_MODES.NO_IMPOSTER);
  const minPlayers = gameMode === GAME_MODES.NO_IMPOSTER
    ? GAME_CONFIG.MIN_PLAYERS_NO_IMPOSTER
    : GAME_CONFIG.MIN_PLAYERS_IMPOSTER;
  $('lobby-min-hint').textContent = `Minimal ${minPlayers} pemain`;

  const list = $('lobby-player-list');
  list.innerHTML = '';
  for (const p of g.players) {
    const li = document.createElement('li');
    li.className = 'lobby-player-item';
    const av = avatarEl(g, p, { dot: false });
    av.firstElementChild.classList.add('avatar');
    li.appendChild(av.querySelector('.avatar'));
    const left = document.createElement('div');
    left.className = 'player-name';
    left.textContent = p.name;
    const right = document.createElement('div');
    right.className = 'player-badges';
    if (p.id === g.hostId) {
      const tag = document.createElement('span');
      tag.className = 'tag tag-host';
      tag.innerHTML = `${iconSvg('i-crown')} HOST`;
      right.appendChild(tag);
    }
    if (p.isBot) {
      const tag = document.createElement('span');
      tag.className = 'tag tag-bot';
      tag.textContent = `BOT ${p.botLevel.toUpperCase()}`;
      right.appendChild(tag);
    }
    if (isHost && p.id !== g.hostId) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-dark btn-sm';
      btn.innerHTML = iconSvg('i-x');
      btn.title = 'Keluarkan';
      btn.onclick = () => sendWS({ type: 'remove_player', targetId: p.id });
      right.appendChild(btn);
    }
    li.append(left, right);
    list.appendChild(li);
  }
  for (let i = g.players.length; i < GAME_CONFIG.MAX_PLAYERS; i++) {
    const li = document.createElement('li');
    li.className = 'lobby-slot';
    li.innerHTML = `${iconSvg('i-plus')}<span>Menunggu pemain...</span>`;
    list.appendChild(li);
  }

  $('btn-mode-individual').classList.toggle('active', gameMode === GAME_MODES.SOLO_IMPOSTER);
  $('btn-mode-team').classList.toggle('active', gameMode === GAME_MODES.TEAM_IMPOSTER);
  $('btn-mode-detective').classList.toggle('active', gameMode === GAME_MODES.NO_IMPOSTER);
  $('btn-mode-individual').disabled = !isHost;
  $('btn-mode-team').disabled = !isHost;
  $('btn-mode-detective').disabled = !isHost;
  const modeStatus = $('mode-selection-status');
  if (modeStatus) {
    modeStatus.textContent = state.pendingGameMode
      ? 'Menyimpan pilihan mode…'
      : isHost ? 'Klik mode untuk memilih.' : 'Hanya host yang dapat memilih mode.';
    modeStatus.classList.toggle('pending', Boolean(state.pendingGameMode));
  }
  $('bot-controls').classList.toggle('hidden', !isHost);
  $('btn-start-game').classList.toggle('hidden', !isHost);
  $('btn-start-game').disabled = g.players.length < minPlayers;
  $('lobby-host-note').textContent = isHost
    ? g.players.length < minPlayers
      ? `Butuh minimal ${minPlayers - g.players.length} pemain lagi untuk mulai.`
      : 'Semua siap! Tekan Mulai Permainan.'
    : 'Menunggu host memulai permainan...';
}

function renderGame(g) {
  const me = g.me;
  const myId = state.session.playerId;
  const isMyTurn = g.phase === PHASES.PLAYING && g.currentTurnPlayerId === myId && !g.pendingInteraction;
  const currentPlayer = g.players.find((p) => p.id === g.currentTurnPlayerId);

  $('game-room-pill').textContent = g.roomId;

  // Role badge
  const roleBtn = $('btn-toggle-role');
  const isImposter = me?.role === ROLES.IMPOSTER;
  roleBtn.classList.toggle('imposter', isImposter && !state.hideRole);
  $('my-role-label').textContent = state.hideRole
    ? 'PERAN TERSEMBUNYI'
    : isImposter
    ? 'IMPOSTER'
    : 'DETEKTIF';

  // Turn banner
  $('turn-status-text').classList.toggle('not-mine', !isMyTurn || Boolean(g.pendingInteraction));
  if (g.phase === PHASES.ENDED) {
    $('turn-status-text').textContent = 'Permainan Selesai';
  } else if (g.pendingInteraction) {
    $('turn-status-text').textContent =
      g.pendingInteraction.type === 'investigasi'
        ? `🔍 Menunggu jawaban ${g.pendingInteraction.targetName}...`
        : `🔎 Search "${CLUE_BY_ID[g.pendingInteraction.clueId].name}" (${g.pendingInteraction.pendingCount} belum jawab)`;
  } else if (isMyTurn) {
    $('turn-status-text').textContent = 'Giliranmu!';
  } else {
    $('turn-status-text').textContent = `Giliran ${currentPlayer?.name || '-'}`;
  }

  // Probability calculator
  const prob = calculateProbability(me);
  $('prob-value').textContent = prob.pct;
  $('prob-detail').textContent = prob.detail;

  // Header Action buttons
  const canActSpecial = g.phase === PHASES.PLAYING && me && !me.eliminated;
  $('btn-guess-case').disabled = !canActSpecial;
  $('btn-accuse-imposter').classList.toggle('hidden', !g.imposterMode || isImposter);
  $('btn-accuse-imposter').disabled = !canActSpecial || !g.imposterMode || isImposter;

  // Deck stats
  $('deck-count').textContent = g.actionDeckCount;
  $('discard-count').textContent = g.actionDiscardCount;
  $('actions-left').textContent = g.actionsRemaining;

  const selectedCard = me?.actionHand.find((c) => c.uid === state.selectedCardUid) || null;
  const selectedDef = selectedCard ? ACTION_CARDS[selectedCard.type] : null;

  // Render players panel
  const playersList = $('game-players-list');
  playersList.innerHTML = '';
  const needsTarget = Boolean(isMyTurn && selectedDef?.needsTargetPlayer);
  $('target-hint-badge').classList.toggle('hidden', !needsTarget);

  for (const p of g.players) {
    const li = document.createElement('li');
    const isSelectable = needsTarget && !p.eliminated && p.id !== myId;
    li.className = 'player-row';
    if (p.id === g.currentTurnPlayerId && g.phase === PHASES.PLAYING) li.classList.add('active-turn');
    if (p.eliminated) li.classList.add('eliminated');
    if (isSelectable) li.classList.add('selectable-target');
    if (isSelectable && state.selectedTargetId === p.id) li.classList.add('selected-target');

    const info = document.createElement('div');
    info.className = 'player-info';
    const top = document.createElement('div');
    top.className = 'player-row-top';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'pname';
    nameSpan.textContent = p.name;
    top.appendChild(nameSpan);
    if (p.id === g.hostId) top.insertAdjacentHTML('beforeend', iconSvg('i-crown', 'ico-crown'));
    const spacer = document.createElement('span');
    spacer.style.flex = '1';
    top.appendChild(spacer);
    if (p.eliminated) {
      top.insertAdjacentHTML('beforeend', '<span class="status-tag out">Tersingkir</span>');
    } else if (p.id === g.currentTurnPlayerId && g.phase === PHASES.PLAYING) {
      top.insertAdjacentHTML('beforeend', '<span class="status-tag turn">Giliran</span>');
    } else if (p.skipTurns > 0) {
      top.insertAdjacentHTML('beforeend', '<span class="status-tag skip">Skip</span>');
    }
    if (p.id === myId) top.insertAdjacentHTML('beforeend', '<span class="you-tag">Kamu</span>');

    const meta = document.createElement('div');
    meta.className = 'player-row-meta';
    const cardStats = g.teamMode
      ? `Clue: ${p.clueCount}`
      : `Kartu Aksi: ${p.actionCount} | Clue: ${p.clueCount}`;
    meta.textContent = `${cardStats}${p.isBot ? ` | Bot ${p.botLevel}` : ''}${
      !p.connected && !p.isBot ? ' | Offline' : ''
    }`;
    info.append(top, meta);

    li.append(avatarEl(g, p), info);

    if (isSelectable) {
      li.onclick = () => {
        state.selectedTargetId = state.selectedTargetId === p.id ? null : p.id;
        renderGame(g);
        if (state.selectedTargetId) {
          const chosen = me?.actionHand.find((c) => c.uid === state.selectedCardUid);
          const def = chosen ? ACTION_CARDS[chosen.type] : null;
          if (def?.clueSelectCount) {
            activateMobileTab('assumptions');
            showToast(`Target dipilih. Sekarang pilih ${def.clueSelectCount} kartu clue di tab Asumsi.`, 'info');
          } else {
            activateMobileTab('actions');
            showToast(`Target ${p.name} dipilih. Kembali ke tab Aksi untuk melanjutkan.`, 'info');
          }
        }
      };
    }
    playersList.appendChild(li);
  }

  // Logs
  const publicLogEl = $('log-public-list');
  publicLogEl.innerHTML = '';
  for (const entry of [...g.logs].reverse()) {
    publicLogEl.appendChild(logEntryEl(entry.kind || 'info', entry.message, entry.timestamp));
  }

  const privateLogEl = $('log-private-list');
  privateLogEl.innerHTML = '';
  for (const note of [...(me?.privateNotes || [])].reverse()) {
    const text = typeof note === 'string' ? note : note?.message || '';
    privateLogEl.appendChild(logEntryEl('secret', text, typeof note === 'object' ? note?.timestamp : null));
  }

  // Turn Guide & Action Buttons
  const guide = $('selection-guide');
  guide.classList.remove('warn');
  const fullHand = (me?.actionHand.length || 0) >= GAME_CONFIG.MAX_ACTION_HAND;
  const allPassive =
    fullHand && me.actionHand.every((c) => ACTION_CARDS[c.type].passive);

  if (!isMyTurn) {
    guide.textContent =
      g.phase === PHASES.ENDED
        ? 'Permainan telah berakhir.'
        : me?.eliminated
        ? 'Kamu telah tersingkir. Kamu masih dapat menyaksikan jalannya kasus.'
        : `Menunggu ${currentPlayer?.name || 'pemain lain'} bertindak...`;
  } else if (allPassive) {
    guide.classList.add('warn');
    guide.textContent =
      'Tanganmu penuh (5 kartu) dan semuanya kartu Bertahan. Pilih 1 kartu lalu tekan "Buang 1 Kartu Bertahan & Lewati".';
  } else if (selectedDef) {
    const parts = [];
    if (selectedDef.needsTargetPlayer) {
      const tName = g.players.find((p) => p.id === state.selectedTargetId)?.name;
      parts.push(tName ? `Target: ${tName} ✅` : 'Pilih 1 pemain di panel Pemain');
    }
    if (selectedDef.clueSelectCount > 0) {
      parts.push(
        `Petunjuk: ${state.selectedClueIds.length}/${selectedDef.clueSelectCount} di Buku Asumsi`
      );
    }
    guide.classList.add('warn');
    guide.textContent =
      parts.length > 0
        ? `${selectedDef.name} dipilih → ${parts.join(' • ')}.`
        : `${selectedDef.name} siap dimainkan! Tekan "Mainkan Kartu Terpilih".`;
  } else if (fullHand) {
    guide.classList.add('warn');
    guide.textContent = 'Tanganmu sudah 5 kartu! Kamu wajib memainkan 1 kartu Aksi.';
  } else {
    guide.textContent =
      'Giliranmu! Ambil 1 kartu Aksi dari tumpukan atau klik kartu di tangan untuk dimainkan.';
  }

  $('btn-draw-action').disabled = !isMyTurn || fullHand;
  $('btn-cancel-select').classList.toggle('hidden', !selectedCard);
  $('btn-pass-passive').classList.toggle('hidden', !(isMyTurn && allPassive && selectedCard));

  const targetReady = !selectedDef?.needsTargetPlayer || Boolean(state.selectedTargetId);
  const cluesReady =
    !selectedDef?.clueSelectCount || state.selectedClueIds.length === selectedDef.clueSelectCount;
  $('btn-play-action').disabled = !(
    isMyTurn &&
    selectedCard &&
    selectedDef &&
    !selectedDef.passive &&
    targetReady &&
    cluesReady
  );

  // Action Hand
  $('action-hand-count').textContent = me?.actionHand.length || 0;
  const handGrid = $('action-hand-grid');
  handGrid.classList.add('pc-row');
  handGrid.innerHTML = '';
  for (const card of me?.actionHand || []) {
    const def = ACTION_CARDS[card.type];
    const cardEl = actionCardEl(def, { size: 'lg' });
    cardEl.classList.add('is-clickable');
    if (state.selectedCardUid === card.uid) cardEl.classList.add('selected');

    cardEl.onclick = () => {
      if (!isMyTurn) return;
      if (def.passive && !allPassive) {
        showToast(`${def.name} adalah kartu bertahan pasif — simpan untuk saat di-Investigasi.`, 'info');
        return;
      }
      if (state.selectedCardUid === card.uid) {
        clearCardSelection();
      } else {
        state.selectedCardUid = card.uid;
        state.selectedTargetId = null;
        state.selectedClueIds = [];
      }
      renderGame(g);
      if (state.selectedCardUid === card.uid) {
        if (def.needsTargetPlayer) {
          activateMobileTab('players');
          showToast('Pilih pemain target di tab Pemain.', 'info');
        } else if (def.clueSelectCount > 0) {
          activateMobileTab('assumptions');
          showToast(`Pilih ${def.clueSelectCount} kartu clue di tab Asumsi.`, 'info');
        }
      }
    };
    handGrid.appendChild(cardEl);
  }
  // Susun seperti kipas: kartu tengah tegak, kartu pinggir miring
  const handCards = [...handGrid.children];
  const mid = (handCards.length - 1) / 2;
  handCards.forEach((el, i) => {
    const off = i - mid;
    el.style.setProperty('--rot', `${off * 5}deg`);
    el.style.setProperty('--lift', `${Math.abs(off) * Math.abs(off) * 4}px`);
    el.style.zIndex = String(10 - Math.round(Math.abs(off)));
  });
  if (!handCards.length) handGrid.innerHTML = '<div class="hand-empty">Belum ada kartu Aksi. Ambil 1 dari tumpukan.</div>';

  // Clue Hand
  $('clue-hand-count').textContent = me?.clueHand.length || 0;
  const clueChips = $('clue-hand-chips');
  clueChips.classList.add('pc-row');
  clueChips.innerHTML = '';
  for (const cid of me?.clueHand || []) {
    const c = CLUE_BY_ID[cid];
    clueChips.appendChild(clueCardEl(c, { size: 'sm' }));
  }

  // Buku Asumsi
  renderAssumptionBook(g, isMyTurn && selectedDef?.clueSelectCount > 0 ? selectedDef.clueSelectCount : 0);

  // Pending Modals
  renderPendingModals(g);

  // Game Over Modal
  if (g.phase === PHASES.ENDED && state.gameOverShownForTurn !== g.turnNumber) {
    state.gameOverShownForTurn = g.turnNumber;
    renderGameOverModal(g);
  }
}

function renderAssumptionBook(g, cluePickLimit) {
  const me = g.me;
  const container = $('assumption-categories');
  container.innerHTML = '';

  const subhint = $('assumption-subhint');
  if (cluePickLimit > 0) {
    subhint.textContent = `MODE PILIH PETUNJUK: Klik ${cluePickLimit} nama (${state.selectedClueIds.length}/${cluePickLimit} dipilih)`;
    subhint.style.color = '#d4a64a';
  } else {
    subhint.textContent = 'Klik: 💀 Coret → ❓ Curiga → ✅ Yakin → Kosong';
    subhint.style.color = '';
  }

  for (const cat of Object.values(CATEGORIES)) {
    const wrap = document.createElement('div');
    wrap.className = 'assumption-cat';
    const h4 = document.createElement('h4');
    h4.textContent = CATEGORY_LABELS[cat];
    wrap.appendChild(h4);

    const list = document.createElement('div');
    list.className = 'assumption-list';

    for (const card of CLUE_CARDS.filter((c) => c.category === cat)) {
      const mark = me?.assumptions[card.id] || ASSUMPTION_MARKS.NONE;
      const inHand = me?.clueHand.includes(card.id);
      const isPicked = state.selectedClueIds.includes(card.id);

      const row = document.createElement('div');
      row.className = `assumption-row mark-${mark}`;
      if (cluePickLimit > 0) row.classList.add('clue-pick-mode');
      if (isPicked) row.classList.add('clue-picked');

      const left = document.createElement('div');
      left.innerHTML = `<span class="clue-label">${card.name}</span>${
        card.subtitle ? `<span class="clue-sub">(${card.subtitle})</span>` : ''
      }${inHand ? '<span class="own-tag">Kartuku</span>' : ''}`;

      const right = document.createElement('span');
      if (isPicked) {
        right.textContent = '📌 DIPILIH';
        right.style.color = '#d4a64a';
        right.style.fontWeight = '700';
        right.style.fontSize = '0.75rem';
      } else if (mark === ASSUMPTION_MARKS.ELIMINATED) {
        right.textContent = '💀';
      } else if (mark === ASSUMPTION_MARKS.CONFIRMED) {
        right.textContent = '✅';
      } else if (mark === ASSUMPTION_MARKS.SUSPECT) {
        right.textContent = '❓';
      } else {
        right.textContent = '○';
        right.style.color = '#655f73';
      }

      row.append(left, right);
      row.onclick = () => {
        if (cluePickLimit > 0) {
          const idx = state.selectedClueIds.indexOf(card.id);
          if (idx !== -1) {
            state.selectedClueIds.splice(idx, 1);
          } else {
            if (state.selectedClueIds.length >= cluePickLimit) {
              state.selectedClueIds.shift();
            }
            state.selectedClueIds.push(card.id);
          }
          renderGame(g);
          if (state.selectedClueIds.length === cluePickLimit) {
            activateMobileTab('actions');
            showToast('Pilihan clue lengkap. Kembali ke tab Aksi untuk memainkan kartu.', 'success');
          }
        } else {
          const order = [
            ASSUMPTION_MARKS.NONE,
            ASSUMPTION_MARKS.ELIMINATED,
            ASSUMPTION_MARKS.SUSPECT,
            ASSUMPTION_MARKS.CONFIRMED,
          ];
          const next = order[(order.indexOf(mark) + 1) % order.length];
          me.assumptions[card.id] = next;
          sendWS({ type: 'update_assumption', clueId: card.id, mark: next });
          renderGame(g);
        }
      };
      list.appendChild(row);
    }

    wrap.appendChild(list);
    container.appendChild(wrap);
  }
}

function renderPendingModals(g) {
  const pi = g.pendingInteraction;
  const me = g.me;

  // Investigation Modal
  if (pi && pi.type === 'investigasi' && pi.isTarget) {
    $('modal-investigation').classList.remove('hidden');
    $('inv-prompt-text').textContent = `${pi.attackerName} menginvestigasi kamu dengan 3 petunjuk berikut:`;
    const askedEl = $('inv-asked-clues');
    askedEl.classList.add('pc-row');
    askedEl.innerHTML = '';
    for (const cid of pi.clueIds) {
      const c = CLUE_BY_ID[cid];
      const held = me.clueHand.includes(cid);
      const wrap = document.createElement('div');
      wrap.className = `pc-labeled${held ? ' held' : ''}`;
      const cardEl = clueCardEl(c, { size: 'sm' });
      if (!held) cardEl.classList.add('is-muted');
      wrap.appendChild(cardEl);
      wrap.appendChild(document.createTextNode(held ? '✅ Kamu Pegang' : 'Tidak Pegang'));
      askedEl.appendChild(wrap);
    }

    const opts = $('inv-response-options');
    opts.innerHTML = '';

    const heldMatches = pi.clueIds.filter((id) => me.clueHand.includes(id));
    const hasAlibi = me.actionHand.some((c) => c.type === 'alibi');
    const isImposter = me.role === ROLES.IMPOSTER;

    for (const cid of heldMatches) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-emerald';
      btn.textContent = `Tunjukkan "${CLUE_BY_ID[cid].name}"`;
      btn.onclick = () => sendWS({ type: 'respond_investigation', choice: 'show', clueId: cid });
      opts.appendChild(btn);
    }

    if (hasAlibi) {
      const btn = document.createElement('button');
      btn.className = 'btn btn-gold';
      btn.textContent = '🛡️ Gunakan Alibi (Tolak Menunjukkan)';
      btn.onclick = () => sendWS({ type: 'respond_investigation', choice: 'alibi' });
      opts.appendChild(btn);
    }

    if (heldMatches.length === 0 || isImposter) {
      const btn = document.createElement('button');
      btn.className = isImposter && heldMatches.length > 0 ? 'btn btn-crimson' : 'btn btn-ghost';
      btn.textContent =
        isImposter && heldMatches.length > 0
          ? '😈 Berbohong: Nyatakan Tidak Punya (Khusus Imposter)'
          : 'Nyatakan Tidak Punya';
      btn.onclick = () => sendWS({ type: 'respond_investigation', choice: 'none' });
      opts.appendChild(btn);
    }
  } else {
    $('modal-investigation').classList.add('hidden');
  }

  // Search Modal
  if (pi && pi.type === 'search' && pi.needsMyResponse) {
    $('modal-search').classList.remove('hidden');
    const c = CLUE_BY_ID[pi.clueId];
    $('search-prompt-text').textContent = `${pi.attackerName} memainkan kartu Search dan menanyakan kepada semua pemain apakah ada yang memegang:`;
    const searchBox = $('search-clue-box');
    if (searchBox.dataset.cardId !== c.id) {
      searchBox.dataset.cardId = c.id;
      searchBox.classList.add('pc-row');
      searchBox.innerHTML = '';
      searchBox.appendChild(clueCardEl(c, { size: 'md' }));
    }

    const opts = $('search-response-options');
    opts.innerHTML = '';
    const btn = document.createElement('button');
    btn.className = pi.hasCard ? 'btn btn-emerald' : 'btn btn-ghost';
    btn.textContent = pi.hasCard
      ? `✅ Saya Memegang "${c.name}" — Tunjukkan ke Semua`
      : '❌ Tidak Punya — Kirim Jawaban';
    btn.onclick = () => sendWS({ type: 'respond_search' });
    opts.appendChild(btn);
  } else {
    $('modal-search').classList.add('hidden');
  }
}

function renderGameOverModal(g) {
  $('modal-gameover').classList.remove('hidden');
  $('gameover-title').textContent =
    g.winner === 'individual'
      ? `🏆 ${g.players.find((p) => p.id === g.winningPlayerId)?.name || 'Pemain'} Menang!`
      : g.winner === 'detective'
      ? '🏆 Tim Detektif Menang!'
      : g.winner === 'imposter'
      ? '🗡️ Imposter Menang!'
      : '💀 Tidak Ada Pemenang';
  $('gameover-reason').textContent = g.winReason || '';

  const caseGrid = $('gameover-case-cards');
  caseGrid.classList.add('pc-row');
  caseGrid.innerHTML = '';
  for (const cat of [CATEGORIES.SUSPECT, CATEGORIES.LOCATION, CATEGORIES.WEAPON]) {
    const cid = g.caseCards?.[cat];
    const card = cid ? CLUE_BY_ID[cid] : null;
    if (!card) continue;
    const el = clueCardEl(card, { size: 'lg' });
    el.classList.add('pc-flip');
    caseGrid.appendChild(el);
  }

  const rolesList = $('gameover-roles-list');
  rolesList.innerHTML = '';
  for (const p of g.players) {
    const li = document.createElement('li');
    const roleLabel = p.role === ROLES.IMPOSTER ? '🗡️ IMPOSTER' : '🔍 DETEKTIF';
    li.innerHTML = `<span>${p.name}${p.eliminated ? ' (Tersingkir)' : ''}</span><strong>${roleLabel}</strong>`;
    rolesList.appendChild(li);
  }

  const isHost = g.hostId === state.session.playerId;
  $('btn-play-again').classList.toggle('hidden', !isHost);
}

function openGuessModal() {
  const me = state.game?.me;
  if (!me) return;
  const picks = {};
  const errors = [];
  for (const cat of [CATEGORIES.SUSPECT, CATEGORIES.LOCATION, CATEGORIES.WEAPON]) {
    const confirmed = CLUE_CARDS.filter(
      (c) => c.category === cat && me.assumptions[c.id] === ASSUMPTION_MARKS.CONFIRMED
    );
    if (confirmed.length !== 1) {
      errors.push(`${CATEGORY_LABELS[cat]}: harus ada tepat 1 tanda ✅ (V), saat ini ada ${confirmed.length}.`);
    } else {
      picks[cat] = confirmed[0];
    }
  }

  const summary = $('guess-summary');
  summary.innerHTML = '';
  for (const cat of [CATEGORIES.SUSPECT, CATEGORIES.LOCATION, CATEGORIES.WEAPON]) {
    const row = document.createElement('div');
    row.className = 'guess-row';
    row.innerHTML = `<span>${CATEGORY_LABELS[cat]}</span><strong>${picks[cat]?.name || 'Belum dipilih'}</strong>`;
    summary.appendChild(row);
  }

  const errEl = $('guess-error');
  if (errors.length > 0) {
    errEl.textContent = errors.join(' ');
    errEl.classList.remove('hidden');
    $('btn-confirm-guess').disabled = true;
  } else {
    errEl.classList.add('hidden');
    $('btn-confirm-guess').disabled = false;
    $('btn-confirm-guess').onclick = () => {
      sendWS({
        type: 'guess_case',
        suspectId: picks[CATEGORIES.SUSPECT].id,
        locationId: picks[CATEGORIES.LOCATION].id,
        weaponId: picks[CATEGORIES.WEAPON].id,
      });
      $('modal-guess').classList.add('hidden');
    };
  }
  $('modal-guess').classList.remove('hidden');
}

function openAccuseModal() {
  const g = state.game;
  if (!g) return;
  const myId = state.session.playerId;
  state.accuseTargetId = null;
  $('btn-confirm-accuse').disabled = true;

  const list = $('accuse-targets');
  list.innerHTML = '';
  for (const p of g.players) {
    if (p.eliminated || p.id === myId) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'accuse-btn';
    btn.textContent = p.name;
    btn.onclick = () => {
      state.accuseTargetId = p.id;
      list.querySelectorAll('.accuse-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      $('btn-confirm-accuse').disabled = false;
    };
    list.appendChild(btn);
  }
  $('modal-accuse').classList.remove('hidden');
}

function updateTimers() {
  const g = state.game;
  if (!g || g.phase !== PHASES.PLAYING) return;
  const now = Date.now();

  if (g.turnDeadline) {
    const remSec = Math.max(0, Math.ceil((g.turnDeadline - now) / 1000));
    const pct = Math.min(100, (remSec / GAME_CONFIG.TURN_DURATION_SEC) * 100);
    $('timer-bar-fill').style.width = `${pct}%`;
    $('timer-bar-fill').classList.toggle('low', remSec <= 15);
    $('timer-bar-fill').closest('.timer-card')?.classList.toggle('low', remSec <= 15);
    $('timer-seconds').textContent = `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`;
  } else if (g.pendingInteraction) {
    $('timer-seconds').textContent = 'Dijeda';
  }

  if (g.pendingInteraction?.deadline) {
    const rem = Math.max(0, Math.ceil((g.pendingInteraction.deadline - now) / 1000));
    $('inv-timer').textContent = `${rem}s`;
    $('search-timer').textContent = `${rem}s`;
  }
}

function initRulesList() {
  const ul = $('rules-action-list');
  ul.innerHTML = '';
  for (const def of Object.values(ACTION_CARDS)) {
    const li = document.createElement('li');
    li.innerHTML = `<strong>${def.name} (${def.count}×, ${def.visibility}):</strong> ${def.description}`;
    ul.appendChild(li);
  }
}

function bindEvents() {
  gameAudio.startDefault();
  $('btn-audio-toggle').onclick = async () => {
    const active = await gameAudio.toggle();
    const button = $('btn-audio-toggle');
    button.setAttribute('aria-pressed', String(active));
    button.title = active ? 'Matikan musik dan efek suara' : 'Nyalakan musik dan efek suara';
    button.setAttribute('aria-label', button.title);
  };

  $('form-create').onsubmit = async (e) => {
    e.preventDefault();
    const name = $('create-name').value.trim();
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Gagal membuat ruangan.', 'error');
      return;
    }
    saveSession(data);
    history.replaceState(null, '', `/?room=${data.roomId}`);
    connectWS();
  };

  $('form-join').onsubmit = async (e) => {
    e.preventDefault();
    const roomId = $('join-code').value.trim().toUpperCase();
    const name = $('join-name').value.trim();
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/join`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || 'Gagal bergabung.', 'error');
      return;
    }
    saveSession(data);
    history.replaceState(null, '', `/?room=${data.roomId}`);
    connectWS();
  };

  $('btn-copy-code').onclick = async () => {
    const code = state.game?.roomId;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`Kode ruangan ${code} disalin.`, 'info');
    } catch {
      showToast(`Kode ruangan: ${code}`, 'info');
    }
  };

  $('btn-copy-link').onclick = async () => {
    // "localhost" hanya berlaku di komputer host. Kalau host membuka lewat
    // localhost, ganti dengan alamat Wi-Fi/LAN agar teman bisa membukanya.
    let origin = location.origin;
    if (['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)) {
      try {
        const info = await (await fetch('/api/info')).json();
        if (info.lanUrls && info.lanUrls.length) origin = info.lanUrls[0];
      } catch {
        // tetap pakai origin saat ini
      }
    }
    const url = `${origin}/?room=${state.game.roomId}`;
    if (origin === location.origin && ['localhost', '127.0.0.1'].includes(location.hostname)) {
      showToast(
        'Link ini hanya berlaku di perangkat host. Untuk teman, buka game lewat alamat IP Wi-Fi (contoh http://192.168.1.5:3000) lalu salin link lagi.',
        'info'
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link undangan disalin ke clipboard!', 'info');
    } catch {
      showToast(`Bagikan link: ${url}`, 'info');
    }
  };

  const chooseGameMode = (gameMode) => {
    if (!state.game || state.game.phase !== PHASES.LOBBY) return;
    if (state.game.hostId !== state.session?.playerId) {
      showToast('Hanya host yang dapat memilih mode permainan.', 'error');
      return;
    }
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      showToast('Koneksi ke ruangan belum siap. Coba pilih lagi sebentar.', 'error');
      return;
    }
    if (state.pendingGameMode) return;
    state.pendingGameMode = gameMode;
    renderLobby(state.game);
    sendWS({ type: 'set_game_mode', gameMode });
  };
  $('btn-mode-individual').onclick = () => chooseGameMode(GAME_MODES.SOLO_IMPOSTER);
  $('btn-mode-team').onclick = () => chooseGameMode(GAME_MODES.TEAM_IMPOSTER);
  $('btn-mode-detective').onclick = () => chooseGameMode(GAME_MODES.NO_IMPOSTER);

  document.querySelectorAll('[data-bot-level]').forEach((btn) => {
    btn.onclick = () => sendWS({ type: 'add_bot', level: btn.dataset.botLevel });
  });

  $('btn-start-game').onclick = () => sendWS({ type: 'start_game' });
  $('btn-leave-lobby').onclick = () => {
    sendWS({ type: 'leave_game' });
    saveSession(null);
    state.game = null;
    history.replaceState(null, '', '/');
    switchView('home');
  };

  $('btn-toggle-role').onclick = () => {
    state.hideRole = !state.hideRole;
    render();
  };

  $('btn-draw-action').onclick = () => {
    clearCardSelection();
    sendWS({ type: 'draw_action' });
  };

  $('btn-play-action').onclick = () => {
    if (!state.selectedCardUid) return;
    sendWS({
      type: 'play_action',
      cardUid: state.selectedCardUid,
      targetPlayerId: state.selectedTargetId,
      clueIds: state.selectedClueIds,
    });
    clearCardSelection();
  };

  $('btn-cancel-select').onclick = () => {
    clearCardSelection();
    render();
  };

  $('btn-pass-passive').onclick = () => {
    if (!state.selectedCardUid) return;
    sendWS({ type: 'pass_passive_full', cardUid: state.selectedCardUid });
    clearCardSelection();
  };

  $('btn-reset-assumptions').onclick = () => sendWS({ type: 'reset_assumptions' });
  $('btn-guess-case').onclick = openGuessModal;
  $('btn-close-guess').onclick = () => $('modal-guess').classList.add('hidden');

  $('btn-accuse-imposter').onclick = openAccuseModal;
  $('btn-close-accuse').onclick = () => $('modal-accuse').classList.add('hidden');
  $('btn-confirm-accuse').onclick = () => {
    if (!state.accuseTargetId) return;
    sendWS({ type: 'accuse_imposter', targetId: state.accuseTargetId });
    $('modal-accuse').classList.add('hidden');
  };

  $('btn-play-again').onclick = () => sendWS({ type: 'reset_to_lobby' });
  $('btn-close-gameover').onclick = () => $('modal-gameover').classList.add('hidden');

  $('btn-leave-game').onclick = () => {
    $('modal-leave-game').classList.remove('hidden');
  };
  $('btn-cancel-leave').onclick = () => $('modal-leave-game').classList.add('hidden');
  $('btn-confirm-leave').onclick = () => {
    $('modal-leave-game').classList.add('hidden');
    sendWS({ type: 'leave_game' });
    saveSession(null);
    state.game = null;
    state.ws?.close();
    state.ws = null;
    history.replaceState(null, '', '/');
    switchView('home');
  };

  $('btn-rules-home').onclick = () => $('modal-rules').classList.remove('hidden');
  $('btn-rules-game').onclick = () => $('modal-rules').classList.remove('hidden');
  $('btn-close-rules').onclick = () => $('modal-rules').classList.add('hidden');

  // Mobile tabs
  document.querySelectorAll('.mobile-tab').forEach((tab) => {
    tab.onclick = () => activateMobileTab(tab.dataset.tab);
  });

  $('btn-toggle-logs').onclick = () => {
    const box = $('mobile-log-box');
    const expanded = box.classList.toggle('expanded');
    $('btn-toggle-logs').setAttribute('aria-expanded', String(expanded));
  };

  $('btn-toggle-clue-hand').onclick = () => {
    const panel = document.querySelector('.clue-hand-box');
    const collapsed = panel.classList.toggle('collapsed');
    $('btn-toggle-clue-hand').setAttribute('aria-expanded', String(!collapsed));
    $('btn-toggle-clue-hand').setAttribute('aria-label', collapsed ? 'Buka kartu petunjuk' : 'Tutup kartu petunjuk');
    $('btn-toggle-clue-hand').textContent = collapsed ? '›' : '⌄';
  };

  // Log tabs
  document.querySelectorAll('.log-tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.log-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const which = tab.dataset.logTab;
      $('log-public-list').classList.toggle('active', which === 'public');
      $('log-private-list').classList.toggle('active', which === 'private');
    };
  });
}

function initCards() {
  const gallery = $('rules-card-gallery');
  if (gallery) renderCardGallery(gallery);
  const deckPill = $('deck-count')?.closest('.deck-pill');
  if (deckPill) {
    deckPill.querySelector('.pc')?.remove();
    deckPill.classList.add('with-card');
    deckPill.firstChild.textContent = deckPill.firstChild.textContent.replace('🃏', '');
    deckPill.prepend(cardBackEl({ size: 'xs' }));
  }
}

function init() {
  initRulesList();
  bindEvents();
  initCards();
  loadCardImages().then(() => {
    initCards();
    if (state.game) renderGame(state.game);
  });

  const params = new URLSearchParams(location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    $('join-code').value = urlRoom.toUpperCase();
  }

  const saved = loadSession();
  if (saved && (!urlRoom || saved.roomId === urlRoom.toUpperCase())) {
    state.session = saved;
    connectWS();
  }

  setInterval(updateTimers, 250);
}

init();
