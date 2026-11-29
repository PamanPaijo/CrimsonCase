import { PHASES } from '../shared/constants.js';
import { runBotPendingResponse, runBotTurn } from './botAI.js';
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
  passPassiveFullHand,
  playAction,
  removePlayerFromLobby,
  resetAssumptions,
  resetToLobby,
  respondInvestigation,
  respondSearch,
  setGameMode,
  setImposterMode,
  startGame,
  updateAssumption,
} from './gameEngine.js';

const DISCONNECT_GRACE_MS = 15000;

export class RoomManager {
  constructor() {
    this.rooms = new Map();
    this.socketsByPlayer = new Map(); // playerId -> Set<ws>
    this.disconnectTimers = new Map(); // `${roomId}:${playerId}` -> timeoutId
    this.botTimers = new Map(); // roomId -> timeoutId

    this.tickInterval = setInterval(() => this.onTick(), 1000);
  }

  generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return this.rooms.has(code) ? this.generateRoomCode() : code;
  }

  createNewRoom(hostName) {
    const trimmed = (hostName || '').trim().slice(0, 24);
    if (!trimmed) return { error: 'Nama host tidak boleh kosong.' };

    const roomId = this.generateRoomCode();
    const hostId = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const hostToken = `tok_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    const hostPlayer = createPlayer({ id: hostId, name: trimmed, token: hostToken, isBot: false });
    const room = createRoom({ roomId, hostPlayer });
    this.rooms.set(roomId, room);
    return { room, player: hostPlayer };
  }

  joinRoom(roomId, playerName) {
    const room = this.rooms.get((roomId || '').toUpperCase());
    if (!room) return { error: 'Ruangan tidak ditemukan.' };
    const id = `p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const token = `tok_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
    const res = addHumanPlayer(room, { id, name: playerName, token });
    if (res.error) return res;
    this.broadcastRoom(room);
    return { room, player: res.player };
  }

  authenticateSocket(ws, { roomId, playerId, token }) {
    const room = this.rooms.get((roomId || '').toUpperCase());
    if (!room) return { error: 'Ruangan tidak ditemukan.' };
    const player = room.players.find((p) => p.id === playerId && p.token === token);
    if (!player) return { error: 'Sesi pemain tidak valid atau sudah kedaluwarsa.' };

    const key = `${room.id}:${player.id}`;
    if (this.disconnectTimers.has(key)) {
      clearTimeout(this.disconnectTimers.get(key));
      this.disconnectTimers.delete(key);
    }

    player.connected = true;
    ws.roomId = room.id;
    ws.playerId = player.id;

    if (!this.socketsByPlayer.has(player.id)) {
      this.socketsByPlayer.set(player.id, new Set());
    }
    this.socketsByPlayer.get(player.id).add(ws);

    this.broadcastRoom(room);
    this.scheduleBotIfNeeded(room);
    return { room, player };
  }

  handleDisconnect(ws) {
    const { roomId, playerId } = ws;
    if (!roomId || !playerId) return;
    const set = this.socketsByPlayer.get(playerId);
    if (set) {
      set.delete(ws);
      if (set.size > 0) return;
      this.socketsByPlayer.delete(playerId);
    }

    const room = this.rooms.get(roomId);
    if (!room) return;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return;

    player.connected = false;
    this.broadcastRoom(room);

    if (room.phase === PHASES.PLAYING && !player.eliminated) {
      const key = `${room.id}:${player.id}`;
      const timer = setTimeout(() => {
        this.disconnectTimers.delete(key);
        const currentRoom = this.rooms.get(roomId);
        if (!currentRoom) return;
        const p = currentRoom.players.find((x) => x.id === playerId);
        if (p && !p.connected && !p.eliminated && currentRoom.phase === PHASES.PLAYING) {
          eliminatePlayer(currentRoom, p.id, 'Putus koneksi');
          this.broadcastRoom(currentRoom);
          this.scheduleBotIfNeeded(currentRoom);
        }
      }, DISCONNECT_GRACE_MS);
      this.disconnectTimers.set(key, timer);
    }
  }

  handleMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'auth') {
      const res = this.authenticateSocket(ws, msg);
      if (res.error) {
        this.send(ws, { type: 'error', message: res.error });
      }
      return;
    }

    const room = this.rooms.get(ws.roomId);
    const playerId = ws.playerId;
    if (!room || !playerId) {
      this.send(ws, { type: 'error', message: 'Belum terhubung ke ruangan.' });
      return;
    }

    let result = { ok: true };

    switch (msg.type) {
      case 'add_bot':
        result = addBotPlayer(room, playerId, msg.level);
        break;
      case 'remove_player':
        result = removePlayerFromLobby(room, playerId, msg.targetId);
        break;
      case 'set_imposter_mode':
        result = setImposterMode(room, playerId, msg.enabled);
        break;
      case 'set_game_mode':
        result = setGameMode(room, playerId, msg.gameMode);
        break;
      case 'start_game':
        result = startGame(room, playerId);
        break;
      case 'reset_to_lobby':
        result = resetToLobby(room, playerId);
        break;
      case 'draw_action':
        result = drawAction(room, playerId);
        break;
      case 'pass_passive_full':
        result = passPassiveFullHand(room, playerId, msg.cardUid);
        break;
      case 'play_action':
        result = playAction(room, playerId, {
          cardUid: msg.cardUid,
          targetPlayerId: msg.targetPlayerId,
          clueIds: msg.clueIds,
        });
        break;
      case 'respond_investigation':
        result = respondInvestigation(room, playerId, {
          choice: msg.choice,
          clueId: msg.clueId,
        });
        break;
      case 'respond_search':
        result = respondSearch(room, playerId);
        break;
      case 'update_assumption':
        result = updateAssumption(room, playerId, msg.clueId, msg.mark);
        break;
      case 'reset_assumptions':
        result = resetAssumptions(room, playerId);
        break;
      case 'guess_case':
        result = guessCase(room, playerId, {
          suspectId: msg.suspectId,
          locationId: msg.locationId,
          weaponId: msg.weaponId,
        });
        break;
      case 'accuse_imposter':
        result = accuseImposter(room, playerId, msg.targetId);
        break;
      case 'leave_game':
        if (room.phase === PHASES.PLAYING) {
          eliminatePlayer(room, playerId, 'Keluar dari permainan');
        } else if (room.phase === PHASES.LOBBY) {
          removePlayerFromLobby(room, playerId, playerId);
        }
        break;
      default:
        result = { error: 'Perintah tidak dikenali.' };
    }

    if (result?.error) {
      this.send(ws, { type: 'error', message: result.error });
      return;
    }

    this.broadcastRoom(room);
    this.scheduleBotIfNeeded(room);
  }

  scheduleBotIfNeeded(room) {
    if (room.phase !== PHASES.PLAYING) return;
    if (this.botTimers.has(room.id)) return;

    let pendingBot = null;
    if (room.pendingInteraction) {
      const pi = room.pendingInteraction;
      if (pi.type === 'investigasi') {
        const t = room.players.find((p) => p.id === pi.targetId);
        if (t?.isBot) pendingBot = t;
      } else if (pi.type === 'search') {
        const b = room.players.find(
          (p) => p.isBot && pi.pendingResponderIds.includes(p.id)
        );
        if (b) pendingBot = b;
      }
    } else {
      const cur = getCurrentPlayer(room);
      if (cur?.isBot && !cur.eliminated) {
        pendingBot = cur;
      }
    }

    if (!pendingBot) return;

    const timer = setTimeout(() => {
      this.botTimers.delete(room.id);
      if (room.phase !== PHASES.PLAYING) return;
      let acted = false;
      if (room.pendingInteraction) {
        acted = runBotPendingResponse(room, pendingBot);
        if (acted && room.pendingInteraction === null) {
          // If investigasi finished and attacker got secret toast, let human see it in privateNotes
          const piPrev = room.logs[room.logs.length - 1];
          void piPrev;
        }
      } else {
        acted = runBotTurn(room, pendingBot);
      }
      if (acted) {
        this.broadcastRoom(room);
        this.scheduleBotIfNeeded(room);
      }
    }, 950);
    this.botTimers.set(room.id, timer);
  }

  onTick() {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.phase === PHASES.PLAYING && handleTimeout(room, now)) {
        this.broadcastRoom(room);
        this.scheduleBotIfNeeded(room);
      }
    }
  }

  send(ws, payload) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  sendToPlayer(playerId, payload) {
    const set = this.socketsByPlayer.get(playerId);
    if (!set) return;
    for (const ws of set) {
      this.send(ws, payload);
    }
  }

  broadcastRoom(room) {
    for (const p of room.players) {
      if (p.isBot) continue;
      const view = getClientView(room, p.id);
      this.sendToPlayer(p.id, { type: 'state', state: view });
    }
  }
}
