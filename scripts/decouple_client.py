#!/usr/bin/env python3
"""
Extracts all 273 PNGs from public/index.html ASSETS_B64 into hashed binary PNGs under
public/assets/{chars,scenes,world}/, writes public/assets/manifest.json and src/whitelist.json,
and splits the monolith into public/index.html + public/js/{scenes,net,engine}.js.
"""
import base64
import hashlib
import json
import os
import re
import shutil

ROOT = "/working_dir/c_04f77227239adf5f/repo_lucero"
INDEX_PATH = os.path.join(ROOT, "public", "index.html")
ASSETS_DIR = os.path.join(ROOT, "public", "assets")
JS_DIR = os.path.join(ROOT, "public", "js")
SRC_DIR = os.path.join(ROOT, "src")

with open(INDEX_PATH, "r", encoding="utf-8") as f:
    full_html = f.read()
lines = full_html.splitlines(keepends=True)

# 1. Extract ASSETS_B64 and write hashed binary PNGs
m_assets = re.search(r'const\s+ASSETS_B64\s*=\s*(\{.*?\});', full_html, re.S)
assert m_assets, "ASSETS_B64 not found in public/index.html"
assets_b64 = json.loads(m_assets.group(1))

m_scenes = re.search(r'const\s+SCENES\s*=\s*\{(.*?)\n\};', full_html, re.S)
assert m_scenes, "SCENES not found"
scene_keys = re.findall(r"^\s{2}([a-zA-Z0-9_]+)\s*:\s*\{", m_scenes.group(1), re.M)
scene_key_set = set(scene_keys)

# Extract SOCIAL_ACTIONS ids for server action whitelist
m_social = re.search(r'const\s+SOCIAL_ACTIONS\s*=\s*\[(.*?)\];', full_html, re.S)
social_ids = re.findall(r"id\s*:\s*['\"]([a-zA-Z0-9_]+)['\"]", m_social.group(1)) if m_social else []

# Clean and recreate assets dirs
if os.path.exists(ASSETS_DIR):
    shutil.rmtree(ASSETS_DIR)
for sub in ("chars", "scenes", "world"):
    os.makedirs(os.path.join(ASSETS_DIR, sub), exist_ok=True)
os.makedirs(JS_DIR, exist_ok=True)
os.makedirs(SRC_DIR, exist_ok=True)

char_prefixes = ("hero_", "heroine_", "marina_", "adrian_")
char_exact = {"hero", "heroine", "marina", "adrian"}

manifest = {"version": "2.1.0", "assets": {}, "scenes": sorted(scene_keys)}
total_bin_bytes = 0

for key, uri in sorted(assets_b64.items()):
    b64_part = uri.split(",", 1)[1] if "," in uri else uri
    raw = base64.b64decode(b64_part)
    total_bin_bytes += len(raw)
    digest = hashlib.sha256(raw).hexdigest()[:8]

    if key in char_exact or key.startswith(char_prefixes):
        category = "chars"
    elif key in scene_key_set:
        category = "scenes"
    else:
        category = "world"

    fname = f"{key}.{digest}.png"
    rel_url = f"/assets/{category}/{fname}"
    out_path = os.path.join(ASSETS_DIR, category, fname)
    with open(out_path, "wb") as out_f:
        out_f.write(raw)

    manifest["assets"][key] = {
        "url": rel_url,
        "category": category,
        "hash": digest,
        "bytes": len(raw),
    }

manifest_path = os.path.join(ASSETS_DIR, "manifest.json")
with open(manifest_path, "w", encoding="utf-8") as f:
    json.dump(manifest, f, separators=(",", ":"))

print(f"Extracted {len(assets_b64)} PNGs ({total_bin_bytes:,} bytes binary) -> {manifest_path}")

# 2. Build server whitelist JSON (exact scenes + all valid actions)
valid_actions = sorted(set([
    "",
    "cheer", "cook", "dance", "drink", "eat", "fish_cast", "fish_catch", "fish_pull", "fish_wait",
    "fistbump", "forage", "handshake", "highfive", "hug", "kick_front", "kick_side", "kick_spin",
    "mine", "music", "nap", "net", "pet", "read", "sit", "sit_bench", "sit_bench_down",
    "sit_bench_up", "sit_ground", "sit_ground_down", "sit_ground_up", "sleep",
    "sword_backdash", "sword_block", "sword_idle", "sword_overhead", "sword_parry",
    "sword_spin", "sword_thrust", "sword_uppercut", "sword_walk_back", "sword_walk_fwd",
    "toast", "wave",
    "emote_angry", "emote_cry", "emote_disappointed", "emote_laugh",
    "emote_shy", "emote_surprised", "emote_think",
] + social_ids))

whitelist_path = os.path.join(SRC_DIR, "whitelist.json")
with open(whitelist_path, "w", encoding="utf-8") as f:
    json.dump({"scenes": sorted(scene_keys), "actions": valid_actions}, f, indent=2)
print(f"Wrote {whitelist_path}: {len(scene_keys)} scenes, {len(valid_actions)} actions")

# 3. Split script into scenes.js, net.js, engine.js
# Find exact line indices (0-based)
script_open_idx = next(i for i, l in enumerate(lines) if l.strip() == "<script>")
script_close_idx = max(i for i, l in enumerate(lines) if l.strip() == "</script>")
assets_line_idx = next(i for i, l in enumerate(lines) if l.lstrip().startswith("const ASSETS_B64 ="))
img_loader_idx = next(i for i, l in enumerate(lines) if "// === IMAGE LOADER ===" in l)
game_state_idx = next(i for i, l in enumerate(lines) if "// === GAME STATE ===" in l)
net_start_idx = next(i for i, l in enumerate(lines) if "// === MULTIPLAYER WEBSOCKET CLIENT" in l)
scene_trans_idx = next(i for i, l in enumerate(lines) if "// === SCENE TRANSITIONS & PERSISTENCE ===" in l)

print(f"Indices: script={script_open_idx+1}..{script_close_idx+1}, assets={assets_line_idx+1}, img={img_loader_idx+1}, state={game_state_idx+1}, net={net_start_idx+1}, trans={scene_trans_idx+1}")

# 3a. public/js/scenes.js: everything between ASSETS_B64 line and IMAGE LOADER
scenes_js = "// Lucero — Static World Data (Items, Recipes, Quests, Scenes, NPCs & Audio)\n"
scenes_js += "".join(lines[assets_line_idx + 1 : img_loader_idx])
with open(os.path.join(JS_DIR, "scenes.js"), "w", encoding="utf-8") as f:
    f.write(scenes_js)

# 3b. public/js/net.js: upgraded WebSocket client with ?token=, room_snapshot, duels, & server_restarting backoff
net_js = """// Lucero — Multiplayer Network Client (Authenticated WS, Room Snapshots, Authoritative Duels & Auto-Reconnect)
const net = {
  ws: null,
  myId: null,
  connected: false,
  serverUrl: '',
  lastSync: 0,
  lastSent: '',
  reconnectAttempts: 0,
  reconnectTimer: null,
  manualDisconnect: false,

  canAutoConnect() {
    const proto = location.protocol;
    const host = location.hostname || '';
    if (proto !== 'http:' && proto !== 'https:') return false;
    if (!host || host === 'about' || host.includes('googleusercontent') || host.includes('sandbox')) return false;
    return true;
  },

  buildWsUrl(customUrl = '') {
    let u = (customUrl || '').trim();
    if (!u) {
      if (!this.canAutoConnect()) return '';
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      u = `${proto}//${location.host}`;
    } else if (!/^wss?:\\/\\//i.test(u)) {
      u = 'wss://' + u;
    }
    if (typeof game !== 'undefined' && game.authToken) {
      const sep = u.includes('?') ? '&' : '?';
      if (!u.includes('token=')) u += `${sep}token=${encodeURIComponent(game.authToken)}`;
    }
    return u;
  },

  connect(customUrl = '') {
    this.manualDisconnect = false;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this._closeSocketOnly();
    const u = this.buildWsUrl(customUrl);
    if (!u) return;
    this.serverUrl = u;
    try {
      const ws = new WebSocket(this.serverUrl);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.reconnectAttempts = 0;
        this.lastSent = '';
        ws.send(JSON.stringify({
          type: 'join',
          username: game.username,
          character: game.character,
          sceneId: game.sceneId,
          x: game.player.x,
          y: game.player.y,
          outfit: game.wardrobe?.outfit || 'default',
          token: game.authToken || undefined
        }));
        addChatMessage('', 'Conectado al servidor del valle.', true);
        updateHUD();
      };
      ws.onmessage = (ev) => {
        try { this.handleMessage(JSON.parse(ev.data)); } catch {}
      };
      ws.onclose = () => {
        const was = this.connected;
        this.connected = false;
        this.ws = null;
        game.remotes.clear();
        if (was) addChatMessage('', 'Desconectado del servidor (reconectando...).', true);
        updateHUD();
        if (!this.manualDisconnect && this.canAutoConnect()) {
          this.scheduleReconnect();
        }
      };
      ws.onerror = () => {};
    } catch {}
  },

  scheduleReconnect(baseDelayMs = 3000) {
    if (this.reconnectTimer || this.manualDisconnect) return;
    const delay = Math.min(30000, baseDelayMs * Math.pow(1.6, this.reconnectAttempts)) + Math.floor(Math.random() * 600);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.connected && !this.manualDisconnect) this.connect();
    }, delay);
  },

  _closeSocketOnly() {
    if (this.ws) {
      try { this.ws.onclose = null; this.ws.close(); } catch {}
      this.ws = null;
    }
    this.connected = false;
    if (typeof game !== 'undefined' && game.remotes) game.remotes.clear();
  },

  disconnect() {
    this.manualDisconnect = true;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this._closeSocketOnly();
  },

  send(payload) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(payload));
  },

  syncState(force = false) {
    if (!this.connected) return;
    const now = performance.now();
    if (!force && now - this.lastSync < 60) return;
    const p = game.player;
    const isGuard = !!(game.combatGuard || (typeof combatLastTime !== 'undefined' && combatLastTime > 0 && performance.now() - combatLastTime < 4500));
    const payload = {
      type: 'state',
      sceneId: game.sceneId,
      character: game.character,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      facing: p.facing,
      viewMode: p.viewMode,
      moving: p.moving,
      onGround: p.onGround,
      walkFrame: p.walkFrame,
      sprinting: !!p.sprinting,
      action: p.action || '',
      actionDur: p.action ? Math.round((p.actionDur || 0) * 100) / 100 : 0,
      actionTimer: p.action ? Math.round((p.actionTimer || 0) * 100) / 100 : 0,
      combatGuard: isGuard,
      blocking: !!p.blocking,
      guardMoveDir: p.guardMoveDir === -1 ? -1 : 1,
      outfit: game.wardrobe?.outfit || 'default'
    };
    const key = JSON.stringify(payload);
    if (!force && key === this.lastSent) return;
    this.lastSync = now;
    this.lastSent = key;
    this.send(payload);
  },

  sendChat(text) {
    const clean = text.trim().slice(0, 140);
    if (!clean) return;
    game.selfBubble = { text: clean, until: performance.now() + 5500 };
    if (this.connected) this.send({ type: 'chat', text: clean });
    else addChatMessage(game.username, clean, false, SCENES[game.sceneId].name);
  },

  sendSocialInvite(targetId, actionId) {
    this.send({ type: 'social_invite', targetId, actionId, sceneId: game.sceneId, x: game.player.x });
  },

  sendSocialAccept(fromId, actionId) {
    this.send({ type: 'social_accept', fromId, actionId, sceneId: game.sceneId, x: game.player.x });
  },

  sendDuelInvite(targetId, wager = 0) {
    this.send({ type: 'duel_invite', targetId, wager });
  },

  sendDuelAccept(fromId) {
    this.send({ type: 'duel_accept', fromId });
  },

  sendCombatInput(move, extra = {}) {
    if (!this.connected || !game.activeDuel) return;
    this.send({ type: 'combat_input', move, ts: Date.now(), ...extra });
  },

  _applyRemoteUpdate(msg) {
    if (!msg || msg.id === this.myId) return;
    let r = game.remotes.get(msg.id);
    if (!r) {
      r = { ...msg, tx: msg.x, ty: msg.y, bubble: null };
      game.remotes.set(msg.id, r);
      return;
    }
    const changed = r.sceneId !== msg.sceneId;
    r.sceneId = msg.sceneId;
    r.character = msg.character;
    r.tx = msg.x;
    r.ty = msg.y;
    if (changed) { r.x = msg.x; r.y = msg.y; }
    r.facing = msg.facing;
    r.viewMode = msg.viewMode;
    r.moving = msg.moving;
    r.onGround = msg.onGround;
    r.walkFrame = msg.walkFrame;
    r.sprinting = !!msg.sprinting;
    const nextAct = msg.action || null;
    const actChanged = r.action !== nextAct;
    r.action = nextAct;
    r.actionDur = Number(msg.actionDur) || (nextAct ? 2.0 : 0);
    if (!nextAct) {
      r.actionTimer = 0;
    } else if (actChanged || (Number.isFinite(msg.actionTimer) && Math.abs((r.actionTimer || 0) - msg.actionTimer) > 0.25)) {
      r.actionTimer = Number.isFinite(msg.actionTimer) && msg.actionTimer > 0 ? msg.actionTimer : r.actionDur;
    }
    r.combatGuard = !!msg.combatGuard;
    r.blocking = !!msg.blocking;
    r.guardMoveDir = msg.guardMoveDir === -1 ? -1 : 1;
    r.outfit = msg.outfit || 'default';
  },

  handleMessage(msg) {
    if (msg.type === 'welcome') {
      this.myId = msg.id;
      game.remotes.clear();
      (msg.players || []).forEach(pl => {
        if (pl.id !== this.myId) game.remotes.set(pl.id, { ...pl, tx: pl.x, ty: pl.y, bubble: null });
      });
      updateHUD();
    } else if (msg.type === 'player_join' && msg.player && msg.player.id !== this.myId) {
      const pl = msg.player;
      game.remotes.set(pl.id, { ...pl, tx: pl.x, ty: pl.y, bubble: null });
      addChatMessage('', `${pl.username} llegó al valle.`, true);
      updateHUD();
    } else if (msg.type === 'room_snapshot') {
      if (Array.isArray(msg.players)) {
        for (const pl of msg.players) this._applyRemoteUpdate(pl);
      }
    } else if (msg.type === 'player_state') {
      this._applyRemoteUpdate(msg);
    } else if (msg.type === 'player_leave') {
      const r = game.remotes.get(msg.id);
      if (r) {
        addChatMessage('', `${r.username} salió del valle.`, true);
        game.remotes.delete(msg.id);
        updateHUD();
      }
    } else if (msg.type === 'server_restarting') {
      addChatMessage('', 'El servidor se está actualizando. Guardando progreso y reconectando...', true);
      if (typeof saveProgress === 'function') saveProgress();
      this.reconnectAttempts = 0;
      this._closeSocketOnly();
      this.scheduleReconnect(Number(msg.reconnectMs) || 3000);
    } else if (msg.type === 'duel_invite') {
      game.pendingDuelInvite = { fromId: msg.fromId, fromName: msg.fromName, wager: msg.wager || 0, expiresAt: performance.now() + 15000 };
      audio.blip(true);
      const wagerTxt = msg.wager > 0 ? ` (${msg.wager} oro)` : '';
      addChatMessage('', `${msg.fromName} te desafía a un duelo${wagerTxt}.`, true);
    } else if (msg.type === 'duel_start') {
      if (msg.p1?.id === this.myId || msg.p2?.id === this.myId) {
        game.activeDuel = { duelId: msg.duelId, p1: msg.p1, p2: msg.p2, wager: msg.wager || 0 };
        game.combatGuard = true;
      }
      addChatMessage('', `¡Duelo iniciado: ${msg.p1?.username} vs ${msg.p2?.username}!`, true);
    } else if (msg.type === 'duel_hit') {
      if (game.activeDuel && game.activeDuel.duelId === msg.duelId) {
        game.activeDuel.hp = msg.hp;
        game.activeDuel.stamina = msg.stamina;
      }
      if (msg.outcome === 'hit' || msg.outcome === 'blocked') audio.hitImpact(msg.move === 'combo');
      else if (msg.outcome === 'parried') audio.blip(true);
    } else if (msg.type === 'duel_end') {
      if (game.activeDuel && game.activeDuel.duelId === msg.duelId) game.activeDuel = null;
      const wagerTxt = msg.wagerTransferred > 0 ? ` (+${msg.wagerTransferred} oro)` : '';
      addChatMessage('', `Duelo finalizado — Ganador: ${msg.winnerName || 'Empate'}${wagerTxt}.`, true);
    } else if (msg.type === 'duel_error') {
      addChatMessage('', msg.error || 'No se pudo iniciar el duelo.', true);
    } else if (msg.type === 'chat') {
      const z = SCENES[msg.sceneId] ? SCENES[msg.sceneId].name : '';
      addChatMessage(msg.username, msg.text, false, z);
      if (msg.id === this.myId) game.selfBubble = { text: msg.text, until: performance.now() + 5500 };
      else { const r = game.remotes.get(msg.id); if (r) r.bubble = { text: msg.text, until: performance.now() + 5500 }; }
    } else if (msg.type === 'dummy_hit' && msg.sceneId === game.sceneId) {
      const dm = game.trainingDummies && game.trainingDummies[game.sceneId];
      if (dm) {
        dm.dir = msg.dir === -1 ? -1 : 1;
        dm.recoil = msg.heavy ? 0.56 : 0.42;
        dm.hits = (dm.comboTimer > 0 ? dm.hits : 0) + 1;
        dm.comboTimer = 2.4;
        audio.hitImpact(!!msg.heavy);
        const yPos = Number.isFinite(msg.y) ? msg.y : (SCENES[game.sceneId]?.groundY || 56);
        spawnFx(dm.x, yPos - 10, 'straw', msg.heavy ? 8 : 5);
        spawnFx(dm.x, yPos - 12, 'spark', msg.heavy ? 6 : 4);
      }
    } else if (msg.type === 'fx' && msg.sceneId === game.sceneId) {
      spawnFx(msg.x, msg.y, msg.kind, msg.count || 5);
    } else if (msg.type === 'social_invite') {
      const act = SOCIAL_ACTIONS.find(a => a.id === msg.actionId);
      if (act) {
        game.pendingInvite = { fromId: msg.fromId, fromName: msg.fromName, actionId: msg.actionId, x: msg.x, expiresAt: performance.now() + 9000 };
        audio.blip(true);
        showInviteBanner(`${msg.fromName} te invita a: ${act.name} — Pulsa [R] para aceptar`);
      }
    } else if (msg.type === 'social_start') {
      const act = SOCIAL_ACTIONS.find(a => a.id === msg.actionId);
      if (!act) return;
      if (msg.aId === this.myId || msg.bId === this.myId) {
        const partnerId = msg.aId === this.myId ? msg.bId : msg.aId;
        const partner = game.remotes.get(partnerId);
        const side = msg.aId === this.myId ? -1 : 1;
        const halfD = SYNC_HALF_DIST[act.id] || 5.0;
        game.player.x = Math.max(10, Math.min(W - 10, msg.centerX + side * halfD));
        game.player.facing = side === -1 ? 1 : -1;
        if (partner) {
          partner.x = Math.max(10, Math.min(W - 10, msg.centerX - side * halfD));
          partner.facing = -game.player.facing;
          partner.action = act.id;
          partner.actionTimer = act.dur;
          partner.actionDur = act.dur;
        }
        executeSocialAction(act, partner ? partner.username : 'Viajero');
      }
    }
  }
};
"""
with open(os.path.join(JS_DIR, "net.js"), "w", encoding="utf-8") as f:
    f.write(net_js)

# 3c. public/js/engine.js: Lazy-loading manifest loader + 10-scene LRU cache + rest of game engine
lazy_loader_js = """// Lucero — Asset Manifest Loader (Lazy Scene Loading + 10-Scene LRU Cache) & Core Engine
const images = {};
let assetManifest = null;
const SCENE_LRU_MAX = 10;
const sceneLruOrder = [];
const pendingSceneLoads = new Map();

function touchSceneLru(sceneId) {
  const idx = sceneLruOrder.indexOf(sceneId);
  if (idx !== -1) sceneLruOrder.splice(idx, 1);
  sceneLruOrder.push(sceneId);
  while (sceneLruOrder.length > SCENE_LRU_MAX) {
    const oldest = sceneLruOrder.shift();
    if (oldest && oldest !== (typeof game !== 'undefined' ? game.sceneId : null)) {
      delete images[oldest];
    }
  }
}

function ensureSceneLoaded(sceneId) {
  if (!sceneId || !assetManifest || !assetManifest.assets) return Promise.resolve();
  const entry = assetManifest.assets[sceneId];
  if (!entry) return Promise.resolve();
  if (images[sceneId] && images[sceneId].complete && images[sceneId].naturalWidth > 0) {
    touchSceneLru(sceneId);
    return Promise.resolve(images[sceneId]);
  }
  if (pendingSceneLoads.has(sceneId)) return pendingSceneLoads.get(sceneId);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => {
      pendingSceneLoads.delete(sceneId);
      touchSceneLru(sceneId);
      resolve(img);
    };
    img.src = entry.url;
    images[sceneId] = img;
  });
  pendingSceneLoads.set(sceneId, p);
  return p;
}

function loadAllImages(onReady) {
  fetch('/assets/manifest.json', { cache: 'no-cache' })
    .then(r => r.json())
    .then(manifest => {
      assetManifest = manifest;
      const initialScene = (typeof game !== 'undefined' && game.sceneId) ? game.sceneId : 'town';
      const initialEntries = Object.entries(manifest.assets).filter(([key, meta]) => {
        return meta.category !== 'scenes' || key === initialScene;
      });
      let loaded = 0;
      const total = initialEntries.length;
      if (total === 0) { onReady(); return; }
      for (const [key, meta] of initialEntries) {
        const img = new Image();
        img.onload = img.onerror = () => {
          loaded++;
          if (meta.category === 'scenes') touchSceneLru(key);
          if (loaded === total) onReady();
        };
        img.src = meta.url;
        images[key] = img;
      }
    })
    .catch(() => onReady());
}

// === ICON CACHE (24x24 RECORTADOS DE LOS 4 ATLASES) ===
const iconCache = {};
function getIconDataURL(atlasKey, idx) {
  const k = atlasKey + '_' + idx;
  if (iconCache[k]) return iconCache[k];
  const img = images[atlasKey];
  if (!img) return '';
  const c = document.createElement('canvas');
  c.width = 24; c.height = 24;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  const col = idx % 6, row = Math.floor(idx / 6);
  g.drawImage(img, col * 24, row * 24, 24, 24, 0, 0, 24, 24);
  const url = c.toDataURL();
  iconCache[k] = url;
  return url;
}

function itemIconURL(itemId) {
  const it = ITEMS[itemId];
  return it ? getIconDataURL(it.atlas, it.idx) : '';
}

"""

engine_part1 = "".join(lines[game_state_idx : net_start_idx])
engine_part2 = "".join(lines[scene_trans_idx : script_close_idx])

# Hook lazy loading into startTransition, applyScene, and applySaveSnapshot
engine_part2 = engine_part2.replace(
    "function startTransition(targetSceneId, spawnX, kind='walk') {\n  if (game.fadeDir !== 0) return;",
    "function startTransition(targetSceneId, spawnX, kind='walk') {\n  if (game.fadeDir !== 0) return;\n  ensureSceneLoaded(targetSceneId);"
)
engine_part2 = engine_part2.replace(
    "function applyScene(sceneId, spawnX) {\n  game.sceneId = sceneId;",
    "function applyScene(sceneId, spawnX) {\n  ensureSceneLoaded(sceneId);\n  game.sceneId = sceneId;"
)
engine_part2 = engine_part2.replace(
    "game.sceneId = (src.sceneId && SCENES[src.sceneId]) ? src.sceneId : 'town';",
    "game.sceneId = (src.sceneId && SCENES[src.sceneId]) ? src.sceneId : 'town';\n  ensureSceneLoaded(game.sceneId);"
)

# Send Authorization: Bearer <token> header in syncSaveToServer
engine_part2 = engine_part2.replace(
    "headers: { 'Content-Type': 'application/json' },\n      body: JSON.stringify({ username: game.username, token: game.authToken, save: snapshot })",
    "headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + game.authToken },\n      body: JSON.stringify({ username: game.username, token: game.authToken, save: snapshot })"
)

engine_js = lazy_loader_js + engine_part1 + engine_part2
with open(os.path.join(JS_DIR, "engine.js"), "w", encoding="utf-8") as f:
    f.write(engine_js)

# 3d. Rewrite slim public/index.html
slim_html = "".join(lines[:script_open_idx])
slim_html += """<script src="/js/scenes.js"></script>
<script src="/js/net.js"></script>
<script src="/js/engine.js"></script>
"""
slim_html += "".join(lines[script_close_idx + 1:])
with open(INDEX_PATH, "w", encoding="utf-8") as f:
    f.write(slim_html)

print("Split complete:")
for p in [INDEX_PATH, os.path.join(JS_DIR, "scenes.js"), os.path.join(JS_DIR, "net.js"), os.path.join(JS_DIR, "engine.js")]:
    print(f"  {os.path.relpath(p, ROOT)}: {os.path.getsize(p):,} bytes")
