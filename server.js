const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const ACCOUNTS_FILE = path.join(__dirname, 'accounts.json');
function loadAccounts() {
  try { return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')); } catch { return {}; }
}
function saveAccounts(db) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(db, null, 2), 'utf8');
}
function hashPwd(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 512000) reject(new Error('Body too large')); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
  });
}
const activeTokens = new Map();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_INDEX = path.join(__dirname, 'public', 'index.html');

const VALID_CHARS = new Set(['hero', 'heroine', 'marina', 'adrian']);
const players = new Map();
let nextId = 1;

function sanitizeText(str, maxLen) {
  return String(str || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function publicPlayer(p) {
  return {
    id: p.id, username: p.username, character: p.character,
    sceneId: p.sceneId, x: p.x, y: p.y, facing: p.facing,
    viewMode: p.viewMode, moving: p.moving, onGround: p.onGround,
    walkFrame: p.walkFrame, sprinting: !!p.sprinting, action: p.action || '',
    actionDur: Number(p.actionDur) || 0, actionTimer: Number(p.actionTimer) || 0,
    combatGuard: !!p.combatGuard, blocking: !!p.blocking, guardMoveDir: p.guardMoveDir === -1 ? -1 : 1,
    outfit: p.outfit || 'default'
  };
}

function sendJSON(ws, payload) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function broadcast(payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const p of players.values()) {
    if (p.id !== excludeId && p.ws.readyState === 1) p.ws.send(raw);
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && (req.url === '/api/register' || req.url === '/api/login' || req.url === '/api/save')) {
    const body = await readJsonBody(req).catch(() => ({}));
    const cleanName = sanitizeText(body.username, 18);
    const key = cleanName.toLowerCase().replace(/[^a-z0-9_\-\.áéíóúñ]/g, '');
    const db = loadAccounts();
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };

    if (req.url === '/api/register') {
      if (key.length < 3) return json(400, { error: 'El usuario debe tener al menos 3 caracteres.' });
      if (String(body.password || '').length < 4) return json(400, { error: 'La contraseña debe tener al menos 4 caracteres.' });
      if (db[key]) return json(409, { error: 'Ese usuario ya existe.' });
      const salt = crypto.randomBytes(12).toString('hex');
      const token = crypto.randomBytes(24).toString('hex');
      db[key] = { username: cleanName, salt, passHash: hashPwd(body.password, salt), save: body.save || {}, createdAt: Date.now(), lastSaved: Date.now() };
      saveAccounts(db);
      activeTokens.set(key, token);
      return json(200, { ok: true, username: cleanName, token });
    }
    if (req.url === '/api/login') {
      const acc = db[key];
      if (!acc || hashPwd(body.password || '', acc.salt) !== acc.passHash) return json(401, { error: 'Usuario o contraseña incorrectos.' });
      const token = crypto.randomBytes(24).toString('hex');
      activeTokens.set(key, token);
      return json(200, { ok: true, username: acc.username, token, save: acc.save || {} });
    }
    if (req.url === '/api/save') {
      if (!db[key] || activeTokens.get(key) !== body.token) return json(401, { error: 'Sesión inválida.' });
      db[key].save = body.save || {};
      db[key].lastSaved = Date.now();
      saveAccounts(db);
      return json(200, { ok: true });
    }
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true, online: players.size }));
    return;
  }
  if (req.url === '/' || req.url.startsWith('/?')) {
    fs.readFile(PUBLIC_INDEX, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Error cargando public/index.html');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(data);
    });
    return;
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }

    if (msg.type === 'join' && !me) {
      const id = 'p' + (nextId++);
      const username = sanitizeText(msg.username, 18) || `Viajero${nextId}`;
      const character = VALID_CHARS.has(msg.character) ? msg.character : 'heroine';

      // Evitar duplicados si el mismo usuario ya tiene otra conexión activa
      for (const [oldId, oldPlayer] of players.entries()) {
        if (oldPlayer.username.toLowerCase() === username.toLowerCase()) {
          players.delete(oldId);
          broadcast({ type: 'player_leave', id: oldId }, oldId);
          try { oldPlayer.ws.close(); } catch {}
        }
      }

      me = {
        id, ws, username, character,
        sceneId: sanitizeText(msg.sceneId, 48) || 'town',
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(112, msg.x)) : 44,
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : 59,
        facing: 1, viewMode: 'side', moving: false, onGround: true, walkFrame: 0, sprinting: false, action: '',
        actionDur: 0, actionTimer: 0, combatGuard: false, blocking: false, guardMoveDir: 1,
        outfit: sanitizeText(msg.outfit, 24) || 'default', lastChat: 0
      };
      players.set(id, me);
      sendJSON(ws, { type: 'welcome', id, players: Array.from(players.values()).map(publicPlayer) });
      broadcast({ type: 'player_join', player: publicPlayer(me) }, id);
      return;
    }

    if (!me) return;

    if (msg.type === 'state') {
      if (typeof msg.sceneId === 'string') me.sceneId = sanitizeText(msg.sceneId, 48) || me.sceneId;
      if (VALID_CHARS.has(msg.character)) me.character = msg.character;
      if (Number.isFinite(msg.x)) me.x = Math.max(0, Math.min(112, msg.x));
      if (Number.isFinite(msg.y)) me.y = Math.max(0, Math.min(64, msg.y));
      me.facing = msg.facing === -1 ? -1 : 1;
      me.viewMode = ['side', 'front', 'back', 'interact'].includes(msg.viewMode) ? msg.viewMode : 'side';
      me.moving = Boolean(msg.moving);
      me.onGround = Boolean(msg.onGround);
      me.walkFrame = Number.isInteger(msg.walkFrame) ? Math.max(0, Math.min(7, msg.walkFrame)) : 0;
      me.sprinting = Boolean(msg.sprinting);
      me.action = sanitizeText(msg.action, 24);
      me.actionDur = Number.isFinite(msg.actionDur) ? Math.max(0, Math.min(120, msg.actionDur)) : 0;
      me.actionTimer = Number.isFinite(msg.actionTimer) ? Math.max(0, Math.min(120, msg.actionTimer)) : 0;
      me.combatGuard = Boolean(msg.combatGuard);
      me.blocking = Boolean(msg.blocking);
      me.guardMoveDir = msg.guardMoveDir === -1 ? -1 : 1;
      if (typeof msg.outfit === 'string') me.outfit = sanitizeText(msg.outfit, 24) || 'default';
      broadcast({ type: 'player_state', ...publicPlayer(me) }, me.id);
      return;
    }

    if (msg.type === 'social_invite') {
      const target = players.get(msg.targetId);
      if (target && target.sceneId === me.sceneId) {
        sendJSON(target.ws, {
          type: 'social_invite',
          fromId: me.id,
          fromName: me.username,
          actionId: sanitizeText(msg.actionId, 24),
          x: me.x
        });
      }
      return;
    }

    if (msg.type === 'social_accept') {
      const initiator = players.get(msg.fromId);
      if (initiator && initiator.sceneId === me.sceneId) {
        const centerX = Math.max(14, Math.min(98, (initiator.x + me.x) / 2));
        const actionId = sanitizeText(msg.actionId, 24);
        const startMsg = { type: 'social_start', aId: initiator.id, bId: me.id, actionId, centerX };
        sendJSON(initiator.ws, startMsg);
        sendJSON(me.ws, startMsg);
      }
      return;
    }

    if (msg.type === 'dummy_hit') {
      broadcast({
        type: 'dummy_hit',
        fromId: me.id,
        sceneId: me.sceneId,
        dir: msg.dir === -1 ? -1 : 1,
        heavy: Boolean(msg.heavy),
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y
      }, me.id);
      return;
    }

    if (msg.type === 'fx') {
      const kind = sanitizeText(msg.kind, 16);
      if (!kind) return;
      broadcast({
        type: 'fx',
        fromId: me.id,
        sceneId: me.sceneId,
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(112, msg.x)) : me.x,
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y,
        kind,
        count: Number.isInteger(msg.count) ? Math.max(1, Math.min(12, msg.count)) : 5
      }, me.id);
      return;
    }

    if (msg.type === 'chat') {
      const now = Date.now();
      if (now - me.lastChat < 450) return;
      const text = sanitizeText(msg.text, 140);
      if (!text) return;
      me.lastChat = now;
      broadcast({ type: 'chat', id: me.id, username: me.username, sceneId: me.sceneId, text });
    }
  });

  ws.on('close', () => {
    if (!me) return;
    players.delete(me.id);
    broadcast({ type: 'player_leave', id: me.id }, me.id);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Lucero multijugador activo en http://localhost:${PORT}`);
});
