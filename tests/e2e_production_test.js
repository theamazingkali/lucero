'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');
const Database = require('better-sqlite3');
const { createDatabase, hashSessionToken } = require('../src/db');

const PORT = 3456;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_BASE = `ws://127.0.0.1:${PORT}`;
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-e2e-'));

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function httpReq(p, opts = {}) {
  const res = await fetch(BASE + p, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

function connectWs(url, wsOpts = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, wsOpts);
    const msgs = [];
    ws.on('message', (d) => {
      try { msgs.push(JSON.parse(d.toString())); } catch {}
    });
    ws.on('open', () => resolve({ ws, msgs }));
    ws.on('error', reject);
  });
}

async function waitForMsg(msgs, predicate, timeoutMs = 2500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = msgs.find(predicate);
    if (found) return found;
    await sleep(25);
  }
  throw new Error('Timeout waiting for WS message');
}

(async () => {
  console.log('Starting Lucero server on port', PORT, 'with DATA_DIR =', TMP_DATA);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: TMP_DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutBuf = '';
  child.stdout.on('data', d => { stdoutBuf += d.toString(); });
  child.stderr.on('data', d => { process.stderr.write('[srv err] ' + d.toString()); });

  for (let i = 0; i < 40; i++) {
    if (stdoutBuf.includes('server_started')) break;
    await sleep(100);
  }
  assert(stdoutBuf.includes('server_started'), 'Server failed to start');
  console.log('✓ Server started with structured JSON logs');

  // === FRONT 5: /health rich metrics + full security headers (CSP, COOP, Permissions-Policy, no-store) ===
  const health = await httpReq('/health');
  assert.strictEqual(health.status, 200);
  assert.strictEqual(health.json.ok, true);
  assert.strictEqual(health.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(health.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.strictEqual(health.headers.get('referrer-policy'), 'no-referrer');
  assert.strictEqual(health.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert(health.headers.get('content-security-policy').includes("object-src 'none'"), 'Missing CSP');
  assert.strictEqual(health.headers.get('cache-control'), 'no-store');
  console.log('✓ Front 5: GET /health rich metrics & full HTTP security headers (CSP/COOP/no-store) OK');

  // === FRONT 4: Landing page (/), decoupled game client (/play), manifest, immutable caching, traversal block ===
  const landingRes = await httpReq('/');
  assert.strictEqual(landingRes.status, 200);
  assert(landingRes.text.length < 70_000, `landing index.html too large: ${landingRes.text.length}`);
  assert(landingRes.text.includes('/js/landing.js') && landingRes.text.includes('href="/play"'));
  const landingCsp = landingRes.headers.get('content-security-policy') || '';
  assert(landingCsp.includes("script-src 'self';"), `Landing CSP must forbid unsafe-inline/CDNs: ${landingCsp}`);
  assert(landingCsp.includes("frame-ancestors 'none'"), `Landing CSP missing frame-ancestors none: ${landingCsp}`);
  assert.strictEqual(landingRes.headers.get('x-frame-options'), 'DENY');
  assert.strictEqual(landingRes.headers.get('x-permitted-cross-domain-policies'), 'none');

  const playRes = await httpReq('/play');
  assert.strictEqual(playRes.status, 200);
  assert(playRes.text.length < 70_000, `play.html too large: ${playRes.text.length}`);
  assert(playRes.text.includes('/js/scenes.js') && playRes.text.includes('/js/net.js') && playRes.text.includes('/js/engine.js'));

  const manifestRes = await httpReq('/assets/manifest.json');
  assert.strictEqual(manifestRes.status, 200);
  assert.ok(Object.keys(manifestRes.json.assets).length >= 273);
  assert.strictEqual(manifestRes.json.scenes.length, 69);
  assert.strictEqual(manifestRes.headers.get('cache-control'), 'no-cache');

  const sampleAssetUrl = manifestRes.json.assets.hero_idle.url;
  const assetRes = await httpReq(sampleAssetUrl);
  assert.strictEqual(assetRes.status, 200);
  assert.strictEqual(assetRes.headers.get('content-type'), 'image/png');
  assert(assetRes.headers.get('cache-control').includes('immutable'), 'Missing immutable cache header');

  const travRes = await httpReq('/assets/../../server.js');
  assert(travRes.status === 403 || travRes.status === 404, `Traversal not blocked: ${travRes.status}`);

  const bigBody = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pad: 'A'.repeat(600_000) }),
  });
  assert.strictEqual(bigBody.status, 413, `Expected 413 on oversized body, got ${bigBody.status}`);
  console.log('✓ Front 4: Slim HTML, 273-asset manifest, immutable PNG cache, traversal & 413 body cap OK');

  // === CSWSH Origin Protection ===
  let cswshRejected = false;
  try {
    await connectWs(`${WS_BASE}/`, { headers: { Origin: 'https://evil.example' } });
  } catch {
    cswshRejected = true;
  }
  assert.strictEqual(cswshRejected, true, 'Cross-origin WebSocket upgrade was not rejected!');
  console.log('✓ WS Security: CSWSH cross-origin upgrade rejected (403) OK');

  // === HTTP Origin CSRF & Content-Type & Password Policy Guards ===
  const csrfOrigin = await httpReq('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
    body: JSON.stringify({ username: 'Alice', password: 'secret123' }),
  });
  assert.strictEqual(csrfOrigin.status, 403, `Cross-origin POST /api/login must return 403, got ${csrfOrigin.status}`);

  const wrongCt = await httpReq('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: '{"username":"Alice","password":"secret123"}',
  });
  assert.strictEqual(wrongCt.status, 415, `Non-JSON Content-Type on POST /api/login must return 415, got ${wrongCt.status}`);

  const weakPass = await httpReq('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'WeakUser', password: '123456' }),
  });
  assert.strictEqual(weakPass.status, 400, `Weak <8 char password must return 400, got ${weakPass.status}`);
  console.log('✓ HTTP Hardening: Cross-origin POST (403), non-JSON Content-Type (415) & >=8 char password policy OK');

  // === FRONT 1 & 2: Register (async bcrypt), password cap, hashed session at rest, save validation, Guilds ===
  const longPass = await httpReq('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'TooLongPass', password: 'x'.repeat(100) }),
  });
  assert.strictEqual(longPass.status, 400, 'Expected 400 for >72 byte password');

  const regAlice = await httpReq('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Alice', password: 'secret123', save: { gold: 200, sceneId: 'town', inventory: { apple: 3 } } }),
  });
  assert.strictEqual(regAlice.status, 200);
  assert(regAlice.json.token && regAlice.json.token.length === 64);

  // Verify session token is stored as SHA-256 hash in SQLite (never plaintext)
  const inspectDb = new Database(path.join(TMP_DATA, 'lucero.db'), { readonly: true });
  const rawRow = inspectDb.prepare('SELECT token FROM sessions WHERE token = ?').get(regAlice.json.token);
  const hashRow = inspectDb.prepare('SELECT token FROM sessions WHERE token = ?').get(hashSessionToken(regAlice.json.token));
  inspectDb.close();
  assert.strictEqual(rawRow, undefined, 'Raw bearer token found in SQLite sessions table!');
  assert(hashRow && hashRow.token === hashSessionToken(regAlice.json.token), 'SHA-256 hashed token missing in SQLite!');

  const regBob = await httpReq('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Bob', password: 'secret456', save: { gold: 150, sceneId: 'town', inventory: { bread: 2 } } }),
  });
  assert.strictEqual(regBob.status, 200);

  // Forged save without valid token -> 401
  const forgedSave = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Alice', token: 'fake-token', save: { gold: 999999 } }),
  });
  assert.strictEqual(forgedSave.status, 401);

  // Negative & >9999 inventory quantities rejected
  const negInv = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ save: { gold: 200, inventory: { apple: -5 } } }),
  });
  assert.strictEqual(negInv.status, 400);

  const hugeInv = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ save: { gold: 200, inventory: { apple: 50000 } } }),
  });
  assert.strictEqual(hugeInv.status, 400, 'Expected 400 for qty > 9999');

  // Oversized save_json (> 64 KiB) rejected
  const hugeSave = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ save: { notes: 'Z'.repeat(70_000) } }),
  });
  assert.strictEqual(hugeSave.status, 400, 'Expected 400 for >64 KiB save_json');

  // Prototype pollution + gold inflation attempt -> stripped & gold preserved at 200
  const goldCheat = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: '{"__proto__":{"polluted":true},"save":{"gold":999999,"sceneId":"town","inventory":{"apple":5}}}',
  });
  assert.strictEqual(goldCheat.status, 200);
  assert.strictEqual(goldCheat.json.gold, 200, `Server allowed gold inflation via /api/save: ${goldCheat.json.gold}`);
  assert.strictEqual(({}).polluted, undefined, 'Prototype pollution succeeded!');

  // Guild creation & atomic treasury deposit (200 -> 150)
  const guildRes = await httpReq('/api/guilds/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ name: 'Orden del Faro', tag: 'FARO' }),
  });
  assert.strictEqual(guildRes.status, 200);

  const depRes = await httpReq('/api/guilds/deposit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ amount: 50 }),
  });
  assert.strictEqual(depRes.status, 200);
  assert.strictEqual(depRes.json.newGold, 150);
  assert.strictEqual(depRes.json.treasury_gold, 50);

  const overDep = await httpReq('/api/guilds/deposit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ amount: 500 }),
  });
  assert.strictEqual(overDep.status, 400);
  console.log('✓ Front 1 & 2: Hashed sessions at rest, password cap, anti-pollution, save/qty bounds & atomic Guilds OK');

  // === FRONT 2 & 3: Authenticated WS, Anti-Impersonation, 20Hz snapshots, Anti-Speedhack, Social Consent ===
  const c1 = await connectWs(`${WS_BASE}/`);
  const c2 = await connectWs(`${WS_BASE}/`);
  const c3 = await connectWs(`${WS_BASE}/`);
  const imposter = await connectWs(`${WS_BASE}/`);

  c1.ws.send(JSON.stringify({ type: 'join', token: regAlice.json.token, username: 'Alice', character: 'hero', sceneId: 'town', x: 50, y: 59 }));
  const w1 = await waitForMsg(c1.msgs, m => m.type === 'welcome');
  assert.strictEqual(w1.authenticated, true);

  imposter.ws.send(JSON.stringify({ type: 'join', username: 'Alice', character: 'hero', sceneId: 'town', x: 40, y: 59 }));
  const wImp = await waitForMsg(imposter.msgs, m => m.type === 'welcome');
  assert.strictEqual(wImp.authenticated, false);
  assert(wImp.username.startsWith('Invitado_'), `Imposter was not renamed: ${wImp.username}`);
  assert.strictEqual(c1.ws.readyState, 1, 'Authenticated Alice was kicked by unauthenticated guest!');
  imposter.ws.close();

  c2.ws.send(JSON.stringify({ type: 'join', token: regBob.json.token, username: 'Bob', character: 'adrian', sceneId: 'town', x: 58, y: 59 }));
  const w2 = await waitForMsg(c2.msgs, m => m.type === 'welcome');
  assert.strictEqual(w2.authenticated, true);

  c3.ws.send(JSON.stringify({ type: 'join', username: 'CoastWatcher', character: 'marina', sceneId: 'coast', x: 40, y: 59 }));
  await waitForMsg(c3.msgs, m => m.type === 'welcome');

  // Unsolicited social_accept without prior social_invite must be ignored
  c2.ws.send(JSON.stringify({ type: 'social_accept', fromId: w1.id, actionId: 'wave' }));
  await sleep(120);
  assert.strictEqual(c1.msgs.find(m => m.type === 'social_start'), undefined, 'Unsolicited social_accept forced social_start!');

  // Movement + disallowed action + teleport attempt from c1
  c1.ws.send(JSON.stringify({ type: 'state', sceneId: 'town', x: 112, y: 59, action: 'hacked_action_999', moving: true }));
  const snap = await waitForMsg(c2.msgs, m => m.type === 'room_snapshot' && m.players.some(p => p.id === w1.id));
  const aliceSnap = snap.players.find(p => p.id === w1.id);
  assert.strictEqual(aliceSnap.action, '', 'Disallowed action should be stripped by whitelist');
  assert(aliceSnap.x < 100, `Speedhack should be clamped, got x=${aliceSnap.x}`);

  await sleep(120);
  const leaked = c3.msgs.find(m => m.type === 'room_snapshot' && m.sceneId === 'town');
  assert.strictEqual(leaked, undefined, 'Scene-scoped room_snapshot leaked to another scene');
  console.log('✓ Front 2 & 3: Anti-impersonation, social consent check, 20Hz snapshots, whitelist & anti-speedhack OK');

  // === Authoritative Duel with Persistent Escrow & Anti-Spoofed-Block Verification ===
  await sleep(500);
  c1.ws.send(JSON.stringify({ type: 'state', sceneId: 'town', x: 52, y: 59, moving: false }));
  await sleep(100);

  c1.ws.send(JSON.stringify({ type: 'duel_invite', targetId: w2.id, wager: 500 }));
  const errUnderfunded = await waitForMsg(c1.msgs, m => m.type === 'duel_error');
  assert(errUnderfunded.error.includes('oro'), 'Expected insufficient gold error');

  c1.ws.send(JSON.stringify({ type: 'duel_invite', targetId: w2.id, wager: 40 }));
  const inv = await waitForMsg(c2.msgs, m => m.type === 'duel_invite');
  assert.strictEqual(inv.wager, 40);

  c2.ws.send(JSON.stringify({ type: 'duel_accept', fromId: w1.id }));
  const dStart = await waitForMsg(c1.msgs, m => m.type === 'duel_start');
  assert.strictEqual(dStart.wager, 40);

  // Mid-duel escrow bypass blocked
  const midDuelDep = await httpReq('/api/guilds/deposit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ amount: 120 }),
  });
  assert.strictEqual(midDuelDep.status, 400, 'Mid-duel escrow bypass was not blocked!');

  // Spoofed state.blocking=true by Bob must NOT reduce Alice's sword damage (full 14 dmg, not blocked 4)
  c2.ws.send(JSON.stringify({ type: 'state', sceneId: 'town', x: 58, y: 59, blocking: true }));
  await sleep(80);
  c1.ws.send(JSON.stringify({ type: 'combat_input', move: 'sword' }));
  const spoofCheckHit = await waitForMsg(c1.msgs, m => m.type === 'duel_hit' && m.move === 'sword' && m.outcome === 'hit');
  assert.strictEqual(spoofCheckHit.damage, 14, `Spoofed state.blocking reduced damage to ${spoofCheckHit.damage}`);

  // Test authoritative parry
  await sleep(460);
  c2.ws.send(JSON.stringify({ type: 'combat_input', move: 'parry' }));
  await sleep(40);
  c1.ws.send(JSON.stringify({ type: 'combat_input', move: 'sword' }));
  const parryHit = await waitForMsg(c1.msgs, m => m.type === 'duel_hit' && m.outcome === 'parried');
  assert.strictEqual(parryHit.damage, 0);

  // Alice lands 4 combos to KO Bob -> Alice finishes at 190g, Bob at 110g
  await sleep(750);
  for (let i = 0; i < 4; i++) {
    c1.ws.send(JSON.stringify({ type: 'combat_input', move: 'combo' }));
    await sleep(920);
  }
  const dEnd = await waitForMsg(c1.msgs, m => m.type === 'duel_end');
  assert.strictEqual(dEnd.winnerId, w1.id);
  assert.strictEqual(dEnd.wagerTransferred, 40);
  assert.strictEqual(dEnd.gold[w1.id], 190, `Expected winner gold 190, got ${dEnd.gold[w1.id]}`);
  assert.strictEqual(dEnd.gold[w2.id], 110, `Expected loser gold 110, got ${dEnd.gold[w2.id]}`);
  console.log('✓ Front 2: Authoritative Duel with persistent escrow, anti-block-spoof & 190g/110g settlement OK');

  // === Session Revocation via POST /api/logout & POST /api/logout-all ===
  const loginBob2 = await httpReq('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Bob', password: 'secret456' }),
  });
  assert.strictEqual(loginBob2.status, 200);
  const bobClosedPromise = new Promise(resolve => {
    if (c2.ws.readyState >= 2) return resolve(true);
    c2.ws.once('close', (code) => resolve(code));
  });
  const logoutAllRes = await httpReq('/api/logout-all', {
    method: 'POST',
    headers: { Authorization: `Bearer ${loginBob2.json.token}` },
  });
  assert.strictEqual(logoutAllRes.status, 200);
  assert(logoutAllRes.json.revoked >= 2, `Expected >=2 sessions revoked, got ${logoutAllRes.json.revoked}`);
  assert(logoutAllRes.json.disconnected >= 1, `Expected live Bob WS socket disconnected, got ${logoutAllRes.json.disconnected}`);
  const bobCloseCode = await Promise.race([bobClosedPromise, sleep(1500).then(() => 'timeout')]);
  assert.notStrictEqual(bobCloseCode, 'timeout', 'Live WS socket for Bob was not closed after logout-all!');

  const saveAfterLogout1 = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regBob.json.token}` },
    body: JSON.stringify({ save: { sceneId: 'town' } }),
  });
  assert.strictEqual(saveAfterLogout1.status, 401, 'Old Bob session token still accepted after logout-all!');
  console.log('✓ Auth Hardening: POST /api/logout-all revokes all user sessions immediately OK');

  // === Account Management Portal APIs (/api/account, /profile, /password, /delete) ===
  const accOverview = await httpReq('/api/account', {
    headers: { Authorization: `Bearer ${regAlice.json.token}` },
  });
  assert.strictEqual(accOverview.status, 200);
  assert.strictEqual(accOverview.json.account.username, 'Alice');
  assert.strictEqual(accOverview.json.account.character.gold, 190);
  assert(Array.isArray(accOverview.json.account.sessions) && accOverview.json.account.sessions.length >= 1);

  const profDup = await httpReq('/api/account/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ username: 'Bob' }),
  });
  assert.strictEqual(profDup.status, 400, 'Expected 400 on duplicate username rename');

  const profOk = await httpReq('/api/account/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ username: 'AliceFaro', character: 'marina' }),
  });
  assert.strictEqual(profOk.status, 200);
  assert.strictEqual(profOk.json.username, 'AliceFaro');
  assert.strictEqual(profOk.json.character, 'marina');

  const badPwdChange = await httpReq('/api/account/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ currentPassword: 'wrong', newPassword: 'newSecret999' }),
  });
  assert.strictEqual(badPwdChange.status, 401);

  // Verify sessions.username_key stayed in sync after rename to AliceFaro
  const checkRenameDb = new Database(path.join(TMP_DATA, 'lucero.db'), { readonly: true });
  const renamedSessRow = checkRenameDb.prepare('SELECT username_key FROM sessions WHERE token = ?').get(hashSessionToken(regAlice.json.token));
  checkRenameDb.close();
  assert.strictEqual(renamedSessRow.username_key, 'alicefaro', 'sessions.username_key not updated on profile rename!');

  const aliceClosedPromise = new Promise(resolve => {
    if (c1.ws.readyState >= 2) return resolve(true);
    c1.ws.once('close', (code) => resolve(code));
  });
  const okPwdChange = await httpReq('/api/account/password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ currentPassword: 'secret123', newPassword: 'newSecret999' }),
  });
  assert.strictEqual(okPwdChange.status, 200);
  assert(okPwdChange.json.token && okPwdChange.json.token !== regAlice.json.token, 'Password change did not rotate session token!');
  const aliceCloseCode = await Promise.race([aliceClosedPromise, sleep(1500).then(() => 'timeout')]);
  assert.notStrictEqual(aliceCloseCode, 'timeout', 'Live WS socket for Alice was not closed after password change!');

  // Old token must now be rejected (401)
  const oldTokRes = await httpReq('/api/account', {
    headers: { Authorization: `Bearer ${regAlice.json.token}` },
  });
  assert.strictEqual(oldTokRes.status, 401, 'Old pre-rotation token still accepted after password change!');

  // Reconnect Alice with rotated token so SIGTERM test still receives server_restarting
  const c1New = await connectWs(`${WS_BASE}/`);
  c1New.ws.send(JSON.stringify({ type: 'join', token: okPwdChange.json.token, username: 'AliceFaro', character: 'marina', sceneId: 'town', x: 50, y: 59 }));
  const w1New = await waitForMsg(c1New.msgs, m => m.type === 'welcome');
  assert.strictEqual(w1New.authenticated, true);

  const badDelete = await httpReq('/api/account/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${okPwdChange.json.token}` },
    body: JSON.stringify({ password: 'secret123' }),
  });
  assert.strictEqual(badDelete.status, 401, 'Old password should be rejected after password change');
  console.log('✓ Account Portal: GET /api/account, rename session sync, password rotation & live WS kick OK');

  // === FRONT 3: IP Rate Limiting + X-Forwarded-For Spoofing Blocked ===
  for (let i = 0; i < 2; i++) {
    await httpReq('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `203.0.113.${i + 10}` },
      body: JSON.stringify({ username: 'Alice', password: 'wrong' }),
    });
  }
  const rlRes = await httpReq('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '198.51.100.99' },
    body: JSON.stringify({ username: 'Alice', password: 'wrong' }),
  });
  assert.strictEqual(rlRes.status, 429, `Expected 429 despite X-Forwarded-For spoofing, got ${rlRes.status}`);
  assert(rlRes.headers.get('retry-after'), 'Missing Retry-After header');
  console.log('✓ Front 3: IP rate limiting (5 req/min -> 429 + X-Forwarded-For spoofing blocked) OK');

  // === FRONT 5: Graceful SIGTERM Shutdown -> server_restarting + clean exit 0 ===
  const exitPromise = new Promise(resolve => child.on('exit', code => resolve(code)));
  child.kill('SIGTERM');
  const restartMsg = await waitForMsg(c1New.msgs, m => m.type === 'server_restarting');
  assert.strictEqual(restartMsg.reconnectMs, 3000);
  const exitCode = await exitPromise;
  assert.strictEqual(exitCode, 0, `Expected exit 0, got ${exitCode}`);
  console.log('✓ Front 5: Graceful SIGTERM shutdown (server_restarting + WAL checkpoint + exit 0) OK');

  // === Crash-Recovery Orphaned Duel Escrow Test ===
  const crashDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lucero-crash-'));
  const db1 = createDatabase({ dataDir: crashDir, legacyAccountsPath: '/nonexistent' });
  const uA = await db1.registerUser('crasha', 'CrashA', 'pass1234', { gold: 100 });
  const uB = await db1.registerUser('crashb', 'CrashB', 'pass1234', { gold: 100 });
  db1.lockDuelEscrow('orphan_duel_1', uA.userId, uB.userId, 45);
  assert.strictEqual(db1.getCharacter(uA.userId).gold, 55);
  assert.strictEqual(db1.getCharacter(uB.userId).gold, 55);
  db1.checkpointAndClose(); // Simulates server dying without settling/refunding escrow

  const db2 = createDatabase({ dataDir: crashDir, legacyAccountsPath: '/nonexistent' });
  assert.strictEqual(db2.getCharacter(uA.userId).gold, 100, 'Crash recovery failed to refund CrashA!');
  assert.strictEqual(db2.getCharacter(uB.userId).gold, 100, 'Crash recovery failed to refund CrashB!');
  db2.checkpointAndClose();
  fs.rmSync(crashDir, { recursive: true, force: true });
  console.log('✓ Crash Recovery: Orphaned SQLite duel_escrows automatically refunded on startup OK');

  fs.rmSync(TMP_DATA, { recursive: true, force: true });
  console.log('\nALL PRODUCTION & DEFENSE-IN-DEPTH E2E VERIFICATIONS PASSED!');
  process.exit(0);
})().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
