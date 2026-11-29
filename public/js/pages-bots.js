import { RoomManager } from '../src/server/roomManager.js';

// GitHub Pages has no game server. Run the existing room engine and bot AI in
// this browser so a player can create a local room and play against bots.
const manager = new RoomManager();
const nativeFetch = window.fetch.bind(window);
const reply = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (!url.pathname.startsWith('/api/')) return nativeFetch(input, init);
  if (url.pathname === '/api/card-assets') return reply({ assets: {} });
  if (url.pathname === '/api/info') return reply({ lanUrls: [] });

  let body = {};
  try { body = JSON.parse(init.body || '{}'); } catch { /* normal validation handles empty input */ }
  if (url.pathname === '/api/rooms' && init.method === 'POST') {
    const result = manager.createNewRoom(body.name);
    if (result.error) return reply({ error: result.error }, 400);
    return reply({ roomId: result.room.id, playerId: result.player.id, token: result.player.token });
  }

  const join = url.pathname.match(/^\/api\/rooms\/([^/]+)\/join$/);
  if (join && init.method === 'POST') {
    const result = manager.joinRoom(decodeURIComponent(join[1]), body.name);
    if (result.error) return reply({ error: result.error }, 400);
    return reply({ roomId: result.room.id, playerId: result.player.id, token: result.player.token });
  }

  const roomMatch = url.pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomMatch) {
    const room = manager.rooms.get(decodeURIComponent(roomMatch[1]).toUpperCase());
    if (!room) return reply({ error: 'Ruangan tidak ditemukan.' }, 404);
    return reply({ roomId: room.id, phase: room.phase, playerCount: room.players.length });
  }
  return reply({ error: 'Fitur ini tidak tersedia pada mode bot di GitHub Pages.' }, 404);
};

class LocalGameSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  constructor(url) {
    this.url = url;
    this.readyState = LocalGameSocket.CONNECTING;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    setTimeout(() => {
      if (this.readyState !== LocalGameSocket.CONNECTING) return;
      this.readyState = LocalGameSocket.OPEN;
      this.onopen?.({ target: this });
    }, 0);
  }

  send(raw) {
    if (this.readyState !== LocalGameSocket.OPEN) return;
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    // RoomManager also uses send() for its messages back to the game UI.
    if (['state', 'error', 'toast'].includes(message.type)) {
      setTimeout(() => this.onmessage?.({ data: JSON.stringify(message), target: this }), 0);
    } else {
      manager.handleMessage(this, raw);
    }
  }

  close() {
    if (this.readyState === LocalGameSocket.CLOSED) return;
    this.readyState = LocalGameSocket.CLOSED;
    manager.handleDisconnect(this);
    this.onclose?.({ target: this });
  }
}

window.WebSocket = LocalGameSocket;

if (location.hostname.endsWith('github.io')) {
  const info = document.createElement('p');
  info.className = 'muted';
  info.textContent = 'Mode GitHub Pages: main di perangkat ini bersama bot. Multiplayer teman memerlukan server online.';
  document.querySelector('#card-create .muted')?.replaceWith(info);
}
