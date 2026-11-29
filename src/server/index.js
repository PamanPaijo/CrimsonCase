import fs from 'fs';
import { exec } from 'node:child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = process.pkg
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../..');
const KARTU_DIR = process.pkg
  ? path.join(path.dirname(process.execPath), 'kartu')
  : path.join(ROOT_DIR, 'dist', 'kartu');
const SUPPORTED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);

function scanCardAssets() {
  const assets = {};
  if (!fs.existsSync(KARTU_DIR)) return assets;
  for (const file of fs.readdirSync(KARTU_DIR)) {
    const ext = path.extname(file).toLowerCase();
    if (!SUPPORTED_IMAGE_EXTS.has(ext)) continue;
    const base = path.basename(file, ext);
    assets[base] = `/kartu/${encodeURIComponent(file)}`;
  }
  return assets;
}

const app = express();
app.use(express.json());

const roomManager = new RoomManager();

app.use('/shared', express.static(path.join(ROOT_DIR, 'src', 'shared')));
app.use('/kartu', express.static(KARTU_DIR));
app.use(express.static(path.join(ROOT_DIR, 'public')));

app.get('/api/card-assets', (_req, res) => {
  res.json({ assets: scanCardAssets() });
});

app.post('/api/rooms', (req, res) => {
  const { name } = req.body || {};
  const result = roomManager.createNewRoom(name);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({
    roomId: result.room.id,
    playerId: result.player.id,
    token: result.player.token,
  });
});

app.post('/api/rooms/:roomId/join', (req, res) => {
  const { roomId } = req.params;
  const { name } = req.body || {};
  const result = roomManager.joinRoom(roomId, name);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({
    roomId: result.room.id,
    playerId: result.player.id,
    token: result.player.token,
  });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const room = roomManager.rooms.get((req.params.roomId || '').toUpperCase());
  if (!room) return res.status(404).json({ error: 'Ruangan tidak ditemukan.' });
  return res.json({
    roomId: room.id,
    phase: room.phase,
    playerCount: room.players.length,
    gameMode: room.gameMode || (room.imposterMode ? 'solo_imposter' : 'no_imposter'),
    imposterMode: room.imposterMode,
  });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (data) => roomManager.handleMessage(ws, data));
  ws.on('close', () => roomManager.handleDisconnect(ws));
});

const PORT = Number(process.env.PORT) || 3000;
function openBrowser(url) {
  if (process.env.CRIMSON_CASE_NO_BROWSER === '1') return;
  const command = process.platform === 'win32'
    ? `start "" "${url}"`
    : process.platform === 'darwin'
    ? `open "${url}"`
    : `xdg-open "${url}"`;
  exec(command, (error) => {
    if (error) console.log(`Buka browser secara manual: ${url}`);
  });
}

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Crimson Case server listening on ${url}`);
  openBrowser(url);
});
