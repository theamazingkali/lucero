'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { WebSocketServer } = require('ws');

const logger = require('./src/logger');
const { createDatabase, hashSessionToken } = require('./src/db');
const { IpRateLimiter, TokenBucket } = require('./src/ratelimit');
const { DuelManager } = require('./src/duel');
const { getGuildStyleSpec, GUILD_BY_KEY, DOJO_SCENES } = require('./src/guilds');
const whitelist = require('./src/whitelist.json');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const ALLOWED_ORIGINS = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
);
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const PUBLIC_DIR_REAL = fs.realpathSync(PUBLIC_DIR);
const ENABLE_HSTS = process.env.ENABLE_HSTS === '1' || process.env.ENABLE_HSTS === 'true';
const MIN_PASSWORD_LEN = 8;
const TICK_MS = 50;                      // 20 Hz fixed broadcast tick
const HEARTBEAT_MS = 15_000;             // 15 s ping/pong ghost detection
const BACKUP_MS = 6 * 60 * 60 * 1000;    // 6 h hot SQLite backup
const JOIN_TIMEOUT_MS = 10_000;          // 10 s max idle unjoined WS socket
const SOCIAL_INVITE_TTL_MS = 12_000;     // 12 s consent window for social actions
const MAX_WS_PER_IP = 20;                // anti-socket-flood per IP
const MAX_TOTAL_WS = 500;                // global WS connection ceiling
const MAX_BODY_BYTES = 512 * 1024;       // 512 KiB strict HTTP JSON body cap
const MAX_PASSWORD_BYTES = 72;           // bcrypt ceiling / CPU DoS guard
const MAX_SPEED_UNITS_PER_SEC = 58;      // sprint + jump generous ceiling

const VALID_CHARS = new Set(['hero', 'heroine', 'marina', 'adrian']);
const VALID_SCENES = new Set(whitelist.scenes || ['town']);
const VALID_ACTIONS = new Set(whitelist.actions || ['']);
const VALID_VIEW_MODES = new Set(['side', 'front', 'back', 'interact']);
const VALID_FX_KINDS = new Set([
  'spark', 'straw', 'heart', 'note', 'leaf', 'water', 'dust', 'star',
  'sweat', 'anger', 'music', 'fish', 'cook', 'heal', 'parry', 'hit',
  'gold', 'petal', 'splash', 'smoke', 'fire', 'emote',
]);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const CSP_STRICT = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const CSP_GAME = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

const BASE_SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

function getSecurityHeaders(req, { csp = CSP_STRICT, frameOptions = 'SAMEORIGIN' } = {}) {
  const h = {
    ...BASE_SECURITY_HEADERS,
    'X-Frame-Options': frameOptions,
    'Content-Security-Policy': csp,
  };
  const forwardedProto = TRUST_PROXY ? String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase() : '';
  if (ENABLE_HSTS || forwardedProto === 'https') {
    h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return h;
}

const db = createDatabase({
  dataDir: process.env.DATA_DIR || path.join(__dirname, 'data'),
  legacyAccountsPath: path.join(__dirname, 'accounts.json'),
});

const authRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 5 });
const logoutRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 20 });
const saveRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const guildRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 15 });
const accountRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 30 });
const accountSecurityRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 5 });
const accountLoginLimiter = new IpRateLimiter({ windowMs: 15 * 60_000, maxRequests: 10 });
const publicReadRateLimiter = new IpRateLimiter({ windowMs: 60_000, maxRequests: 60 });
const ALL_RATE_LIMITERS = [
  authRateLimiter,
  logoutRateLimiter,
  saveRateLimiter,
  guildRateLimiter,
  accountRateLimiter,
  accountSecurityRateLimiter,
  accountLoginLimiter,
  publicReadRateLimiter,
];
const wsConnByIp = new Map();
const pendingSocialInvites = new Map(); // `${fromId}->${targetId}` -> { actionId, sceneId, expiresAt }
const players = new Map();
let nextId = 1;
let isShuttingDown = false;
let heartbeatCycles = 0;

function stripDangerousKeys(val, depth = 0) {
  if (depth > 12 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(v => stripDangerousKeys(v, depth + 1));
  const clean = Object.create(null);
  for (const [k, v] of Object.entries(val)) {
    if (DANGEROUS_KEYS.has(k)) continue;
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean;
}

function sanitizeText(str, maxLen) {
  return String(str || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function normalizeUserKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9_\-\.áéíóúñ]/g, '');
}

function getClientIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length > 0) return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser clients / native tools / automated tests
  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    return false;
  }
  if (ALLOWED_ORIGINS.has(parsedOrigin.origin.toLowerCase())) return true;
  const reqHost = String(req.headers.host || '').toLowerCase();
  return Boolean(reqHost) && parsedOrigin.host.toLowerCase() === reqHost;
}

function extractBearerToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON object required');
          err.statusCode = 400;
          return reject(err);
        }
        resolve(stripDangerousKeys(parsed));
      } catch {
        const err = new Error('Malformed JSON body');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

function isJsonRequest(req) {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct) {
    const len = Number(req.headers['content-length'] || 0);
    return len === 0;
  }
  return ct.includes('application/json');
}

function sendHttpJson(res, statusCode, obj, extraHeaders = {}, req = null) {
  res.writeHead(statusCode, {
    ...getSecurityHeaders(req, { csp: CSP_STRICT, frameOptions: 'SAMEORIGIN' }),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj));
}

function disconnectUserSockets(userId, { onlySessionHash = null, exceptSessionHash = null, reason = 'Session revoked' } = {}) {
  let closed = 0;
  for (const [oldId, oldPlayer] of Array.from(players.entries())) {
    if (userId !== null && oldPlayer.userId !== userId) continue;
    if (onlySessionHash && oldPlayer.sessionHash !== onlySessionHash) continue;
    if (exceptSessionHash && oldPlayer.sessionHash === exceptSessionHash) continue;
    duelManager.handleDisconnect(oldId);
    players.delete(oldId);
    broadcastAll({ type: 'player_leave', id: oldId }, oldId);
    try { oldPlayer.ws.close(4001, reason); } catch {}
    closed++;
  }
  return closed;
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
    guildKey: p.guildKey || '',
    guildStyle: p.guildStyle || 'orthodox',
    guildTag: p.guildTag || '',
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

function serveStaticFile(req, reqPath, res) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(reqPath);
  } catch {
    res.writeHead(400, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (decodedPath.includes('\0')) {
    res.writeHead(403, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const isGamePage = decodedPath === '/play' || decodedPath === '/play/' || decodedPath === '/play.html';
  const cleanRel = decodedPath === '/'
    ? 'index.html'
    : (decodedPath === '/play' || decodedPath === '/play/')
      ? 'play.html'
      : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, cleanRel);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.realpath(resolved, (realErr, realResolved) => {
    if (realErr) {
      res.writeHead(404, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    if (realResolved !== PUBLIC_DIR_REAL && !realResolved.startsWith(PUBLIC_DIR_REAL + path.sep)) {
      res.writeHead(403, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }
    fs.stat(realResolved, (statErr, stat) => {
      if (statErr || !stat.isFile()) {
        res.writeHead(404, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(realResolved).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const isImmutableAsset = decodedPath.startsWith('/assets/') && ext !== '.json';
      const cacheControl = isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache';
      const secHeaders = getSecurityHeaders(req, {
        csp: isGamePage ? CSP_GAME : CSP_STRICT,
        frameOptions: isGamePage ? 'SAMEORIGIN' : 'DENY',
      });

      res.writeHead(200, {
        ...secHeaders,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
        'Content-Length': stat.size,
      });
      const stream = fs.createReadStream(realResolved);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      stream.pipe(res);
    });
  });
}

const server = http.createServer(async (req, res) => {
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', 'http://localhost');
  } catch {
    return sendHttpJson(res, 400, { error: 'URL inválida.' }, {}, req);
  }
  const pathname = parsedUrl.pathname;

  if (isShuttingDown && pathname !== '/api/save') {
    return sendHttpJson(res, 503, { error: 'Servidor reiniciando, intenta en unos segundos.' }, {}, req);
  }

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

  if (req.method === 'POST' && pathname.startsWith('/api/')) {
    if (!isAllowedOrigin(req)) {
      logger.warn('http_origin_rejected', { origin: req.headers.origin, host: req.headers.host, pathname });
      return sendHttpJson(res, 403, { error: 'Origen no permitido.' }, {}, req);
    }
    if (!isJsonRequest(req)) {
      return sendHttpJson(res, 415, { error: 'Content-Type application/json requerido.' }, {}, req);
    }
  }

  if (req.method === 'GET' && pathname === '/api/guilds') {
    const ip = getClientIp(req);
    const rl = publicReadRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas consultas.' }, { 'Retry-After': String(rl.retryAfterSec) }, req);
    }
    const token = extractBearerToken(req, null);
    const session = token ? db.verifySession(token) : null;
    const myGuild = session ? (db.getGuildByUser(session.user_id) || null) : null;
    return sendHttpJson(res, 200, { ok: true, guilds: db.listGuilds(), myGuild }, {}, req);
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

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }

    if (typeof body.username !== 'string' || typeof body.password !== 'string') {
      return sendHttpJson(res, 400, { error: 'Usuario y contraseña deben ser texto.' }, {}, req);
    }

    const cleanName = sanitizeText(body.username, 18);
    const key = normalizeUserKey(cleanName);
    const rawPass = String(body.password || '');

    if (Buffer.byteLength(rawPass, 'utf8') > MAX_PASSWORD_BYTES) {
      return sendHttpJson(res, 400, { error: `La contraseña no puede exceder ${MAX_PASSWORD_BYTES} bytes.` }, {}, req);
    }

    if (pathname === '/api/register') {
      if (key.length < 3) return sendHttpJson(res, 400, { error: 'El usuario debe tener al menos 3 caracteres.' }, {}, req);
      if (rawPass.length < MIN_PASSWORD_LEN) {
        return sendHttpJson(res, 400, { error: `La contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.` }, {}, req);
      }
      let result;
      try {
        result = await db.registerUser(key, cleanName, rawPass, body.save || {});
      } catch (err) {
        return sendHttpJson(res, 400, { error: err.message || 'Datos iniciales inválidos.' }, {}, req);
      }
      if (!result.ok) return sendHttpJson(res, result.status || 400, { error: result.error }, {}, req);
      logger.info('user_registered', { userId: result.userId, username: result.username });
      return sendHttpJson(res, 200, { ok: true, username: result.username, token: result.token, gold: result.gold }, {}, req);
    }

    if (pathname === '/api/login') {
      const pairKey = key ? `acct:${key}:${ip}` : '';
      if (pairKey) {
        const accRl = accountLoginLimiter.check(pairKey);
        if (!accRl.allowed) {
          logger.warn('account_login_locked', { usernameKey: key, ip });
          return sendHttpJson(
            res,
            429,
            { error: 'Cuenta temporalmente bloqueada desde esta red por demasiados intentos. Espera unos minutos.' },
            { 'Retry-After': String(accRl.retryAfterSec) },
            req
          );
        }
      }
      const result = await db.loginUser(key, rawPass);
      if (!result.ok) return sendHttpJson(res, result.status || 401, { error: result.error }, {}, req);
      if (pairKey) accountLoginLimiter.reset(pairKey);
      logger.info('user_logged_in', { userId: result.userId, username: result.username });
      return sendHttpJson(res, 200, { ok: true, username: result.username, token: result.token, save: result.save }, {}, req);
    }
  }

  if (req.method === 'POST' && (pathname === '/api/logout' || pathname === '/api/logout-all')) {
    const ip = getClientIp(req);
    const rl = logoutRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas solicitudes.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    let body = {};
    try { body = await readJsonBody(req); } catch {}
    const token = extractBearerToken(req, body);
    if (pathname === '/api/logout-all') {
      const session = db.verifySession(token);
      if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);
      const revoked = db.revokeAllUserSessions(session.user_id);
      const disconnected = disconnectUserSockets(session.user_id, { reason: 'Logged out from all devices' });
      logger.info('user_logged_out_all', { userId: session.user_id, revoked, disconnected });
      return sendHttpJson(res, 200, { ok: true, revoked, disconnected }, {}, req);
    }
    if (token) {
      db.revokeSession(token);
      disconnectUserSockets(null, { onlySessionHash: hashSessionToken(token), reason: 'Logged out' });
    }
    return sendHttpJson(res, 200, { ok: true }, {}, req);
  }

  if (req.method === 'GET' && pathname === '/api/account') {
    const ip = getClientIp(req);
    const rl = accountRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas consultas de cuenta.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    const token = extractBearerToken(req, null);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);
    const account = db.getAccountOverview(session.user_id, token);
    if (!account) return sendHttpJson(res, 404, { error: 'Cuenta no encontrada.' }, {}, req);
    return sendHttpJson(res, 200, { ok: true, account }, {}, req);
  }

  if (req.method === 'POST' && pathname === '/api/account/profile') {
    const ip = getClientIp(req);
    const rl = accountRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas solicitudes.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    let body;
    try { body = await readJsonBody(req); } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);

    const nextFields = {};
    if (typeof body.username === 'string' && body.username.trim()) {
      const cleanName = sanitizeText(body.username, 18);
      nextFields.username = cleanName;
      nextFields.usernameKey = normalizeUserKey(cleanName);
    }
    if (typeof body.character === 'string' && body.character.trim()) {
      nextFields.character = body.character.trim();
    }
    try {
      const updated = db.updateAccountProfile(session.user_id, nextFields);
      // Sync live connected socket if user is currently online
      for (const p of players.values()) {
        if (p.userId === session.user_id) {
          p.username = updated.username;
          p.character = updated.character;
          p.dirty = true;
        }
      }
      logger.info('account_profile_updated', { userId: session.user_id, username: updated.username, character: updated.character });
      return sendHttpJson(res, 200, { ok: true, ...updated }, {}, req);
    } catch (err) {
      return sendHttpJson(res, 400, { error: err.message || 'No se pudo actualizar el perfil.' }, {}, req);
    }
  }

  if (req.method === 'POST' && pathname === '/api/account/password') {
    const ip = getClientIp(req);
    const rl = accountSecurityRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiados intentos. Espera un minuto.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    let body;
    try { body = await readJsonBody(req); } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);

    if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
      return sendHttpJson(res, 400, { error: 'Las contraseñas deben ser texto.' }, {}, req);
    }

    const currentPassword = body.currentPassword;
    const newPassword = body.newPassword;
    if (newPassword.length < MIN_PASSWORD_LEN) {
      return sendHttpJson(res, 400, { error: `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.` }, {}, req);
    }
    if (Buffer.byteLength(newPassword, 'utf8') > MAX_PASSWORD_BYTES || Buffer.byteLength(currentPassword, 'utf8') > MAX_PASSWORD_BYTES) {
      return sendHttpJson(res, 400, { error: `La contraseña no puede exceder ${MAX_PASSWORD_BYTES} bytes.` }, {}, req);
    }
    const result = await db.changePassword(session.user_id, currentPassword, newPassword);
    if (!result.ok) return sendHttpJson(res, result.status || 400, { error: result.error }, {}, req);
    const disconnected = disconnectUserSockets(session.user_id, { reason: 'Password changed' });
    logger.info('account_password_changed', { userId: session.user_id, revokedOthers: result.revokedOthers, disconnected });
    return sendHttpJson(res, 200, { ok: true, token: result.token, revokedOthers: result.revokedOthers, disconnected }, {}, req);
  }

  if (req.method === 'POST' && pathname === '/api/account/delete') {
    const ip = getClientIp(req);
    const rl = accountSecurityRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiados intentos. Espera un minuto.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    let body;
    try { body = await readJsonBody(req); } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);

    if (typeof body.password !== 'string') {
      return sendHttpJson(res, 400, { error: 'La contraseña debe ser texto.' }, {}, req);
    }
    const password = body.password;
    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
      return sendHttpJson(res, 400, { error: `La contraseña no puede exceder ${MAX_PASSWORD_BYTES} bytes.` }, {}, req);
    }
    const result = await db.deleteAccount(session.user_id, password);
    if (!result.ok) return sendHttpJson(res, result.status || 400, { error: result.error }, {}, req);

    disconnectUserSockets(session.user_id, { reason: 'Account deleted' });
    logger.info('account_deleted', { userId: session.user_id, username: result.username });
    return sendHttpJson(res, 200, { ok: true }, {}, req);
  }

  if (req.method === 'POST' && pathname === '/api/save') {
    const ip = getClientIp(req);
    const rl = saveRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Guardado demasiado frecuente.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }

    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);
    try {
      const saved = db.savePlayerSnapshot(session.user_id, body.save || {});
      return sendHttpJson(res, 200, { ok: true, gold: saved.gold }, {}, req);
    } catch (err) {
      logger.warn('save_failed', { userId: session.user_id, error: err.message });
      return sendHttpJson(res, 400, { error: 'Datos de guardado inválidos.' }, {}, req);
    }
  }

  if (req.method === 'POST' && pathname.startsWith('/api/economy/')) {
    const ip = getClientIp(req);
    const rl = guildRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas operaciones de tienda.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }
    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);

    try {
      if (pathname === '/api/economy/buy') {
        const result = db.buyItem(session.user_id, body.itemId, body.qty ?? 1);
        return sendHttpJson(res, 200, result);
      }
      if (pathname === '/api/economy/sell') {
        const result = db.sellItem(session.user_id, body.itemId, body.qty ?? 1);
        return sendHttpJson(res, 200, result);
      }
      if (pathname === '/api/economy/donate') {
        const result = db.donateMuseum(session.user_id, body.itemId);
        return sendHttpJson(res, 200, result);
      }
      if (pathname === '/api/economy/outfit') {
        const result = db.buyOutfit(session.user_id, body.outfitId);
        return sendHttpJson(res, 200, result);
      }
      if (pathname === '/api/economy/reward') {
        const result = db.applyEconomyReward(session.user_id, body);
        return sendHttpJson(res, 200, result);
      }
      return sendHttpJson(res, 404, { error: 'Ruta de economía no encontrada.' }, {}, req);
    } catch (err) {
      const ch = db.getCharacter(session.user_id);
      return sendHttpJson(res, 400, { error: err.message, gold: ch ? ch.gold : undefined }, {}, req);
    }
  }

  if (req.method === 'POST' && (pathname === '/api/guilds/create' || pathname === '/api/guilds/deposit' || pathname === '/api/guilds/join')) {
    const ip = getClientIp(req);
    const rl = guildRateLimiter.check(ip);
    if (!rl.allowed) {
      return sendHttpJson(res, 429, { error: 'Demasiadas operaciones de gremio.' }, { 'Retry-After': String(rl.retryAfterSec) }, {}, req);
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendHttpJson(res, err.statusCode || 400, { error: err.message }, {}, req);
    }

    const token = extractBearerToken(req, body);
    const session = db.verifySession(token);
    if (!session) return sendHttpJson(res, 401, { error: 'Sesión inválida o expirada.' }, {}, req);

    try {
      if (pathname === '/api/guilds/create') {
        const name = sanitizeText(body.name, 28);
        const tag = sanitizeText(body.tag, 5).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (name.length < 3 || tag.length < 2) {
          return sendHttpJson(res, 400, { error: 'Nombre (min 3) y etiqueta (2-5 alfanuméricos) requeridos.' }, {}, req);
        }
        const guild = db.createGuild(session.user_id, name, tag);
        return sendHttpJson(res, 200, { ok: true, guild }, {}, req);
      }
      if (pathname === '/api/guilds/deposit') {
        const resTx = db.depositGuildTreasury(session.user_id, body.amount);
        return sendHttpJson(res, 200, { ok: true, ...resTx }, {}, req);
      }
      if (pathname === '/api/guilds/join') {
        const guildKeyOrId = body.guildKey || body.guild_key || body.guildId || body.guild_id;
        if (!guildKeyOrId) {
          return sendHttpJson(res, 400, { error: 'Debes indicar el gremio al que deseas unirte.' }, {}, req);
        }
        const guild = db.joinGuild(session.user_id, guildKeyOrId);
        const spec = getGuildStyleSpec(guild.style);
        for (const pl of players.values()) {
          if (pl.userId === session.user_id) {
            pl.guildKey = guild.guild_key || '';
            pl.guildStyle = spec.style;
            pl.guildTag = guild.tag || '';
            pl.guildName = guild.name || '';
            pl.dirty = true;
          }
        }
        return sendHttpJson(res, 200, { ok: true, guild }, {}, req);
      }
    } catch (err) {
      return sendHttpJson(res, 400, { error: err.message }, {}, req);
    }
  }

  if (req.method === 'GET') {
    return serveStaticFile(req, pathname, res);
  }

  res.writeHead(404, { ...getSecurityHeaders(req), 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

// Slowloris / idle-connection protection
server.headersTimeout = 10_000;
server.requestTimeout = 15_000;
server.keepAliveTimeout = 5_000;

const wss = new WebSocketServer({
  server,
  maxPayload: 4096,
  verifyClient: ({ req }, cb) => {
    if (isShuttingDown) return cb(false, 503, 'Server restarting');
    if (wss.clients.size >= MAX_TOTAL_WS) {
      logger.warn('ws_global_limit_exceeded', { total: wss.clients.size });
      return cb(false, 503, 'Server at capacity');
    }
    if (!isAllowedOrigin(req)) {
      logger.warn('ws_origin_rejected', { origin: req.headers.origin, host: req.headers.host });
      return cb(false, 403, 'Forbidden origin');
    }
    cb(true);
  },
});

wss.on('connection', (ws, req) => {
  const clientIp = getClientIp(req);
  const activeFromIp = wsConnByIp.get(clientIp) || 0;
  if (activeFromIp >= MAX_WS_PER_IP) {
    logger.warn('ws_ip_limit_exceeded', { ip: clientIp, active: activeFromIp });
    ws.close(1008, 'Too many connections');
    return;
  }
  wsConnByIp.set(clientIp, activeFromIp + 1);

  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  // Authenticate strictly via join message payload (never via URL query strings)
  let session = null;

  const moveBucket = new TokenBucket({ capacity: 30, refillPerSec: 30 });
  const chatBucket = new TokenBucket({ capacity: 2, refillPerSec: 2 });
  const fxBucket = new TokenBucket({ capacity: 8, refillPerSec: 6 });
  let me = null;

  // Evict idle sockets that never complete join handshake
  const joinTimer = setTimeout(() => {
    if (!me) {
      try { ws.close(1008, 'Join timeout'); } catch {}
    }
  }, JOIN_TIMEOUT_MS);
  joinTimer.unref();

  ws.on('message', (raw) => {
    let msg;
    try {
      const parsed = JSON.parse(raw.toString());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      msg = stripDangerousKeys(parsed);
    } catch {
      return;
    }
    if (typeof msg.type !== 'string') return;

    if (msg.type === 'join' && !me) {
      clearTimeout(joinTimer);
      if (typeof msg.token === 'string' && msg.token.length >= 32) {
        session = db.verifySession(msg.token);
      }
      const id = 'p' + (nextId++);
      let username;
      if (session) {
        username = session.username;
      } else {
        const requested = sanitizeText(msg.username, 18) || `Viajero${nextId}`;
        const reqKey = normalizeUserKey(requested);
        // Prevent unauthenticated guests from impersonating registered accounts or active players
        const collidesOnline = Array.from(players.values()).some(
          p => p.username.toLowerCase() === requested.toLowerCase()
        );
        if (db.hasRegisteredUser(reqKey) || collidesOnline) {
          username = `Invitado_${id}`;
        } else {
          username = requested;
        }
      }

      const character = VALID_CHARS.has(msg.character) ? msg.character : 'heroine';
      const sceneId = VALID_SCENES.has(msg.sceneId) ? msg.sceneId : 'town';

      // Only an authenticated session for the SAME userId may supersede an existing connection
      if (session) {
        for (const [oldId, oldPlayer] of players.entries()) {
          if (oldPlayer.userId === session.user_id) {
            duelManager.handleDisconnect(oldId);
            players.delete(oldId);
            broadcastAll({ type: 'player_leave', id: oldId }, oldId);
            try { oldPlayer.ws.close(1000, 'Replaced by new session'); } catch {}
          }
        }
      }

      const dbGuild = session ? db.getGuildByUser(session.user_id) : null;
      const guestSpec = (!dbGuild && typeof msg.guildStyle === 'string' && GUILD_BY_KEY[msg.guildStyle])
        ? GUILD_BY_KEY[msg.guildStyle]
        : null;
      const initStyle = dbGuild ? getGuildStyleSpec(dbGuild.style).style : (guestSpec ? guestSpec.style : 'orthodox');
      const initGuildKey = dbGuild ? (dbGuild.guild_key || '') : (guestSpec ? guestSpec.key : '');
      const initGuildTag = dbGuild ? (dbGuild.tag || '') : (guestSpec ? guestSpec.tag : '');
      const initGuildName = dbGuild ? (dbGuild.name || '') : (guestSpec ? guestSpec.name : '');

      me = {
        id,
        ws,
        userId: session ? session.user_id : null,
        sessionHash: session ? hashSessionToken(msg.token) : null,
        authenticated: Boolean(session),
        username,
        character,
        sceneId,
        lastBroadcastScene: sceneId,
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(DOJO_SCENES.has(sceneId) ? 256 : 112, msg.x)) : 44,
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
        guildKey: initGuildKey,
        guildStyle: initStyle,
        guildTag: initGuildTag,
        guildName: initGuildName,
        lastMoveTs: Date.now(),
        dirty: false,
        lastSnapshotSig: '',
      };

      players.set(id, me);
      sendJSON(ws, {
        type: 'welcome',
        id,
        username: me.username,
        authenticated: me.authenticated,
        guild: dbGuild || (guestSpec ? { guild_key: guestSpec.key, name: guestSpec.name, tag: guestSpec.tag, style: guestSpec.style, dojo_scene: guestSpec.dojoScene } : null),
        players: Array.from(players.values()).map(publicPlayer),
      });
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

      const maxSceneX = DOJO_SCENES.has(me.sceneId) ? 256 : 112;
      let nextX = Number.isFinite(msg.x) ? Math.max(0, Math.min(maxSceneX, msg.x)) : me.x;
      let nextY = Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y;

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

      const sig = `${me.sceneId}|${me.character}|${me.x}|${me.y}|${me.facing}|${me.viewMode}|${me.moving}|${me.onGround}|${me.walkFrame}|${me.sprinting}|${me.action}|${me.combatGuard}|${me.blocking}|${me.guardMoveDir}|${me.outfit}|${me.guildStyle}|${me.guildTag}`;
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

    if (msg.type === 'duel_decline') {
      duelManager.decline(me, players.get(msg.fromId));
      return;
    }

    if (msg.type === 'set_guild_style') {
      const key = sanitizeText(msg.guildKey || msg.style, 24).toLowerCase();
      const spec = GUILD_BY_KEY[key];
      if (!spec) return;
      if (me.userId) {
        try {
          const g = db.joinGuild(me.userId, spec.key);
          me.guildKey = g.guild_key || spec.key;
          me.guildStyle = getGuildStyleSpec(g.style).style;
          me.guildTag = g.tag || spec.tag;
          me.guildName = g.name || spec.name;
          me.dirty = true;
          sendJSON(ws, { type: 'guild_updated', guild: g });
        } catch (err) {
          sendJSON(ws, { type: 'duel_error', error: err.message });
        }
      } else {
        me.guildKey = spec.key;
        me.guildStyle = spec.style;
        me.guildTag = spec.tag;
        me.guildName = spec.name;
        me.dirty = true;
        sendJSON(ws, {
          type: 'guild_updated',
          guild: { guild_key: spec.key, name: spec.name, tag: spec.tag, style: spec.style, dojo_scene: spec.dojoScene },
        });
      }
      return;
    }

    if (msg.type === 'combat_input') {
      duelManager.handleCombatInput(me, msg);
      return;
    }

    if (msg.type === 'social_invite') {
      const target = players.get(msg.targetId);
      const actionId = sanitizeText(msg.actionId, 24);
      if (target && target.id !== me.id && target.sceneId === me.sceneId && VALID_ACTIONS.has(actionId)) {
        pendingSocialInvites.set(`${me.id}->${target.id}`, {
          actionId,
          sceneId: me.sceneId,
          expiresAt: Date.now() + SOCIAL_INVITE_TTL_MS,
        });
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
      const invKey = `${msg.fromId}->${me.id}`;
      const pending = pendingSocialInvites.get(invKey);
      if (
        !pending ||
        pending.expiresAt < Date.now() ||
        pending.actionId !== actionId ||
        !initiator ||
        initiator.sceneId !== me.sceneId ||
        pending.sceneId !== me.sceneId ||
        !VALID_ACTIONS.has(actionId)
      ) {
        pendingSocialInvites.delete(invKey);
        return;
      }
      pendingSocialInvites.delete(invKey);
      const centerX = Math.max(14, Math.min(98, (initiator.x + me.x) / 2));
      const startMsg = { type: 'social_start', aId: initiator.id, bId: me.id, actionId, centerX };
      sendJSON(initiator.ws, startMsg);
      sendJSON(me.ws, startMsg);
      return;
    }

    if (msg.type === 'dummy_hit') {
      if (!fxBucket.consume(1)) return;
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
      if (!fxBucket.consume(1)) return;
      const kind = sanitizeText(msg.kind, 16).toLowerCase();
      if (!VALID_FX_KINDS.has(kind)) return;
      broadcastScene(me.sceneId, {
        type: 'fx',
        fromId: me.id,
        sceneId: me.sceneId,
        x: Number.isFinite(msg.x) ? Math.max(0, Math.min(DOJO_SCENES.has(me.sceneId) ? 256 : 112, msg.x)) : me.x,
        y: Number.isFinite(msg.y) ? Math.max(0, Math.min(64, msg.y)) : me.y,
        kind,
        count: Number.isInteger(msg.count) ? Math.max(1, Math.min(12, msg.count)) : 5,
      }, me.id);
    }
  });

  ws.on('close', () => {
    clearTimeout(joinTimer);
    const cur = wsConnByIp.get(clientIp) || 1;
    if (cur <= 1) wsConnByIp.delete(clientIp);
    else wsConnByIp.set(clientIp, cur - 1);

    if (!me) return;
    // Purge pending social invites involving disconnected player
    for (const key of Array.from(pendingSocialInvites.keys())) {
      if (key.startsWith(`${me.id}->`) || key.endsWith(`->${me.id}`)) {
        pendingSocialInvites.delete(key);
      }
    }
    duelManager.handleDisconnect(me.id);
    players.delete(me.id);
    broadcastAll({ type: 'player_leave', id: me.id }, me.id);
  });
});

// Master 20 Hz tick loop
const tickTimer = setInterval(() => {
  const now = Date.now();
  duelManager.tick(now);

  const dirtyByScene = new Map();
  for (const p of players.values()) {
    if (!p.dirty) continue;
    p.dirty = false;

    const pub = publicPlayer(p);
    if (p.lastBroadcastScene !== p.sceneId) {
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

// 15 s heartbeat, rate-limiter cleanup & periodic session pruning
const heartbeatTimer = setInterval(() => {
  const now = Date.now();
  for (const rl of ALL_RATE_LIMITERS) rl.cleanup();
  for (const [key, inv] of pendingSocialInvites.entries()) {
    if (inv.expiresAt <= now) pendingSocialInvites.delete(key);
  }
  heartbeatCycles++;
  if (heartbeatCycles % 60 === 0) {
    try { db.pruneExpiredSessions(); } catch {}
  }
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

  // Refund any escrowed duel wagers before terminating connections
  duelManager.refundAllOnShutdown();

  broadcastAll({ type: 'server_restarting', reconnectMs: 3000 });

  for (const ws of wss.clients) {
    try { ws.close(1012, 'Server restarting'); } catch {}
  }

  server.close(() => {
    db.checkpointAndClose();
    logger.info('server_shutdown_complete', { signal });
    process.exit(0);
  });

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
  logger.info('server_started', { host: HOST, port: PORT, dbPath: db.dbPath, trustProxy: TRUST_PROXY });
});
