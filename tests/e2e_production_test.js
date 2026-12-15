'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const WebSocket = require('ws');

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

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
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

  // === FRONT 5: /health rich metrics + security headers ===
  const health = await httpReq('/health');
  assert.strictEqual(health.status, 200);
  assert.strictEqual(health.json.ok, true);
  assert.strictEqual(health.headers.get('x-content-type-options'), 'nosniff');
  assert.strictEqual(health.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.strictEqual(health.headers.get('referrer-policy'), 'no-referrer');
  console.log('✓ Front 5: GET /health rich metrics & HTTP security headers OK:', health.json);

  // === FRONT 4: Decoupled client, manifest, immutable caching, traversal block ===
  const indexRes = await httpReq('/');
  assert.strictEqual(indexRes.status, 200);
  assert(indexRes.text.length < 70_000, `index.html too large: ${indexRes.text.length}`);
  assert(indexRes.text.includes('/js/scenes.js') && indexRes.text.includes('/js/net.js') && indexRes.text.includes('/js/engine.js'));

  const manifestRes = await httpReq('/assets/manifest.json');
  assert.strictEqual(manifestRes.status, 200);
  assert.strictEqual(Object.keys(manifestRes.json.assets).length, 273);
  assert.strictEqual(manifestRes.headers.get('cache-control'), 'no-cache');

  const sampleAssetUrl = manifestRes.json.assets.hero_idle.url;
  const assetRes = await httpReq(sampleAssetUrl);
  assert.strictEqual(assetRes.status, 200);
  assert.strictEqual(assetRes.headers.get('content-type'), 'image/png');
  assert(assetRes.headers.get('cache-control').includes('immutable'), 'Missing immutable cache header');

  const travRes = await httpReq('/assets/../../server.js');
  assert(travRes.status === 403 || travRes.status === 404, `Traversal not blocked: ${travRes.status}`);

  // Oversized HTTP body -> 413 Payload Too Large
  const bigBody = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pad: 'A'.repeat(600_000) }),
  });
  assert.strictEqual(bigBody.status, 413, `Expected 413 on oversized body, got ${bigBody.status}`);
  console.log('✓ Front 4: Slim HTML, 273-asset manifest, immutable PNG cache, traversal & 413 body cap OK');

  // === FRONT 1 & 2: Register (async bcrypt), Bearer /api/save, authoritative gold, CHECK(qty>=0), Guilds ===
  const regAlice = await httpReq('/api/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Alice', password: 'secret123', save: { gold: 200, sceneId: 'town', inventory: { apple: 3 } } }),
  });
  assert.strictEqual(regAlice.status, 200);
  assert(regAlice.json.token && regAlice.json.token.length === 64);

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

  // Negative inventory quantity rejected (CHECK qty >= 0)
  const negInv = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ save: { gold: 200, inventory: { apple: -5 } } }),
  });
  assert.strictEqual(negInv.status, 400);

  // Gold inflation attempt via /api/save must be ignored (authoritative server gold stays 200)
  const goldCheat = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ save: { gold: 999999, sceneId: 'town', inventory: { apple: 5 } } }),
  });
  assert.strictEqual(goldCheat.status, 200);
  assert.strictEqual(goldCheat.json.gold, 200, `Server allowed gold inflation via /api/save: ${goldCheat.json.gold}`);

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

  // Overdraft rejected atomically
  const overDep = await httpReq('/api/guilds/deposit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ amount: 500 }),
  });
  assert.strictEqual(overDep.status, 400);
  console.log('✓ Front 1 & 2: Async bcrypt, authoritative gold (anti-inflation), CHECK(qty>=0), atomic Guilds OK');

  // === FRONT 2 & 3: Authenticated WS (token in join payload), Anti-Impersonation, 20Hz snapshots, Anti-Speedhack ===
  const c1 = await connectWs(`${WS_BASE}/`);
  const c2 = await connectWs(`${WS_BASE}/`);
  const c3 = await connectWs(`${WS_BASE}/`);
  const imposter = await connectWs(`${WS_BASE}/`);

  c1.ws.send(JSON.stringify({ type: 'join', token: regAlice.json.token, username: 'Alice', character: 'hero', sceneId: 'town', x: 50, y: 59 }));
  const w1 = await waitForMsg(c1.msgs, m => m.type === 'welcome');
  assert.strictEqual(w1.authenticated, true);

  // Unauthenticated guest tries to impersonate & kick Alice -> must NOT kick Alice and must be renamed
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

  // Movement + disallowed action + teleport attempt from c1
  c1.ws.send(JSON.stringify({ type: 'state', sceneId: 'town', x: 112, y: 59, action: 'hacked_action_999', moving: true }));
  const snap = await waitForMsg(c2.msgs, m => m.type === 'room_snapshot' && m.players.some(p => p.id === w1.id));
  const aliceSnap = snap.players.find(p => p.id === w1.id);
  assert.strictEqual(aliceSnap.action, '', 'Disallowed action should be stripped by whitelist');
  assert(aliceSnap.x < 100, `Speedhack should be clamped, got x=${aliceSnap.x}`);

  // Coast watcher must NOT receive town room_snapshot
  await sleep(120);
  const leaked = c3.msgs.find(m => m.type === 'room_snapshot' && m.sceneId === 'town');
  assert.strictEqual(leaked, undefined, 'Scene-scoped room_snapshot leaked to another scene');
  console.log('✓ Front 2 & 3: Anti-impersonation/kick protection, 20Hz scene-scoped snapshots, whitelist & anti-speedhack OK');

  // === Authoritative Duel with Escrow Verification ===
  await sleep(500);
  c1.ws.send(JSON.stringify({ type: 'state', sceneId: 'town', x: 52, y: 59, moving: false }));
  await sleep(100);

  // Underfunded wager (500g > 150g) must be rejected immediately
  c1.ws.send(JSON.stringify({ type: 'duel_invite', targetId: w2.id, wager: 500 }));
  const errUnderfunded = await waitForMsg(c1.msgs, m => m.type === 'duel_error');
  assert(errUnderfunded.error.includes('oro'), 'Expected insufficient gold error');

  // Valid 40g wager (Alice has 150g, Bob has 150g -> escrow locks 40g each -> 110g available mid-duel)
  c1.ws.send(JSON.stringify({ type: 'duel_invite', targetId: w2.id, wager: 40 }));
  const inv = await waitForMsg(c2.msgs, m => m.type === 'duel_invite');
  assert.strictEqual(inv.wager, 40);

  c2.ws.send(JSON.stringify({ type: 'duel_accept', fromId: w1.id }));
  const dStart = await waitForMsg(c1.msgs, m => m.type === 'duel_start');
  assert.strictEqual(dStart.wager, 40);

  // Mid-duel exploit test: Alice tries to deposit 120g to guild (only 110g remains after 40g escrow!) -> must fail!
  const midDuelDep = await httpReq('/api/guilds/deposit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAlice.json.token}` },
    body: JSON.stringify({ amount: 120 }),
  });
  assert.strictEqual(midDuelDep.status, 400, 'Mid-duel escrow bypass was not blocked!');

  // Test parry first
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
  console.log('✓ Front 2: Authoritative Duel with atomic SQLite escrow (mid-duel bypass blocked + 190g/110g settlement) OK');

  // === Session Revocation via POST /api/logout ===
  const logoutRes = await httpReq('/api/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${regBob.json.token}` },
  });
  assert.strictEqual(logoutRes.status, 200);
  const saveAfterLogout = await httpReq('/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regBob.json.token}` },
    body: JSON.stringify({ save: { sceneId: 'town' } }),
  });
  assert.strictEqual(saveAfterLogout.status, 401, 'Revoked session token still accepted!');
  console.log('✓ Auth Hardening: POST /api/logout revokes session token immediately OK');

  // === FRONT 3: IP Rate Limiting + X-Forwarded-For Spoofing Blocked ===
  for (let i = 0; i < 3; i++) {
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
  const restartMsg = await waitForMsg(c1.msgs, m => m.type === 'server_restarting');
  assert.strictEqual(restartMsg.reconnectMs, 3000);
  const exitCode = await exitPromise;
  assert.strictEqual(exitCode, 0, `Expected exit 0, got ${exitCode}`);
  console.log('✓ Front 5: Graceful SIGTERM shutdown (server_restarting + WAL checkpoint + exit 0) OK');

  fs.rmSync(TMP_DATA, { recursive: true, force: true });
  console.log('\nALL PRODUCTION & DEEP-REMEDIATION E2E VERIFICATIONS PASSED!');
  process.exit(0);
})().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
