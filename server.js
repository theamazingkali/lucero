'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { WebSocketServer } = require('ws');

const logger = require('./src/logger');
const { createDatabase } = require('./src/db');
const { IpRateLimiter, TokenBucket } = require('./src/ratelimit');
const { DuelManager } = require('./src/duel');
const whitelist = require('./src/whitelist.json');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const TICK_MS = 50;             // 20 Hz fixed broadcast tick
const HEARTBEAT_MS = 15_000;    // 15 s ping/pong ghost detection
const BACKUP_MS = 6 * 60 * 60 * 1000; // 6 h hot SQLite backup
const MAX_SPEED_UNITS_PER_SEC = 58;   // sprint + jump generous ceiling

const VALID_CHARS = new Set(['hero', 'heroine', 'marina', 'adrian']);
const VALID_SCENES = new Set(whitelist.scenes || ['town']);
const VALID_ACTIONS = new Set(whitelist.actions || ['']);
const VALID_VIEW_MODES = new Set(['side', 'front', 'back', 'interact']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const db = createDatabase({
  dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
  legacyAccountsPath: path.join(__dirname, 'accounts.json'),
});

const authRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 5 });
const players = new Map();
let nextId = 1;
let isShuttingDown = false;

function sanitizeText(str, maxLen) {
  return String(str || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function extractBearerToken(req, body) {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return body && typeof body.token === 'string' ? body.token.trim() : '';
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 512_000) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function sendHttpJson(res, statusCode, obj, extraHeaders = {}) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(obj));
}

function publicPlayer(p) {
  return {
    id: p.id,
    username: p.username,
    character: p.character,
    sceneId: p.sceneId,
    x: p.x,
    y: p.y,
    facing: p.facing,
    viewMode: p.viewMode,
    moving: p.moving,
    onGround: p.onGround,
    walkFrame: p.walkFrame,
    sprinting: !!p.sprinting,
    action: p.action || '',
    actionDur: Number(p.actionDur) || 0,
    actionTimer: Number(p.actionTimer) || 0,
    combatGuard: !!p.combatGuard,
    blocking: !!p.blocking,
    guardMoveDir: p.guardMoveDir === -1 ? -1 : 1,
    outfit: p.outfit || 'default',
  };
}

function sendJSON(ws, payload) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(payload));
}

function broadcastAll(payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const p of players.values()) {
    if (p.id !== excludeId && p.ws.readyState === 1) p.ws.send(raw);
  }
}

function broadcastScene(sceneId, payload, excludeId = null) {
  const raw = JSON.stringify(payload);
  for (const p of players.values()) {
    if (p.sceneId === sceneId && p.id !== excludeId && p.ws.readyState === 1) {
      p.ws.send(raw);
    }
  }
}

function countActiveScenes() {
  const s = new Set();
  for (const p of players.values()) s.add(p.sceneId);
  return s.size;
}

const duelManager = new DuelManager({ db, broadcastScene, sendJSON });

function serveStaticFile(reqPath, res) {
  let cleanRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, cleanRel);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isImmutableAsset = reqPath.startsWith('/assets/') && ext !== '.json';
    const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'Content-Length': stat.size,
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  if (isShuttingDown) {
    return sendHttpJson(res, 503, { error: 'Servidor reiniciando, intenta en unos segundos.' });
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  if (req.method === 'GET' && pathname === '/health') {
    const mem = process.memoryUsage();
    return sendHttpJson(res, 200, {
      ok: true,
      uptime: Math.round(process.uptime()),
      activePlayers: players.size,
      activeScenes: countActiveScenes(),
      activeDuels: duelManager.activeCount,
      memoryMB: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      dbSizeMB: db.getDbSizeMB(),
    });
  }

  if (req.method === 'GET' && pathname === '/api/guilds') {
    return sendHttpJson(res, 200, { ok: true, guilds: db.listGuilds() });
  }

  if (req.method === 'POST' && (pathname === '/api/register' || pathname === '/api/login')) {
    const ip = getClientIp(req);
    const rl = authRateLimiter.check(ip);
    if (!rl.allowed) {
      logger.warn('auth_rate_limited', { ip, pathname });
      return sendHttpJson(
        res,
        429,
        { error: 'Demasiados intentos. Espera un minuto antes de volver a intentar.' },
        { 'Retry-After': String(rl.retryAfterSec) }
      );
    }

    const body = await readJsonBody(req).catch(() => ({}));
    const cleanName = sanitizeText(body.username, 18);
    const key = cleanName.toLowerCase().replace(/[^a-z0-9_\-\.áéíóúñ]/g, '');

    if (pathname === '/api/register') {
      if (key.length < 3) return sendHttpJson(res, 400, { error: 'El usuario debe tener al menos 3 caracteres.' });
      if (String(body.password || '').length < 4) {
        return sendHttpJson(res, 400, { error: 'La contraseña debe tener al menos 4 caracteres.' });
      }
      const result = db.registerUser(key, cleanName, body.password, body.save || {});
      if (!result.ok) return sendHttpJson(res, result.status || 400, { error: result.error });
      logger.info('user_registered', { userId: result.userId, username: result.username });
      return sendHttpJson(res, 200, { ok: true, username: result.username, token: result.token });
    }

    if (pathname === '/api/login') {
      const result = db.loginUser(key, body.password || '');
      if (!result.ok) return sendHttpJson(res, result.status || 401, { error: result.error });
      logger.info('user_logged_in', { userId: result.userId, username: result.username });
      return sendHttpJson(res, 200, { ok: true, username: result.username, token: result.token, save: result.save });
    }
  }

  if (req.method === 'POST' && pathname === '/api/save') {
    const body = await readJsonBody(req).catch(() => ({}));
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' });
    try {
      db.savePlayerSnapshot(session.user_id, body.save || {});
      return sendHttpJson(res, 200, { ok: true });
    } catch (err) {
      logger.warn('save_failed', { userId: session.user_id, error: err.message });
      return sendHttpJson(res, 400, { error: 'Datos de guardado inválidos.' });
    }
  }

  if (req.method === 'POST' && (pathname === '/api/guilds/create' || pathname === '/api/guilds/deposit')) {
    const body = await readJsonBody(req).catch(() => ({}));
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' });

    try {
      if (pathname === '/api/guilds/create') {
        const name = sanitizeText(body.name, 28);
        const tag = sanitizeText(body.tag, 5).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (name.length < 3 || tag.length < 2) {
          return sendHttpJson(res, 400, { error: 'Nombre (min 3) y etiqueta (2-5 alfanuméricos) requeridos.' });
        }
        const guild = db.createGuild(session.user_id, name, tag);
        return sendHttpJson(res, 200, { ok: true, guild });
      }
      if (pathname === '/api/guilds/deposit') {
        const resTx = db.depositGuildTreasury(session.user_id, body.amount);
        return sendHttpJson(res, 200, { ok: true, ...resTx });
      }
    } catch (err) {
      return sendHttpJson(res, 400, { error: err.message });
    }
  }

  if (req.method === 'GET') {
    return serveStaticFile(pathname, res);
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

const wss = new WebSocketServer({ server, maxPayload: 4096 });

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const handshakeToken = reqUrl.searchParams.get('token') || '';
  let session = handshakeToken ? db.verifySession(handshakeToken) : null;

  const moveBucket = new TokenBucket({ capacity: 30, refillPerSec: 30 });
  const chatBucket = new TokenBucket({ capacity: 2, refillPerSec: 2 });
  let me = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    if (msg.type === 'join' && !me) {
      if (!session && typeof msg.token === 'string' && msg.token.length >= 32) {
        session = db.verifySession(msg.token);
      }
      const id = 'p' + (nextId++);
      const username = session ? session.username : (sanitizeText(msg.username, 18) || `Viajero${nextId}`);
      const character = VALID_CHARS.has(msg.character) ? msg.character : 'heroine';
      const sceneId = VALID_SCENES.has(msg.sceneId) ? msg.sceneId : 'town';

      for (const [oldId, oldPlayer] of players.entries()) {
        if (oldPlayer.username.toLowerCase() === username.toLowerCase()) {
          duelManager.handleDisconnect(oldId);
          players.delete(oldId);
          broadcastAll({ type: 'player_leave', id: oldId }, oldId);
          try { oldPlayer.ws.close(); } catch {}
        }
      }

      me = {
        id,
        ws,
        userId: session ? session.user_id : null,
        authenticated: Boolean(session),
        username,
        character,
        sceneId,
        lastBroadcastScene: sceneId,
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(112, msg.x)) : 44,
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : 59,
        facing: 1,
        viewMode: 'side',
        moving: false,
        onGround: true,
        walkFrame: 0,
        sprinting: false,
        action: '',
        actionDur: 0,
        actionTimer: 0,
        combatGuard: false,
        blocking: false,
        guardMoveDir: 1,
        outfit: sanitizeText(msg.outfit, 24) || 'default',
        lastMoveTs: Date.now(),
        dirty: false,
        lastSnapshotSig: '',
      };

      players.set(id, me);
      sendJSON(ws, { type: 'welcome', id, authenticated: me.authenticated, players: Array.from(players.values()).map(publicPlayer) });
      broadcastAll({ type: 'player_join', player: publicPlayer(me) }, id);
      return;
    }

    if (!me) return;

    if (msg.type === 'chat') {
      if (!chatBucket.consume(1)) return;
      const text = sanitizeText(msg.text, 140);
      if (!text) return;
      broadcastAll({ type: 'chat', id: me.id, username: me.username, sceneId: me.sceneId, text });
      return;
    }

    if (!moveBucket.consume(1)) return;

    if (msg.type === 'state') {
      const now = Date.now();
      const nextScene = (typeof msg.sceneId === 'string' && VALID_SCENES.has(msg.sceneId)) ? msg.sceneId : me.sceneId;
      const sceneChanged = nextScene !== me.sceneId;
      me.sceneId = nextScene;

      if (VALID_CHARS.has(msg.character)) me.character = msg.character;

      let nextX = Number.isFinite(msg.x) ? Math.max(0, Math.min(112, msg.x)) : me.x;
      let nextY = Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y;

      // Basic anti-speedhack check when staying within the same scene
      if (!sceneChanged) {
        const dtSec = Math.max(0.08, (now - me.lastMoveTs) / 1000);
        const dx = nextX - me.x;
        const maxDx = MAX_SPEED_UNITS_PER_SEC * dtSec + 10;
        if (Math.abs(dx) > maxDx) {
          logger.warn('ws_speedhack_clamped', { id: me.id, username: me.username, dx: Math.round(dx * 10) / 10, maxDx: Math.round(maxDx * 10) / 10 });
          nextX = me.x + Math.sign(dx) * maxDx;
        }
      }
      me.x = Math.round(nextX * 10) / 10;
      me.y = Math.round(nextY * 10) / 10;
      me.lastMoveTs = now;

      me.facing = msg.facing === -1 ? -1 : 1;
      me.viewMode = VALID_VIEW_MODES.has(msg.viewMode) ? msg.viewMode : 'side';
      me.moving = Boolean(msg.moving);
      me.onGround = Boolean(msg.onGround);
      me.walkFrame = Number.isInteger(msg.walkFrame) ? Math.max(0, Math.min(7, msg.walkFrame)) : 0;
      me.sprinting = Boolean(msg.sprinting);

      const cleanAction = sanitizeText(msg.action, 24);
      me.action = VALID_ACTIONS.has(cleanAction) ? cleanAction : '';
      me.actionDur = Number.isFinite(msg.actionDur) ? Math.max(0, Math.min(120, msg.actionDur)) : 0;
      me.actionTimer = Number.isFinite(msg.actionTimer) ? Math.max(0, Math.min(120, msg.actionTimer)) : 0;
      me.combatGuard = Boolean(msg.combatGuard);
      me.blocking = Boolean(msg.blocking);
      me.guardMoveDir = msg.guardMoveDir === -1 ? -1 : 1;
      if (typeof msg.outfit === 'string') me.outfit = sanitizeText(msg.outfit, 24) || 'default';

      // Delta compression: only flag dirty if state actually changed
      const sig = `${me.sceneId}|${me.character}|${me.x}|${me.y}|${me.facing}|${me.viewMode}|${me.moving}|${me.onGround}|${me.walkFrame}|${me.sprinting}|${me.action}|${me.combatGuard}|${me.blocking}|${me.guardMoveDir}|${me.outfit}`;
      if (sig !== me.lastSnapshotSig || sceneChanged) {
        me.lastSnapshotSig = sig;
        me.dirty = true;
      }
      return;
    }

    if (msg.type === 'duel_invite') {
      duelManager.invite(me, players.get(msg.targetId), msg.wager);
      return;
    }

    if (msg.type === 'duel_accept') {
      duelManager.accept(me, players.get(msg.fromId));
      return;
    }

    if (msg.type === 'combat_input') {
      duelManager.handleCombatInput(me, msg);
      return;
    }

    if (msg.type === 'social_invite') {
      const target = players.get(msg.targetId);
      const actionId = sanitizeText(msg.actionId, 24);
      if (target && target.sceneId === me.sceneId && VALID_ACTIONS.has(actionId)) {
        sendJSON(target.ws, {
          type: 'social_invite',
          fromId: me.id,
          fromName: me.username,
          actionId,
          x: me.x,
        });
      }
      return;
    }

    if (msg.type === 'social_accept') {
      const initiator = players.get(msg.fromId);
      const actionId = sanitizeText(msg.actionId, 24);
      if (initiator && initiator.sceneId === me.sceneId && VALID_ACTIONS.has(actionId)) {
        const centerX = Math.max(14, Math.min(98, (initiator.x + me.x) / 2));
        const startMsg = { type: 'social_start', aId: initiator.id, bId: me.id, actionId, centerX };
        sendJSON(initiator.ws, startMsg);
        sendJSON(me.ws, startMsg);
      }
      return;
    }

    if (msg.type === 'dummy_hit') {
      broadcastScene(me.sceneId, {
        type: 'dummy_hit',
        fromId: me.id,
        sceneId: me.sceneId,
        dir: msg.dir === -1 ? -1 : 1,
        heavy: Boolean(msg.heavy),
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y,
      }, me.id);
      return;
    }

    if (msg.type === 'fx') {
      const kind = sanitizeText(msg.kind, 16);
      if (!kind) return;
      broadcastScene(me.sceneId, {
        type: 'fx',
        fromId: me.id,
        sceneId: me.sceneId,
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(112, msg.x)) : me.x,
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y,
        kind,
        count: Number.isInteger(msg.count) ? Math.max(1, Math.min(12, msg.count)) : 5,
      }, me.id);
    }
  });

  ws.on('close', () => {
    if (!me) return;
    duelManager.handleDisconnect(me.id);
    players.delete(me.id);
    broadcastAll({ type: 'player_leave', id: me.id }, me.id);
  });
});

// Master 20 Hz tick loop: scene-scoped delta room_snapshot + authoritative duel tick
const tickTimer = setInterval(() => {
  const now = Date.now();
  duelManager.tick(now);

  const dirtyByScene = new Map();
  for (const p of players.values()) {
    if (!p.dirty) continue;
    p.dirty = false;

    const pub = publicPlayer(p);
    if (p.lastBroadcastScene !== p.sceneId) {
      // Notify players in old scene of scene change via snapshot, and ensure new scene gets full state
      const oldScene = p.lastBroadcastScene;
      p.lastBroadcastScene = p.sceneId;
      if (!dirtyByScene.has(oldScene)) dirtyByScene.set(oldScene, []);
      dirtyByScene.get(oldScene).push(pub);
    }
    if (!dirtyByScene.has(p.sceneId)) dirtyByScene.set(p.sceneId, []);
    dirtyByScene.get(p.sceneId).push(pub);
  }

  for (const [sceneId, updates] of dirtyByScene.entries()) {
    broadcastScene(sceneId, {
      type: 'room_snapshot',
      sceneId,
      ts: now,
      players: updates,
    });
  }
}, TICK_MS);

// 15 s heartbeat to detect and evict ghost mobile/TCP sockets
const heartbeatTimer = setInterval(() => {
  authRateLimiter.cleanup();
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, HEARTBEAT_MS);

// 6 h hot online SQLite backup
const backupTimer = setInterval(() => {
  db.runBackup().catch((err) => logger.error('db_backup_failed', { error: err.message }));
}, BACKUP_MS);

function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logger.info('server_shutdown_started', { signal, activePlayers: players.size });

  clearInterval(tickTimer);
  clearInterval(heartbeatTimer);
  clearInterval(backupTimer);

  broadcastAll({ type: 'server_restarting', reconnectMs: 3000 });

  for (const ws of wss.clients) {
    try { ws.close(1012, 'Server restarting'); } catch {}
  }

  server.close(() => {
    db.checkpointAndClose();
    logger.info('server_shutdown_complete', { signal });
    process.exit(0);
  });

  // Safety timeout if connections linger
  setTimeout(() => {
    db.checkpointAndClose();
    process.exit(0);
  }, 4000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  logger.error('uncaught_exception', { message: err.message, stack: err.stack });
});
process.on('unhandledRejection', (reason) => {
  logger.error('unhandled_rejection', { reason: String(reason) });
});

server.listen(PORT, HOST, () => {
  logger.info('server_started', { host: HOST, port: PORT, dbPath: db.dbPath });
});
