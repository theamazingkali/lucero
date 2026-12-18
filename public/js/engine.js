// Alteva — Asset Manifest Loader (Lazy Scene Loading + 10-Scene LRU Cache) & Core Engine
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
      delete images[oldest + '_night'];
    }
  }
}

function clearSceneVariantCache(sceneId) {
  if (typeof sceneVariantCache === 'undefined') return;
  const prefix = sceneId + '__';
  for (const k of Array.from(sceneVariantCache.keys())) {
    if (k.startsWith(prefix)) sceneVariantCache.delete(k);
  }
}

function ensureSceneNightLoaded(sceneId) {
  if (!sceneId || !assetManifest || !assetManifest.assets) return Promise.resolve();
  const nightKey = sceneId + '_night';
  const nightEntry = assetManifest.assets[nightKey];
  if (!nightEntry) return Promise.resolve();
  if (images[nightKey] && images[nightKey].complete && images[nightKey].naturalWidth > 0) {
    return Promise.resolve(images[nightKey]);
  }
  if (pendingSceneLoads.has(nightKey)) return pendingSceneLoads.get(nightKey);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => {
      pendingSceneLoads.delete(nightKey);
      clearSceneVariantCache(sceneId);
      resolve(img);
    };
    img.src = nightEntry.url;
    images[nightKey] = img;
  });
  pendingSceneLoads.set(nightKey, p);
  return p;
}

function resolveSceneAssetKey(sceneId) {
  const sc = (typeof SCENES !== 'undefined' && SCENES[sceneId]) ? SCENES[sceneId] : null;
  return (sc && sc.bgKey) ? sc.bgKey : sceneId;
}

function ensureSceneLoaded(sceneId) {
  if (!sceneId || !assetManifest || !assetManifest.assets) return Promise.resolve();
  const assetKey = resolveSceneAssetKey(sceneId);
  const entry = assetManifest.assets[assetKey];
  if (!entry) return Promise.resolve();
  ensureSceneNightLoaded(assetKey);
  if (images[assetKey] && images[assetKey].complete && images[assetKey].naturalWidth > 0) {
    touchSceneLru(assetKey);
    return Promise.resolve(images[assetKey]);
  }
  if (pendingSceneLoads.has(assetKey)) return pendingSceneLoads.get(assetKey);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = () => {
      pendingSceneLoads.delete(assetKey);
      touchSceneLru(assetKey);
      resolve(img);
    };
    img.src = entry.url;
    images[assetKey] = img;
  });
  pendingSceneLoads.set(assetKey, p);
  return p;
}

function loadAllImages(onReady) {
  fetch('/assets/manifest.json', { cache: 'no-cache' })
    .then(r => r.json())
    .then(manifest => {
      assetManifest = manifest;
      const initialScene = (typeof game !== 'undefined' && game.sceneId) ? game.sceneId : 'town';
      const initialEntries = Object.entries(manifest.assets).filter(([key, meta]) => {
        return meta.category !== 'scenes' || key === initialScene || key === initialScene + '_night';
      });
      let loaded = 0;
      const total = initialEntries.length;
      if (total === 0) { onReady(); return; }
      for (const [key, meta] of initialEntries) {
        const img = new Image();
        img.onload = img.onerror = () => {
          loaded++;
          if (meta.category === 'scenes' && !key.endsWith('_night')) touchSceneLru(key);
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

// === GAME STATE ===
const game = {
  entered: false,
  username: 'Viajero',
  sceneId: 'town',
  character: 'heroine',
  visited: new Set(['town']),
  relics: new Set(),
  gold: 60,
  day: 1,
  clock: 9.0, // 0..24 horas
  weather: 'clear', // 'clear' | 'rain' (lluvia poco común)
  weatherTimer: 60, // segundos reales hasta siguiente chequeo de clima
  vitals: { hunger: 88, thirst: 88, energy: 95, hp: 100, stamina: 100 },
  inv: {
    bamboo_rod: 1, bug_net: 1, pickaxe: 1, field_journal: 1,
    mushroom: 2, herbs: 2, sea_salt: 2, olive_oil: 2, flour: 2, berries: 2, apple: 2, lemon: 2, butter_egg: 1, raw_fish: 1
  },
  quests: { active: ['q01', 'q11', 'q49'], done: [] },
  trackedQuest: 'q01',
  museum: [],
  socialCount: 0,
  socialUsed: [],
  friendship: {},
  wardrobe: { outfit:'default', ownedOutfits:['default'] },
  wardrobeOpen: false,
  player: {
    x: 44, y: 59, vy: 0, facing: 1, onGround: true,
    moving: false, sprinting: false, walkFrame: 0, walkTimer: 0, viewMode: 'side', interactTimer: 0,
    action: null, actionTimer: 0, actionDur: 0, actionFrame: 0,
    syncTarget: null, syncAction: null
  },
  companion: { x: 76, facing: -1, action: null, actionTimer: 0, actionDur: 0 },
  keys: { left: false, right: false, sprint: false },
  dialogueOpen: false,
  mapOpen: false,
  chatOpen: false,
  wheelOpen: false,
  invOpen: false,
  questOpen: false,
  npcOpen: false,
  cookOpen: false,
  pendingInvite: null, // { fromId, fromName, actionId, x, expiresAt }
  fishing: null, // { active, phase:'wait'|'bite'|'reel', timer, biteWindow, node }
  nodeCooldowns: {},
  cameraX: 0,
  fade: 0, fadeDir: 0, pendingTransition: null,
  time: 0,
  particles: [],
  dust: [],
  fxParticles: [],
  hitStop: 0,
  shakeTimer: 0,
  shakeMag: 0,
  combatActive: null,
  guild: {
    guild_key: 'orthodox',
    name: 'Gremio Ortodoxo',
    tag: 'ORT',
    style: 'orthodox',
    dojo_scene: 'dojo_orthodox'
  },
  guildOpen: false,
  activeDuel: null,
  pendingDuelInvite: null,
  trainingDummies: {
    dojo_orthodox: { x: 112, recoil: 0, dir: 1, hits: 0, comboTimer: 0 },
    dojo_martial: { x: 86, recoil: 0, dir: 1, hits: 0, comboTimer: 0 },
    dojo_swordsmen: { x: 86, recoil: 0, dir: 1, hits: 0, comboTimer: 0 }
  },
  remotes: new Map(),
  selfBubble: null
};

// === INVENTORY HELPERS ===
function countItem(id) { return game.inv[id] || 0; }
function addItem(id, qty=1) {
  if (!ITEMS[id] || qty <= 0) return;
  game.inv[id] = (game.inv[id] || 0) + qty;
  saveProgress();
  updateHUD();
}
function removeItem(id, qty=1) {
  if ((game.inv[id] || 0) < qty) return false;
  game.inv[id] -= qty;
  if (game.inv[id] <= 0) delete game.inv[id];
  saveProgress();
  updateHUD();
  return true;
}
function getAnyFishId() {
  for (const id of ['raw_fish','sardine','seabass','trout','moonfish','gold_carp','king_faro']) {
    if (countItem(id) > 0) return id;
  }
  return null;
}
function getAnySeafoodId() {
  for (const id of ['crab','squid']) {
    if (countItem(id) > 0) return id;
  }
  return null;
}
function hasRecipeIngredients(rec) {
  for (const r of rec.req) {
    if (r.anyFish) { if (!getAnyFishId()) return false; }
    else if (r.anySeafood) { if (!getAnySeafoodId()) return false; }
    else if (countItem(r.id) < r.qty) return false;
  }
  return true;
}
function consumeRecipeIngredients(rec) {
  if (!hasRecipeIngredients(rec)) return false;
  for (const r of rec.req) {
    if (r.anyFish) removeItem(getAnyFishId(), 1);
    else if (r.anySeafood) removeItem(getAnySeafoodId(), 1);
    else removeItem(r.id, r.qty);
  }
  return true;
}

// === QUEST ENGINE (55 ENCARGOS) ===
function getQuestById(id) { return QUESTS.find(q => q.id === id); }
function isQuestDone(id) { return game.quests.done.includes(id); }
function isQuestActive(id) { return game.quests.active.includes(id); }

function isQuestObjectiveMet(q) {
  if (q.type === 'have') return countItem(q.item) >= q.qty;
  if (q.type === 'deliver') return countItem(q.giveItem) >= 1;
  if (q.type === 'multi') return q.reqs.every(r => countItem(r.item) >= r.qty);
  if (q.type === 'any') return q.items.some(id => countItem(id) >= q.qty);
  if (q.type === 'relics') return game.relics.size >= q.qty;
  if (q.type === 'visit') return game.visited.has(q.scene);
  if (q.type === 'social') return q.actions.some(a => game.socialUsed.includes(a));
  if (q.type === 'socialCount') return game.socialCount >= q.qty;
  return false;
}

function getQuestProgressText(q) {
  if (q.type === 'have') return `${Math.min(countItem(q.item), q.qty)}/${q.qty} ${ITEMS[q.item]?.name || q.item}`;
  if (q.type === 'deliver') return `Entregar a ${NPCS[q.turnInNpc]?.name}`;
  if (q.type === 'multi') return q.reqs.map(r => `${Math.min(countItem(r.item), r.qty)}/${r.qty} ${ITEMS[r.item]?.name}`).join(' · ');
  if (q.type === 'any') return isQuestObjectiveMet(q) ? 'Listo para entregar' : `Atrapar ${q.items.map(i => ITEMS[i]?.name).join(' o ')}`;
  if (q.type === 'relics') return `${game.relics.size}/${q.qty} Reliquias`;
  if (q.type === 'visit') return game.visited.has(q.scene) ? `Visitado: ${SCENES[q.scene]?.name}` : `Visitar ${SCENES[q.scene]?.name}`;
  if (q.type === 'social') return isQuestObjectiveMet(q) ? 'Realizado' : 'Usa R (Bailar/Música)';
  if (q.type === 'socialCount') return `${Math.min(game.socialCount, q.qty)}/${q.qty} interacciones R`;
  return '';
}

function acceptQuest(qid) {
  const q = getQuestById(qid);
  if (!q || isQuestActive(qid) || isQuestDone(qid)) return false;
  game.quests.active.push(qid);
  if (q.type === 'deliver' && q.giveItem) addItem(q.giveItem, 1);
  game.trackedQuest = qid;
  audio.dialogueOpen();
  showFloatingNotice(`Nuevo encargo: ${q.title}`);
  saveProgress();
  updateHUD();
  return true;
}

function completeQuest(qid) {
  const q = getQuestById(qid);
  if (!q || !isQuestActive(qid) || !isQuestObjectiveMet(q)) return false;
  if (q.type === 'have') removeItem(q.item, q.qty);
  else if (q.type === 'deliver') removeItem(q.giveItem, 1);
  else if (q.type === 'multi') q.reqs.forEach(r => removeItem(r.item, r.qty));
  else if (q.type === 'any') {
    const found = q.items.find(id => countItem(id) >= q.qty);
    if (found) removeItem(found, q.qty);
  }
  game.quests.active = game.quests.active.filter(id => id !== qid);
  game.quests.done.push(qid);
  game.gold += q.rewardGold || 0;
  if (q.rewardItem) addItem(q.rewardItem, q.rewardQty || 1);
  game.friendship[q.npc] = (game.friendship[q.npc] || 0) + 1;
  if (game.trackedQuest === qid) game.trackedQuest = game.quests.active[0] || null;
  audio.questDone();
  showFloatingNotice(`✦ Encargo completado: +${q.rewardGold}💰` + (q.rewardItem ? ` + ${ITEMS[q.rewardItem].name}` : ''));
  syncLocalStorageOnly();
  if (q.rewardGold > 0) syncEconomy('reward', { kind: 'quest', id: qid }, { flushFirst: true });
  else saveProgress();
  updateHUD();
  return true;
}

function getNpcQuestBadge(npcId) {
  // '?' si tiene alguno listo para entregar aquí
  for (const qid of game.quests.active) {
    const q = getQuestById(qid);
    if (!q) continue;
    const turnIn = q.turnInNpc || q.npc;
    if (turnIn === npcId && isQuestObjectiveMet(q)) return '?';
  }
  // '!' si tiene encargos disponibles para aceptar
  for (const q of QUESTS) {
    if (q.npc === npcId && !isQuestActive(q.id) && !isQuestDone(q.id)) return '!';
  }
  return null;
}

// === ACTIONS & ANIMATIONS ===
function playPlayerAction(actionId, dur=1.4) {
  const p = game.player;
  p.action = actionId;
  p.actionDur = dur;
  p.actionTimer = dur;
  p.actionFrame = 0;
  net.syncState(true);
}

function isSitAction(act) {
  return act === 'sit' || act === 'sit_bench_down' || act === 'sit_bench_up'
      || act === 'sit_ground' || act === 'sit_ground_down' || act === 'sit_ground_up';
}

// Estado persistente por actor (drawCharacterSprite recibe una copia superficial en cada frame)
const sitIdleStore = new Map();
function getSitActorKey(state, kind) {
  const base = state && state.isSelf ? 'self' : (state && (state.id || state.username) ? String(state.id || state.username) : 'other');
  return kind + ':' + base;
}

// Controlador orgánico y pausado para el reposo en banca (32f = 4 actos de 8f)
// Mantiene pausas tranquilas entre gestos, permite quedarse quieto y elige el siguiente gesto sin repetir el mismo patrón
function getBenchSitFrame(state, nF) {
  if (nF < 32) return Math.floor(game.time * 1.8) % Math.max(1, nF);
  const now = game.time;
  const key = getSitActorKey(state, 'bench');
  let st = sitIdleStore.get(key);
  if (!st || (now - st.lastT) > 1.0) {
    st = { mode: 'rest', t: 0, dur: 1.6 + Math.random() * 1.6, lastGesture: '', lastT: now };
    sitIdleStore.set(key, st);
  }
  const dt = Math.max(0, Math.min(0.2, now - st.lastT));
  st.lastT = now;
  st.t += dt;

  if (st.mode === 'rest') {
    if (st.t >= st.dur) {
      st.t = 0;
      const roll = Math.random();
      if (roll < 0.25) {
        // Quedarse tranquilo con brisa suave otro rato
        st.mode = 'breeze';
        st.dur = 3.6;
      } else {
        // Elegir un gesto distinto al anterior en orden aleatorio
        const pool = ['legs', 'chin', 'cross'].filter(g => g !== st.lastGesture);
        const pick = pool[Math.floor(Math.random() * pool.length)];
        st.lastGesture = pick;
        st.mode = pick;
        st.dur = pick === 'cross' ? 4.6 : (pick === 'chin' ? 3.6 : 3.4);
      }
    }
    const breathe = Math.sin(now * 1.25);
    return breathe > 0.65 ? 1 : 0;
  }

  const prog = Math.min(0.999, st.t / Math.max(0.1, st.dur));
  if (st.t >= st.dur) {
    // Volver siempre a una pausa tranquila (3.2s - 6.8s) antes de la siguiente acción
    st.mode = 'rest';
    st.t = 0;
    st.dur = 3.2 + Math.random() * 3.6;
    return 0;
  }
  if (st.mode === 'breeze') return Math.floor(prog * 8);          // 0..7  (respiración y brisa)
  if (st.mode === 'legs')   return 8 + Math.floor(prog * 8);      // 8..15 (mover y balancear piernas)
  if (st.mode === 'chin')   return 16 + Math.floor(prog * 8);     // 16..23 (rascarse la barbilla)
  if (st.mode === 'cross')  return 24 + Math.floor(prog * 8);     // 24..31 (recargarse y cruzar piernas)
  return 0;
}

// Reposo pausado sentado en el suelo: permanece tranquilo con ráfagas ocasionales de brisa en la bufanda
function getGroundSitFrame(state, nF) {
  const now = game.time;
  const key = getSitActorKey(state, 'ground');
  let st = sitIdleStore.get(key);
  if (!st || (now - st.lastT) > 1.0) {
    st = { mode: 'rest', t: 0, dur: 1.8 + Math.random() * 1.8, lastT: now };
    sitIdleStore.set(key, st);
  }
  const dt = Math.max(0, Math.min(0.2, now - st.lastT));
  st.lastT = now;
  st.t += dt;
  if (st.mode === 'rest') {
    if (st.t >= st.dur) {
      st.mode = 'breeze'; st.t = 0; st.dur = 2.6;
    }
    return Math.sin(now * 1.2) > 0.65 ? 1 : 0;
  }
  if (st.t >= st.dur) {
    st.mode = 'rest'; st.t = 0; st.dur = 3.2 + Math.random() * 4.0;
    return 0;
  }
  return Math.min(nF - 1, Math.floor((st.t / st.dur) * nF));
}

function findNearbyBench(maxDist = 11) {
  const sc = SCENES[game.sceneId];
  if (!sc || !sc.nodes) return null;
  let best = null, bestD = maxDist;
  for (const nd of sc.nodes) {
    if (nd.kind === 'bench') {
      const d = Math.abs(nd.x - game.player.x);
      if (d <= bestD) { best = nd; bestD = d; }
    }
  }
  return best;
}

function startSit(mode = 'auto', benchNode = null) {
  const p = game.player;
  if (!p.onGround) return;
  const bn = benchNode || (mode === 'bench' || mode === 'auto' ? findNearbyBench(11) : null);
  if (bn && mode !== 'ground') {
    p.x = bn.x;
    p.viewMode = 'side';
    playPlayerAction('sit_bench_down', 0.72);
    showFloatingNotice('Te sentaste en la banca a descansar... (+Energía)');
  } else {
    p.viewMode = 'side';
    playPlayerAction('sit_ground_down', 1.05);
    showFloatingNotice('Te sentaste en el suelo a descansar... (+Energía)');
  }
}

function standUpFromSit(silent = false) {
  const p = game.player;
  const act = p.action;
  if (act === 'sit') {
    playPlayerAction('sit_bench_up', 0.68);
    if (!silent) showFloatingNotice('Te levantaste de la banca.');
    return true;
  }
  if (act === 'sit_bench_down') {
    const prog = p.actionDur > 0 ? Math.max(0.25, 1 - (p.actionTimer / p.actionDur)) : 1;
    playPlayerAction('sit_bench_up', Math.max(0.26, 0.68 * prog));
    return true;
  }
  if (act === 'sit_ground') {
    playPlayerAction('sit_ground_up', 0.96);
    if (!silent) showFloatingNotice('Te levantaste del suelo.');
    return true;
  }
  if (act === 'sit_ground_down') {
    const prog = p.actionDur > 0 ? Math.max(0.25, 1 - (p.actionTimer / p.actionDur)) : 1;
    playPlayerAction('sit_ground_up', Math.max(0.32, 0.96 * prog));
    return true;
  }
  if (act === 'nap') {
    p.action = null; p.actionTimer = 0; net.syncState(true);
    return true;
  }
  return false;
}

function spawnFx(wx, wy, kind, count=6) {
  for (let i = 0; i < count; i++) {
    game.fxParticles.push({
      x: wx + (Math.random() - 0.5) * 10,
      y: wy - 12 - Math.random() * 8,
      vx: (Math.random() - 0.5) * 18,
      vy: -14 - Math.random() * 14,
      kind, life: 0.9 + Math.random() * 0.5
    });
  }
}

function consumeItem(itemId) {
  const it = ITEMS[itemId];
  if (!it || countItem(itemId) <= 0) return false;
  if (!it.hunger && !it.thirst && !it.energy) return false;
  removeItem(itemId, 1);
  if (it.hunger) game.vitals.hunger = Math.max(0, Math.min(100, game.vitals.hunger + it.hunger));
  if (it.thirst) game.vitals.thirst = Math.max(0, Math.min(100, game.vitals.thirst + it.thirst));
  if (it.energy) game.vitals.energy = Math.max(0, Math.min(100, game.vitals.energy + it.energy));
  const anim = it.anim || (it.cat === 'drink' ? 'drink' : 'eat');
  playPlayerAction(anim, 1.5);
  if (anim === 'drink') audio.drink(); else audio.eat();
  spawnFx(game.player.x, game.player.y, 'spark', 5);
  showFloatingNotice(`Consumiste ${it.name}`);
  saveProgress();
  updateHUD();
  return true;
}

// === PARTICLES & DUST ===
function resetParticles(sceneId) {
  game.particles = [];
  const sc = SCENES[sceneId];
  const count = sc.interior ? 5 : sc.ambient === 'leaves' ? 10 : sc.ambient === 'water' ? 14 : 8;
  for (let i = 0; i < count; i++) {
    game.particles.push({
      x: Math.random() * W,
      y: sc.ambient === 'water' ? sc.groundY - 4 + Math.random() * 10 : Math.random() * (sc.groundY - 6),
      vx: sc.ambient === 'leaves' ? (-4 - Math.random() * 4) : (2 + Math.random() * 3),
      vy: sc.ambient === 'leaves' ? (5 + Math.random() * 5) : 0,
      phase: Math.random() * Math.PI * 2,
      type: sc.ambient
    });
  }
}

function spawnDust(x, y, count=3) {
  for (let i = 0; i < count; i++) {
    game.dust.push({
      x: x + (Math.random() - 0.5) * 4, y: y - 1,
      vx: (Math.random() - 0.5) * 14, vy: -4 - Math.random() * 8,
      life: 0.25 + Math.random() * 0.2
    });
  }
}

// === SCENE TRANSITIONS & PERSISTENCE ===
function startTransition(targetSceneId, spawnX, kind='walk') {
  if (game.fadeDir !== 0) return;
  ensureSceneLoaded(targetSceneId);
  if (kind === 'portal') audio.portal();
  else if (kind === 'door') audio.door();
  else if (kind === 'warp') audio.warp();
  game.fadeDir = 1;
  game.pendingTransition = { targetSceneId, spawnX };
}

function applyScene(sceneId, spawnX) {
  ensureSceneLoaded(sceneId);
  game.sceneId = sceneId;
  game.visited.add(sceneId);
  const sc = SCENES[sceneId];
  game.player.x = spawnX;
  game.player.y = getSceneGroundY(sc, spawnX);
  game.player.vy = 0;
  game.player.onGround = true;
  game.fishing = null;
  resetParticles(sceneId);
  showZoneToast(sc.name);
  saveProgress();
  net.syncState(true);
  updateHUD();
}

// === SISTEMA DE CUENTAS PERSISTENTES (LOGIN / REGISTRO + GUARDADO COMPLETO LOCAL Y SERVIDOR) ===
const ACCOUNTS_STORAGE_KEY = 'sendero_faro_accounts_v1';
const LAST_ACCOUNT_KEY = 'sendero_faro_last_account_v1';

function normalizeAccountKey(username) {
  return String(username || '').trim().toLowerCase().replace(/[^a-z0-9_\-\.áéíóúñ]/g, '');
}

async function hashPassword(password, salt) {
  const input = salt + ':' + password + ':sendero_faro_v1';
  try {
    if (window.crypto && window.crypto.subtle) {
      const buf = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (e) {}
  // Fallback determinista para contextos sin subtle crypto
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

function getAllLocalAccounts() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return (parsed && typeof parsed === 'object') ? parsed : {};
  } catch (e) { return {}; }
}

function writeAllLocalAccounts(map) {
  try { localStorage.setItem(ACCOUNTS_STORAGE_KEY, JSON.stringify(map)); } catch (e) {}
}

const PLAYABLE_CHARS = ['heroine', 'hero', 'marina', 'adrian'];
const CHAR_NAMES = { heroine: 'Clara', hero: 'Viajero', marina: 'Marina', adrian: 'Adrián' };
const COMPANION_PAIR = { heroine: 'hero', hero: 'heroine', marina: 'adrian', adrian: 'marina' };
const SYNC_HALF_DIST = { hug: 4.5, fist: 4.5, shake: 3.3, toast: 4.0, highfive: 5.4, dance: 5.2, share: 5.0, rps: 5.0, photo: 4.8, music: 5.5 };

function createDefaultSave(character = 'heroine') {
  return {
    sceneId: 'town',
    playerX: 44,
    character: PLAYABLE_CHARS.includes(character) ? character : 'heroine',
    visited: ['town'],
    relics: [],
    gold: 60,
    day: 1,
    clock: 9.0,
    weather: 'clear',
    vitals: { hunger: 88, thirst: 88, energy: 95 },
    inv: {
      bamboo_rod: 1, bug_net: 1, pickaxe: 1, field_journal: 1,
      mushroom: 2, herbs: 2, sea_salt: 2, olive_oil: 2, flour: 2,
      berries: 2, apple: 2, lemon: 2, butter_egg: 1, raw_fish: 1
    },
    quests: { active: ['q01', 'q11', 'q49'], done: [] },
    trackedQuest: 'q01',
    museum: [],
    socialCount: 0,
    socialUsed: [],
    friendship: {}
  };
}

function getSaveSnapshot() {
  return {
    sceneId: game.sceneId,
    playerX: Math.round(game.player.x),
    character: game.character,
    visited: Array.from(game.visited),
    relics: Array.from(game.relics),
    gold: game.gold,
    day: game.day,
    clock: Number(game.clock.toFixed(2)),
    weather: game.weather,
    vitals: { ...game.vitals },
    inv: { ...game.inv },
    quests: { active: [...(game.quests.active || [])], done: [...(game.quests.done || [])] },
    trackedQuest: game.trackedQuest || null,
    museum: [...(game.museum || [])],
    socialCount: game.socialCount || 0,
    socialUsed: [...(game.socialUsed || [])],
    friendship: { ...(game.friendship || {}) },
    wardrobe: { outfit: game.wardrobe?.outfit || 'default', ownedOutfits: [...(game.wardrobe?.ownedOutfits || ['default'])] },
    lastSaved: Date.now()
  };
}

function applySaveSnapshot(d) {
  const def = createDefaultSave(d?.character || game.character);
  const src = { ...def, ...(d || {}) };
  game.visited = new Set((src.visited || ['town']).filter(v => SCENES[v]));
  if (game.visited.size === 0) game.visited.add('town');
  game.relics = new Set(src.relics || []);
  game.sceneId = (src.sceneId && SCENES[src.sceneId]) ? src.sceneId : 'town';
  ensureSceneLoaded(game.sceneId);
  const sc = SCENES[game.sceneId];
  game.player.x = Number.isFinite(src.playerX) ? Math.max(sc.minX ?? 8, Math.min(sc.maxX ?? 104, src.playerX)) : 44;
  game.player.y = getSceneGroundY(sc, game.player.x);
  game.player.vy = 0; game.player.onGround = true; game.player.action = null; game.player.actionTimer = 0;
  game.character = PLAYABLE_CHARS.includes(src.character) ? src.character : 'heroine';
  game.gold = Number.isFinite(src.gold) ? src.gold : 60;
  game.day = Number.isFinite(src.day) ? src.day : 1;
  game.clock = Number.isFinite(src.clock) ? src.clock : 9.0;
  game.weather = (src.weather === 'rain' || src.weather === 'clear') ? src.weather : 'clear';
  game.vitals = { hunger: 88, thirst: 88, energy: 95, ...(src.vitals || {}) };
  game.inv = (src.inv && typeof src.inv === 'object') ? { ...src.inv } : { ...def.inv };
  game.quests = (src.quests && Array.isArray(src.quests.active)) ? { active: [...src.quests.active], done: [...(src.quests.done || [])] } : { active: ['q01', 'q11', 'q49'], done: [] };
  game.trackedQuest = src.trackedQuest || game.quests.active[0] || null;
  game.museum = Array.isArray(src.museum) ? [...src.museum] : [];
  game.socialCount = Number.isFinite(src.socialCount) ? src.socialCount : 0;
  game.socialUsed = Array.isArray(src.socialUsed) ? [...src.socialUsed] : [];
  game.friendship = (src.friendship && typeof src.friendship === 'object') ? { ...src.friendship } : {};
  const wSrc = (src.wardrobe && typeof src.wardrobe === 'object') ? src.wardrobe : {};
  game.wardrobe = {
    outfit: typeof wSrc.outfit === 'string' ? wSrc.outfit : 'default',
    ownedOutfits: Array.isArray(wSrc.ownedOutfits) ? Array.from(new Set(['default', ...wSrc.ownedOutfits])) : ['default']
  };
}

function getApiBaseUrl() {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    if (location.hostname && !location.hostname.includes('googleusercontent') && !location.hostname.includes('sandbox')) {
      return location.origin;
    }
  }
  return null;
}

let serverSaveDebounce = null;
let serverSavePromise = null;
let economyInFlight = 0;

function flushSaveToServer(snapshot) {
  const base = getApiBaseUrl();
  if (!base || !game.accountKey || !game.authToken) return Promise.resolve(null);
  clearTimeout(serverSaveDebounce);
  serverSaveDebounce = null;
  const snap = snapshot || getSaveSnapshot();
  const p = fetch(base + '/api/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + game.authToken },
    body: JSON.stringify({ save: snap })
  }).then(r => r.ok ? r.json() : null).then(data => {
    if (data && economyInFlight === 0 && Number.isFinite(data.gold) && data.gold !== game.gold) {
      game.gold = data.gold;
      if (typeof updateHUD === 'function') updateHUD();
    }
    return data;
  }).catch(() => null).finally(() => {
    if (serverSavePromise === p) serverSavePromise = null;
  });
  serverSavePromise = p;
  return p;
}

function syncSaveToServer(snapshot) {
  const base = getApiBaseUrl();
  if (!base || !game.accountKey || !game.authToken) return;
  clearTimeout(serverSaveDebounce);
  serverSaveDebounce = setTimeout(() => { flushSaveToServer(snapshot); }, 500);
}

function syncLocalStorageOnly() {
  const snap = getSaveSnapshot();
  if (game.accountKey) {
    const accounts = getAllLocalAccounts();
    if (accounts[game.accountKey]) {
      accounts[game.accountKey].save = snap;
      accounts[game.accountKey].lastSaved = Date.now();
      writeAllLocalAccounts(accounts);
    }
  }
  try { localStorage.setItem('sendero_faro_exp_v1', JSON.stringify(snap)); } catch (e) {}
}

let economyQueue = Promise.resolve();
function syncEconomy(endpoint, payload, { flushFirst = false, preSnap = null, onFail = null } = {}) {
  const base = getApiBaseUrl();
  if (!base || !game.accountKey || !game.authToken) return Promise.resolve(null);
  economyInFlight++;
  const run = async () => {
    try {
      if (preSnap) {
        clearTimeout(serverSaveDebounce);
        serverSaveDebounce = null;
        if (serverSavePromise) await serverSavePromise;
        await flushSaveToServer(preSnap);
      } else if (flushFirst || serverSaveDebounce || serverSavePromise) {
        await (serverSavePromise || flushSaveToServer());
      }
      const r = await fetch(base + '/api/economy/' + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + game.authToken },
        body: JSON.stringify(payload || {})
      });
      const data = await r.json().catch(() => null);
      if (r.ok && data && Number.isFinite(data.gold)) {
        game.gold = data.gold;
        syncLocalStorageOnly();
        if (typeof updateHUD === 'function') updateHUD();
        if (typeof renderNpcModal === 'function' && game.npcOpen) renderNpcModal();
        return data;
      }
      if (data && Number.isFinite(data.gold)) {
        game.gold = data.gold;
      }
      if (typeof onFail === 'function') onFail(data);
      if (typeof showFloatingNotice === 'function' && data && data.error) showFloatingNotice(data.error);
      syncLocalStorageOnly();
      if (typeof updateHUD === 'function') updateHUD();
      if (typeof renderNpcModal === 'function' && game.npcOpen) renderNpcModal();
      return null;
    } catch {
      return null;
    } finally {
      economyInFlight = Math.max(0, economyInFlight - 1);
    }
  };
  const next = economyQueue.then(run, run);
  economyQueue = next;
  return next;
}

function saveProgress() {
  const snap = getSaveSnapshot();
  if (game.accountKey) {
    const accounts = getAllLocalAccounts();
    if (accounts[game.accountKey]) {
      accounts[game.accountKey].save = snap;
      accounts[game.accountKey].lastSaved = Date.now();
      writeAllLocalAccounts(accounts);
    }
    syncSaveToServer(snap);
  }
  try { localStorage.setItem('sendero_faro_exp_v1', JSON.stringify(snap)); } catch (e) {}
}

function loadProgress() {
  // Al inicio antes de login, mantiene estado base limpio; el progreso real se carga al iniciar sesión
  try {
    const lastKey = localStorage.getItem(LAST_ACCOUNT_KEY);
    if (lastKey) {
      const accounts = getAllLocalAccounts();
      if (accounts[lastKey] && accounts[lastKey].save) {
        applySaveSnapshot(accounts[lastKey].save);
        return;
      }
    }
  } catch (e) {}
}

async function registerAccount(username, password, character) {
  const cleanName = String(username || '').trim().slice(0, 18);
  const key = normalizeAccountKey(cleanName);
  if (cleanName.length < 3 || key.length < 3) return { ok: false, error: 'El usuario debe tener al menos 3 caracteres.' };
  if (String(password || '').length < 4) return { ok: false, error: 'La contraseña debe tener al menos 4 caracteres.' };

  // Intentar registro en servidor si está alojado en Node.js
  const base = getApiBaseUrl();
  const initialSave = createDefaultSave(character);
  if (base) {
    try {
      const r = await fetch(base + '/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanName, password, save: initialSave })
      });
      const data = await r.json();
      if (!r.ok) return { ok: false, error: data.error || 'No se pudo registrar la cuenta.' };
      game.authToken = data.token || null;
    } catch (e) {}
  }

  const accounts = getAllLocalAccounts();
  if (accounts[key]) return { ok: false, error: 'Ese nombre de usuario ya está registrado. Inicia sesión.' };
  const salt = Math.random().toString(36).slice(2, 10);
  const passHash = await hashPassword(password, salt);
  accounts[key] = { username: cleanName, salt, passHash, createdAt: Date.now(), lastSaved: Date.now(), save: initialSave };
  writeAllLocalAccounts(accounts);
  try { localStorage.setItem(LAST_ACCOUNT_KEY, key); } catch (e) {}

  game.accountKey = key;
  game.username = cleanName;
  applySaveSnapshot(initialSave);
  return { ok: true, username: cleanName };
}

async function loginAccount(username, password) {
  const cleanName = String(username || '').trim().slice(0, 18);
  const key = normalizeAccountKey(cleanName);
  if (!key) return { ok: false, error: 'Ingresa tu nombre de usuario.' };

  // Intentar login en servidor primero si está disponible
  const base = getApiBaseUrl();
  if (base) {
    try {
      const r = await fetch(base + '/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanName, password })
      });
      if (r.ok) {
        const data = await r.json();
        game.accountKey = key;
        game.username = data.username || cleanName;
        game.authToken = data.token || null;
        applySaveSnapshot(data.save);
        const accounts = getAllLocalAccounts();
        const salt = Math.random().toString(36).slice(2, 10);
        accounts[key] = { username: game.username, salt, passHash: await hashPassword(password, salt), lastSaved: Date.now(), save: getSaveSnapshot() };
        writeAllLocalAccounts(accounts);
        try { localStorage.setItem(LAST_ACCOUNT_KEY, key); } catch (e) {}
        return { ok: true, username: game.username };
      } else if (r.status === 401 || r.status === 404 || r.status === 429) {
        const data = await r.json().catch(() => ({}));
        return { ok: false, error: data.error || 'Usuario o contraseña incorrectos.' };
      }
    } catch (e) {}
  }

  const accounts = getAllLocalAccounts();
  const acc = accounts[key];
  if (!acc) return { ok: false, error: 'Cuenta no encontrada. Cambia a "Crear cuenta" para registrarte.' };
  const checkHash = await hashPassword(password, acc.salt);
  if (checkHash !== acc.passHash) return { ok: false, error: 'Contraseña incorrecta.' };

  game.accountKey = key;
  game.username = acc.username;
  applySaveSnapshot(acc.save);
  try { localStorage.setItem(LAST_ACCOUNT_KEY, key); } catch (e) {}
  return { ok: true, username: acc.username };
}

function logoutAccount() {
  saveProgress();
  const base = getApiBaseUrl();
  const tok = game.authToken;
  if (base && tok) {
    fetch(base + '/api/logout', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + tok }
    }).catch(() => {});
  }
  try {
    localStorage.removeItem('alteva_active_session');
    localStorage.removeItem('alteva_session');
  } catch (e) {}
  if (typeof closeAllModals === 'function') closeAllModals();
  game.entered = false;
  game.accountKey = null;
  game.authToken = null;
  if (net && typeof net.disconnect === 'function') { try { net.disconnect(); } catch (e) {} }
  if (base) {
    window.location.href = '/';
    return;
  }
  document.getElementById('topHud')?.classList.add('hidden');
  document.getElementById('entryOverlay')?.classList.remove('hidden');
  const pwd = document.getElementById('passwordInput');
  if (pwd) pwd.value = '';
  if (typeof renderSavedAccountChips === 'function') renderSavedAccountChips();
}

// Guardado automático cada 20 segundos mientras juegas
setInterval(() => {
  if (game.entered && game.accountKey) saveProgress();
}, 20000);

// === INTERACTIVE DETECTION ===
function getNearbyInteractive() {
  const sc = SCENES[game.sceneId];
  const px = game.player.x;
  // 1. Reliquia
  if (sc.relic && !game.relics.has(sc.relic.id) && Math.abs(px - sc.relic.x) < 11) {
    return { kind:'relic', obj:sc.relic, label:'Recoger Reliquia [E]' };
  }
  // 2. NPCs en esta escena
  for (const npc of Object.values(NPCS)) {
    if (npc.scene === game.sceneId && Math.abs(px - npc.x) < 13) {
      return { kind:'npc', obj:npc, label:`Hablar con ${npc.name} [E]` };
    }
  }
  // 3. Mascotas
  for (const pet of PETS) {
    if (pet.scene === game.sceneId && Math.abs(px - pet.x) < 11) {
      return { kind:'pet', obj:pet, label:`Acariciar a ${pet.name.split(' ')[0]} [E]` };
    }
  }
  // 4. Puertas a interiores / salida
  if (sc.doors) {
    for (const dr of sc.doors) {
      if (Math.abs(px - dr.x) < 12) return { kind:'door', obj:dr, label:`${dr.label} [E]` };
    }
  }
  // 5. Portales Sierra / Bosque
  if (sc.portal && Math.abs(px - sc.portal.x) < 12) {
    return { kind:'portal', obj:sc.portal, label:`${sc.portal.label} [E]` };
  }
  // 6. Nodos (cocina, cama, pesca, forrajeo, insectos, minería, fogata, tablón)
  if (sc.nodes) {
    for (const nd of sc.nodes) {
      if (Math.abs(px - nd.x) < 12) return { kind:'node', obj:nd, label:`${nd.label} [E]` };
    }
  }
  // 7. Spots informativos
  if (sc.spots) {
    for (const sp of sc.spots) {
      if (Math.abs(px - sp.x) < 12) return { kind:'spot', obj:sp, label:`${sp.label} [E]` };
    }
  }
  return null;
}

function getNearbySocialPartner() {
  const px = game.player.x;
  // Remote player in same scene
  for (const r of game.remotes.values()) {
    if (r.sceneId === game.sceneId && Math.abs(r.x - px) < 28) {
      return { kind:'remote', id:r.id, name:r.username, x:r.x };
    }
  }
  // Companion in town
  if (game.sceneId === 'town' && Math.abs(game.companion.x - px) < 28) {
    return { kind:'companion', id:'companion', name:CHAR_NAMES[COMPANION_PAIR[game.character] || 'hero'], x:game.companion.x };
  }
  // Nearby NPC
  for (const npc of Object.values(NPCS)) {
    if (npc.scene === game.sceneId && Math.abs(npc.x - px) < 26) {
      return { kind:'npc', id:npc.id, name:npc.name, x:npc.x };
    }
  }
  return null;
}

// === SPRITE DRAWING HELPER (SOPORTA BASE + 10 HOJAS MULTI-FRAME 4F + 6 HOJAS DE POSES) ===

// Scratch canvas 48x48 para iluminar personajes, NPCs y mascotas según hora y clima
const spriteTintCanvas = document.createElement('canvas');
spriteTintCanvas.width = CELL;
spriteTintCanvas.height = CELL;
const spriteTintCtx = spriteTintCanvas.getContext('2d');
spriteTintCtx.imageSmoothingEnabled = false;

function drawLitCell(targetCtx, img, sx, sy, dx, dy, flipX, cw=CELL, ch=CELL) {
  const sc = SCENES[game.sceneId];
  const st = (typeof getLightingState === 'function') ? getLightingState(game.clock, sc) : null;
  const isNeutral = !st || (st.isInterior || (st.mulR >= 253 && st.mulG >= 253 && st.mulB >= 253 && st.addA <= 0.01 && st.lampGain <= 0.02));
  if (isNeutral) {
    targetCtx.save();
    if (flipX) {
      targetCtx.translate(dx + cw, dy);
      targetCtx.scale(-1, 1);
      targetCtx.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);
    } else {
      targetCtx.drawImage(img, sx, sy, cw, ch, dx, dy, cw, ch);
    }
    targetCtx.restore();
    return;
  }

  if (spriteTintCanvas.width !== cw || spriteTintCanvas.height !== ch) {
    spriteTintCanvas.width = cw;
    spriteTintCanvas.height = ch;
    spriteTintCtx.imageSmoothingEnabled = false;
  }
  spriteTintCtx.globalCompositeOperation = 'source-over';
  spriteTintCtx.clearRect(0, 0, cw, ch);
  spriteTintCtx.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);

  const rawWarm = (st.lampGain > 0.04 && typeof getSceneNightLightWarmth === 'function')
    ? getSceneNightLightWarmth(sc, dx + cw * 0.5, dy + ch * 0.5)
    : 0;
  const warm = rawWarm * st.lampGain;

  // Keep character silhouettes readable against dark night/dusk backgrounds without breaking lighting
  const nightLift = st.lampGain > 0.12 ? Math.min(0.22, st.lampGain * 0.22) : 0;
  const baseR = st.mulR + (192 - st.mulR) * nightLift;
  const baseG = st.mulG + (202 - st.mulG) * nightLift;
  const baseB = st.mulB + (224 - st.mulB) * nightLift;
  const mr = Math.round(baseR + (255 - baseR) * warm);
  const mg = Math.round(baseG + (226 - baseG) * warm);
  const mb = Math.round(baseB + (170 - baseB) * warm);

  if (mr < 254 || mg < 254 || mb < 254) {
    spriteTintCtx.globalCompositeOperation = 'multiply';
    spriteTintCtx.fillStyle = `rgba(${mr}, ${mg}, ${mb}, 1)`;
    spriteTintCtx.fillRect(0, 0, cw, ch);
  }

  spriteTintCtx.globalCompositeOperation = 'source-atop';
  const effAddA = st.addA * (1 - warm * 0.78);
  if (effAddA > 0.01) {
    spriteTintCtx.fillStyle = `rgba(${Math.round(st.addR)}, ${Math.round(st.addG)}, ${Math.round(st.addB)}, ${effAddA.toFixed(3)})`;
    spriteTintCtx.fillRect(0, 0, cw, ch);
  }
  if (warm > 0.05) {
    spriteTintCtx.fillStyle = `rgba(255, 206, 118, ${(0.22 * warm).toFixed(3)})`;
    spriteTintCtx.fillRect(0, 0, cw, ch);
  }

  spriteTintCtx.globalCompositeOperation = 'destination-in';
  spriteTintCtx.drawImage(img, sx, sy, cw, ch, 0, 0, cw, ch);
  spriteTintCtx.globalCompositeOperation = 'source-over';

  // Subtle 1px silhouette separation so sprites stay crisp against dark walls/foliage
  targetCtx.save();
  if (flipX) {
    targetCtx.translate(dx + cw, dy);
    targetCtx.scale(-1, 1);
  } else {
    targetCtx.translate(dx, dy);
  }
  if (st.lampGain > 0.10) {
    const prevA = targetCtx.globalAlpha;
    targetCtx.globalAlpha = Math.min(0.32, 0.14 + st.lampGain * 0.18);
    targetCtx.drawImage(spriteTintCanvas, -1, 0);
    targetCtx.drawImage(spriteTintCanvas, 1, 0);
    targetCtx.drawImage(spriteTintCanvas, 0, 1);
    targetCtx.globalAlpha = prevA;
  }
  targetCtx.drawImage(spriteTintCanvas, 0, 0);
  targetCtx.restore();
}


// === SISTEMA DE SASTRERÍA, ATUENDOS (6) Y ACCESORIOS ANIMADOS (9) PARA TODOS LOS PERSONAJES ===
const WARDROBE_OUTFITS = [
  { id:'default',    name:'Atuendo Clásico',    price:0,   desc:'Tu vestimenta original de viajero del valle.', swatch:['#4b7a51','#862826','#414e40'] },
  { id:'corsair',    name:'Corsario Marino',    price:70,  desc:'Abrigo azul marino de puerto con faja carmesí y pantalón crema.', swatch:['#1f3c68','#c1292e','#c4b299'],
    coat:[[62,102,158],[46,78,128],[32,56,96],[24,38,66]], scarf:[[206,52,58],[162,34,42]], pants:[[176,158,132],[132,116,96]] },
  { id:'botanist',   name:'Botánico del Valle', price:75,  desc:'Túnica verde olivo de herborista con pañuelo dorado.', swatch:['#54784d','#e09f3e','#5b4636'],
    coat:[[104,138,88],[82,112,70],[62,88,54],[44,64,40]], scarf:[[232,168,62],[188,126,38]], pants:[[96,74,56],[68,52,40]] },
  { id:'royal',      name:'Gala Real',          price:110, desc:'Abrigo púrpura aterciopelado con ribetes de oro antiguo.', swatch:['#6d3584','#e9c46a','#2f3246'],
    coat:[[132,72,156],[104,52,126],[78,36,96],[52,24,68]], scarf:[[238,198,104],[194,152,64]], pants:[[56,58,78],[38,40,56]] },
  { id:'terracotta', name:'Artesano Solar',     price:80,  desc:'Chaqueta terracota mediterránea con bufanda turquesa.', swatch:['#c4553d','#2a9d8f','#bfa98e'],
    coat:[[204,96,72],[172,74,54],[136,54,40],[98,38,28]], scarf:[[52,172,156],[36,132,120]], pants:[[168,148,122],[126,108,88]] },
  { id:'snow_nomad', name:'Nómada de Sierra',   price:95,  desc:'Abrigo marfil de lana alpina con detalles azul glaciar.', swatch:['#dfd6c7','#4594b8','#475a70'],
    coat:[[222,214,198],[194,184,168],[158,148,134],[118,110,100]], scarf:[[74,162,198],[50,122,158]], pants:[[74,92,114],[52,66,84]] },
];

const outfitSheetCache = new Map();
function colorDistSq(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

const CHAR_CLOTHING_PALETTES = {
  hero: {
    coat: [[75,122,81],[72,102,81],[66,98,78],[65,78,64]],
    scarf: [[134,40,38],[166,62,76]],
    pants: []
  },
  heroine: {
    coat: [[196,142,66],[178,118,72],[141,99,70]],
    scarf: [[134,40,38]],
    pants: [[65,78,64],[72,102,81]]
  },
  marina: {
    coat: [[166,62,76],[132,48,62],[104,36,48],[72,24,34]],
    scarf: [[196,142,66],[134,40,38]],
    pants: [[44,54,74]]
  },
  adrian: {
    coat: [[68,104,152],[48,76,118],[32,48,76]],
    scarf: [[160,110,34],[196,142,66]],
    pants: [[56,60,72]]
  }
};

function getOutfitSheet(baseImg, charKey, outfitId) {
  if (!baseImg || !outfitId || outfitId === 'default') return baseImg;
  const outfit = WARDROBE_OUTFITS.find(o => o.id === outfitId);
  if (!outfit || !outfit.coat) return baseImg;
  const srcKey = baseImg.src ? baseImg.src.slice(-28) : String(baseImg.width) + 'x' + String(baseImg.height);
  const cacheKey = `${charKey}__${outfitId}__${srcKey}`;
  if (outfitSheetCache.has(cacheKey)) return outfitSheetCache.get(cacheKey);

  const pal = CHAR_CLOTHING_PALETTES[charKey] || CHAR_CLOTHING_PALETTES.hero;
  const c = document.createElement('canvas');
  c.width = baseImg.width; c.height = baseImg.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  g.drawImage(baseImg, 0, 0);
  const imgData = g.getImageData(0, 0, c.width, c.height);
  const d = imgData.data;

  const isCombatSheet = (c.height === 56);
  const cellH = isCombatSheet ? 56 : CELL;
  const yOff = isCombatSheet ? 6 : 0;
  for (let y = 0; y < c.height; y++) {
    const cellY = (y % cellH) - yOff;
    // Proteger cara y pelo en la parte superior de la cabeza (cellY < 16)
    if (cellY < 16) continue;
    for (let x = 0; x < c.width; x++) {
      const idx = (y * c.width + x) * 4;
      if (d[idx + 3] < 128) continue;
      const r = d[idx], gr = d[idx + 1], b = d[idx + 2];

      // 1. Bufanda / acento (cellY 16..28)
      if (cellY <= 29 && pal.scarf.length) {
        let matchedScarf = -1;
        for (let i = 0; i < pal.scarf.length; i++) {
          const [sr, sg, sb] = pal.scarf[i];
          if (colorDistSq(r, gr, b, sr, sg, sb) < 520) { matchedScarf = i; break; }
        }
        if (matchedScarf >= 0) {
          const tc = outfit.scarf[Math.min(matchedScarf, outfit.scarf.length - 1)];
          d[idx] = tc[0]; d[idx + 1] = tc[1]; d[idx + 2] = tc[2];
          continue;
        }
      }

      // 2. Abrigo / túnica (cellY >= 19 para no tocar pelo largo de Clara)
      if (cellY >= (charKey === 'heroine' ? 20 : 18)) {
        let bestIdx = -1, bestD = 540;
        for (let i = 0; i < pal.coat.length; i++) {
          const [cr, cg, cb] = pal.coat[i];
          const ds = colorDistSq(r, gr, b, cr, cg, cb);
          if (ds < bestD) { bestD = ds; bestIdx = i; }
        }
        if (bestIdx >= 0) {
          const tc = outfit.coat[Math.min(bestIdx, outfit.coat.length - 1)];
          d[idx] = tc[0]; d[idx + 1] = tc[1]; d[idx + 2] = tc[2];
          continue;
        }
      }

      // 3. Pantalón / falda (cellY >= 28)
      if (cellY >= 28 && pal.pants.length) {
        let bestP = -1, bestPD = 520;
        for (let i = 0; i < pal.pants.length; i++) {
          const [pr, pg, pb] = pal.pants[i];
          const ds = colorDistSq(r, gr, b, pr, pg, pb);
          if (ds < bestPD) { bestPD = ds; bestP = i; }
        }
        if (bestP >= 0) {
          const tc = outfit.pants[Math.min(bestP, outfit.pants.length - 1)];
          d[idx] = tc[0]; d[idx + 1] = tc[1]; d[idx + 2] = tc[2];
        }
      }
    }
  }
  g.putImageData(imgData, 0, 0);
  outfitSheetCache.set(cacheKey, c);
  return c;
}

function drawPixelShadow(ctx, cx, gy, width, isSitting) {
  const w = Math.max(8, Math.round(width + (isSitting ? 2 : 0)));
  const x0 = Math.round(cx - w / 2);
  const y0 = Math.round(gy);
  const st = (typeof getLightState === 'function') ? getLightState() : { lampGain: 0 };
  const darkBoost = (st.lampGain || 0) * 0.14;
  // Outer stepped 16-bit elliptical shadow rim
  ctx.fillStyle = `rgba(18, 15, 12, ${(0.28 + darkBoost).toFixed(2)})`;
  ctx.fillRect(x0 + 2, y0 - 1, Math.max(4, w - 4), 1);
  ctx.fillRect(x0, y0, w, 2);
  ctx.fillRect(x0 + 2, y0 + 2, Math.max(4, w - 4), 1);
  // Inner contact core directly beneath feet / seat
  const coreW = Math.max(4, w - 6);
  ctx.fillStyle = `rgba(12, 10, 8, ${(0.44 + darkBoost).toFixed(2)})`;
  ctx.fillRect(Math.round(cx - coreW / 2), y0, coreW, 2);
}

const COMBAT_SPRITE_SCALE = 1.0;
function drawCombatCell(ctx, styledImg, col, wx, wy, scGroundY, flip, shiftX, alpha=1.0, shadowRatio=1.0) {
  const cW = 72, cH = 56, cAnchorX = 32, cGroundY = 52;
  const drawX = Math.round(wx * S - (flip ? (cW - cAnchorX) : cAnchorX) + shiftX);
  const drawY = Math.round(wy * S - cGroundY - 1);
  const shW = Math.round(18 * shadowRatio);
  drawPixelShadow(ctx, wx * S + shiftX, scGroundY * S, shW, false);
  const prevAlpha = ctx.globalAlpha;
  if (alpha < 1.0) ctx.globalAlpha = alpha;
  drawLitCell(ctx, styledImg, col * cW, 0, drawX, drawY, flip, cW, cH);
  ctx.globalAlpha = prevAlpha;
}

function drawCharacterSprite(ctx, charKey, wx, wy, scGroundY, state) {
  const prefix = PLAYABLE_CHARS.includes(charKey) ? charKey : 'heroine';
  let img = images[prefix] || images.hero;
  let col = 2, row = 0, allowFlip = true, inwardPx = 0;

  const act = state.action;
  const f4 = Math.floor(game.time * 6) % 4;
  const dur = state.actionDur || 2.0;
  const prog = state.actionTimer > 0 ? Math.max(0, Math.min(1, 1 - state.actionTimer / dur)) : 0;

  const f8 = Math.floor(game.time * 8) % 8;
  if (act === 'eat')      { if (images[prefix + '_eat']) { img = images[prefix + '_eat']; row = 0; col = Math.min(7, Math.floor(prog * 8)); } else { img = images[prefix + '_mf_eat_drink']; row = 0; col = f4; } }
  else if (act === 'drink')    { img = images[prefix + '_mf_eat_drink']; row = 1; col = f4; }
  else if (act === 'fish_cast'){ img = images[prefix + '_mf_fish_cook']; row = 0; col = (state.actionTimer > 0.14 ? 0 : 1); }
  else if (act === 'fish_wait'){ img = images[prefix + '_mf_fish_cook']; row = 0; col = 3; }
  else if (act === 'fish_pull'){ img = images[prefix + '_mf_fish_cook']; row = 0; col = 2; }
  else if (act === 'fish')     { img = images[prefix + '_mf_fish_cook']; row = 0; col = 3; }
  else if (act === 'cook')     { img = images[prefix + '_mf_fish_cook']; row = 1; col = f4; }
  else if (act === 'hug') {
    img = images[prefix + '_mf_hug_fist']; row = 0;
    col = prog < 0.20 ? 0 : prog < 0.36 ? 1 : prog < 0.80 ? 2 : 3;
    inwardPx = [0, 2, 5, 1][col];
  } else if (act === 'fist') {
    img = images[prefix + '_mf_hug_fist']; row = 1;
    col = prog < 0.22 ? 0 : prog < 0.68 ? 1 : prog < 0.86 ? 2 : 3;
  } else if (act === 'shake') {
    img = images[prefix + '_mf_shake_toast']; row = 0;
    col = prog < 0.14 ? 0 : (Math.floor(game.time * 5) % 3) + 1;
    if (col === 2) inwardPx = 1;
  } else if (act === 'toast') {
    img = images[prefix + '_mf_shake_toast']; row = 1;
    col = prog < 0.18 ? 0 : prog < 0.42 ? 1 : prog < 0.78 ? 2 : 3;
  } else if (act === 'highfive') {
    img = images[prefix + '_mf_highfive_dance']; row = 0;
    col = prog < 0.20 ? 0 : prog < 0.52 ? 1 : prog < 0.78 ? 2 : 3;
  } else if (act === 'dance') {
    if (images[prefix + '_dance']) { img = images[prefix + '_dance']; row = 0; col = Math.floor(game.time * 7.5) % 8; }
    else { img = images[prefix + '_mf_highfive_dance']; row = 1; col = Math.floor(game.time * 4.5) % 4; }
  }
  else if (act === 'sit_bench_down' && images[prefix + '_sit_bench_down']) { img = images[prefix + '_sit_bench_down']; row = 0; const nF = Math.max(6, Math.round(img.width / 48)); col = Math.min(nF - 1, Math.floor(prog * nF)); }
  else if (act === 'sit_bench_up' && images[prefix + '_sit_bench_up']) { img = images[prefix + '_sit_bench_up']; row = 0; const nF = Math.max(6, Math.round(img.width / 48)); col = Math.min(nF - 1, Math.floor(prog * nF)); }
  else if (act === 'sit_ground_down' && images[prefix + '_sit_ground_down']) { img = images[prefix + '_sit_ground_down']; row = 0; const nF = Math.max(12, Math.round(img.width / 48)); col = Math.min(nF - 1, Math.floor(prog * nF)); }
  else if (act === 'sit_ground' && images[prefix + '_sit_ground']) { img = images[prefix + '_sit_ground']; row = 0; const nF = Math.max(6, Math.round(img.width / 48)); col = getGroundSitFrame(state, nF); }
  else if (act === 'sit_ground_up' && images[prefix + '_sit_ground_up']) { img = images[prefix + '_sit_ground_up']; row = 0; const nF = Math.max(12, Math.round(img.width / 48)); col = Math.min(nF - 1, Math.floor(prog * nF)); }
  else if (act === 'sit')      { if (images[prefix + '_sit']) { img = images[prefix + '_sit']; row = 0; const nF = Math.max(8, Math.round(img.width / 48)); col = getBenchSitFrame(state, nF); } else { img = images[prefix + '_life']; row = 0; col = (Math.floor(game.time * 0.6) % 2); } }
  else if (act === 'nap')      { img = images[prefix + '_life'];   row = 1; col = 3; }
  else if (act === 'sleep')    { img = images[prefix + '_life'];   row = 1; col = 0; }
  else if (act === 'yawn')     { img = images[prefix + '_life'];   row = 0; col = 3; }
  else if (act === 'fish_catch'){ img = images[prefix + '_crafts']; row = 0; col = 2; }
  else if (act === 'forage')   { img = images[prefix + '_crafts']; row = 0; col = 3; }
  else if (act === 'net')      { img = images[prefix + '_crafts']; row = (f4 % 2 === 0 ? 1 : 0); col = (f4 % 2 === 0 ? 0 : 1); }
  else if (act === 'mine')     { if (images[prefix + '_mine']) { img = images[prefix + '_mine']; row = 0; col = Math.floor(game.time * 9) % 8; } else { img = images[prefix + '_crafts']; row = (f4 % 2 === 0 ? 1 : 0); col = (f4 % 2 === 0 ? 1 : 0); } }
  else if (act === 'pan')      { img = images[prefix + '_crafts']; row = 1; col = 2; }
  else if (act === 'music')    { if (images[prefix + '_music']) { img = images[prefix + '_music']; row = 0; col = Math.floor(game.time * 7) % 8; } else { img = images[prefix + '_crafts']; row = 1; col = 3; } }
  else if (act === 'wave')     { if (images[prefix + '_wave']) { img = images[prefix + '_wave']; row = 0; col = Math.min(7, Math.floor(prog * 8)); } else { img = images[prefix + '_social']; row = (f4 % 2 === 0 ? 1 : 0); col = (f4 % 2 === 0 ? 0 : 3); } }
  else if (act === 'cheer')    { img = images[prefix + '_social']; row = 1; col = (f4 % 2 === 0 ? 3 : 0); }
  else if (act === 'share')    { img = images[prefix + '_social']; row = 0; col = 2; }
  else if (act === 'rps')      { img = images[prefix + '_social']; row = 0; col = 0; }
  else if (act === 'photo')    { img = images[prefix + '_social']; row = 0; col = 3; }
  else if (act && act.startsWith('emote_') && images[prefix + '_' + act]) {
    img = images[prefix + '_' + act]; row = 0;
    const eFrames = Math.max(8, Math.round(img.width / 48));
    col = Math.min(eFrames - 1, Math.floor(prog * eFrames));
  }
  else if (act === 'kneel_defeat') {
    if (images[prefix + '_sit_ground_down']) {
      img = images[prefix + '_sit_ground_down']; row = 0;
      const nF = Math.max(6, Math.round(img.width / 48));
      col = Math.min(nF - 1, Math.floor(Math.min(1, prog * 3.0) * nF));
    } else if (images[prefix + '_sit_ground']) {
      img = images[prefix + '_sit_ground']; row = 0; col = 0;
    } else {
      img = images[prefix + '_life'] || img; row = 0; col = 1;
    }
  }
  else if (act && (act.startsWith('sword_') || act.startsWith('kick_')) && images[prefix + '_' + act]) {
    const cImg = images[prefix + '_' + act];
    const cW = 72, cH = 56, cAnchorX = 32, cGroundY = 52;
    const cFrames = Math.max(6, Math.round(cImg.width / cW));
    const isBackdash = (act === 'sword_backdash');
    const isParry = (act === 'sword_parry');
    const cCol = (isBackdash || isParry)
      ? Math.min(cFrames - 1, Math.floor(prog * cFrames))
      : (cFrames >= 8)
        ? (prog < 0.11 ? 0 : prog < 0.25 ? 1 : prog < 0.40 ? 2 : prog < 0.54 ? 3 : prog < 0.65 ? 4 : prog < 0.78 ? 5 : prog < 0.90 ? 6 : 7)
        : (prog < 0.21 ? 0 : prog < 0.42 ? 1 : prog < 0.55 ? 2 : prog < 0.72 ? 3 : prog < 0.86 ? 4 : 5);
    const cFlip = state.facing < 0;
    const cShiftX = (state.facing < 0 ? -inwardPx : inwardPx);
    const cDrawX = Math.round(wx * S - (cFlip ? (cW - cAnchorX) : cAnchorX) + cShiftX);
    const cDrawY = Math.round(wy * S - cGroundY - 1);
    const dashAir = (isBackdash && cCol >= 2 && cCol <= 4) ? 0.68 : 1.0;
    const airRatio = Math.max(0.4, (1 - (scGroundY - wy) / 28) * dashAir);
    const shW = Math.round(18 * airRatio);
    drawPixelShadow(ctx, wx * S + cShiftX, scGroundY * S, shW, false);
    const outfitId = state.outfit || 'default';
    const styledImg = (outfitId !== 'default') ? getOutfitSheet(cImg, prefix, outfitId) : cImg;
    const prevAlpha = ctx.globalAlpha;
    if (isBackdash && state.iFrames > 0) ctx.globalAlpha = 0.80;
    drawLitCell(ctx, styledImg, cCol * cW, 0, cDrawX, cDrawY, cFlip, cW, cH);
    ctx.globalAlpha = prevAlpha;
    return;
  }
  else {
    if (!state.onGround) {
      if (images[prefix + '_jump']) {
        img = images[prefix + '_jump']; row = 0;
        const vy = state.vy || 0;
        col = vy < -55 ? 1 : vy < -18 ? 2 : vy < 18 ? 3 : vy < 55 ? 4 : 5;
      } else { row = 1; col = (state.vy || 0) < 0 ? 0 : 2; }
    }
    else if (state.moving) {
      const isSelfPlayer = (state.isSelf || state === game.player);
      const fighterStyle = isSelfPlayer ? getActiveGuildStyle() : (state.guildStyle || 'orthodox');
      const isGuardActive = isSelfPlayer
        ? (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500))
        : !!state.combatGuard;
      const inGuardWalk = (fighterStyle !== 'martial') && !!images[prefix + '_sword_walk_fwd'] && isGuardActive;
      if (inGuardWalk) {
        const gwKey = (state.guardMoveDir < 0) ? (prefix + '_sword_walk_back') : (prefix + '_sword_walk_fwd');
        if (images[gwKey]) {
          const gImg = images[gwKey];
          const gCol = (state.walkFrame || 0) % 8;
          const gFlip = state.facing < 0;
          const gShiftX = (state.facing < 0 ? -inwardPx : inwardPx);
          const outfitId = state.outfit || 'default';
          const styledImg = (outfitId !== 'default') ? getOutfitSheet(gImg, prefix, outfitId) : gImg;
          drawCombatCell(ctx, styledImg, gCol, wx, wy, scGroundY, gFlip, gShiftX);
          return;
        }
      }
      const moveKey = state.sprinting ? (prefix + '_sprint') : (prefix + '_walk');
      if (images[moveKey]) { img = images[moveKey]; row = 0; col = (state.walkFrame || 0) % 8; } else { row = 1; col = (state.walkFrame || 0) % 4; }
    }
    else if (state.viewMode === 'front') { if (images[prefix + '_front']) { img = images[prefix + '_front']; row = 0; col = Math.floor(game.time * 3.5) % 8; } else { row = 0; col = 0; } allowFlip = false; }
    else if (state.viewMode === 'back')  { if (images[prefix + '_back']) { img = images[prefix + '_back']; row = 0; col = Math.floor(game.time * 3.5) % 8; } else { row = 0; col = 1; } allowFlip = false; }
    else if (state.viewMode === 'interact') { row = 0; col = 3; }
    else {
      const isHoldingBlock = !!images[prefix + '_sword_block'] && !!state.blocking;
      if (isHoldingBlock) {
        const bImg = images[prefix + '_sword_block'];
        const bCol = Math.floor(game.time * 6.0) % 8;
        const bW = 72, bH = 56, bAnchorX = 32, bGroundY = 52;
        const bFlip = state.facing < 0;
        const bShiftX = (state.facing < 0 ? -inwardPx : inwardPx);
        const bDrawX = Math.round(wx * S - (bFlip ? (bW - bAnchorX) : bAnchorX) + bShiftX);
        const bDrawY = Math.round(wy * S - bGroundY - 1);
        drawPixelShadow(ctx, wx * S + bShiftX, scGroundY * S, 18, false);
        const outfitId = state.outfit || 'default';
        const styledImg = (outfitId !== 'default') ? getOutfitSheet(bImg, prefix, outfitId) : bImg;
        drawLitCell(ctx, styledImg, bCol * bW, 0, bDrawX, bDrawY, bFlip, bW, bH);
        return;
      }
      const isSelfGuard = (state.isSelf || state === game.player);
      const guardStyle = isSelfGuard ? getActiveGuildStyle() : (state.guildStyle || 'orthodox');
      const inSwordGuard = (guardStyle !== 'martial') && !!images[prefix + '_sword_idle'] && (
        isSelfGuard
          ? (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500))
          : !!state.combatGuard
      );
      if (inSwordGuard && images[prefix + '_sword_idle']) {
        const gImg = images[prefix + '_sword_idle'];
        const gCol = Math.floor(game.time * 6.5) % 8;
        const gW = 72, gH = 56, gAnchorX = 32, gGroundY = 52;
        const gFlip = state.facing < 0;
        const gShiftX = (state.facing < 0 ? -inwardPx : inwardPx);
        const gDrawX = Math.round(wx * S - (gFlip ? (gW - gAnchorX) : gAnchorX) + gShiftX);
        const gDrawY = Math.round(wy * S - gGroundY - 1);
        drawPixelShadow(ctx, wx * S + gShiftX, scGroundY * S, 18, false);
        const outfitId = state.outfit || 'default';
        const styledImg = (outfitId !== 'default') ? getOutfitSheet(gImg, prefix, outfitId) : gImg;
        drawLitCell(ctx, styledImg, gCol * gW, 0, gDrawX, gDrawY, gFlip, gW, gH);
        return;
      }
      if (images[prefix + '_idle']) { img = images[prefix + '_idle']; row = 0; col = Math.floor(game.time * 3.5) % 8; }
      else { row = 0; col = 2; }
    }
  }

  const shiftX = (state.facing < 0 ? -inwardPx : inwardPx);
  const drawX = Math.round(wx * S - CELL / 2 + shiftX);
  const drawY = Math.round(wy * S - CELL + 2);

  // Sombra de contacto pixel-art en 2 capas (ancla al personaje de pie o sentado)
  const isSitAct = (act === 'sit' || act === 'sit_ground' || act === 'sit_bench_down' || act === 'sit_bench_up' || act === 'sit_ground_down' || act === 'sit_ground_up' || act === 'nap' || act === 'sleep');
  const airRatio = Math.max(0.4, 1 - (scGroundY - wy) / 28);
  const shW = Math.round(16 * airRatio);
  drawPixelShadow(ctx, wx * S + shiftX, scGroundY * S, shW, isSitAct);

  if (!img) return;
  const outfitId = state.outfit || 'default';
  const styledImg = (outfitId !== 'default') ? getOutfitSheet(img, prefix, outfitId) : img;
  drawLitCell(ctx, styledImg, col * CELL, row * CELL, drawX, drawY, state.facing < 0 && allowFlip);
}

function drawAtlasProp(ctx, atlasKey, idx, wx, wy, scale=1) {
  const img = images[atlasKey];
  if (!img) return;
  const col = idx % 6, row = Math.floor(idx / 6);
  const sz = Math.round(24 * scale);
  ctx.drawImage(img, col * 24, row * 24, 24, 24, Math.round(wx * S - sz / 2), Math.round(wy * S - sz + 2), sz, sz);
}

// === MAIN UPDATE & RENDER LOOP ===
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

let touchPref = localStorage.getItem('alteva_touch_pref') || 'auto';
function isTouchUIActive() {
  if (touchPref === 'on') return true;
  if (touchPref === 'off') return false;
  return (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
         window.innerWidth < 640;
}

function syncTouchModeClasses() {
  const wrap = document.getElementById('stageWrap');
  if (!wrap) return;
  const active = isTouchUIActive();
  const isPortrait = window.innerHeight > window.innerWidth * 1.05;
  wrap.classList.toggle('touch-active', active);
  wrap.classList.toggle('mobile-portrait-deck', active && isPortrait);
  wrap.classList.toggle('mobile-landscape-float', active && !isPortrait);
  const mobCtrl = document.getElementById('mobileControls');
  if (mobCtrl) mobCtrl.style.visibility = game.entered ? 'visible' : 'hidden';
}

function resizeCanvas() {
  syncTouchModeClasses();
  const wrap = document.getElementById('stageWrap');
  const activeTouch = isTouchUIActive();
  const isPortrait = window.innerHeight > window.innerWidth * 1.05;
  const reserveDeckH = (activeTouch && isPortrait) ? (82 + Math.min(220, Math.max(176, Math.round(window.innerHeight * 0.28)))) : 0;
  const availW = Math.max(CW, wrap.clientWidth);
  const availH = Math.max(CH, wrap.clientHeight - reserveDeckH);
  const exactInt = Math.floor(Math.min(availW / CW, availH / CH));
  const scale = (exactInt >= 2) ? exactInt : Math.max(1, Math.min(availW / CW, availH / CH));
  const dispW = Math.floor(CW * scale);
  const dispH = Math.floor(CH * scale);
  canvas.style.width = dispW + 'px';
  canvas.style.height = dispH + 'px';
  const frame = document.getElementById('canvasFrame');
  frame.style.width = dispW + 'px';
  frame.style.height = dispH + 'px';
}

function isModalBlocking() {
  return !game.entered || game.chatOpen || game.dialogueOpen || game.mapOpen ||
         game.wheelOpen || game.invOpen || game.questOpen || game.npcOpen || game.cookOpen || game.helpOpen || game.guildOpen;
}

let lastTs = 0, rafId = null, vitalTick = 0;

function update(dt) {
  if (game.shakeTimer > 0) {
    game.shakeTimer = Math.max(0, game.shakeTimer - dt);
    if (game.shakeTimer <= 0) game.shakeMag = 0;
  }
  if (game.hitStop > 0) {
    game.hitStop = Math.max(0, game.hitStop - dt);
    return;
  }
  game.time += dt;
  const sc = SCENES[game.sceneId];
  audio.ambientTick(dt, sc.biome);

  // Reloj del día y necesidades vitales (solo cuando estás explorando)
  if (game.entered) {
    // Stamina recovers ONLY in Guard Position (local/training); during active duels, server is authoritative
    if (!game.activeDuel) {
      const inGuardNow = !!game.combatGuard;
      if (inGuardNow && game.vitals.stamina < 100) {
        const rate = game.player.blocking ? 7 : 20;
        game.vitals.stamina = Math.min(100, game.vitals.stamina + rate * dt);
      }
      if (game.vitals.hp < 100 && game.player.action !== 'kneel_defeat') {
        game.vitals.hp = Math.min(100, game.vitals.hp + 12 * dt);
      }
    }
    if (game.pendingDuelInvite && performance.now() >= game.pendingDuelInvite.expiresAt) {
      game.pendingDuelInvite = null;
      if (typeof renderDuelInviteBanner === 'function') renderDuelInviteBanner();
    }
  }
  if (game.entered && !isModalBlocking()) {
    game.clock += dt * 0.055; // ~1 día cada 7.3 min (transiciones graduales)
    if (game.clock >= 24) { game.clock -= 24; game.day++; }
    // Clima dinámico: lluvia poco común (~14% de probabilidad cada ~75s reales)
    game.weatherTimer -= dt;
    if (game.weatherTimer <= 0) {
      if (game.weather === 'rain') {
        game.weather = 'clear';
        game.weatherTimer = 65 + Math.random() * 45;
      } else {
        game.weather = (Math.random() < 0.14) ? 'rain' : 'clear';
        game.weatherTimer = (game.weather === 'rain') ? (32 + Math.random() * 22) : (55 + Math.random() * 40);
        if (game.weather === 'rain' && !SCENES[game.sceneId]?.interior) {
          showFloatingNotice('Comienza a llover suavemente sobre el valle...');
        }
      }
    }
    if (game.weather === 'rain' && !SCENES[game.sceneId]?.interior && !CAVE_SCENES.has(game.sceneId)) {
      const gyPx = (SCENES[game.sceneId]?.groundY || 56) * S;
      for (const rd of rainDrops) {
        rd.x -= dt * 36;
        rd.y += rd.vy * dt;
        if (rd.y >= gyPx + 4) {
          if (rainSplashes.length < 18) rainSplashes.push({ x: rd.x, y: gyPx + Math.random() * 4, life: 0.18 });
          rd.y = -6 - Math.random() * 24;
          rd.x = Math.random() * (CW + 36);
        }
        if (rd.x < -8) rd.x += CW + 24;
      }
      for (let i = rainSplashes.length - 1; i >= 0; i--) {
        rainSplashes[i].life -= dt;
        if (rainSplashes[i].life <= 0) rainSplashes.splice(i, 1);
      }
    }
    vitalTick += dt;
    if (vitalTick >= 2.0) {
      vitalTick = 0;
      const moveMult = game.player.moving ? 1.5 : 0.6;
      game.vitals.hunger = Math.max(0, game.vitals.hunger - 0.35 * moveMult);
      game.vitals.thirst = Math.max(0, game.vitals.thirst - 0.45 * moveMult);
      game.vitals.energy = Math.max(0, game.vitals.energy - 0.25 * moveMult);
      updateHUD();
    }
  }

  // Expiración de invitación social
  if (game.pendingInvite && performance.now() > game.pendingInvite.expiresAt) {
    game.pendingInvite = null;
    hideInviteBanner();
  }

  // Interpolación de jugadores remotos
  for (const r of game.remotes.values()) {
    r.x += (r.tx - r.x) * Math.min(1, dt * 14);
    r.y += (r.ty - r.y) * Math.min(1, dt * 14);
    if (r.actionTimer > 0) r.actionTimer = Math.max(0, r.actionTimer - dt);
  }
  net.syncState(false);

  // Fade transición
  if (game.fadeDir !== 0) {
    game.fade += game.fadeDir * dt * 3.8;
    if (game.fade >= 1 && game.pendingTransition) {
      game.fade = 1;
      applyScene(game.pendingTransition.targetSceneId, game.pendingTransition.spawnX);
      game.pendingTransition = null;
      game.fadeDir = -1;
    } else if (game.fade <= 0) {
      game.fade = 0; game.fadeDir = 0;
    }
  }

  const p = game.player;
  if (p.iFrames > 0) p.iFrames = Math.max(0, p.iFrames - dt);
  if (p.backdashCd > 0) p.backdashCd = Math.max(0, p.backdashCd - dt);
  if (p.parryWindow > 0) p.parryWindow = Math.max(0, p.parryWindow - dt);
  if (p.parryCd > 0) p.parryCd = Math.max(0, p.parryCd - dt);
  const canBlockNow = !isModalBlocking() && game.fadeDir === 0 && !(game.fishing && game.fishing.active) && !!images[(game.character || 'hero') + '_sword_block'] && p.onGround && !p.action;
  if (game.keys.block && canBlockNow) {
    p.blocking = true;
    p.blockHoldTime = (p.blockHoldTime || 0) + dt;
    combatLastTime = performance.now();
  } else {
    p.blocking = false;
  }
  if (p.interactTimer > 0) {
    p.interactTimer -= dt;
    if (p.interactTimer <= 0 && p.viewMode === 'interact') p.viewMode = 'side';
  }
  if (p.actionTimer > 0) {
    p.actionTimer -= dt;
    // Física de esquive atrás (backdash en guardia) con impulso suave e i-frames
    if (game.combatActive && game.combatActive.isBackdash && p.action === 'sword_backdash' && p.actionDur > 0) {
      const ca = game.combatActive;
      const prog = Math.max(0, Math.min(1, 1 - (p.actionTimer / p.actionDur)));
      if (!ca.takeoffFired && prog >= 0.10) {
        ca.takeoffFired = true;
        spawnDust(p.x + p.facing * 2, p.y, 4);
      }
      if (prog >= 0.12 && prog <= 0.72 && ca.dashRem > 0) {
        const ease = 1.35 - 0.75 * ((prog - 0.12) / 0.60);
        const step = Math.min(ca.dashRem, ca.dashTotal * (dt / 0.25) * ease);
        const minX = (sc && typeof sc.minX === 'number') ? sc.minX : 6;
        const maxX = (sc && typeof sc.maxX === 'number') ? sc.maxX : 106;
        p.x = Math.max(minX, Math.min(maxX, p.x - p.facing * step));
        ca.dashRem -= step;
      }
      if (!ca.landedFired && prog >= 0.74) {
        ca.landedFired = true;
        spawnDust(p.x - p.facing * 1, p.y, 3);
        audio.land(sc.biome);
      }
    }
    // Destello en el pico del Parry (frame 3-4)
    else if (game.combatActive && game.combatActive.isParry && p.action === 'sword_parry' && p.actionDur > 0) {
      const ca = game.combatActive;
      const prog = Math.max(0, Math.min(1, 1 - (p.actionTimer / p.actionDur)));
      if (!ca.flashFired && prog >= 0.36) {
        ca.flashFired = true;
        spawnFx(p.x + p.facing * 9, p.y - 12, 'spark', 4);
      }
    }
    // Física táctil de combate: impulso progresivo y disparo de impacto en el frame real del golpe
    else if (game.combatActive && p.action === game.combatActive.moveId && p.actionDur > 0) {
      const ca = game.combatActive;
      const prog = Math.max(0, Math.min(1, 1 - (p.actionTimer / p.actionDur)));
      if (prog >= 0.28 && prog <= 0.58 && ca.lungeRem > 0) {
        const step = Math.min(ca.lungeRem, ca.lungeTotal * (dt / 0.16));
        const minX = (sc && typeof sc.minX === 'number') ? sc.minX : 6;
        const maxX = (sc && typeof sc.maxX === 'number') ? sc.maxX : 106;
        p.x = Math.max(minX, Math.min(maxX, p.x + p.facing * step));
        ca.lungeRem -= step;
      }
      if (!ca.impactFired && prog >= 0.42) {
        ca.impactFired = true;
        const isKick = ca.moveId.startsWith('kick_');
        const isHeavy = (ca.moveId === 'sword_overhead' || ca.moveId === 'sword_spin' || ca.moveId === 'kick_spin');
        audio.init();
        if (isKick) audio.kickWhoosh(isHeavy); else audio.swordSwing(isHeavy);
        spawnDust(p.x - p.facing * 2, p.y, isHeavy ? 5 : 3);
        const strikeX = p.x + p.facing * (isKick ? 11 : 13);
        spawnFx(strikeX, p.y - 9, 'spark', isHeavy ? 5 : 3);
        if (isHeavy) { game.shakeTimer = 0.09; game.shakeMag = 1; }
        // Colisión con el muñeco de entrenamiento de la escena
        const dm = game.trainingDummies && game.trainingDummies[game.sceneId];
        if (dm) {
          const dx = dm.x - p.x;
          const inFront = (dx * p.facing >= -4 && dx * p.facing <= 22) || (ca.moveId === 'sword_spin' && Math.abs(dx) <= 20);
          if (inFront) {
            dm.dir = (dx >= 0) ? 1 : -1;
            dm.recoil = isHeavy ? 0.56 : 0.42;
            dm.hits = (dm.comboTimer > 0 ? dm.hits : 0) + 1;
            dm.comboTimer = 2.4;
            audio.hitImpact(isHeavy);
            game.hitStop = isHeavy ? 0.052 : 0.036;
            game.shakeTimer = isHeavy ? 0.14 : 0.09;
            game.shakeMag = isHeavy ? 2 : 1;
            spawnFx(dm.x, p.y - 10, 'straw', isHeavy ? 8 : 5);
            spawnFx(dm.x, p.y - 12, 'spark', isHeavy ? 6 : 4);
            if (net.connected) {
              net.send({ type: 'dummy_hit', sceneId: game.sceneId, dir: dm.dir, heavy: !!isHeavy, y: p.y });
            }
            if (dm.hits >= 3 && dm.hits % 3 === 0 && !dm.counterTimer) {
              dm.counterTimer = 0.50;
            }
          }
        }
      }
    }
    if (p.actionTimer <= 0) {
      if (p.action === 'sit_bench_down') { playPlayerAction('sit', 99); }
      else if (p.action === 'sit_ground_down') { playPlayerAction('sit_ground', 99); }
      else { p.action = null; p.actionTimer = 0; game.combatActive = null; net.syncState(true); }
    }
  }
  const activeDummy = game.trainingDummies && game.trainingDummies[game.sceneId];
  if (activeDummy) {
    if (activeDummy.recoil > 0) activeDummy.recoil = Math.max(0, activeDummy.recoil - dt);
    if (activeDummy.comboTimer > 0) {
      activeDummy.comboTimer = Math.max(0, activeDummy.comboTimer - dt);
      if (activeDummy.comboTimer <= 0) activeDummy.hits = 0;
    }
    if (activeDummy.counterTimer > 0) {
      activeDummy.counterTimer = Math.max(0, activeDummy.counterTimer - dt);
      if (activeDummy.counterTimer <= 0) {
        activeDummy.recoil = 0.28;
        activeDummy.dir = (p.x >= activeDummy.x) ? 1 : -1;
        if (Math.abs(p.x - activeDummy.x) <= 22) {
          resolveIncomingHit(activeDummy.x, true, activeDummy);
        }
      }
    }
  }
  // Cámara horizontal con scroll suave en escenas panorámicas (worldWidth > W)
  {
    const worldW = (sc && sc.worldWidth) ? sc.worldWidth : W;
    const camMax = Math.max(0, worldW - W);
    if (camMax <= 0) {
      game.cameraX = 0;
    } else {
      const targetCam = Math.max(0, Math.min(camMax, p.x - W * 0.5));
      if (Math.abs(targetCam - (game.cameraX || 0)) > 48) {
        game.cameraX = targetCam;
      } else {
        game.cameraX = (game.cameraX || 0) + (targetCam - (game.cameraX || 0)) * Math.min(1, dt * 8.5);
      }
    }
  }
  if (game.companion.actionTimer > 0) {
    game.companion.actionTimer -= dt;
    if (game.companion.actionTimer <= 0) { game.companion.action = null; }
  }

  // Minijuego de pesca en vivo (quieto esperando en F3, jala solo en F2)
  if (game.fishing && game.fishing.active) {
    game.fishing.timer -= dt;
    if (game.fishing.phase === 'cast') {
      p.action = 'fish_cast';
      p.actionTimer = Math.max(0.05, game.fishing.timer);
      if (game.fishing.timer <= 0) {
        game.fishing.phase = 'wait';
        game.fishing.timer = (game.weather === 'rain' ? 0.95 : 1.5) + Math.random() * (game.weather === 'rain' ? 1.4 : 2.2);
        p.action = 'fish_wait';
        p.actionTimer = 0.5;
      }
    } else if (game.fishing.phase === 'wait') {
      p.action = 'fish_wait';
      p.actionTimer = 0.5;
      if (game.fishing.timer <= 0) {
        game.fishing.phase = 'bite';
        game.fishing.timer = 1.7;
        audio.bite();
        const gy = getSceneGroundY(sc, p.x);
        spawnFx(p.x + p.facing * 13, gy - 2, 'water', 6);
        showFloatingNotice('¡PICÓ! Pulsa [E] o [Espacio] para jalar');
      }
    } else if (game.fishing.phase === 'bite') {
      p.action = 'fish_wait';
      p.actionTimer = 0.5;
      if (game.fishing.timer <= 0) {
        game.fishing = null;
        p.action = null;
        audio.error();
        showFloatingNotice('El pez escapó... intenta de nuevo.');
      }
    }
  }

  // Movimiento
  // Si está sentado (banco o suelo) o en siesta, recupera energía suavemente; moverse inicia la animación de levantarse
  if ((p.action === 'sit' || p.action === 'sit_ground' || p.action === 'nap') && !isModalBlocking()) {
    game.vitals.energy = Math.min(100, game.vitals.energy + dt * (p.action === 'nap' ? 9 : 6));
    p.actionTimer = 99;
    if (game.keys.left || game.keys.right) { standUpFromSit(true); }
  }
  const canMove = !isModalBlocking() && game.fadeDir === 0 && !(game.fishing && game.fishing.active) && !p.blocking && (!p.action || p.action === 'nap');
  let dir = 0;
  if (canMove) {
    if (game.keys.left) dir -= 1;
    if (game.keys.right) dir += 1;
  }
  const fatigueMult = (game.vitals.energy <= 5 || game.vitals.hunger <= 5) ? 0.62 : 1.0;
  const inGuardStance = !!images[(game.character || 'hero') + '_sword_idle'] && (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
  const isSprint = !!(!inGuardStance && dir !== 0 && game.keys.sprint && game.vitals.energy > 5);
  const advancingGuard = inGuardStance && (dir === p.facing);
  const retreatingGuard = inGuardStance && (dir === -p.facing);
  const SPEED = (inGuardStance ? (retreatingGuard ? 17.5 : 21.5) : (isSprint ? 48 : 28)) * fatigueMult;
  if (dir !== 0) {
    if (!inGuardStance) p.facing = dir;
    p.guardMoveDir = inGuardStance ? (retreatingGuard ? -1 : 1) : 0;
    p.moving = true; p.sprinting = isSprint; p.viewMode = 'side';
    p.x += dir * SPEED * dt;
    if (isSprint) game.vitals.energy = Math.max(0, game.vitals.energy - dt * 2.0);
    p.walkTimer += dt;
    const frameDur = inGuardStance ? (retreatingGuard ? 0.105 : 0.092) : (isSprint ? 0.068 : 0.115);
    if (p.walkTimer >= frameDur) {
      p.walkTimer = 0;
      p.walkFrame = (p.walkFrame + 1) % 8;
      if (p.onGround && (p.walkFrame === 0 || p.walkFrame === 4)) {
        audio.step(sc.biome);
        spawnDust(p.x - dir * 2, p.y, isSprint ? 2 : 1);
      }
    }
  } else {
    p.moving = false; p.sprinting = false; p.guardMoveDir = 0; p.walkTimer = 0;
  }

  for (const npc of Object.values(NPCS)) { if (npc.talkTimer > 0) npc.talkTimer = Math.max(0, npc.talkTimer - dt); }
  for (const pet of PETS) { if (pet.happyTimer > 0) pet.happyTimer = Math.max(0, pet.happyTimer - dt); }

  // Gravedad y salto (respetando rampa/calzada groundFn)
  const curGroundY = getSceneGroundY(sc, p.x);
  if (!p.onGround) {
    p.vy += 150 * dt;
    p.y += p.vy * dt;
    if (p.y >= curGroundY) {
      p.y = curGroundY; p.vy = 0; p.onGround = true;
      spawnDust(p.x, p.y, 3); audio.land(sc.biome);
    }
  } else {
    p.y = curGroundY;
  }

  // Transiciones horizontales y límites reales (nunca pisar agua ni paredes)
  const minX = sc.minX || 6;
  const maxX = sc.maxX || (W - 6);
  if (p.x < minX) {
    if (sc.left) startTransition(sc.left, (SCENES[sc.left].maxX || (W - 10)) - 4);
    else p.x = minX;
  } else if (p.x > maxX) {
    if (sc.right) startTransition(sc.right, (SCENES[sc.right].minX || 10) + 4);
    else p.x = maxX;
  }

  // Partículas ambientales
  for (const pt of game.particles) {
    pt.phase += dt * 2.2;
    if (pt.type === 'water') pt.x += Math.sin(pt.phase) * dt * 1.5;
    else if (pt.type === 'leaves') {
      pt.x += (pt.vx + Math.sin(pt.phase) * 3) * dt;
      pt.y += pt.vy * dt;
      if (pt.y > sc.groundY) { pt.y = 4; pt.x = Math.random() * W; }
      if (pt.x < 0) pt.x = W;
    } else {
      pt.x += pt.vx * dt; pt.y += Math.sin(pt.phase) * 1.6 * dt;
      if (pt.x > W) pt.x = 0;
    }
  }
  for (let i = game.dust.length - 1; i >= 0; i--) {
    const d = game.dust[i]; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt;
    if (d.life <= 0) game.dust.splice(i, 1);
  }
  for (let i = game.fxParticles.length - 1; i >= 0; i--) {
    const f = game.fxParticles[i]; f.x += f.vx * dt; f.y += f.vy * dt; f.life -= dt;
    if (f.life <= 0) game.fxParticles.splice(i, 1);
  }
}


// === SISTEMA DE HORA Y CLIMA (5 VARIANTES PIXEL ART POR ESCENARIO: MAÑANA, MEDIODÍA, TARDE, NOCHE, LLUVIA) ===
const CAVE_SCENES = new Set(['sea_grotto', 'waterfall_cavern', 'hollow_heart', 'pass_crystal_mine', 'city_cistern']);
const sceneVariantCache = new Map();
const rainDrops = Array.from({ length: 48 }, () => ({
  x: Math.random() * CW,
  y: Math.random() * CH,
  vy: 145 + Math.random() * 55,
  len: 4 + Math.random() * 4
}));
const rainSplashes = [];

// === CICLO HORARIO FINO DE 24 HORAS CON ILUMINACIÓN GRADUAL CONTINUA ===
const DAY_LIGHTING_KEYFRAMES = [
  // h: hora (0..24), mode: variante visual en caché, tint: iluminación continua de sprites, ganancias dinámicas
  { h: 0.00,  mode: 'night',     mulR: 158, mulG: 170, mulB: 210, addR: 22,  addG: 36,  addB: 76,  addA: 0.22, lampGain: 1.00, fireflyGain: 1.00, nightFactor: 1.00 },
  { h: 4.00,  mode: 'night',     mulR: 158, mulG: 170, mulB: 210, addR: 22,  addG: 36,  addB: 76,  addA: 0.22, lampGain: 1.00, fireflyGain: 0.90, nightFactor: 1.00 },
  { h: 5.15,  mode: 'predawn',   mulR: 182, mulG: 180, mulB: 216, addR: 54,  addG: 52,  addB: 98,  addA: 0.16, lampGain: 0.72, fireflyGain: 0.32, nightFactor: 0.70 },
  { h: 6.35,  mode: 'dawn',      mulR: 238, mulG: 208, mulB: 196, addR: 244, addG: 162, addB: 120, addA: 0.16, lampGain: 0.18, fireflyGain: 0.00, nightFactor: 0.18 },
  { h: 8.50,  mode: 'morning',   mulR: 252, mulG: 246, mulB: 238, addR: 255, addG: 224, addB: 185, addA: 0.11, lampGain: 0.00, fireflyGain: 0.00, nightFactor: 0.00 },
  { h: 11.50, mode: 'noon',      mulR: 255, mulG: 255, mulB: 255, addR: 255, addG: 255, addB: 255, addA: 0.00, lampGain: 0.00, fireflyGain: 0.00, nightFactor: 0.00 },
  { h: 15.00, mode: 'noon',      mulR: 255, mulG: 255, mulB: 255, addR: 255, addG: 255, addB: 255, addA: 0.00, lampGain: 0.00, fireflyGain: 0.00, nightFactor: 0.00 },
  { h: 16.75, mode: 'afternoon', mulR: 252, mulG: 232, mulB: 198, addR: 252, addG: 188, addB: 108, addA: 0.13, lampGain: 0.00, fireflyGain: 0.00, nightFactor: 0.04 },
  { h: 18.35, mode: 'sunset',    mulR: 246, mulG: 196, mulB: 152, addR: 232, addG: 124, addB: 62,  addA: 0.22, lampGain: 0.38, fireflyGain: 0.05, nightFactor: 0.28 },
  { h: 19.85, mode: 'dusk',      mulR: 188, mulG: 182, mulB: 218, addR: 58,  addG: 50,  addB: 106, addA: 0.18, lampGain: 0.80, fireflyGain: 0.55, nightFactor: 0.72 },
  { h: 21.25, mode: 'night',     mulR: 158, mulG: 170, mulB: 210, addR: 22,  addG: 36,  addB: 76,  addA: 0.22, lampGain: 1.00, fireflyGain: 1.00, nightFactor: 1.00 },
  { h: 24.00, mode: 'night',     mulR: 158, mulG: 170, mulB: 210, addR: 22,  addG: 36,  addB: 76,  addA: 0.22, lampGain: 1.00, fireflyGain: 1.00, nightFactor: 1.00 },
];

function smoothstep01(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

function getLightingState(clock = game.clock, sc = SCENES[game.sceneId]) {
  const isInterior = !sc || sc.interior || CAVE_SCENES.has(sc.id);
  const h = ((Number.isFinite(clock) ? clock : 9.0) % 24 + 24) % 24;
  if (isInterior) {
    return {
      isInterior: true,
      isRain: false,
      fromMode: 'noon',
      toMode: 'noon',
      blend: 0,
      mulR: 255, mulG: 255, mulB: 255,
      addR: 255, addG: 255, addB: 255, addA: 0,
      lampGain: 0,
      fireflyGain: 0,
      nightFactor: 0,
    };
  }

  let a = DAY_LIGHTING_KEYFRAMES[0];
  let b = DAY_LIGHTING_KEYFRAMES[DAY_LIGHTING_KEYFRAMES.length - 1];
  for (let i = 0; i < DAY_LIGHTING_KEYFRAMES.length - 1; i++) {
    if (h >= DAY_LIGHTING_KEYFRAMES[i].h && h <= DAY_LIGHTING_KEYFRAMES[i + 1].h) {
      a = DAY_LIGHTING_KEYFRAMES[i];
      b = DAY_LIGHTING_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.h - a.h);
  const t = smoothstep01((h - a.h) / span);
  const lerp = (x, y) => x + (y - x) * t;

  let mulR = lerp(a.mulR, b.mulR);
  let mulG = lerp(a.mulG, b.mulG);
  let mulB = lerp(a.mulB, b.mulB);
  let addR = lerp(a.addR, b.addR);
  let addG = lerp(a.addG, b.addG);
  let addB = lerp(a.addB, b.addB);
  let addA = lerp(a.addA, b.addA);
  let lampGain = lerp(a.lampGain, b.lampGain);
  let fireflyGain = lerp(a.fireflyGain, b.fireflyGain);
  const nightFactor = lerp(a.nightFactor, b.nightFactor);

  const isRain = game.weather === 'rain';
  if (isRain) {
    // En lluvia, modula la oscuridad suavemente según la hora real del día
    const dim = 1 - nightFactor * 0.38;
    mulR = 196 * dim;
    mulG = 208 * dim;
    mulB = 222 * (1 - nightFactor * 0.24);
    addR = 84 * (1 - nightFactor * 0.55) + 22 * nightFactor * 0.55;
    addG = 108 * (1 - nightFactor * 0.55) + 38 * nightFactor * 0.55;
    addB = 134 * (1 - nightFactor * 0.45) + 84 * nightFactor * 0.45;
    addA = 0.20 + nightFactor * 0.14;
    lampGain = Math.max(lampGain * 0.78, nightFactor * 0.75);
    fireflyGain = 0;
  }

  return {
    isInterior: false,
    isRain,
    fromMode: isRain ? 'rain' : a.mode,
    toMode: isRain ? 'rain' : b.mode,
    blend: (isRain || a.mode === b.mode) ? 0 : t,
    mulR, mulG, mulB,
    addR, addG, addB, addA,
    lampGain,
    fireflyGain,
    nightFactor,
  };
}

function getTimePhase(clock = game.clock) {
  const h = ((Number.isFinite(clock) ? clock : 9.0) % 24 + 24) % 24;
  if (h < 4.5)  return 'midnight';
  if (h < 5.75) return 'predawn';
  if (h < 7.75) return 'dawn';
  if (h < 11.25) return 'morning';
  if (h < 15.5) return 'noon';
  if (h < 17.5) return 'afternoon';
  if (h < 19.35) return 'sunset';
  if (h < 21.0) return 'dusk';
  return 'night';
}

function getActiveVisualVariant(sc) {
  if (!sc || sc.interior || CAVE_SCENES.has(sc.id)) return 'noon';
  if (game.weather === 'rain') return 'rain';
  const st = getLightingState(game.clock, sc);
  return st.blend >= 0.5 ? st.toMode : st.fromMode;
}

function getTimeWeatherLabel() {
  const ph = getTimePhase(game.clock);
  const names = {
    midnight: 'Madrugada',
    predawn: 'Alba',
    dawn: 'Amanecer',
    morning: 'Mañana',
    noon: 'Mediodía',
    afternoon: 'Media tarde',
    sunset: 'Atardecer',
    dusk: 'Crepúsculo',
    night: 'Noche',
  };
  const label = names[ph] || 'Día';
  if (game.weather === 'rain') return `${label} · Lluvia`;
  return label;
}

const DEMO_TIME_STEPS = [
  { clock: 5.15,  weather: 'clear', notice: 'Alba · Primeras luces sobre el horizonte' },
  { clock: 6.35,  weather: 'clear', notice: 'Amanecer · Brisa rosada y oro suave' },
  { clock: 9.00,  weather: 'clear', notice: 'Mañana · Luz clara mediterránea' },
  { clock: 13.00, weather: 'clear', notice: 'Mediodía · Sol pleno' },
  { clock: 16.75, weather: 'clear', notice: 'Media tarde · Luz cálida alargada' },
  { clock: 18.35, weather: 'clear', notice: 'Atardecer · Cielo ámbar y faroles encendiéndose' },
  { clock: 19.85, weather: 'clear', notice: 'Crepúsculo · Hora azul y primeras estrellas' },
  { clock: 22.50, weather: 'clear', notice: 'Noche · Cielo estrellado y luciérnagas' },
  { clock: 15.00, weather: 'rain',  notice: 'Lluvia suave · ¡Pican más rápido los peces!' },
];

function cycleTimeWeatherDemo() {
  let nextIdx = 0;
  if (game.weather === 'rain') {
    nextIdx = 0;
  } else {
    const h = ((game.clock % 24) + 24) % 24;
    const found = DEMO_TIME_STEPS.findIndex(s => s.weather === 'clear' && s.clock > h + 0.35);
    nextIdx = found >= 0 ? found : DEMO_TIME_STEPS.length - 1;
  }
  const step = DEMO_TIME_STEPS[nextIdx];
  game.weather = step.weather;
  game.clock = step.clock;
  showFloatingNotice(step.notice);
  if (typeof updateHUD === 'function') updateHUD();
  saveProgress();
}

// === FUENTES DE LUZ NOCTURNA POR ESCENARIO (FAROLES, LÁMPARAS, VENTANAS, PUESTOS Y FARO) ===
const SCENE_NIGHT_LIGHTS = {
  interior_islet_tower: [
    { x: 59,  y: 34, r: 44, i: 0.90, kind: 'lamp' },
    { x: 179, y: 34, r: 44, i: 0.90, kind: 'lamp' },
    { x: 198, y: 89, r: 42, i: 0.88, kind: 'lamp' },
  ],
  west_station: [
    { x: 33,  y: 80, r: 34, i: 0.72, kind: 'window', w: 12, h: 18 },
    { x: 74,  y: 80, r: 36, i: 0.76, kind: 'window', w: 12, h: 18 },
    { x: 111, y: 70, r: 34, i: 0.68, kind: 'stall' },
    { x: 147, y: 80, r: 36, i: 0.76, kind: 'window', w: 12, h: 18 },
    { x: 190, y: 80, r: 34, i: 0.72, kind: 'window', w: 12, h: 18 },
  ],
  bakery_alley: [
    { x: 149, y: 64, r: 60, i: 1.00, kind: 'lamp' },
    { x: 111, y: 61, r: 40, i: 0.86, kind: 'lamp' },
    { x: 197, y: 82, r: 44, i: 0.78, kind: 'stall' },
    { x: 24,  y: 75, r: 28, i: 0.64, kind: 'window', w: 10, h: 14 },
    { x: 168, y: 26, r: 24, i: 0.52, kind: 'window', w: 10, h: 14 },
  ],
  clock_tower: [
    { x: 35,  y: 83, r: 54, i: 0.88, kind: 'stall' },
    { x: 65,  y: 80, r: 32, i: 0.72, kind: 'window', w: 9, h: 14 },
    { x: 152, y: 21, r: 28, i: 0.76, kind: 'clock' },
    { x: 108, y: 72, r: 28, i: 0.64, kind: 'window', w: 10, h: 12 },
    { x: 206, y: 46, r: 26, i: 0.56, kind: 'window', w: 10, h: 14 },
  ],
  town_park: [
    { x: 57,  y: 56, r: 68, i: 1.00, kind: 'lamp' },
    { x: 166, y: 56, r: 68, i: 1.00, kind: 'lamp' },
  ],
  town: [
    { x: 81,  y: 41, r: 70, i: 1.00, kind: 'lamp' },
    { x: 10,  y: 78, r: 34, i: 0.70, kind: 'window', w: 12, h: 14 },
    { x: 44,  y: 14, r: 26, i: 0.54, kind: 'window', w: 12, h: 14 },
    { x: 195, y: 44, r: 32, i: 0.68, kind: 'window', w: 12, h: 14 },
  ],
  market: [
    { x: 59,  y: 59, r: 56, i: 0.96, kind: 'lamp' },
    { x: 132, y: 80, r: 44, i: 0.74, kind: 'stall' },
    { x: 190, y: 60, r: 36, i: 0.62, kind: 'stall' },
    { x: 39,  y: 80, r: 24, i: 0.58, kind: 'window', w: 10, h: 14 },
    { x: 74,  y: 48, r: 22, i: 0.52, kind: 'window', w: 8,  h: 12 },
    { x: 120, y: 48, r: 22, i: 0.50, kind: 'window', w: 8,  h: 10 },
  ],
  bridge: [
    { x: 148, y: 74, r: 42, i: 0.80, kind: 'stall' },
    { x: 181, y: 51, r: 28, i: 0.66, kind: 'window', w: 12, h: 10 },
    { x: 22,  y: 44, r: 12, i: 0.55, kind: 'distant', reflectY: 76 },
    { x: 48,  y: 47, r: 12, i: 0.55, kind: 'distant', reflectY: 78 },
    { x: 66,  y: 50, r: 12, i: 0.52, kind: 'distant', reflectY: 80 },
  ],
  viaduct: [
    { x: 34,  y: 67, r: 12, i: 0.50, kind: 'distant' },
    { x: 176, y: 72, r: 12, i: 0.50, kind: 'distant' },
  ],
  arch_courtyard: [
    { x: 92,  y: 46, r: 32, i: 0.68, kind: 'window', w: 12, h: 14 },
    { x: 120, y: 46, r: 26, i: 0.58, kind: 'window', w: 10, h: 12 },
    { x: 194, y: 38, r: 34, i: 0.70, kind: 'window', w: 14, h: 14 },
    { x: 92,  y: 84, r: 36, i: 0.60, kind: 'stall' },
    { x: 196, y: 84, r: 36, i: 0.60, kind: 'stall' },
  ],
  arch_lantern_lane: [
    { x: 87,  y: 38, r: 60, i: 1.00, kind: 'lamp' },
    { x: 143, y: 36, r: 60, i: 1.00, kind: 'lamp' },
    { x: 82,  y: 26, r: 22, i: 0.68, kind: 'bulb' },
    { x: 94,  y: 29, r: 22, i: 0.68, kind: 'bulb' },
    { x: 106, y: 31, r: 22, i: 0.68, kind: 'bulb' },
    { x: 118, y: 29, r: 22, i: 0.68, kind: 'bulb' },
    { x: 130, y: 26, r: 22, i: 0.68, kind: 'bulb' },
    { x: 142, y: 21, r: 22, i: 0.68, kind: 'bulb' },
    { x: 153, y: 16, r: 22, i: 0.68, kind: 'bulb' },
    { x: 58,  y: 82, r: 26, i: 0.60, kind: 'window', w: 10, h: 14 },
    { x: 208, y: 86, r: 24, i: 0.58, kind: 'window', w: 10, h: 12 },
  ],
  arch_bell_square: [
    { x: 44,  y: 82, r: 46, i: 0.78, kind: 'stall' },
    { x: 180, y: 56, r: 28, i: 0.74, kind: 'clock' },
    { x: 38,  y: 28, r: 26, i: 0.58, kind: 'window', w: 12, h: 14 },
    { x: 75,  y: 48, r: 24, i: 0.55, kind: 'window', w: 10, h: 12 },
    { x: 118, y: 48, r: 26, i: 0.56, kind: 'window', w: 14, h: 12 },
  ],
  arch_sea_balcony: [
    { x: 22,  y: 66, r: 12, i: 0.52, kind: 'distant' },
    { x: 32,  y: 70, r: 12, i: 0.50, kind: 'distant' },
  ],
  arch_hidden_garden: [
    { x: 52,  y: 16, r: 24, i: 0.58, kind: 'window', w: 10, h: 10 },
    { x: 80,  y: 14, r: 24, i: 0.58, kind: 'window', w: 10, h: 10 },
    { x: 100, y: 16, r: 24, i: 0.55, kind: 'window', w: 10, h: 10 },
  ],
  market_bazaar_lane: [
    { x: 73,  y: 43, r: 62, i: 1.00, kind: 'lamp' },
    { x: 152, y: 41, r: 62, i: 1.00, kind: 'lamp' },
    { x: 96,  y: 78, r: 38, i: 0.70, kind: 'stall' },
    { x: 204, y: 78, r: 38, i: 0.70, kind: 'stall' },
    { x: 88,  y: 30, r: 24, i: 0.54, kind: 'window', w: 10, h: 12 },
  ],
  lighthouse: [
    { x: 80,  y: 18, r: 36, i: 0.90, kind: 'beacon' },
    { x: 35,  y: 66, r: 30, i: 0.72, kind: 'window', w: 10, h: 12 },
    { x: 106, y: 66, r: 26, i: 0.66, kind: 'window', w: 8,  h: 12 },
  ],
  harbor_pier: [
    { x: 113, y: 52, r: 16, i: 0.78, kind: 'distant', reflectY: 74 },
    { x: 68,  y: 82, r: 28, i: 0.68, kind: 'bulb', reflectY: 96 },
    { x: 166, y: 82, r: 28, i: 0.68, kind: 'bulb', reflectY: 96 },
  ],
  olive_chapel: [
    { x: 76,  y: 84, r: 46, i: 0.92, kind: 'lamp' },
    { x: 112, y: 84, r: 46, i: 0.92, kind: 'lamp' },
    { x: 96,  y: 42, r: 28, i: 0.66, kind: 'window', w: 12, h: 12 },
    { x: 131, y: 56, r: 24, i: 0.56, kind: 'window', w: 10, h: 10 },
  ],
  countryside: [
    { x: 176, y: 60, r: 24, i: 0.60, kind: 'window', w: 8, h: 10 },
  ],
  windmill_hill: [
    { x: 56,  y: 36, r: 34, i: 0.72, kind: 'window', w: 10, h: 12 },
  ],
  observatory: [
    { x: 114, y: 70, r: 34, i: 0.66, kind: 'window', w: 12, h: 14 },
    { x: 206, y: 70, r: 30, i: 0.62, kind: 'window', w: 12, h: 14 },
  ],
  islet_tower: [
    { x: 190, y: 24, r: 30, i: 0.72, kind: 'window', w: 8, h: 14 },
  ],
  pass_gorge: [
    { x: 117, y: 71, r: 56, i: 0.96, kind: 'lamp' },
  ],
  pass_hotspring: [
    { x: 78,  y: 71, r: 58, i: 0.94, kind: 'lamp', reflectY: 98 },
  ],
  pass_hermitage: [
    { x: 89, y: 75, r: 50, i: 0.94, kind: 'lamp' },
    { x: 136, y: 75, r: 50, i: 0.94, kind: 'lamp' },
    { x: 113, y: 51, r: 26, i: 0.62, kind: 'window', w: 8, h: 8 },
    { x: 65, y: 84, r: 24, i: 0.55, kind: 'window', w: 7, h: 11 },
  ],
  pass_skybridge: [
    { x: 41,  y: 63, r: 62, i: 1.00, kind: 'lamp' },
    { x: 145, y: 63, r: 62, i: 1.00, kind: 'lamp' },
  ],
  city_canal: [
    { x: 30,  y: 82, r: 62, i: 1.00, kind: 'lamp', reflectY: 104 },
    { x: 123, y: 82, r: 62, i: 1.00, kind: 'lamp', reflectY: 104 },
    { x: 137, y: 65, r: 30, i: 0.72, kind: 'lamp' },
    { x: 160, y: 68, r: 30, i: 0.72, kind: 'lamp' },
    { x: 94,  y: 62, r: 28, i: 0.62, kind: 'window', w: 14, h: 12 },
    { x: 179, y: 80, r: 34, i: 0.66, kind: 'stall' },
  ],
  city_plaza_theater: [
    { x: 68,  y: 71, r: 68, i: 1.00, kind: 'lamp' },
    { x: 156, y: 71, r: 68, i: 1.00, kind: 'lamp' },
    { x: 61,  y: 59, r: 34, i: 0.70, kind: 'window', w: 14, h: 28 },
    { x: 162, y: 59, r: 34, i: 0.70, kind: 'window', w: 14, h: 28 },
  ],
  city_craftsmen: [
    { x: 34,  y: 73, r: 52, i: 0.96, kind: 'lamp' },
    { x: 76,  y: 76, r: 56, i: 0.98, kind: 'lamp' },
    { x: 132, y: 79, r: 38, i: 0.80, kind: 'lamp' },
    { x: 162, y: 78, r: 42, i: 0.84, kind: 'lamp' },
    { x: 214, y: 77, r: 54, i: 0.96, kind: 'lamp' },
    { x: 98,  y: 88, r: 42, i: 0.76, kind: 'stall' },
    { x: 192, y: 88, r: 42, i: 0.74, kind: 'stall' },
  ],
  city_citadel_terrace: [
    { x: 44,  y: 57, r: 64, i: 1.00, kind: 'lamp' },
    { x: 116, y: 57, r: 64, i: 1.00, kind: 'lamp' },
    { x: 181, y: 73, r: 36, i: 0.84, kind: 'lamp' },
    { x: 219, y: 77, r: 36, i: 0.84, kind: 'lamp' },
    { x: 32,  y: 66, r: 12, i: 0.55, kind: 'distant' },
    { x: 76,  y: 70, r: 12, i: 0.55, kind: 'distant' },
    { x: 152, y: 72, r: 12, i: 0.55, kind: 'distant' },
  ],
};

function getSceneNightLights(sceneId, sc) {
  const base = SCENE_NIGHT_LIGHTS[sceneId] || [];
  const list = base.slice();
  if (sc && sc.nodes) {
    for (const nd of sc.nodes) {
      if (nd.kind === 'campfire') {
        const gy = (typeof getSceneGroundY === 'function') ? getSceneGroundY(sc, nd.x) : (sc.groundY || 58);
        list.push({ x: nd.x * S, y: gy * S - 5, r: 54, i: 0.92, kind: 'campfire' });
      }
    }
  }
  return list;
}

function getSceneNightLightWarmth(sc, cx, cy) {
  if (!sc) return 0;
  const lights = getSceneNightLights(sc.id, sc);
  let w = 0;
  for (const L of lights) {
    if (L.kind === 'distant') continue;
    const dx = cx - L.x;
    const dy = (cy - L.y) * 0.78;
    const dist = Math.hypot(dx, dy);
    const rad = L.r * 1.05;
    if (dist < rad) {
      w += Math.pow(1 - dist / rad, 1.55) * L.i;
    }
  }
  return Math.min(1, w);
}

function buildSceneVariantCanvas(sceneId, baseImg, mode, skipSyntheticLights) {
  const bw = Math.max(CW, baseImg.naturalWidth || baseImg.width || CW);
  const bh = Math.max(CH, baseImg.naturalHeight || baseImg.height || CH);
  const c = document.createElement('canvas');
  c.width = bw; c.height = bh;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = false;
  g.drawImage(baseImg, 0, 0, bw, bh);
  if (mode === 'noon') return c;

  const imgData = g.getImageData(0, 0, bw, bh);
  const d = imgData.data;

  // Paso 1: Afinidad suave de cielo (0..1) continua bajo copas de árboles y arcos (sin recorte vertical)
  const skyCont = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const yy = y / bh;
    const vFade = Math.max(0, Math.min(1, (0.64 - yy) / 0.14));
    if (vFade <= 0) continue;
    for (let x = 0; x < bw; x++) {
      const p = y * bw + x;
      const idx = p * 4;
      const r = d[idx], gr = d[idx + 1], b = d[idx + 2];
      const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
      const blueHue = Math.max(0, Math.min(1, (b - r + 6) / 22));
      const notTeal = Math.max(0, Math.min(1, (b - gr + 8) / 14));
      const blueVal = Math.max(0, Math.min(1, (b - 130) / 36));
      const lumSky  = Math.max(0, Math.min(1, (lum - 126) / 36));
      const blueAff = blueHue * notTeal * blueVal * lumSky;
      const cloudAff = Math.max(0, Math.min(1, (lum - 178) / 38)) * Math.max(0, Math.min(1, (34 - Math.abs(r - b)) / 22));
      skyCont[p] = Math.max(blueAff, cloudAff) * vFade;
    }
  }

  // Paso 2: Suavizado 3x3 (feather) para fundir techos, árboles y montañas sin bordes recortados
  const skySoft = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) {
    const y0 = y > 0 ? y - 1 : 0;
    const y2 = y < bh - 1 ? y + 1 : bh - 1;
    for (let x = 0; x < bw; x++) {
      const x0 = x > 0 ? x - 1 : 0;
      const x2 = x < bw - 1 ? x + 1 : bw - 1;
      const sum =
        skyCont[y0 * bw + x0] + skyCont[y0 * bw + x] + skyCont[y0 * bw + x2] +
        skyCont[y  * bw + x0] + skyCont[y  * bw + x] * 2 + skyCont[y  * bw + x2] +
        skyCont[y2 * bw + x0] + skyCont[y2 * bw + x] + skyCont[y2 * bw + x2];
      skySoft[y * bw + x] = sum / 10;
    }
  }

  const lightGainByMode = {
    night: 1.0,
    dusk: 0.78,
    predawn: 0.72,
    sunset: 0.38,
    evening: 0.38,
    dawn: 0.16,
  };
  const lightGain = lightGainByMode[mode] || 0.0;
  const lights = (!skipSyntheticLights && lightGain > 0) ? getSceneNightLights(sceneId, SCENES[sceneId]) : [];

  // Paso 3: Gradación continua cielo + terreno + iluminación cálida de lámparas y ventanas
  for (let y = 0; y < bh; y++) {
    const yy = y / bh;
    for (let x = 0; x < bw; x++) {
      const p = y * bw + x;
      const idx = p * 4;
      const r = d[idx], gr = d[idx + 1], b = d[idx + 2];
      const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
      const s = skySoft[p];
      const t = 1 - s;
      let tr = r, tg = gr, tb = b;
      let sr = r, sg = gr, sb = b;

      if (mode === 'predawn') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.04) / 0.56));
        const lumSoft = 0.72 + 0.28 * (lum / 255);
        sr = (42 * (1 - horiz) + 148 * horiz) * lumSoft;
        sg = (46 * (1 - horiz) + 106 * horiz) * lumSoft;
        sb = (98 * (1 - horiz) + 154 * horiz) * lumSoft;
        tr = r * 0.56 + 10;
        tg = gr * 0.56 + 12;
        tb = b * 0.76 + 24;
      } else if (mode === 'dawn') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.06) / 0.48));
        const cb = Math.max(0, Math.min(1, (lum - 188) / 67));
        sr = 122 * (1 - horiz) + 248 * horiz + cb * 14;
        sg = 152 * (1 - horiz) + 186 * horiz + cb * 22;
        sb = 212 * (1 - horiz) + 166 * horiz + cb * 14;
        const hi = Math.max(0, Math.min(1, (lum - 120) / 110));
        tr = r * (0.94 + 0.10 * hi) + 10 * hi + 4;
        tg = gr * (0.88 + 0.06 * hi) + 4;
        tb = b * (0.86 - 0.04 * hi) + 8 * (1 - hi);
      } else if (mode === 'morning') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.08) / 0.46));
        const lf = 0.72 + 0.28 * (lum / 255);
        sr = (145 * (1 - horiz) + 246 * horiz) * lf;
        sg = (192 * (1 - horiz) + 212 * horiz) * lf;
        sb = (234 * (1 - horiz) + 196 * horiz) * lf;
        tr = r * 1.03 + 6;
        tg = gr * 1.01 + 4;
        tb = b * 0.99 + 9;
      } else if (mode === 'afternoon') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.06) / 0.50));
        const cb = Math.max(0, Math.min(1, (lum - 190) / 65));
        sr = 148 * (1 - horiz) + 248 * horiz + cb * 10;
        sg = 178 * (1 - horiz) + 210 * horiz + cb * 14;
        sb = 224 * (1 - horiz) + 158 * horiz + cb * 6;
        const hi = Math.max(0, Math.min(1, (lum - 125) / 110));
        tr = r * (1.02 + 0.06 * hi) + 6 * hi;
        tg = gr * (0.97 + 0.03 * hi) + 2;
        tb = b * (0.88 - 0.05 * hi);
      } else if (mode === 'sunset' || mode === 'evening') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.04) / 0.50));
        const cb = Math.max(0, Math.min(1, (lum - 188) / 67));
        sr = 128 * (1 - horiz) + 242 * horiz + cb * 18;
        sg = 104 * (1 - horiz) + 150 * horiz + cb * 36;
        sb = 152 * (1 - horiz) + 102 * horiz + cb * 20;
        const hi = Math.max(0, Math.min(1, (lum - 110) / 110));
        tr = r * (0.96 + 0.14 * hi) + 13 * hi;
        tg = gr * (0.82 + 0.06 * hi) + 2;
        tb = b * (0.76 - 0.08 * hi) + 8 * (1 - hi);
      } else if (mode === 'dusk') {
        const horiz = Math.max(0, Math.min(1, (yy - 0.02) / 0.58));
        const lumSoft = 0.72 + 0.30 * (lum / 255);
        sr = (46 * (1 - horiz) + 134 * horiz) * lumSoft;
        sg = (52 * (1 - horiz) + 92 * horiz) * lumSoft;
        sb = (114 * (1 - horiz) + 148 * horiz) * lumSoft;
        tr = r * 0.58 + 10;
        tg = gr * 0.56 + 11;
        tb = b * 0.76 + 24;
      } else if (mode === 'night') {
        const horiz = Math.max(0, Math.min(1, yy / 0.62));
        const lumSoft = 0.68 + 0.36 * (lum / 255);
        sr = (18 * (1 - horiz) + 40 * horiz) * lumSoft;
        sg = (28 * (1 - horiz) + 58 * horiz) * lumSoft;
        sb = (60 * (1 - horiz) + 104 * horiz) * lumSoft;
        tr = r * 0.36 + 7;
        tg = gr * 0.43 + 13;
        tb = b * 0.65 + 25;
      } else if (mode === 'rain') {
        const horiz = Math.max(0, Math.min(1, yy / 0.58));
        const cb = Math.max(0, Math.min(1, (lum - 188) / 67));
        sr = 100 * (1 - horiz) + 138 * horiz + cb * 18;
        sg = 112 * (1 - horiz) + 148 * horiz + cb * 20;
        sb = 126 * (1 - horiz) + 160 * horiz + cb * 22;
        tr = (r * 0.68 + lum * 0.32) * 0.84;
        tg = (gr * 0.72 + lum * 0.28) * 0.88 + 3;
        tb = (b * 0.72 + lum * 0.28) * 0.96 + 10;
      }

      if (lightGain > 0 && lights.length > 0) {
        let warmTerrain = 0;
        let warmSkyHalo = 0;
        let winGlow = 0;
        for (let k = 0; k < lights.length; k++) {
          const L = lights[k];
          const dx = x - L.x;
          const dy = y - L.y;
          const rad = L.r;
          let effDy = dy;
          if (L.kind === 'lamp') effDy = dy * (dy > 0 ? 0.76 : 1.42);
          else if (L.kind === 'window' || L.kind === 'stall') effDy = dy * (dy > 0 ? 0.84 : 1.25);
          const dist = Math.hypot(dx, effDy);
          if (dist < rad) {
            const f = Math.pow(1 - dist / rad, 1.72) * L.i * lightGain;
            warmTerrain += f;
            const rawDist = Math.hypot(dx, dy);
            const haloR = rad * (L.kind === 'lamp' ? 0.25 : L.kind === 'bulb' ? 0.42 : L.kind === 'beacon' ? 0.38 : 0.20);
            if (rawDist < haloR) {
              warmSkyHalo += Math.pow(1 - rawDist / haloR, 2.2) * L.i * lightGain * 0.44;
            }
          }
          if (L.kind === 'window' && L.w && L.h) {
            const hw = L.w * 0.5, hh = L.h * 0.5;
            if (Math.abs(dx) <= hw && Math.abs(dy) <= hh) {
              if (lum < 96 && Math.abs(r - b) < 34) {
                const edge = (1 - Math.pow(dx / (hw + 1), 2)) * (1 - Math.pow(dy / (hh + 1), 2));
                const gVal = (0.38 + 0.34 * edge) * L.i * lightGain;
                if (gVal > winGlow) winGlow = gVal;
              }
            }
          }
        }
        if (warmTerrain > 0) {
          const w = warmTerrain > 1 ? 1 : warmTerrain;
          const wr = r * 1.16 + 40;
          const wg = gr * 0.98 + 18;
          const wb = b * 0.64 + 2;
          tr = tr * (1 - w) + (wr > 255 ? 255 : wr) * w;
          tg = tg * (1 - w) + (wg > 255 ? 255 : wg) * w;
          tb = tb * (1 - w) + (wb > 255 ? 255 : wb) * w;
        }
        if (winGlow > 0) {
          tr = tr * (1 - winGlow) + 250 * winGlow;
          tg = tg * (1 - winGlow) + 202 * winGlow;
          tb = tb * (1 - winGlow) + 102 * winGlow;
        }
        if (warmSkyHalo > 0) {
          const hs = warmSkyHalo > 0.72 ? 0.72 : warmSkyHalo;
          sr = sr * (1 - hs) + 255 * hs;
          sg = sg * (1 - hs) + 214 * hs;
          sb = sb * (1 - hs) + 128 * hs;
        }
      }

      const nr = tr * t + sr * s;
      const ng = tg * t + sg * s;
      const nb = tb * t + sb * s;
      d[idx]     = nr < 0 ? 0 : nr > 255 ? 255 : nr;
      d[idx + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng;
      d[idx + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb;
    }
  }
  g.putImageData(imgData, 0, 0);

  // Núcleos luminosos pixel-art en cristales de faroles, bombillas y faro
  if (lightGain > 0 && lights.length > 0) {
    for (const L of lights) {
      const lx = Math.round(L.x), ly = Math.round(L.y);
      if (L.kind === 'lamp') {
        g.fillStyle = mode === 'night' ? '#f5a82a' : 'rgba(245,168,42,0.55)';
        g.fillRect(lx - 2, ly - 2, 5, 5);
        g.fillStyle = mode === 'night' ? '#fee88a' : 'rgba(254,232,138,0.65)';
        g.fillRect(lx - 1, ly - 2, 3, 4);
        g.fillStyle = mode === 'night' ? '#fffce8' : 'rgba(255,252,232,0.75)';
        g.fillRect(lx - 1, ly - 1, 2, 2);
      } else if (L.kind === 'bulb') {
        g.fillStyle = mode === 'night' ? '#fcd34d' : 'rgba(252,211,77,0.55)';
        g.fillRect(lx - 1, ly - 1, 3, 3);
        g.fillStyle = '#fffdeb';
        g.fillRect(lx, ly, 1, 1);
      } else if (L.kind === 'beacon') {
        g.fillStyle = mode === 'night' ? '#fde047' : 'rgba(253,224,71,0.55)';
        g.fillRect(lx - 2, ly - 2, 5, 5);
        g.fillStyle = '#fffef0';
        g.fillRect(lx - 1, ly - 1, 3, 3);
      } else if (L.kind === 'distant' && mode === 'night') {
        g.fillStyle = '#fde68a';
        g.fillRect(lx, ly, 2, 1);
      }
    }
  }
  return c;
}
function getNativeNightImage(sceneId) {
  const img = images[sceneId + '_night'];
  return (img && img.complete && img.naturalWidth > 0) ? img : null;
}

function buildNativeNightBlendCanvas(sceneId, baseImg, nightImg, mode) {
  const blendWeights = {
    night: 1.0,
    dusk: 0.68,
    predawn: 0.62,
    sunset: 0.22,
    evening: 0.22,
    dawn: 0.14,
  };
  const nightAlpha = blendWeights[mode] || 0.0;
  if (nightAlpha >= 0.99) return nightImg;
  // Build clean twilight/dawn base WITHOUT synthetic light circles, then blend real artist-lit night image
  const baseCanvas = buildSceneVariantCanvas(sceneId, baseImg, mode, true);
  if (nightAlpha <= 0.005) return baseCanvas;
  const c = document.createElement('canvas');
  c.width = CW; c.height = CH;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(baseCanvas, 0, 0, CW, CH);
  g.save();
  g.globalAlpha = nightAlpha;
  g.drawImage(nightImg, 0, 0, CW, CH);
  g.restore();
  return c;
}

function getSceneVariantByMode(sceneId, mode) {
  const assetKey = resolveSceneAssetKey(sceneId);
  const baseImg = images[assetKey];
  if (!baseImg) return null;
  if (mode === 'noon') return baseImg;
  const nightImg = getNativeNightImage(assetKey);
  if (nightImg && mode === 'night') return nightImg;
  const key = assetKey + '__' + mode + (nightImg ? '__nat' : '');
  if (!sceneVariantCache.has(key)) {
    if (nightImg && (mode === 'dusk' || mode === 'predawn' || mode === 'sunset' || mode === 'evening' || mode === 'dawn')) {
      sceneVariantCache.set(key, buildNativeNightBlendCanvas(assetKey, baseImg, nightImg, mode));
    } else {
      sceneVariantCache.set(key, buildSceneVariantCanvas(assetKey, baseImg, mode, false));
    }
  }
  return sceneVariantCache.get(key);
}

function getSceneVariantImage(sceneId, sc) {
  return getSceneVariantByMode(sceneId, getActiveVisualVariant(sc));
}

function draw() {
  const sc = SCENES[game.sceneId];
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, CW, CH);
  const shX = (game.shakeTimer > 0 && game.shakeMag > 0) ? Math.round((Math.random() * 2 - 1) * game.shakeMag) : 0;
  const shY = (game.shakeTimer > 0 && game.shakeMag > 0) ? Math.round((Math.random() * 2 - 1) * game.shakeMag * 0.6) : 0;
  ctx.save();
  if (shX || shY) ctx.translate(shX, shY);

  // Cámara horizontal para escenarios panorámicos con scroll (ej. Dojos 512x128)
  const camPx = Math.round((game.cameraX || 0) * S);
  ctx.save();
  if (camPx) ctx.translate(-camPx, 0);

  // 1. Fondo nativo (224x128 o panorámico 512x128) con fundido gradual continuo entre horarios
  const lightState = getLightingState(game.clock, sc);
  const bgFrom = getSceneVariantByMode(game.sceneId, lightState.fromMode);
  const bgW = (bgFrom && (bgFrom.naturalWidth || bgFrom.width)) ? Math.max(CW, bgFrom.naturalWidth || bgFrom.width) : CW;
  const bgH = (bgFrom && (bgFrom.naturalHeight || bgFrom.height)) ? Math.max(CH, bgFrom.naturalHeight || bgFrom.height) : CH;
  if (bgFrom) ctx.drawImage(bgFrom, 0, 0, bgW, bgH);
  if (lightState.blend > 0.005 && lightState.toMode !== lightState.fromMode) {
    const bgTo = getSceneVariantByMode(game.sceneId, lightState.toMode);
    if (bgTo) {
      ctx.save();
      ctx.globalAlpha = lightState.blend;
      ctx.drawImage(bgTo, 0, 0, bgW, bgH);
      ctx.restore();
    }
  }
  if (lightState.isRain && lightState.nightFactor > 0.04) {
    ctx.fillStyle = `rgba(14, 24, 52, ${(lightState.nightFactor * 0.40).toFixed(3)})`;
    ctx.fillRect(camPx, 0, CW, CH);
  }

  // 1b. Tatami de combate en los Dojos de gremio (pixel-art nativo)
  if (sc && sc.tatami) {
    const t = sc.tatami;
    const x1 = Math.round(t.x1 * S);
    const x2 = Math.round(t.x2 * S);
    const ty = Math.round(sc.groundY * S - 2);
    const tw = Math.max(16, x2 - x1);
    ctx.fillStyle = '#3b2616';
    ctx.fillRect(x1 - 2, ty - 1, tw + 4, 8);
    ctx.fillStyle = t.accent || '#b85c38';
    ctx.fillRect(x1 - 1, ty, tw + 2, 6);
    ctx.fillStyle = '#d8c593';
    ctx.fillRect(x1 + 1, ty + 1, tw - 2, 4);
    ctx.fillStyle = '#c4ae79';
    for (let tx = x1 + 9; tx < x2 - 4; tx += 12) {
      ctx.fillRect(tx, ty + 1, 1, 4);
    }
    ctx.fillStyle = t.accent || '#b85c38';
    ctx.fillRect(Math.round((x1 + x2) / 2), ty + 1, 2, 4);
  }

  // 1b2. Movimiento sutil del agua en escenas acuáticas
  if (sc && sc.waterRegions && images.prop_water_shimmer) {
    const wFrame = Math.floor(game.time * 2.6) % 4;
    const sxBase = wFrame * 48;
    ctx.save();
    ctx.globalAlpha = lightState.nightFactor > 0.05 ? Math.max(0.32, 0.72 - lightState.nightFactor * 0.35) : 0.72;
    for (const r of sc.waterRegions) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip();
      for (let ty = r.y; ty < r.y + r.h; ty += 16) {
        for (let tx = r.x; tx < r.x + r.w; tx += 48) {
          ctx.drawImage(images.prop_water_shimmer, sxBase, 0, 48, 16, tx, ty, 48, 16);
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // 1c. Barcas animadas flotando en el agua
  if (sc && sc.boats && images.prop_boat_float) {
    for (let i = 0; i < sc.boats.length; i++) {
      const b = sc.boats[i];
      const frame = Math.floor((game.time * 3.2) + i * 1.7) % 4;
      const bx = Math.round(b.x * S - 24);
      const by = Math.round(b.y * S - 18);
      drawLitCell(ctx, images.prop_boat_float, frame * 48, 0, bx, by, !!b.flip, 48, 24);
    }
  }

  // 2. Solo props físicos asentados en el suelo a escala nativa 1:1 (sin mixels)
  if (sc.nodes) {
    for (const nd of sc.nodes) {
      const ngy = getSceneGroundY(sc, nd.x);
      if (nd.kind === 'campfire') {
        const flameIdx = (Math.floor(game.time * 5) % 2 === 0) ? 1 : 2;
        drawAtlasProp(ctx, 'atlas_props', flameIdx, nd.x, ngy, 1);
      } else if (nd.kind === 'board') {
        drawAtlasProp(ctx, 'atlas_props', 10, nd.x, ngy, 1);
      }
    }
  }

  // 4. Reliquia coleccionable
  if (sc.relic && !game.relics.has(sc.relic.id)) {
    const rx = Math.round(sc.relic.x * S);
    const ry = Math.round((sc.relic.y + Math.sin(game.time * 4) * 1.5) * S);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.35)'; ctx.fillRect(rx - 3, ry - 3, 8, 8);
    ctx.fillStyle = '#fbbf24'; ctx.fillRect(rx - 2, ry, 6, 2); ctx.fillRect(rx, ry - 2, 2, 6);
    ctx.fillStyle = '#fffbeb'; ctx.fillRect(rx, ry, 2, 2);
  }

  // 5. Portal Sierra / Bosque
  if (sc.portal) {
    const px = Math.round(sc.portal.x * S);
    const py = Math.round((getSceneGroundY(sc, sc.portal.x) - 10 + Math.sin(game.time * 3.5) * 1.0) * S);
    ctx.fillStyle = 'rgba(110, 231, 183, 0.88)';
    ctx.fillRect(px, py - 2, 2, 2); ctx.fillRect(px - 2, py, 2, 2); ctx.fillRect(px + 2, py, 2, 2);
  }

  // 6. Partículas ambientales y polvo
  for (const pt of game.particles) {
    const px = Math.round(pt.x * S), py = Math.round(pt.y * S);
    if (pt.type === 'leaves') {
      ctx.fillStyle = 'rgba(85, 118, 62, 0.85)'; ctx.fillRect(px, py, 2, 2);
    } else if (pt.type === 'water') {
      ctx.fillStyle = `rgba(235, 245, 255, ${0.35 + 0.45 * Math.sin(game.time * 4 + pt.phase)})`;
      ctx.fillRect(px, py, 2, 1);
    } else {
      ctx.fillStyle = `rgba(255, 248, 224, ${0.24 + 0.3 * Math.sin(game.time * 2.5 + pt.phase)})`;
      ctx.fillRect(px, py, 1, 1);
    }
  }
  for (const d of game.dust) {
    ctx.fillStyle = `rgba(220, 210, 190, ${Math.min(0.65, d.life * 1.8)})`;
    ctx.fillRect(Math.round(d.x * S), Math.round(d.y * S), 1, 1);
  }

  // 7. NPCs de esta escena: QUIETOS en F0 hasta interactuar, y animación sutil de conversación (F1<->F2) al hablar
  const talkAlt = Math.floor(game.time * 2.4) % 2;
  for (const npc of Object.values(NPCS)) {
    if (npc.scene !== game.sceneId) continue;
    const img = images[npc.id];
    if (!img) continue;
    const ngy = getSceneGroundY(sc, npc.x);
    const nx = Math.round(npc.x * S - CELL / 2);
    const ny = Math.round(ngy * S - CELL + 2);
    drawPixelShadow(ctx, npc.x * S, ngy * S, 16, false);

    const isTalking = (game.npcOpen && typeof currentNpcId !== 'undefined' && currentNpcId === npc.id) || (npc.talkTimer > 0);
    const frame = isTalking ? (talkAlt === 0 ? 1 : 2) : 0;
    const faceLeft = isTalking && (game.player.x < npc.x);
    drawLitCell(ctx, img, frame * CELL, 0, nx, ny, faceLeft);
  }

  // 8. Mascotas: sentadas quietas en F1, y animadas brevemente solo al acariciarlas
  for (const pet of PETS) {
    if (pet.scene !== game.sceneId) continue;
    const img = images[pet.id];
    if (!img) continue;
    const pgy = getSceneGroundY(sc, pet.x);
    const px = Math.round(pet.x * S - CELL / 2);
    const py = Math.round(pgy * S - CELL + 2);
    const pFrame = pet.happyTimer > 0 ? (Math.floor(game.time * 5) % 2 === 0 ? 0 : 1) : 1;
    drawLitCell(ctx, img, pFrame * CELL, 0, px, py, false);
  }

  // 9. Compañero en Plaza del Pueblo (soporta animaciones sincronizadas R)
  const p = game.player;
  if (game.sceneId === 'town') {
    const compKey = COMPANION_PAIR[game.character] || 'hero';
    const c = game.companion;
    drawCharacterSprite(ctx, compKey, c.x, sc.groundY, sc.groundY, {
      facing: p.x < c.x ? -1 : 1, onGround:true, moving:false, viewMode:'side', action:c.action
    });
  }

  // 10. Jugadores remotos
  for (const r of game.remotes.values()) {
    if (r.sceneId !== game.sceneId) continue;
    drawCharacterSprite(ctx, r.character, r.x, r.y, sc.groundY, r);
  }

  // 10b. Muñeco de entrenamiento interactivo (reacciona a golpes de espada y patadas)
  const sceneDummy = game.trainingDummies && game.trainingDummies[game.sceneId];
  if (sceneDummy && images.prop_dummy) {
    const dgy = getSceneGroundY(sc, sceneDummy.x);
    const dxPx = Math.round(sceneDummy.x * S - CELL / 2);
    const dyPx = Math.round(dgy * S - CELL + 2);
    ctx.fillStyle = 'rgba(34, 32, 28, 0.36)';
    ctx.fillRect(Math.round(sceneDummy.x * S - 9), Math.round(dgy * S), 18, 2);
    const dFrame = sceneDummy.recoil > 0.24 ? 1 : sceneDummy.recoil > 0.06 ? 2 : 0;
    const dFlip = (dFrame > 0) && (sceneDummy.dir < 0);
    drawLitCell(ctx, images.prop_dummy, dFrame * CELL, 0, dxPx, dyPx, dFlip, CELL, CELL);
    if (sceneDummy.counterTimer > 0) {
      const tx = Math.round(sceneDummy.x * S);
      const ty = dyPx - 4;
      ctx.fillStyle = (Math.floor(game.time * 18) % 2 === 0) ? '#ef4444' : '#fef08a';
      ctx.fillRect(tx - 1, ty - 7, 2, 5);
      ctx.fillRect(tx - 1, ty - 1, 2, 2);
    }
    if (sceneDummy.hits > 0 && sceneDummy.comboTimer > 0) {
      const label = sceneDummy.hits + ' HIT';
      const pop = 1 + Math.min(0.28, (sceneDummy.recoil || 0) * 0.45);
      const tx = Math.round(sceneDummy.x * S);
      const ty = dyPx + 4 - Math.round((sceneDummy.recoil || 0) * 6);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(pop, pop);
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#24150b';
      ctx.fillRect(-15, -7, 30, 9);
      ctx.fillStyle = sceneDummy.hits >= 5 ? '#f59e0b' : '#fef08a';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  // 11. Jugador principal
  const pGroundY = getSceneGroundY(sc, p.x);
  drawCharacterSprite(ctx, game.character, p.x, p.y, pGroundY, { ...p, isSelf: true, outfit: game.wardrobe?.outfit || 'default' });

  // 12. Caña extendida, sedal curvo, ondas y flotador EN EL AGUA mientras pescas
  if (game.fishing && game.fishing.active && game.fishing.phase !== 'cast') {
    const nd = game.fishing.node || {};
    const isBite = game.fishing.phase === 'bite';
    const fx = (typeof nd.waterX === 'number') ? nd.waterX : (p.x + p.facing * 14);
    const baseFy = (typeof nd.waterY === 'number') ? nd.waterY : (pGroundY - 12);
    const bob = Math.sin(game.time * (isBite ? 18 : 4.2)) * (isBite ? 1.1 : 0.45);
    const fy = baseFy + bob;

    // Extensión visible de la caña de bambú desde las manos hacia arriba/adelante
    const handX = p.x + p.facing * 2.5;
    const handY = p.y - 11.5;
    const tipX = p.x + p.facing * 10.0;
    const tipY = p.y - 21.0 + (isBite ? Math.sin(game.time * 24) * 0.6 : 0);
    ctx.strokeStyle = '#7c4d25';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(handX * S), Math.round(handY * S));
    ctx.lineTo(Math.round(tipX * S), Math.round(tipY * S));
    ctx.stroke();

    // Ondas concéntricas sobre la superficie del agua alrededor del flotador
    const ripplePhase = (game.time * (isBite ? 2.4 : 0.9)) % 1;
    const rx = (2.2 + ripplePhase * (isBite ? 5.2 : 3.2)) * S;
    const ry = rx * 0.36;
    ctx.strokeStyle = `rgba(224, 242, 254, ${((1 - ripplePhase) * (isBite ? 0.85 : 0.55)).toFixed(2)})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(Math.round(fx * S), Math.round((baseFy + 0.6) * S), rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Sedal curvo desde la punta de la caña hasta el flotador en el agua
    const midX = (tipX + fx) * 0.5;
    const midY = Math.min(tipY, fy) - 1.5 + (isBite ? 0 : 2.2);
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(tipX * S), Math.round(tipY * S));
    ctx.quadraticCurveTo(Math.round(midX * S), Math.round(midY * S), Math.round(fx * S), Math.round(fy * S));
    ctx.stroke();

    // Flotador escalado a la profundidad del agua
    const iconIdx = isBite ? 5 : 4;
    drawAtlasProp(ctx, 'atlas_props', iconIdx, fx, fy + 1.5, 0.38);
  }

  // 13. Partículas sociales / feedback FX
  for (const f of game.fxParticles) {
    const fx = Math.round(f.x * S), fy = Math.round(f.y * S);
    if (f.kind === 'heart') { ctx.fillStyle = '#f43f5e'; ctx.fillRect(fx - 1, fy, 4, 2); ctx.fillRect(fx, fy + 2, 2, 2); }
    else if (f.kind === 'note') { ctx.fillStyle = '#38bdf8'; ctx.fillRect(fx, fy, 2, 4); ctx.fillRect(fx + 2, fy, 2, 2); }
    else if (f.kind === 'gold') { ctx.fillStyle = '#fbbf24'; ctx.fillRect(fx, fy, 3, 3); }
    else if (f.kind === 'water') { ctx.fillStyle = '#bae6fd'; ctx.fillRect(fx, fy, 2, 2); }
    else if (f.kind === 'straw') { ctx.fillStyle = '#e8c166'; ctx.fillRect(fx, fy, 2, 1); ctx.fillStyle = '#a16c2c'; ctx.fillRect(fx + 1, fy + 1, 1, 1); }
    else if (f.kind === 'flash') { ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(0, 0, CW, CH); }
    else { ctx.fillStyle = '#fef08a'; ctx.fillRect(fx, fy, 2, 2); }
  }

  // 14. Efectos atmosféricos de clima y hora (lluvia, faroles graduales, faro y luciérnagas)
  if (!sc.interior && !CAVE_SCENES.has(sc.id)) {
    if (lightState.isRain) {
      ctx.strokeStyle = 'rgba(205, 228, 248, 0.58)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const rd of rainDrops) {
        const rx = Math.round(rd.x), ry = Math.round(rd.y);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 2, ry + Math.round(rd.len));
      }
      ctx.stroke();
      ctx.fillStyle = 'rgba(219, 238, 255, 0.72)';
      for (const sp of rainSplashes) {
        const sx = Math.round(sp.x), sy = Math.round(sp.y);
        ctx.fillRect(sx - 1, sy, 1, 1);
        ctx.fillRect(sx + 1, sy, 1, 1);
      }
    }
    if (lightState.lampGain > 0.03) {
      const hasNativeNight = !!getNativeNightImage(sc.id);
      const lights = getSceneNightLights(sc.id, sc);
      if (lights.length > 0) {
        const liveGain = lightState.lampGain;
        ctx.save();
        for (let k = 0; k < lights.length; k++) {
          const L = lights[k];
          const flicker = 0.88 + 0.12 * Math.sin(game.time * (L.kind === 'campfire' ? 9.5 : 3.2) + k * 2.17);
          // On scenes with native _night pixel art, skip soft radial halos so handcrafted pixel lighting stays crisp.
          // For campfires (or scenes still awaiting native _night), render hard-edged stepped pixel-art light bands.
          if ((!hasNativeNight && (L.kind === 'lamp' || L.kind === 'bulb' || L.kind === 'beacon')) || L.kind === 'campfire') {
            const lx = Math.round(L.x), ly = Math.round(L.y);
            const alpha = (L.kind === 'campfire' ? 0.24 : 0.18) * L.i * liveGain * flicker;
            const rOuter = L.kind === 'campfire' ? 8 : (L.kind === 'bulb' ? 4 : 6);
            const rInner = Math.max(2, Math.floor(rOuter * 0.5));
            ctx.fillStyle = `rgba(251, 191, 36, ${(alpha * 0.45).toFixed(3)})`;
            ctx.fillRect(lx - rOuter, ly - rOuter + 1, rOuter * 2, rOuter * 2 - 2);
            ctx.fillRect(lx - rOuter + 1, ly - rOuter, rOuter * 2 - 2, rOuter * 2);
            ctx.fillStyle = `rgba(255, 244, 196, ${alpha.toFixed(3)})`;
            ctx.fillRect(lx - rInner, ly - rInner, rInner * 2, rInner * 2);
          }
          if (liveGain > 0.30 && L.reflectY) {
            const reflScale = Math.min(1, (liveGain - 0.30) / 0.70);
            for (let rStep = 0; rStep < 4; rStep++) {
              const rx = Math.round(L.x - 1 + Math.sin(game.time * 2.8 + k + rStep * 1.4) * 1.8);
              const ry = Math.round(L.reflectY + rStep * 3);
              const ra = (0.42 - rStep * 0.09) * flicker * reflScale;
              ctx.fillStyle = `rgba(254, 224, 130, ${ra.toFixed(2)})`;
              ctx.fillRect(rx, ry, Math.max(1, 3 - Math.floor(rStep / 2)), 1);
            }
          }
        }
        ctx.restore();
      }
    }
    if (lightState.fireflyGain > 0.04) {
      for (let i = 0; i < 5; i++) {
        const fx = ((i * 43 + Math.sin(game.time * 0.85 + i * 2.1) * 14) % (CW - 16)) + 8;
        const fy = (sc.groundY * S - 20) - (i % 3) * 11 + Math.cos(game.time * 1.4 + i) * 3;
        const pulse = (0.35 + 0.55 * Math.sin(game.time * 3.8 + i * 1.7)) * lightState.fireflyGain;
        ctx.fillStyle = `rgba(254, 240, 138, ${pulse.toFixed(2)})`;
        ctx.fillRect(Math.round(fx), Math.round(fy), 1, 1);
      }
    }
  }

  ctx.restore(); // Fin de espacio mundo (cámara)

  // 15. Flechas de borde en exteriores
  const pulse = 0.45 + 0.35 * Math.sin(game.time * 3.5);
  ctx.fillStyle = `rgba(255, 252, 240, ${pulse})`;
  if (sc.left)  { ctx.fillRect(4, (sc.groundY - 6) * S, 2, 2); ctx.fillRect(6, (sc.groundY - 7) * S, 2, 6); }
  if (sc.right) { ctx.fillRect(CW - 6, (sc.groundY - 6) * S, 2, 2); ctx.fillRect(CW - 8, (sc.groundY - 7) * S, 2, 6); }

  // 16. Fade
  if (game.fade > 0.01) {
    ctx.fillStyle = `rgba(14, 18, 24, ${Math.min(1, game.fade)})`;
    ctx.fillRect(0, 0, CW, CH);
  }

  ctx.restore();
  renderWorldOverlay();
}

function loop(ts) {
  if (!lastTs) lastTs = ts;
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  update(dt);
  draw();
  if (game.cookOpen) updateCookingCanvas(dt);
  rafId = requestAnimationFrame(loop);
}

// === SYSTEMS_UI.JS: HUD, COCINA PASO A PASO, RULETA RADIAL R, DIARIO 55 ENCARGOS, MOCHILA, TIENDAS, MAPA Y CONTROLES ===

let noticeTimer = null;
function showFloatingNotice(msg) {
  const el = document.getElementById('floatingNotice');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('opacity-0');
  el.classList.add('opacity-100');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    el.classList.remove('opacity-100');
    el.classList.add('opacity-0');
  }, 2600);
}

let zoneToastTimer = null;
function showZoneToast(name) {
  const el = document.getElementById('zoneToast');
  if (!el) return;
  el.textContent = name;
  el.classList.remove('opacity-0');
  el.classList.add('opacity-100');
  clearTimeout(zoneToastTimer);
  zoneToastTimer = setTimeout(() => {
    el.classList.remove('opacity-100');
    el.classList.add('opacity-0');
  }, 2000);
}

function showInviteBanner(text) {
  const el = document.getElementById('inviteBanner');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
}
function hideInviteBanner() {
  const el = document.getElementById('inviteBanner');
  if (el) el.classList.add('hidden');
}

function formatClock(c) {
  const h = Math.floor(c) % 24;
  const m = Math.floor((c - Math.floor(c)) * 60);
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}

function updateHUD() {
  const hpBar = document.getElementById('barHp');
  const stBar = document.getElementById('barStamina');
  const hBar = document.getElementById('barHunger');
  const tBar = document.getElementById('barThirst');
  const eBar = document.getElementById('barEnergy');
  if (hpBar) hpBar.style.width = Math.round(game.vitals.hp ?? 100) + '%';
  if (stBar) stBar.style.width = Math.round(game.vitals.stamina ?? 100) + '%';
  if (hBar) hBar.style.width = Math.round(game.vitals.hunger) + '%';
  if (tBar) tBar.style.width = Math.round(game.vitals.thirst) + '%';
  if (eBar) eBar.style.width = Math.round(game.vitals.energy) + '%';
  const thp = document.getElementById('trackHp'); if (thp) thp.classList.toggle('is-low', (game.vitals.hp ?? 100) < 25);
  const tst = document.getElementById('trackStamina'); if (tst) tst.classList.toggle('is-low', (game.vitals.stamina ?? 100) < 20);
  const th = document.getElementById('trackHunger'); if (th) th.classList.toggle('is-low', game.vitals.hunger < 25);
  const tt = document.getElementById('trackThirst'); if (tt) tt.classList.toggle('is-low', game.vitals.thirst < 25);
  const te = document.getElementById('trackEnergy'); if (te) te.classList.toggle('is-low', game.vitals.energy < 25);
  const gb = document.getElementById('hudGuildBadge');
  if (gb) gb.textContent = (game.guild && game.guild.tag) ? game.guild.tag : 'ORT';

  const gEl = document.getElementById('hudGold');
  if (gEl) gEl.textContent = `${game.gold}`;
  const cEl = document.getElementById('hudClock');
  const rawPh = getTimePhase(game.clock);
  const phIconMap = {
    midnight: 'night', predawn: 'dawn', dawn: 'morning', morning: 'morning',
    noon: 'noon', afternoon: 'afternoon', sunset: 'evening', dusk: 'dusk', night: 'night'
  };
  const phMode = game.weather === 'rain' ? 'rain' : (phIconMap[rawPh] || 'noon');
  const isCompactHud = window.innerWidth < 520;
  if (cEl) cEl.textContent = isCompactHud
    ? `D${game.day} · ${formatClock(game.clock)}`
    : `Día ${game.day} · ${formatClock(game.clock)} · ${getTimeWeatherLabel()}`;
  syncCombatUI();
  const wIco = document.getElementById('hudWeatherIcon');
  if (wIco && wIco.dataset.mode !== phMode) {
    wIco.dataset.mode = phMode;
    const svgs = {
      dawn: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="4" y="5" width="4" height="2" fill="#fda4af"/><rect x="1" y="7" width="10" height="2" fill="#a78bfa"/><rect x="2" y="9" width="8" height="1" fill="#4f46e5"/><rect x="2" y="2" width="1" height="1" fill="#e0f2fe"/></svg>',
      morning: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="4" y="4" width="4" height="3" fill="#fbbf24"/><rect x="3" y="5" width="6" height="2" fill="#f59e0b"/><rect x="1" y="7" width="10" height="2" fill="#f472b6"/><rect x="2" y="9" width="8" height="1" fill="#93c5fd"/></svg>',
      noon: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="5" y="1" width="2" height="2" fill="#fde047"/><rect x="5" y="9" width="2" height="2" fill="#fde047"/><rect x="1" y="5" width="2" height="2" fill="#fde047"/><rect x="9" y="5" width="2" height="2" fill="#fde047"/><rect x="4" y="4" width="4" height="4" fill="#facc15"/><rect x="5" y="5" width="2" height="2" fill="#fef08a"/></svg>',
      afternoon: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="5" y="2" width="2" height="2" fill="#fcd34d"/><rect x="2" y="5" width="2" height="2" fill="#fbbf24"/><rect x="8" y="5" width="2" height="2" fill="#fbbf24"/><rect x="4" y="4" width="4" height="4" fill="#f59e0b"/><rect x="1" y="9" width="10" height="1" fill="#fb923c"/></svg>',
      evening: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="4" y="4" width="4" height="3" fill="#fb923c"/><rect x="3" y="5" width="6" height="2" fill="#f97316"/><rect x="1" y="7" width="10" height="2" fill="#c084fc"/><rect x="2" y="9" width="8" height="1" fill="#6366f1"/></svg>',
      dusk: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="4" y="3" width="4" height="5" fill="#fde68a"/><rect x="6" y="3" width="3" height="4" fill="#312e81"/><rect x="1" y="8" width="10" height="2" fill="#6366f1"/><rect x="2" y="2" width="1" height="1" fill="#fef08a"/></svg>',
      night: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="4" y="2" width="4" height="8" fill="#fef08a"/><rect x="3" y="3" width="6" height="6" fill="#fef08a"/><rect x="6" y="2" width="4" height="6" fill="#442a18"/><rect x="2" y="2" width="1" height="1" fill="#bae6fd"/><rect x="9" y="9" width="1" height="1" fill="#bae6fd"/></svg>',
      rain: '<svg class="px-ico px-ico-sm" viewBox="0 0 12 12"><rect x="3" y="2" width="6" height="4" fill="#cbd5e1"/><rect x="2" y="3" width="8" height="3" fill="#94a3b8"/><rect x="3" y="7" width="1" height="3" fill="#38bdf8"/><rect x="6" y="8" width="1" height="3" fill="#38bdf8"/><rect x="9" y="7" width="1" height="3" fill="#38bdf8"/></svg>'
    };
    wIco.innerHTML = svgs[phMode] || svgs.noon;
  }
  const qEl = document.getElementById('hudQuestTracker');
  if (qEl) {
    const tq = game.trackedQuest ? getQuestById(game.trackedQuest) : null;
    if (tq && isQuestActive(tq.id)) {
      const done = isQuestObjectiveMet(tq);
      qEl.innerHTML = `<span class="${done ? 'text-[#9bd48a]' : 'text-[#ecc97c]'} font-bold">${done ? '✓' : '▸'} ${tq.title}</span> <span class="text-[#d8c4a0]">(${getQuestProgressText(tq)})</span>`;
      qEl.classList.remove('hidden');
    } else {
      qEl.textContent = `Encargos: ${game.quests.done.length}/${QUESTS.length} · Pulsa Q`;
      qEl.classList.remove('hidden');
    }
  }
}

// === WORLD-SPACE OVERLAY (NAMETAGS, SPEECH BUBBLES, INTERACT PROMPT) ===
function renderWorldOverlay() {
  const ov = document.getElementById('worldOverlay');
  if (!ov || !game.entered) return;
  const now = performance.now();
  const frag = document.createDocumentFragment();

  function addTag(wx, wy, text, cls, yOff=21) {
    const wrap = document.createElement('div');
    wrap.style.position = 'absolute';
    wrap.style.left = (((wx - (game.cameraX || 0)) / W) * 100) + '%';
    wrap.style.top = (((wy - yOff) / H) * 100) + '%';
    wrap.style.transform = 'translate(-50%, -100%)';
    wrap.className = cls;
    wrap.textContent = text;
    frag.appendChild(wrap);
  }

  // NPCs names + marcador limpio de encargo (! / ?)
  const sc = SCENES[game.sceneId];
  for (const npc of Object.values(NPCS)) {
    if (npc.scene === game.sceneId) {
      const badge = getNpcQuestBadge(npc.id);
      const label = badge ? `${badge} ${npc.name}` : npc.name;
      const cls = badge === '?' ? 'nametag pixel-font text-[10px] font-bold text-[#23693b]'
        : badge === '!' ? 'nametag pixel-font text-[10px] font-bold text-[#9c5a12]'
        : 'nametag pixel-font text-[10px] font-bold text-[#fff8ea]';
      addTag(npc.x, getSceneGroundY(sc, npc.x), label, cls, 21);
    }
  }

  // Self bubble / nametag
  if (game.selfBubble && game.selfBubble.until > now) {
    addTag(game.player.x, game.player.y, game.selfBubble.text, 'speech-bubble pixel-font px-2 py-0.5 text-xs', 25);
  }
  if (net.connected) {
    addTag(game.player.x, game.player.y, game.username, 'nametag pixel-font text-[10px] font-bold', 20);
  }
  for (const r of game.remotes.values()) {
    if (r.sceneId !== game.sceneId) continue;
    if (r.bubble && r.bubble.until > now) addTag(r.x, r.y, r.bubble.text, 'speech-bubble pixel-font px-2 py-0.5 text-xs', 25);
    addTag(r.x, r.y, r.username, 'nametag pixel-font text-[10px] font-bold', 20);
  }

  ov.replaceChildren(frag);
}

// === CHAT ===
function addChatMessage(author, text, isSys=false, zone='') {
  const feed = document.getElementById('chatFeed');
  if (!feed) return;
  const row = document.createElement('div');
  row.className = 'chat-msg pixel-font px-2 py-1 text-xs leading-tight ' + (isSys ? 'sys' : '');
  if (isSys) row.textContent = text;
  else {
    const ns = document.createElement('span');
    ns.className = 'text-[#9e3f1d] font-bold';
    ns.textContent = zone ? `${author} [${zone}]: ` : `${author}: `;
    const ms = document.createElement('span');
    ms.textContent = text;
    row.appendChild(ns); row.appendChild(ms);
  }
  feed.appendChild(row);
  while (feed.children.length > 5) feed.removeChild(feed.firstChild);
  setTimeout(() => { row.style.opacity = '0'; setTimeout(() => row.remove(), 600); }, 8500);
}
function openChat() {
  if (isModalBlocking()) return;
  game.chatOpen = true; game.keys.left = false; game.keys.right = false;
  document.getElementById('chatForm').classList.remove('hidden');
  document.getElementById('chatInput').focus();
}
function closeChat() {
  game.chatOpen = false;
  const inp = document.getElementById('chatInput');
  inp.value = ''; inp.blur();
  document.getElementById('chatForm').classList.add('hidden');
}

// === DIALOGUE BOX ===
let dialogueTypeTimer = null, dialogueFullText = '', dialogueTyping = false;
function finishDialogueTyping() {
  if (!dialogueTyping) return;
  clearInterval(dialogueTypeTimer); dialogueTypeTimer = null; dialogueTyping = false;
  document.getElementById('dialogueText').textContent = dialogueFullText;
}
function openDialogue(title, text, isRelic=false) {
  game.dialogueOpen = true; game.keys.left = false; game.keys.right = false;
  const box = document.getElementById('dialogueBox');
  box.classList.remove('hidden'); box.classList.toggle('is-relic', isRelic);
  document.getElementById('dialogueTitle').textContent = title;
  const textEl = document.getElementById('dialogueText');
  textEl.textContent = ''; dialogueFullText = text; dialogueTyping = true;
  clearInterval(dialogueTypeTimer);
  audio.dialogueOpen();
  let idx = 0, tick = 0;
  dialogueTypeTimer = setInterval(() => {
    idx += 2; textEl.textContent = dialogueFullText.slice(0, idx);
    tick++; if (tick % 3 === 0) audio.blip(isRelic);
    if (idx >= dialogueFullText.length) finishDialogueTyping();
  }, 18);
}
function closeDialogue() {
  if (dialogueTyping) { finishDialogueTyping(); return; }
  game.dialogueOpen = false;
  document.getElementById('dialogueBox').classList.add('hidden');
}

function toggleHelpModal(force) {
  const want = (typeof force === 'boolean') ? force : !game.helpOpen;
  if (want) closeAllModals();
  game.helpOpen = want;
  const el = document.getElementById('helpOverlay');
  if (el) el.classList.toggle('hidden', !want);
  if (want) {
    document.querySelectorAll('[data-touch-pref]').forEach(b => {
      b.classList.toggle('pixel-btn-primary', b.dataset.touchPref === touchPref);
    });
    audio.mapOpen();
  } else {
    audio.mapClose();
  }
}

function toggleSwordGuardUI() {
  if (isModalBlocking() || (game.fishing && game.fishing.active)) return;
  const currentlyInGuard = !!(game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
  game.combatGuard = !currentlyInGuard;
  if (game.combatGuard) {
    game.player.viewMode = 'side';
    const dm = game.trainingDummies && game.trainingDummies[game.sceneId];
    if (dm && Math.abs(dm.x - game.player.x) > 1) game.player.facing = (dm.x >= game.player.x) ? 1 : -1;
  } else {
    combatLastTime = 0;
    game.keys.block = false;
    game.player.blocking = false;
  }
  if (game.activeDuel) {
    net.sendCombatInput('guard', { active: game.combatGuard });
  }
  net.syncState(true);
  audio.init();
  const style = getActiveGuildStyle();
  const weapon = getActiveWeaponMode(game.sceneId);
  if (style !== 'martial' && audio.guardDraw) audio.guardDraw(game.combatGuard);
  const onMsg = style === 'martial'
    ? 'Guardia marcial (puño limpio · recupera stamina).'
    : (weapon === 'wooden_sword'
      ? 'Guardia con espada de madera (Dojo · recupera stamina).'
      : 'Guardia con espada activada (recupera stamina).');
  const offMsg = style === 'martial' ? 'Guardia marcial bajada.' : 'Espada envainada.';
  showFloatingNotice(game.combatGuard ? onMsg : offMsg);
  syncCombatUI();
}

function syncCombatUI() {
  const inGuard = !!game.combatGuard;
  const hudBtn = document.getElementById('btnHudGuard');
  if (hudBtn) hudBtn.classList.toggle('is-active', inGuard);

  const deskBar = document.getElementById('desktopActionBar');
  if (deskBar) deskBar.classList.toggle('hidden', !game.entered || isModalBlocking());
  const ctxExp = document.getElementById('ctxExploreGroup');
  const ctxCom = document.getElementById('ctxCombatGroup');
  if (ctxExp) ctxExp.classList.toggle('hidden', inGuard);
  if (ctxCom) ctxCom.classList.toggle('hidden', !inGuard);

  const mobExp = document.getElementById('mobExplorePad');
  const mobCom = document.getElementById('mobCombatPad');
  const mobAux = document.getElementById('mobLeftCombatAux');
  const mobTog = document.getElementById('mobToggleCombat');
  const mobLbl = document.getElementById('mobCombatLbl');
  if (mobExp) mobExp.classList.toggle('hidden', inGuard);
  if (mobCom) mobCom.classList.toggle('hidden', !inGuard);
  if (mobAux) mobAux.classList.toggle('hidden', !inGuard);
  if (mobTog) mobTog.classList.toggle('is-active', inGuard);
  if (mobLbl) mobLbl.textContent = inGuard ? 'Envainar' : 'Combate';

  const style = getActiveGuildStyle();
  const weapon = getActiveWeaponMode(game.sceneId);
  const mJ = document.getElementById('ctxMoveJ');
  const mK = document.getElementById('ctxMoveK');
  const mL = document.getElementById('ctxMoveL');
  const gBadge = document.getElementById('ctxGuardBadge');
  const gExit = document.getElementById('ctxGuardExit');
  if (mJ && mK && mL) {
    if (style === 'martial') {
      mJ.textContent = 'Puño'; mK.textContent = 'Patada'; mL.textContent = 'Combo';
    } else if (style === 'swordsmen') {
      mJ.textContent = 'Estocada'; mK.textContent = 'Corte Pesado'; mL.textContent = 'Combo Hoja';
    } else {
      mJ.textContent = 'Espada'; mK.textContent = 'Patada'; mL.textContent = 'Combo';
    }
  }
  if (gBadge) {
    gBadge.textContent = style === 'martial'
      ? '🥋 PUÑO LIMPIO'
      : (weapon === 'wooden_sword' ? '🪵 ESPADA MADERA' : '⚔ GUARDIA');
  }
  if (gExit) gExit.textContent = style === 'martial' ? 'Bajar Guardia' : 'Envainar';

  const canDuelNear = !game.activeDuel && !!findNearestDuelTarget();
  const btnDuelExp = document.getElementById('btnCtxDuel');
  const btnDuelCom = document.getElementById('btnCtxDuelCombat');
  if (btnDuelExp) btnDuelExp.classList.toggle('hidden', !canDuelNear);
  if (btnDuelCom) btnDuelCom.classList.toggle('hidden', !canDuelNear);

  const mobSpr = document.getElementById('mobBtnSprint');
  if (mobSpr) mobSpr.classList.toggle('is-active', !!game.mobileSprintToggle);
}

function closeAllModals() {
  if (game.dialogueOpen) closeDialogue();
  if (game.mapOpen) toggleMap(false);
  if (game.wheelOpen) toggleSocialWheel(false);
  if (game.invOpen) toggleInvModal(false);
  if (game.questOpen) toggleQuestModal(false);
  if (game.npcOpen) closeNpcModal();
  if (game.cookOpen) closeCookingModal();
  if (game.wardrobeOpen) closeWardrobeModal();
  if (game.helpOpen) { game.helpOpen = false; const el = document.getElementById('helpOverlay'); if (el) el.classList.add('hidden'); }
  if (game.guildOpen) { game.guildOpen = false; const el = document.getElementById('guildOverlay'); if (el) el.classList.add('hidden'); }
  const eb = document.getElementById('emoteQuickBar');
  if (eb && !eb.classList.contains('hidden')) eb.classList.add('hidden');
  syncCombatUI();
}

// === INTERACT & NODES (PESCA, FORRAJEO, INSECTOS, MINERÍA, FOGATA, CAMA, COCINA) ===
function triggerInteract() {
  audio.init();
  // Si estamos pescando, tirar del sedal
  if (game.fishing && game.fishing.active) {
    if (game.fishing.phase === 'bite') {
      const pool = game.fishing.node.pool || ['sardine', 'seabass'];
      const hasPro = countItem('pro_rod') > 0;
      const pickIdx = hasPro && Math.random() < 0.45 ? Math.min(pool.length - 1, Math.floor(Math.random() * pool.length) + 1) : Math.floor(Math.random() * pool.length);
      const caught = pool[pickIdx];
      game.fishing = null;
      playPlayerAction('fish_pull', 0.35); setTimeout(() => { if (!game.fishing) playPlayerAction('fish_catch', 1.15); }, 360);
      game.vitals.energy = Math.max(0, game.vitals.energy - 4);
      addItem(caught, 1);
      audio.relic();
      spawnFx(game.player.x, game.player.y, 'gold', 7);
      showFloatingNotice(`¡Atrapaste: ${ITEMS[caught].name}!`);
    } else if (game.fishing.phase === 'wait') {
      game.fishing = null;
      playPlayerAction('fish_pull', 0.3);
      audio.error();
      showFloatingNotice('Jalaste antes de que picara.');
    }
    return;
  }

  if (game.dialogueOpen) { closeDialogue(); return; }
  if (isModalBlocking()) return;

  const near = getNearbyInteractive();
  if (!near) {
    game.player.viewMode = game.player.viewMode === 'front' ? 'side' : 'front';
    return;
  }
  game.player.viewMode = 'interact';
  game.player.interactTimer = 0.4;

  if (near.kind === 'relic') {
    game.relics.add(near.obj.id);
    game.gold += 30;
    syncLocalStorageOnly(); updateHUD();
    syncEconomy('reward', { kind: 'relic', id: near.obj.id }, { flushFirst: true });
    audio.relic();
    spawnFx(game.player.x, game.player.y, 'gold', 10);
    playPlayerAction('cheer', 1.1);
    openDialogue(`✦ Recuerdo: ${near.obj.title}`, near.obj.text + ' (+30 oro)', true);
  } else if (near.kind === 'npc') {
    openNpcModal(near.obj.id);
  } else if (near.kind === 'pet') {
    near.obj.happyTimer = 1.6;
    game.vitals.energy = Math.min(100, game.vitals.energy + 5);
    audio.social();
    spawnFx(near.obj.x, getSceneGroundY(SCENES[game.sceneId], near.obj.x), 'heart', 6);
    openDialogue(near.obj.name, near.obj.msg);
    updateHUD();
  } else if (near.kind === 'door') {
    game.player.viewMode = 'back';
    startTransition(near.obj.target, near.obj.spawnX, 'door');
  } else if (near.kind === 'portal') {
    game.player.viewMode = 'back';
    startTransition(near.obj.target, near.obj.spawnX, 'portal');
  } else if (near.kind === 'node') {
    handleNodeAction(near.obj);
  } else if (near.kind === 'spot') {
    openDialogue(near.obj.title, near.obj.text);
  }
}

function handleNodeAction(nd) {
  const key = `${game.sceneId}_${nd.kind}_${nd.x}`;
  const now = performance.now();

  if (nd.kind === 'cook') {
    openCookingModal();
    return;
  }
  if (nd.kind === 'board') {
    toggleQuestModal(true, 'available');
    return;
  }
  if (nd.kind === 'campfire') {
    game.vitals.energy = Math.min(100, game.vitals.energy + 8);
    updateHUD();
    openCookingModal();
    return;
  }
  if (nd.kind === 'bed') {
    const price = nd.price || 0;
    if (price > 0 && game.gold < price) {
      audio.error();
      showFloatingNotice(`Necesitas ${price} oro para dormir en la posada.`);
      return;
    }
    if (price > 0) game.gold -= price;
    game.vitals.energy = 100;
    game.day += 1;
    game.clock = 7.0;
    playPlayerAction('sleep', 1.4);
    audio.sleep();
    spawnFx(game.player.x, game.player.y, 'spark', 8);
    showFloatingNotice(`Descansaste hasta el amanecer del Día ${game.day}. ¡Energía al 100%!`);
    syncLocalStorageOnly(); updateHUD();
    if (price > 0) syncEconomy('reward', { kind: 'inn_bed', price }, { flushFirst: true });
    else saveProgress();
    return;
  }
  if (nd.kind === 'wardrobe') {
    openWardrobeModal(!!nd.shop);
    return;
  }
  if (nd.kind === 'stage') {
    game.player.x = nd.x;
    playPlayerAction('music', 4.5);
    audio.music();
    spawnFx(game.player.x, game.player.y - 14, 'note', 8);
    showFloatingNotice('Subiste al escenario y tocaste una melodía bajo las candilejas.');
    return;
  }
  if (nd.kind === 'bench') {
    if (game.player.action === 'sit' || game.player.action === 'sit_bench_down') {
      standUpFromSit(false);
    } else if (game.player.action === 'sit_bench_up') {
      return;
    } else {
      startSit('bench', nd);
    }
    return;
  }
  if (nd.kind === 'fish') {
    if (game.vitals.energy < 4) { audio.error(); showFloatingNotice('Estás muy cansado para pescar. Come o descansa.'); return; }
    if (typeof nd.waterX === 'number') {
      game.player.facing = (nd.waterX >= game.player.x) ? 1 : -1;
    }
    audio.splash();
    game.fishing = { active:true, phase:'cast', timer:0.28, node:nd };
    showFloatingNotice('Lanzaste el sedal... quédate quieto hasta que pique.');
    return;
  }

  // Recolección / Insectos / Minería con cooldown corto (3.5s)
  if (game.nodeCooldowns[key] && now < game.nodeCooldowns[key]) {
    showFloatingNotice('Espera unos segundos para volver a buscar aquí.');
    return;
  }
  if (game.vitals.energy < 4) { audio.error(); showFloatingNotice('Sin energía suficiente. Come o descansa.'); return; }

  game.nodeCooldowns[key] = now + 3500;
  game.vitals.energy = Math.max(0, game.vitals.energy - 4);
  const pool = nd.pool || ['herbs'];
  const picked = pool[Math.floor(Math.random() * pool.length)];
  const qty = Math.random() < 0.3 ? 2 : 1;
  addItem(picked, qty);

  if (nd.kind === 'forage') { playPlayerAction('forage', 0.9); audio.step('forest'); }
  else if (nd.kind === 'bug') { playPlayerAction('net', 0.9); audio.jump(); }
  else if (nd.kind === 'mine') { playPlayerAction('mine', 0.9); audio.chop(); }

  spawnFx(game.player.x, game.player.y, 'spark', 6);
  showFloatingNotice(`Obtuviste: ${ITEMS[picked].name} ×${qty}`);
}

function triggerJump() {
  audio.init();
  if (game.fishing && game.fishing.active) { triggerInteract(); return; }
  if (isModalBlocking()) return;
  const near = getNearbyInteractive();
  if (near && (near.kind === 'portal' || near.kind === 'door')) { triggerInteract(); return; }
  if (isSitAction(game.player.action) || game.player.action === 'nap') {
    standUpFromSit(true);
    return;
  }
  if (game.player.onGround) {
    game.player.vy = -44; game.player.onGround = false;
    spawnDust(game.player.x, game.player.y, 4); audio.jump();
  }
}

function swapCharacter() {
  audio.init();
  const idx = PLAYABLE_CHARS.indexOf(game.character);
  game.character = PLAYABLE_CHARS[(idx + 1) % PLAYABLE_CHARS.length];
  audio.blip(true);
  showFloatingNotice(`Ahora juegas como ${CHAR_NAMES[game.character]}`);
  saveProgress(); net.syncState(true);
}

// === RULETA RADIAL SOCIAL (R → ACEPTAR CON R) ===
function triggerSocialKey() {
  audio.init();
  if (!game.entered || game.chatOpen || game.cookOpen || game.npcOpen || game.invOpen || game.questOpen || game.mapOpen) return;
  // Si hay invitación pendiente, R la acepta inmediatamente!
  if (game.pendingInvite) {
    const inv = game.pendingInvite;
    game.pendingInvite = null;
    hideInviteBanner();
    net.sendSocialAccept(inv.fromId, inv.actionId);
    const act = SOCIAL_ACTIONS.find(a => a.id === inv.actionId);
    if (act) executeSocialAction(act, inv.fromName);
    return;
  }
  toggleSocialWheel();
}

function toggleSocialWheel(force) {
  const next = typeof force === 'boolean' ? force : !game.wheelOpen;
  if (next === game.wheelOpen) return;
  game.wheelOpen = next;
  const el = document.getElementById('socialWheelOverlay');
  if (next) {
    game.keys.left = false; game.keys.right = false;
    renderSocialWheel();
    el.classList.remove('hidden');
    audio.mapOpen();
  } else {
    el.classList.add('hidden');
    audio.mapClose();
  }
}

function renderSocialWheel() {
  const ring = document.getElementById('socialWheelRing');
  const partner = getNearbySocialPartner();
  const sub = document.getElementById('socialWheelSub');
  sub.textContent = partner
    ? `Cerca de: ${partner.name} (${partner.kind === 'remote' ? 'Aceptará con R' : 'Sincronizado'})`
    : 'Nadie cerca — harás el gesto en solitario (acércate a Clara/Viajero, un NPC o un jugador)';

  const rad = 112;
  let html = '';
  SOCIAL_ACTIONS.forEach((act, i) => {
    const ang = (i / SOCIAL_ACTIONS.length) * Math.PI * 2 - Math.PI / 2;
    const x = Math.round(Math.cos(ang) * rad);
    const y = Math.round(Math.sin(ang) * rad);
    const icon = getIconDataURL(act.atlas, act.idx);
    const keyNum = i === 9 ? '0' : String(i + 1);
    html += `<button type="button" data-social="${act.id}" style="transform:translate(calc(-50% + ${x}px), calc(-50% + ${y}px));" class="wheel-item pixel-btn absolute left-1/2 top-1/2 w-[78px] px-1 py-1.5 flex flex-col items-center gap-0.5 text-[10px] leading-tight">
      <span class="absolute -top-1.5 -right-1.5 bg-[#fbf1da] border border-[#6b4426] px-1 text-[9px] text-[#9e3f1d]">${keyNum}</span>
      <img src="${icon}" alt="${act.name}" class="w-6 h-6" style="image-rendering:pixelated;" />
      <span class="truncate max-w-full font-semibold">${act.name}</span>
    </button>`;
  });
  ring.innerHTML = html;
  ring.querySelectorAll('button[data-social]').forEach(btn => {
    btn.addEventListener('click', () => startSocialInteraction(btn.dataset.social));
  });
}

function startSocialInteraction(actionId) {
  const act = SOCIAL_ACTIONS.find(a => a.id === actionId);
  if (!act) return;
  toggleSocialWheel(false);
  const partner = getNearbySocialPartner();

  if (partner && partner.kind === 'remote') {
    net.sendSocialInvite(partner.id, act.id);
    showFloatingNotice(`Invitaste a ${partner.name} a ${act.name} (esperando que pulse R)...`);
    audio.blip(true);
    return;
  }

  if (partner && partner.kind === 'companion') {
    // El Compañero se alinea a la distancia exacta de contacto según la animación
    const halfD = SYNC_HALF_DIST[act.id] || 5.0;
    const center = Math.max(12 + halfD, Math.min(W - 12 - halfD, (game.player.x + game.companion.x) / 2));
    const leftSide = game.player.x <= game.companion.x;
    game.player.x = center + (leftSide ? -halfD : halfD);
    game.companion.x = center + (leftSide ? halfD : -halfD);
    game.player.facing = leftSide ? 1 : -1;
    game.companion.facing = leftSide ? -1 : 1;
    game.companion.action = act.id;
    game.companion.actionTimer = act.dur;
    game.companion.actionDur = act.dur;
    executeSocialAction(act, partner.name);
    return;
  }

  if (partner && partner.kind === 'npc') {
    game.player.facing = game.player.x <= partner.x ? 1 : -1;
    if (NPCS[partner.id]) NPCS[partner.id].talkTimer = act.dur;
    game.friendship[partner.id] = (game.friendship[partner.id] || 0) + 1;
    executeSocialAction(act, partner.name);
    return;
  }

  // Solitario
  executeSocialAction(act, null);
}

function executeSocialAction(act, partnerName) {
  playPlayerAction(act.id, act.dur);
  if (act.id === 'music') audio.guitar();
  else if (act.id === 'photo') audio.photo();
  else audio.social();

  spawnFx(game.player.x, game.player.y, act.particle || 'spark', 9);
  game.socialCount += 1;
  if (!game.socialUsed.includes(act.id)) game.socialUsed.push(act.id);

  let bubbleText = partnerName ? `${game.username} y ${partnerName} ${act.msg}!` : `${act.name}!`;
  if (act.id === 'rps') {
    const opts = ['Piedra', 'Papel', 'Tijera'];
    const a = opts[Math.floor(Math.random() * 3)], b = opts[Math.floor(Math.random() * 3)];
    bubbleText = partnerName ? `${a} vs ${b}!` : `¡${a}!`;
  } else if (act.id === 'share') {
    game.vitals.hunger = Math.min(100, game.vitals.hunger + 12);
    game.vitals.energy = Math.min(100, game.vitals.energy + 8);
  } else if (act.id === 'toast') {
    game.vitals.thirst = Math.min(100, game.vitals.thirst + 10);
  }
  game.selfBubble = { text: bubbleText, until: performance.now() + 3600 };
  showFloatingNotice(bubbleText);
  saveProgress();
  updateHUD();
}

// === SISTEMA COMPLETO DE COCINA PASO A PASO ===
const cook = {
  recipe: null,
  step: 0, // 0=select, 1=picar, 2=mortero, 3=fuego, 4=sazonar, 5=resultado
  cursor: 0, cursorDir: 1,
  hits: 0, score: 0,
  heat: 25, heatHolding: false, heatTime: 0, heatGoodTime: 0, burnt: false,
  resultItem: null, stars: 1
};

function openCookingModal() {
  closeAllModals();
  game.cookOpen = true;
  game.keys.left = false; game.keys.right = false;
  cook.step = 0; cook.recipe = null;
  document.getElementById('cookingOverlay').classList.remove('hidden');
  renderCookingUI();
  audio.mapOpen();
}

function closeCookingModal() {
  game.cookOpen = false;
  cook.heatHolding = false;
  document.getElementById('cookingOverlay').classList.add('hidden');
  if (game.player.action === 'cook') game.player.action = null;
}

function startRecipeCooking(recipeId) {
  const rec = RECIPES.find(r => r.id === recipeId);
  if (!rec || !hasRecipeIngredients(rec)) {
    audio.error();
    showFloatingNotice('Te faltan ingredientes para esta receta.');
    return;
  }
  consumeRecipeIngredients(rec);
  cook.recipe = rec;
  cook.step = 1;
  cook.cursor = 0.1; cook.cursorDir = 1;
  cook.hits = 0; cook.score = 0;
  cook.heat = 28; cook.heatHolding = false; cook.heatTime = 0; cook.heatGoodTime = 0; cook.burnt = false;
  playPlayerAction('cook', 18);
  audio.dialogueOpen();
  renderCookingUI();
}

function renderCookingUI() {
  const listWrap = document.getElementById('cookRecipeList');
  const stageWrap = document.getElementById('cookStageWrap');
  const promptEl = document.getElementById('cookPrompt');
  const btnAct = document.getElementById('btnCookAction');
  const stepBadges = document.getElementById('cookStepsBar');

  if (cook.step === 0) {
    listWrap.classList.remove('hidden');
    stageWrap.classList.add('hidden');
    listWrap.innerHTML = RECIPES.map(rec => {
      const ok = hasRecipeIngredients(rec);
      const outIcon = itemIconURL(rec.out);
      const reqHtml = rec.req.map(r => {
        const have = r.anyFish ? (getAnyFishId() ? 1 : 0) : r.anySeafood ? (getAnySeafoodId() ? 1 : 0) : countItem(r.id);
        const label = r.anyFish ? 'Cualquier pescado' : r.anySeafood ? 'Cangrejo/Calamar' : ITEMS[r.id].name;
        const cls = have >= r.qty ? 'text-[#23693b]' : 'text-[#a62c24]';
        return `<span class="${cls}">${label} ${Math.min(have, r.qty)}/${r.qty}</span>`;
      }).join(' · ');
      return `<div class="pixel-box p-2 flex items-center justify-between gap-2 ${ok ? '' : 'opacity-65'}">
        <div class="flex items-center gap-2 min-w-0">
          <img src="${outIcon}" class="w-8 h-8 shrink-0 bg-[#fbf1da] border border-[#8b633c] p-0.5" style="image-rendering:pixelated;" />
          <div class="min-w-0">
            <div class="text-xs sm:text-sm font-bold text-[#9e3f1d] truncate">${rec.name}</div>
            <div class="text-[11px] leading-tight">${reqHtml}</div>
          </div>
        </div>
        <button type="button" data-cook-rec="${rec.id}" ${ok ? '' : 'disabled'} class="pixel-btn ${ok ? 'pixel-btn-primary' : 'opacity-50 cursor-not-allowed'} px-2.5 py-1 text-xs font-bold shrink-0">Cocinar</button>
      </div>`;
    }).join('');
    listWrap.querySelectorAll('button[data-cook-rec]').forEach(b => {
      b.addEventListener('click', () => startRecipeCooking(b.dataset.cookRec));
    });
    return;
  }

  listWrap.classList.add('hidden');
  stageWrap.classList.remove('hidden');

  const names = ['1. Picar', '2. Mortero', '3. Fuego', '4. Sazonar'];
  stepBadges.innerHTML = names.map((n, i) => {
    const active = cook.step === i + 1;
    const done = cook.step > i + 1;
    return `<span class="px-2 py-0.5 border text-[11px] font-bold ${active ? 'bg-[#c25b2a] text-[#fff8ea] border-[#6b2910]' : done ? 'bg-[#d7e5c8] text-[#23693b] border-[#2f6f3e]' : 'bg-[#dfd0b2] text-[#7a5c3e] border-[#b89a6e]'}">${n}</span>`;
  }).join('');

  if (cook.step === 1) {
    promptEl.textContent = `Paso 1/4 · PICAR (${cook.hits}/3): Pulsa [Espacio] o el botón cuando el cursor cruce el centro verde.`;
    btnAct.textContent = '🔪 Picar ahora [Espacio]';
    btnAct.classList.remove('hidden');
  } else if (cook.step === 2) {
    promptEl.textContent = `Paso 2/4 · MORTERO (${cook.hits}/3): Machaca los ingredientes en la zona dorada.`;
    btnAct.textContent = '🥣 Machacar [Espacio]';
    btnAct.classList.remove('hidden');
  } else if (cook.step === 3) {
    promptEl.textContent = `Paso 3/4 · FUEGO (${cook.heatTime.toFixed(1)}/4.0s): Mantén pulsado [Espacio] o el botón para sostener la llama en la zona dorada.`;
    btnAct.textContent = '🔥 Mantener: Avivar Fuego [Espacio]';
    btnAct.classList.remove('hidden');
  } else if (cook.step === 4) {
    promptEl.textContent = `Paso 4/4 · SAZONAR Y EMPLATAR: Da el toque final exacto para tus estrellas de Chef.`;
    btnAct.textContent = '✨ Sazonar y Emplatar [Espacio]';
    btnAct.classList.remove('hidden');
  } else if (cook.step === 5) {
    const it = ITEMS[cook.resultItem];
    const starsStr = cook.burnt ? '💀 ¡Se quemó!' : '★'.repeat(cook.stars) + '☆'.repeat(3 - cook.stars);
    promptEl.innerHTML = `<span class="text-[#9e3f1d] font-bold">${it.name}</span> · ${starsStr} — Guardado en tu mochila.`;
    btnAct.textContent = 'Cocinar otro platillo';
    btnAct.classList.remove('hidden');
  }
}

function handleCookActionDown() {
  if (!game.cookOpen) return;
  audio.init();
  if (cook.step === 3) { cook.heatHolding = true; audio.sizzle(); return; }
  if (cook.step === 5) { cook.step = 0; renderCookingUI(); return; }
  if (cook.step === 1 || cook.step === 2 || cook.step === 4) {
    const dist = Math.abs(cook.cursor - 0.5);
    const pts = dist < 0.11 ? 3 : dist < 0.24 ? 2 : 1;
    cook.score += pts;
    cook.hits += 1;
    if (cook.step === 1) audio.chop();
    else if (cook.step === 2) audio.land('town');
    else audio.relic();

    if (cook.step === 1 && cook.hits >= 3) { cook.step = 2; cook.hits = 0; cook.cursor = 0.1; }
    else if (cook.step === 2 && cook.hits >= 3) { cook.step = 3; cook.hits = 0; }
    else if (cook.step === 4) {
      finishCooking();
      return;
    }
    renderCookingUI();
  }
}

function handleCookActionUp() {
  if (cook.step === 3) cook.heatHolding = false;
}

function finishCooking() {
  cook.step = 5;
  if (cook.burnt) {
    cook.resultItem = 'burnt_dish';
    cook.stars = 0;
    addItem('burnt_dish', 1);
    audio.error();
  } else {
    cook.resultItem = cook.recipe.out;
    const heatRatio = cook.heatGoodTime / 4.0;
    const total = cook.score + heatRatio * 9;
    cook.stars = total >= 22 ? 3 : total >= 15 ? 2 : 1;
    addItem(cook.resultItem, 1);
    if (cook.stars === 3) {
      game.gold += 10;
      showFloatingNotice('★★★ ¡Obra Maestra Chef! (+10 oro bonus)');
      syncEconomy('reward', { kind: 'cook_bonus' }, { flushFirst: true });
    }
    audio.questDone();
  }
  game.vitals.energy = Math.max(0, game.vitals.energy - 5);
  game.player.action = null;
  saveProgress(); updateHUD(); renderCookingUI();
}

function updateCookingCanvas(dt) {
  const c = document.getElementById('cookCanvas');
  if (!c) return;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, CW, CH);

  if (images.cooking_station) g.drawImage(images.cooking_station, 0, 0, CW, CH);

  if (cook.step === 1 || cook.step === 2 || cook.step === 4) {
    const speed = cook.step === 1 ? 1.35 : cook.step === 2 ? 1.55 : 1.75;
    cook.cursor += cook.cursorDir * speed * dt;
    if (cook.cursor >= 1) { cook.cursor = 1; cook.cursorDir = -1; }
    if (cook.cursor <= 0) { cook.cursor = 0; cook.cursorDir = 1; }

    // Icono del ingrediente actual en el centro
    const iconIdx = cook.step === 1 ? (cook.hits >= 2 ? cook.recipe.prepIcon : ITEMS[cook.recipe.req[0].id].idx)
                  : cook.step === 2 ? cook.recipe.prepIcon : ITEMS[cook.recipe.out].idx;
    const atlas = images.atlas_cooking;
    if (atlas) {
      const col = iconIdx % 6, row = Math.floor(iconIdx / 6);
      g.drawImage(atlas, col * 24, row * 24, 24, 24, 100, 36, 24, 24);
    }
    // Icono de acción (atlas_props 12=Picar, 13=Mortero, 16=Sazonar)
    const propIdx = cook.step === 1 ? 12 : cook.step === 2 ? 13 : 16;
    if (images.atlas_props) {
      const col = propIdx % 6, row = Math.floor(propIdx / 6);
      g.drawImage(images.atlas_props, col * 24, row * 24, 24, 24, 132, 32, 24, 24);
    }

    // Barra de precisión
    const bx = 32, by = 96, bw = 160, bh = 14;
    g.fillStyle = '#14100d'; g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    g.fillStyle = '#7f1d1d'; g.fillRect(bx, by, bw, bh);
    g.fillStyle = '#ca8a04'; g.fillRect(bx + bw * 0.26, by, bw * 0.48, bh);
    g.fillStyle = '#22c55e'; g.fillRect(bx + bw * 0.39, by, bw * 0.22, bh);
    const cx = Math.round(bx + cook.cursor * (bw - 4));
    g.fillStyle = '#ffffff'; g.fillRect(cx, by - 3, 4, bh + 6);
  } else if (cook.step === 3) {
    cook.heatTime += dt;
    cook.heat += (cook.heatHolding ? 58 : -34) * dt;
    cook.heat = Math.max(0, Math.min(100, cook.heat));
    if (cook.heat >= 42 && cook.heat <= 78) cook.heatGoodTime += dt;
    if (cook.heat >= 96) cook.burnt = true;
    if (cook.heatTime >= 4.0) { cook.step = 4; cook.cursor = 0.1; cook.heatHolding = false; renderCookingUI(); }

    // Icono hervir/saltear + llama
    const propIdx = cook.recipe.heat === 'hervir' ? 14 : 15;
    if (images.atlas_props) {
      const col = propIdx % 6, row = Math.floor(propIdx / 6);
      g.drawImage(images.atlas_props, col * 24, row * 24, 24, 24, 100, 34, 24, 24);
    }
    // Termómetro
    const bx = 32, by = 96, bw = 160, bh = 14;
    g.fillStyle = '#14100d'; g.fillRect(bx - 2, by - 2, bw + 4, bh + 4);
    g.fillStyle = '#1e3a8a'; g.fillRect(bx, by, bw * 0.42, bh);
    g.fillStyle = '#eab308'; g.fillRect(bx + bw * 0.42, by, bw * 0.36, bh);
    g.fillStyle = '#dc2626'; g.fillRect(bx + bw * 0.78, by, bw * 0.22, bh);
    const hx = Math.round(bx + (cook.heat / 100) * (bw - 4));
    g.fillStyle = '#ffffff'; g.fillRect(hx, by - 3, 4, bh + 6);
    document.getElementById('cookPrompt').textContent = `Paso 3/4 · FUEGO (${cook.heatTime.toFixed(1)}/4.0s): Mantén la llama en la zona dorada.`;
  } else if (cook.step === 5 && cook.resultItem) {
    const it = ITEMS[cook.resultItem];
    if (images.atlas_cooking) {
      const col = it.idx % 6, row = Math.floor(it.idx / 6);
      g.drawImage(images.atlas_cooking, col * 24, row * 24, 24, 24, 88, 30, 48, 48);
    }
  }
}

// === MODAL DE NPC (ENCARGOS, TIENDA, MUSEO, POSADA) ===
let currentNpcId = null, currentNpcTab = 'quests';

function openNpcModal(npcId) {
  closeAllModals();
  currentNpcId = npcId;
  currentNpcTab = 'quests';
  game.npcOpen = true;
  game.keys.left = false; game.keys.right = false;
  document.getElementById('npcOverlay').classList.remove('hidden');
  renderNpcModal();
  audio.dialogueOpen();
}

function closeNpcModal() {
  game.npcOpen = false;
  currentNpcId = null;
  document.getElementById('npcOverlay').classList.add('hidden');
}

function renderNpcModal() {
  const npc = NPCS[currentNpcId];
  if (!npc) return;

  // Retrato 48x48
  const pc = document.getElementById('npcPortrait');
  const pg = pc.getContext('2d');
  pg.imageSmoothingEnabled = false;
  pg.clearRect(0, 0, 48, 48);
  if (images[npc.id]) pg.drawImage(images[npc.id], 0, 0, 48, 48, 0, 0, 48, 48);

  document.getElementById('npcName').textContent = npc.name;
  document.getElementById('npcRole').textContent = `${npc.role} · Amistad ♥ ${game.friendship[npc.id] || 0}`;
  document.getElementById('npcGreeting').textContent = npc.greeting;

  // Pestañas
  const tabsEl = document.getElementById('npcTabs');
  const tabs = [{ id:'quests', label:'Encargos' }];
  if (npc.shop) tabs.push({ id:'buy', label:'Comprar' }, { id:'sell', label:'Vender' });
  if (npc.isMuseum) tabs.push({ id:'museum', label:`Museo (${game.museum.length}/8)` });
  tabsEl.innerHTML = tabs.map(t => `<button type="button" data-npctab="${t.id}" class="pixel-btn px-2.5 py-1 text-xs font-bold ${currentNpcTab === t.id ? 'pixel-btn-primary' : ''}">${t.label}</button>`).join('');
  tabsEl.querySelectorAll('button[data-npctab]').forEach(b => {
    b.addEventListener('click', () => { currentNpcTab = b.dataset.npctab; renderNpcModal(); });
  });

  const body = document.getElementById('npcBody');
  if (currentNpcTab === 'quests') {
    const turnIns = game.quests.active.map(getQuestById).filter(q => q && (q.turnInNpc || q.npc) === npc.id && isQuestObjectiveMet(q));
    const avail = QUESTS.filter(q => q.npc === npc.id && !isQuestActive(q.id) && !isQuestDone(q.id));
    const inProg = game.quests.active.map(getQuestById).filter(q => q && q.npc === npc.id && !turnIns.includes(q));

    let html = '';
    if (turnIns.length) {
      html += `<div class="text-xs font-bold text-[#23693b] uppercase mb-1">Listos para entregar</div>`;
      turnIns.forEach(q => {
        html += `<div class="pixel-box p-2 mb-2 flex items-center justify-between gap-2 border-[#2f6f3e]">
          <div><div class="text-xs font-bold text-[#23693b]">✓ ${q.title}</div><div class="text-[11px] text-[#2c1a0e]">${q.desc}</div><div class="text-[11px] text-[#9e3f1d]">Recompensa: +${q.rewardGold} oro${q.rewardItem ? ' + ' + ITEMS[q.rewardItem].name : ''}</div></div>
          <button type="button" data-qdone="${q.id}" class="pixel-btn pixel-btn-primary px-2.5 py-1 text-xs font-bold shrink-0">Entregar</button>
        </div>`;
      });
    }
    if (avail.length) {
      html += `<div class="text-xs font-bold text-[#9e3f1d] uppercase mb-1">Encargos disponibles (${avail.length})</div>`;
      avail.forEach(q => {
        html += `<div class="pixel-box p-2 mb-2 flex items-center justify-between gap-2">
          <div><div class="text-xs font-bold text-[#9e3f1d]">! ${q.title} <span class="text-[10px] text-[#6b4e34]">[${q.cat}]</span></div><div class="text-[11px] text-[#2c1a0e]">${q.desc}</div><div class="text-[11px] text-[#6b4426]">Recompensa: +${q.rewardGold} oro${q.rewardItem ? ' + ' + ITEMS[q.rewardItem].name : ''}</div></div>
          <button type="button" data-qacc="${q.id}" class="pixel-btn px-2.5 py-1 text-xs font-bold shrink-0">Aceptar</button>
        </div>`;
      });
    }
    if (inProg.length) {
      html += `<div class="text-xs font-bold text-[#5c3e26] uppercase mb-1">En progreso</div>`;
      inProg.forEach(q => {
        html += `<div class="pixel-box p-2 mb-2 opacity-85"><div class="text-xs font-bold text-[#2c1a0e]">▸ ${q.title}</div><div class="text-[11px] text-[#5c3e26]">${getQuestProgressText(q)}</div></div>`;
      });
    }
    if (!html) html = `<div class="text-xs text-[#5c3e26] py-4 text-center">¡Ya completaste todos los encargos de ${npc.name}!</div>`;
    body.innerHTML = html;
    body.querySelectorAll('button[data-qacc]').forEach(b => b.addEventListener('click', () => { acceptQuest(b.dataset.qacc); renderNpcModal(); }));
    body.querySelectorAll('button[data-qdone]').forEach(b => b.addEventListener('click', () => { completeQuest(b.dataset.qdone); renderNpcModal(); }));
  } else if (currentNpcTab === 'buy') {
    body.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">` + npc.shop.map(id => {
      const it = ITEMS[id];
      const canBuy = game.gold >= it.price;
      return `<div class="pixel-box p-2 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <img src="${itemIconURL(id)}" class="w-7 h-7 bg-[#fbf1da] border border-[#8b633c]" style="image-rendering:pixelated;" />
          <div class="min-w-0"><div class="text-xs font-bold truncate">${it.name}</div><div class="text-[11px] text-[#9e3f1d]">${it.price} oro · Tienes ${countItem(id)}</div></div>
        </div>
        <button type="button" data-buy="${id}" ${canBuy ? '' : 'disabled'} class="pixel-btn ${canBuy ? 'pixel-btn-primary' : 'opacity-45'} px-2 py-1 text-xs font-bold shrink-0">Comprar</button>
      </div>`;
    }).join('') + `</div>`;
    body.querySelectorAll('button[data-buy]').forEach(b => b.addEventListener('click', () => {
      const it = ITEMS[b.dataset.buy];
      if (game.gold >= it.price) {
        const preSnap = getSaveSnapshot();
        game.gold -= it.price;
        addItem(it.id, 1);
        audio.coin();
        syncLocalStorageOnly(); updateHUD(); renderNpcModal();
        syncEconomy('buy', { itemId: it.id, qty: 1 }, {
          preSnap,
          onFail: () => { removeItem(it.id, 1); }
        });
      }
    }));
  } else if (currentNpcTab === 'sell') {
    const sellable = Object.entries(game.inv).filter(([id, qty]) => qty > 0 && ITEMS[id] && ITEMS[id].price > 0 && ITEMS[id].cat !== 'tool' && ITEMS[id].cat !== 'quest');
    if (!sellable.length) {
      body.innerHTML = `<div class="text-xs text-[#5c3e26] py-4 text-center">No tienes objetos vendibles en la mochila.</div>`;
    } else {
      body.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">` + sellable.map(([id, qty]) => {
        const it = ITEMS[id];
        const sellP = Math.max(1, Math.round(it.price * 0.75));
        return `<div class="pixel-box p-2 flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <img src="${itemIconURL(id)}" class="w-7 h-7 bg-[#fbf1da] border border-[#8b633c]" style="image-rendering:pixelated;" />
            <div class="min-w-0"><div class="text-xs font-bold truncate">${it.name} ×${qty}</div><div class="text-[11px] text-[#23693b]">+${sellP} oro c/u</div></div>
          </div>
          <button type="button" data-sell="${id}" class="pixel-btn px-2 py-1 text-xs font-bold shrink-0">Vender 1</button>
        </div>`;
      }).join('') + `</div>`;
      body.querySelectorAll('button[data-sell]').forEach(b => b.addEventListener('click', () => {
        const it = ITEMS[b.dataset.sell];
        const sellP = Math.max(1, Math.round(it.price * 0.75));
        const preSnap = getSaveSnapshot();
        if (removeItem(it.id, 1)) {
          game.gold += sellP;
          audio.coin();
          syncLocalStorageOnly(); updateHUD(); renderNpcModal();
          syncEconomy('sell', { itemId: it.id, qty: 1 }, {
            preSnap,
            onFail: () => { addItem(it.id, 1); }
          });
        }
      }));
    }
  } else if (currentNpcTab === 'museum') {
    const museumItems = Object.values(ITEMS).filter(it => it.museum);
    body.innerHTML = `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">` + museumItems.map(it => {
      const donated = game.museum.includes(it.id);
      const have = countItem(it.id) > 0;
      return `<div class="pixel-box p-2 flex items-center justify-between gap-2 ${donated ? 'border-[#2f6f3e]' : ''}">
        <div class="flex items-center gap-2 min-w-0">
          <img src="${itemIconURL(it.id)}" class="w-7 h-7 bg-[#fbf1da] border border-[#8b633c] ${donated ? '' : 'opacity-60'}" style="image-rendering:pixelated;" />
          <div class="min-w-0"><div class="text-xs font-bold truncate">${it.name}</div><div class="text-[11px] ${donated ? 'text-[#23693b]' : 'text-[#5c3e26]'}">${donated ? '✓ Exhibido' : 'Recompensa: +45 oro'}</div></div>
        </div>
        ${donated ? '' : `<button type="button" data-donate="${it.id}" ${have ? '' : 'disabled'} class="pixel-btn ${have ? 'pixel-btn-primary' : 'opacity-40'} px-2 py-1 text-xs font-bold shrink-0">Donar</button>`}
      </div>`;
    }).join('') + `</div>`;
    body.querySelectorAll('button[data-donate]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.donate;
      const preSnap = getSaveSnapshot();
      if (!game.museum.includes(id) && removeItem(id, 1)) {
        game.museum.push(id); game.gold += 45;
        audio.relic(); syncLocalStorageOnly(); updateHUD(); renderNpcModal();
        syncEconomy('donate', { itemId: id }, {
          preSnap,
          onFail: () => {
            game.museum = game.museum.filter(x => x !== id);
            addItem(id, 1);
          }
        });
      }
    }));
  }
}

// === MOCHILA / INVENTARIO (I) ===
let invTab = 'all';
function toggleInvModal(force) {
  const next = typeof force === 'boolean' ? force : !game.invOpen;
  if (next === game.invOpen) return;
  if (next) closeAllModals();
  game.invOpen = next;
  const el = document.getElementById('invOverlay');
  if (next) { game.keys.left = false; game.keys.right = false; renderInvModal(); el.classList.remove('hidden'); audio.mapOpen(); }
  else { el.classList.add('hidden'); audio.mapClose(); }
}

function renderInvModal() {
  const tabs = [
    { id:'all', label:'Todo' }, { id:'food', label:'Comida/Bebida' },
    { id:'ingredient', label:'Ingredientes' }, { id:'nature', label:'Pesca/Mat.' }, { id:'tool', label:'Equipo/Esp.' }
  ];
  const tabsEl = document.getElementById('invTabs');
  tabsEl.innerHTML = tabs.map(t => `<button type="button" data-invtab="${t.id}" class="pixel-btn px-2 py-1 text-xs font-bold ${invTab === t.id ? 'pixel-btn-primary' : ''}">${t.label}</button>`).join('');
  tabsEl.querySelectorAll('button[data-invtab]').forEach(b => b.addEventListener('click', () => { invTab = b.dataset.invtab; renderInvModal(); }));

  const entries = Object.entries(game.inv).filter(([id, qty]) => {
    if (qty <= 0 || !ITEMS[id]) return false;
    const c = ITEMS[id].cat;
    if (invTab === 'all') return true;
    if (invTab === 'food') return c === 'food' || c === 'drink';
    if (invTab === 'ingredient') return c === 'ingredient';
    if (invTab === 'nature') return c === 'fish' || c === 'bug' || c === 'material';
    return c === 'tool' || c === 'cosmetic' || c === 'furniture' || c === 'special' || c === 'quest';
  });

  const grid = document.getElementById('invGrid');
  if (!entries.length) {
    grid.innerHTML = `<div class="col-span-full text-xs text-[#5c3e26] py-6 text-center">No hay objetos en esta categoría.</div>`;
    return;
  }
  grid.innerHTML = entries.map(([id, qty]) => {
    const it = ITEMS[id];
    const edible = (it.hunger || it.thirst || it.energy);
    const stats = [it.hunger ? `+${it.hunger} Hambre` : '', it.thirst ? `+${it.thirst} Sed` : '', it.energy ? `+${it.energy} Energ.` : ''].filter(Boolean).join(' · ');
    return `<div class="pixel-box p-2 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <img src="${itemIconURL(id)}" class="w-8 h-8 bg-[#fbf1da] border border-[#8b633c] shrink-0" style="image-rendering:pixelated;" />
        <div class="min-w-0">
          <div class="text-xs font-bold text-[#2c1a0e] truncate">${it.name} <span class="text-[#9e3f1d]">×${qty}</span></div>
          <div class="text-[10px] text-[#5c3e26] truncate">${stats || (it.price ? `${it.price} oro` : 'Objeto especial')}</div>
        </div>
      </div>
      ${edible ? `<button type="button" data-use="${id}" class="pixel-btn pixel-btn-primary px-2 py-1 text-[11px] font-bold shrink-0">${it.cat === 'drink' ? 'Beber' : 'Comer'}</button>` : ''}
    </div>`;
  }).join('');
  grid.querySelectorAll('button[data-use]').forEach(b => b.addEventListener('click', () => {
    consumeItem(b.dataset.use);
    toggleInvModal(false);
  }));
}

// === DIARIO DE 55 ENCARGOS (Q) ===
let questTab = 'active';
function toggleQuestModal(force, tabOverride=null) {
  const next = typeof force === 'boolean' ? force : !game.questOpen;
  if (tabOverride) questTab = tabOverride;
  if (next === game.questOpen && !tabOverride) return;
  if (next) closeAllModals();
  game.questOpen = next;
  const el = document.getElementById('questOverlay');
  if (next) { game.keys.left = false; game.keys.right = false; renderQuestModal(); el.classList.remove('hidden'); audio.mapOpen(); }
  else { el.classList.add('hidden'); audio.mapClose(); }
}

function renderQuestModal() {
  document.getElementById('questCounter').textContent = `Completados: ${game.quests.done.length} / ${QUESTS.length} · Activos: ${game.quests.active.length}`;
  const tabs = [
    { id:'active', label:`Activos (${game.quests.active.length})` },
    { id:'available', label:`Disponibles (${QUESTS.length - game.quests.active.length - game.quests.done.length})` },
    { id:'done', label:`Completados (${game.quests.done.length})` }
  ];
  const tEl = document.getElementById('questTabs');
  tEl.innerHTML = tabs.map(t => `<button type="button" data-qtab="${t.id}" class="pixel-btn px-2.5 py-1 text-xs font-bold ${questTab === t.id ? 'pixel-btn-primary' : ''}">${t.label}</button>`).join('');
  tEl.querySelectorAll('button[data-qtab]').forEach(b => b.addEventListener('click', () => { questTab = b.dataset.qtab; renderQuestModal(); }));

  let list = [];
  if (questTab === 'active') list = game.quests.active.map(getQuestById).filter(Boolean);
  else if (questTab === 'available') list = QUESTS.filter(q => !isQuestActive(q.id) && !isQuestDone(q.id));
  else list = game.quests.done.map(getQuestById).filter(Boolean);

  const body = document.getElementById('questList');
  if (!list.length) {
    body.innerHTML = `<div class="text-xs text-[#5c3e26] py-6 text-center">No hay encargos en esta pestaña.</div>`;
    return;
  }
  body.innerHTML = list.map(q => {
    const giver = NPCS[q.npc];
    const loc = SCENES[giver.scene]?.name || '';
    const met = isQuestActive(q.id) && isQuestObjectiveMet(q);
    const tracked = game.trackedQuest === q.id;
    return `<div class="pixel-box p-2.5 flex items-start justify-between gap-2 ${met ? 'border-[#2f6f3e]' : ''}">
      <div class="min-w-0">
        <div class="text-xs sm:text-sm font-bold ${met ? 'text-[#23693b]' : 'text-[#9e3f1d]'}">${q.title} <span class="text-[10px] text-[#6b4e34]">[${q.cat}]</span></div>
        <div class="text-[11px] text-[#2c1a0e] mt-0.5">${q.desc}</div>
        <div class="text-[10px] text-[#6b4426] mt-1">NPC: <b>${giver.name}</b> (${loc}) · Recompensa: +${q.rewardGold} oro${q.rewardItem ? ' + ' + ITEMS[q.rewardItem].name : ''}</div>
        ${questTab === 'active' ? `<div class="text-[11px] mt-0.5 ${met ? 'text-[#23693b] font-bold' : 'text-[#245c82]'}">${met ? '✓ Listo para entregar a ' + NPCS[q.turnInNpc || q.npc].name : 'Progreso: ' + getQuestProgressText(q)}</div>` : ''}
      </div>
      <div class="shrink-0 flex flex-col gap-1">
        ${questTab === 'active' ? `<button type="button" data-track="${q.id}" class="pixel-btn ${tracked ? 'pixel-btn-primary' : ''} px-2 py-1 text-[11px] font-bold">${tracked ? 'Siguiendo' : 'Seguir'}</button>` : ''}
        ${questTab === 'available' ? `<button type="button" data-accept="${q.id}" class="pixel-btn pixel-btn-primary px-2 py-1 text-[11px] font-bold">Aceptar</button>` : ''}
      </div>
    </div>`;
  }).join('');

  body.querySelectorAll('button[data-track]').forEach(b => b.addEventListener('click', () => {
    game.trackedQuest = b.dataset.track; saveProgress(); updateHUD(); renderQuestModal();
  }));
  body.querySelectorAll('button[data-accept]').forEach(b => b.addEventListener('click', () => {
    acceptQuest(b.dataset.accept); renderQuestModal();
  }));
}

// === MAPA DEL MUNDO (32 EXTERIORES + 8 INTERIORES) ===
function renderMap() {
  const grid = document.getElementById('mapGrid');
  const titleEl = document.getElementById('mapTitle');
  const onlineTxt = net.connected ? ` · ${game.remotes.size + 1} en línea` : '';
  const totalZ = Object.keys(SCENES).length, totalR = Object.values(SCENES).filter(s => s.relic).length;
  titleEl.textContent = `Mapa del Valle (${game.visited.size}/${totalZ} zonas · ${game.relics.size}/${totalR} recuerdos${onlineTxt})`;

  const mainOrder = ['dojo_martial_ext','west_gate','olive_chapel','vineyard_road','viaduct','west_station','bakery_alley','clock_tower','town_park','dojo_orthodox_ext','town','market','bridge','countryside','forest','ruins','coast','lighthouse','harbor_pier','sea_cove','tidal_causeway','islet_tower'];
  const hillOrder = ['orchard_hill','windy_summit','stone_pass','alpine_lake','observatory','cloud_terrace'];
  const forestOrder = ['deep_forest','waterfall','moss_shrine','canopy_bridge','ancient_hollow','forest_glade'];
  const archOrder = ['arch_courtyard','arch_lantern_lane','arch_bell_square','arch_sea_balcony','arch_hidden_garden'];
  const passOrder = ['pass_gorge','pass_hotspring','pass_hermitage','pass_skybridge','pass_crystal_mine'];
  const cityOrder = ['city_canal','city_plaza_theater','city_craftsmen','dojo_swordsmen_ext','city_citadel_terrace','city_library','city_cistern'];
  const depthOrder = ['west_valley_road','market_bazaar_lane','windmill_hill','ruins_sanctum','sea_grotto','waterfall_cavern','hollow_heart'];
  const interiorOrder = ['interior_tavern','interior_shop','interior_fishmarket','interior_workshop','interior_bakery','interior_tailor','interior_station','interior_museum','interior_lighthouse','interior_cabin','interior_herbalist','interior_islet_tower','interior_observatory','interior_theater', 'dojo_orthodox', 'dojo_martial', 'dojo_swordsmen'];

  function makeRow(ids, title, cols=5) {
    let html = `<div><div class="pixel-font text-[11px] font-semibold uppercase tracking-wider text-[#5c3e26] mb-1">${title}</div><div class="grid gap-1" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr));">`;
    for (const id of ids) {
      const sc = SCENES[id];
      const isCur = game.sceneId === id;
      const isVis = game.visited.has(id);
      const cls = isCur ? 'bg-[#c25b2a] border-[#a64624] text-[#fff8ea]'
        : isVis ? 'bg-[#ead7b1] border-[#7a5031] text-[#2c1a0e] hover:border-[#a64624] cursor-pointer'
        : 'bg-[#dfd0b2] border-[#bfa67c] text-[#9a8263] cursor-not-allowed';
      html += `<button type="button" data-warp="${id}" ${isVis ? '' : 'disabled'} class="pixel-font px-2 py-1 border-2 text-left text-[11px] leading-tight flex items-center justify-between gap-1 ${cls}"><span class="truncate">${isVis ? sc.name : '???'}</span>${isCur ? '<span class="w-2 h-2 bg-[#a64624] shrink-0"></span>' : ''}</button>`;
    }
    html += `</div></div>`;
    return html;
  }

  grid.innerHTML = makeRow(interiorOrder, 'Interiores y Cámaras · 14 Edificios', 4)
    + makeRow(depthOrder, 'Pasajes y Rincones Ocultos · 7 Zonas (Arcos, Grutas y Cuevas ↑)', 4)
    + makeRow(archOrder, 'Barrio tras el Arco · 5 Zonas (desde Callejón de los Arcos ↑)', 5)
    + makeRow(passOrder, 'Red del Desfiladero (desde Paso de la Piedra ↑)', 5)
    + makeRow(cityOrder, 'Casco Antiguo (desde Callejón de las Especias ↑)', 6)
    + makeRow(mainOrder, 'Ruta Principal · 20 Zonas (Oeste → Este)', 5)
    + makeRow(hillOrder, 'Sierra Alta · 6 Zonas', 3)
    + makeRow(forestOrder, 'Bosque Profundo · 6 Zonas', 3);

  grid.querySelectorAll('button[data-warp]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.warp;
      if (!game.visited.has(id)) return;
      toggleMap(false);
      if (id !== game.sceneId) startTransition(id, (!SCENES[id].left && !SCENES[id].right && SCENES[id].doors?.[0]) ? SCENES[id].doors[0].x : 52, 'warp');
    });
  });
}

function toggleMap(force) {
  audio.init();
  const next = typeof force === 'boolean' ? force : !game.mapOpen;
  if (next === game.mapOpen) return;
  if (next) closeAllModals();
  game.mapOpen = next;
  const el = document.getElementById('mapOverlay');
  if (next) { renderMap(); el.classList.remove('hidden'); audio.mapOpen(); }
  else { el.classList.add('hidden'); audio.mapClose(); }
}


const COMBAT_SWORD_SEQ = ['sword_thrust', 'sword_uppercut', 'sword_overhead', 'sword_spin'];
const COMBAT_KICK_SEQ  = ['kick_front', 'kick_side', 'kick_spin'];
const COMBAT_MIXED_SEQ = [
  'sword_thrust', 'sword_uppercut', 'kick_front',
  'sword_overhead', 'sword_spin', 'kick_side',
  'sword_thrust', 'kick_spin'
];
const COMBAT_LABELS = {
  sword_thrust: 'Estocada', sword_overhead: 'Tajo Descendente', sword_spin: 'Tajo Circular', sword_uppercut: 'Tajo Ascendente',
  kick_front: 'Patada Frontal', kick_side: 'Patada Lateral', kick_spin: 'Patada de Giro Recto'
};
let combatSwordIdx = 0, combatKickIdx = 0, combatMixedIdx = 0, combatLastTime = 0;

const EMOTE_ACTIONS = [
  { id:'emote_angry',        key:'1', name:'Enojo',      dur:2.80, fx:'spark', sound:'angry',     msg:'¡El Viajero se enoja!' },
  { id:'emote_cry',          key:'2', name:'Llorar',     dur:3.30, fx:'water', sound:'sad',       msg:'El Viajero rompe a llorar...' },
  { id:'emote_disappointed', key:'3', name:'Decepción',  dur:3.20, fx:null,    sound:'sad',       msg:'El Viajero suspira decepcionado...' },
  { id:'emote_laugh',        key:'4', name:'Carcajada',  dur:3.00, fx:'note',  sound:'happy',     msg:'¡El Viajero se carcajea!' },
  { id:'emote_surprised',    key:'5', name:'Sorpresa',   dur:2.60, fx:'spark', sound:'surprise',  msg:'¡El Viajero pega un respingo!' },
  { id:'emote_shy',          key:'6', name:'Vergüenza',  dur:3.10, fx:'heart', sound:'shy',       msg:'El Viajero se sonroja con pena...' },
  { id:'emote_think',        key:'7', name:'Pensativo',  dur:3.20, fx:'gold',  sound:'think',     msg:'El Viajero se queda pensando...' },
];

function triggerEmote(idxOrId) {
  const em = (typeof idxOrId === 'number')
    ? EMOTE_ACTIONS[idxOrId]
    : EMOTE_ACTIONS.find(e => e.id === idxOrId);
  if (!em) return;

  game.combatGuard = false;
  combatLastTime = 0;
  game.player.blocking = false;
  game.player.viewMode = 'side';
  playPlayerAction(em.id, em.dur);
  audio.init();
  if (em.sound === 'angry')     { audio.tone(145, 0.14, 'sawtooth', 0.032, 0, 95); audio.noise(0.06, 900, 0.03, 0.06, 1.4); }
  else if (em.sound === 'sad')  { audio.tone(330, 0.16, 'sine', 0.028, 0, 240); audio.tone(240, 0.22, 'sine', 0.024, 0.14, 190); }
  else if (em.sound === 'happy'){ [392, 493.88, 587.33, 659.25].forEach((f, i) => audio.tone(f, 0.09, 'triangle', 0.032, i * 0.07)); }
  else if (em.sound === 'surprise'){ audio.tone(360, 0.11, 'triangle', 0.04, 0, 740); }
  else if (em.sound === 'shy')  { audio.tone(440, 0.10, 'sine', 0.025, 0, 520); audio.tone(520, 0.12, 'sine', 0.022, 0.11, 480); }
  else if (em.sound === 'think'){ audio.tone(350, 0.10, 'triangle', 0.025, 0, 390); audio.tone(523.25, 0.14, 'sine', 0.028, 0.45, 587.33); }
  if (em.fx) {
    spawnFx(game.player.x, game.player.y - 12, em.fx, 5);
    if (net.connected) net.send({ type: 'fx', sceneId: game.sceneId, x: game.player.x, y: game.player.y - 12, kind: em.fx, count: 5 });
    setTimeout(() => {
      if (game.player.action === em.id && game.player.actionTimer > 0.4) {
        spawnFx(game.player.x, game.player.y - 12, em.fx, 4);
        if (net.connected) net.send({ type: 'fx', sceneId: game.sceneId, x: game.player.x, y: game.player.y - 12, kind: em.fx, count: 4 });
      }
    }, Math.round(em.dur * 520));
  }
  const charLbl = CHAR_NAMES[game.character || 'hero'] || 'El Viajero';
  showFloatingNotice(em.msg.replace('El Viajero', charLbl));
}

function toggleEmoteBar() {
  let bar = document.getElementById('emoteQuickBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'emoteQuickBar';
    bar.className = 'pixel-box absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-2 flex flex-wrap items-center justify-center gap-1.5 w-[min(96%,560px)]';
    bar.innerHTML = '<span class="text-[11px] font-bold text-[#9e3f1d] mr-0.5">Expresiones:</span>'
      + EMOTE_ACTIONS.map((em, i) =>
        `<button type="button" data-em-idx="${i}" class="pixel-btn emote-pill font-semibold"><span class="kbd-cap mr-1">${em.key}</span><span>${em.name}</span></button>`
      ).join('')
      + '<button type="button" id="closeEmoteBar" class="pixel-btn emote-pill font-bold" aria-label="Cerrar">✕</button>';
    (document.getElementById('canvasFrame') || document.body).appendChild(bar);
    bar.querySelectorAll('button[data-em-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        triggerEmote(Number(btn.dataset.emIdx));
        if (isTouchUIActive()) bar.classList.add('hidden');
      });
    });
    bar.querySelector('#closeEmoteBar').addEventListener('click', () => { bar.classList.add('hidden'); audio.mapClose(); });
    audio.mapOpen();
    return;
  }
  const hidden = bar.classList.toggle('hidden');
  if (hidden) audio.mapClose(); else audio.mapOpen();
}

function triggerParry(fromPerfectDeflect=false) {
  if (!fromPerfectDeflect) {
    if ((game.vitals.stamina ?? 100) < 10) {
      showFloatingNotice('¡Sin stamina para parry! Recupera en guardia [G].');
      return;
    }
    if (!game.activeDuel) {
      game.vitals.stamina = Math.max(0, (game.vitals.stamina ?? 100) - 10);
      updateHUD();
    } else {
      net.sendCombatInput('parry');
    }
  }
  const prefix = (game.character || 'hero');

  const p = game.player;
  if (!fromPerfectDeflect) {
    if (!p.onGround || (p.parryCd && p.parryCd > 0)) return;
    const isBusy = p.action && (p.action.startsWith('sword_') || p.action.startsWith('kick_'));
    if (isBusy) {
      if (p.action === 'sword_parry') return;
      if (p.actionDur > 0) {
        const prog = 1 - (p.actionTimer / p.actionDur);
        if (prog < 0.42) return; // cancela recuperación de ataque directo en parry
      }
    }
  }
  combatLastTime = performance.now();
  p.blocking = false;
  p.viewMode = 'side';
  p.parryWindow = Math.max(p.parryWindow || 0, 0.24);
  p.parryCd = 0.42;
  playPlayerAction('sword_parry', 0.40);
  game.combatActive = { moveId: 'sword_parry', isParry: true, flashFired: fromPerfectDeflect };
  audio.init();
  if (!fromPerfectDeflect && audio.parrySwing) audio.parrySwing();
}

function resolveIncomingHit(attackerX, heavy=false, dummyRef=null) {
  const p = game.player;
  const sc = SCENES[game.sceneId];
  const minX = (sc && typeof sc.minX === 'number') ? sc.minX : 6;
  const maxX = (sc && typeof sc.maxX === 'number') ? sc.maxX : 106;
  const pushDir = (p.x >= attackerX) ? 1 : -1;
  if (p.iFrames > 0) {
    spawnFx(p.x, p.y - 10, 'water', 4);
    showFloatingNotice('¡ESQUIVE PERFECTO!');
    return 'evade';
  }
  const facingAttacker = ((attackerX - p.x) * (p.facing || 1)) >= -4;
  if (facingAttacker && ((p.parryWindow && p.parryWindow > 0) || p.action === 'sword_parry')) {
    triggerParry(true);
    audio.init();
    if (audio.parryPerfect) audio.parryPerfect();
    game.hitStop = 0.064;
    game.shakeTimer = 0.14;
    game.shakeMag = 2;
    spawnFx(p.x + p.facing * 9, p.y - 12, 'gold', 7);
    spawnFx(p.x + p.facing * 9, p.y - 12, 'spark', 6);
    if (dummyRef) { dummyRef.recoil = 0.65; dummyRef.dir = -pushDir; }
    showFloatingNotice('¡PARRY PERFECTO!');
    return 'parry';
  }
  if (facingAttacker && p.blocking) {
    audio.init();
    if (audio.blockClank) audio.blockClank();
    game.hitStop = 0.036;
    game.shakeTimer = 0.09;
    game.shakeMag = 1;
    p.x = Math.max(minX, Math.min(maxX, p.x + pushDir * (heavy ? 3.2 : 2.0)));
    spawnDust(p.x, p.y, 4);
    spawnFx(p.x + p.facing * 8, p.y - 11, 'spark', 5);
    showFloatingNotice('¡BLOQUEO!');
    return 'block';
  }
  // Impacto sin defensa (inofensivo contra el muñeco de práctica)
  p.x = Math.max(minX, Math.min(maxX, p.x + pushDir * 2.5));
  spawnDust(p.x, p.y, 3);
  if (audio.hitImpact) audio.hitImpact(false);
  if (dummyRef) showFloatingNotice('¡Rebote del muñeco! Usa [F]/[H] (Parry/Bloqueo) o [Q] (Esquive).');
  return 'hit';
}

function triggerBackdash() {
  const prefix = (game.character || 'hero');

  const p = game.player;
  if (!p.onGround || (p.backdashCd && p.backdashCd > 0)) return;
  const isBusy = p.action && (p.action.startsWith('sword_') || p.action.startsWith('kick_'));
  if (isBusy) {
    if (p.action === 'sword_backdash') return;
    if (p.actionDur > 0) {
      const prog = 1 - (p.actionTimer / p.actionDur);
      if (prog < 0.45) return; // permite cancelar la recuperación del golpe en esquive atrás
    }
  }
  combatLastTime = performance.now();
  p.viewMode = 'side';
  p.iFrames = 0.26;
  p.backdashCd = 0.44;
  const dodgeCost = (getActiveGuildStyle() === 'martial') ? 13 : 18;
  if ((game.vitals.stamina ?? 100) < dodgeCost) {
    showFloatingNotice('¡Sin stamina para esquivar! Recupera en guardia [G].');
    return;
  }
  if (!game.activeDuel) {
    game.vitals.stamina = Math.max(0, (game.vitals.stamina ?? 100) - dodgeCost);
    updateHUD();
  } else {
    net.sendCombatInput('dodge');
  }
  playPlayerAction('sword_backdash', 0.42);
  game.combatActive = { moveId: 'sword_backdash', isBackdash: true, dashTotal: 17.5, dashRem: 17.5, takeoffFired: false, landedFired: false };
  audio.init();
  if (audio.backdash) audio.backdash();
}

const CLIENT_GUILDS = [
  {
    guild_key: 'orthodox',
    name: 'Gremio Ortodoxo',
    tag: 'ORT',
    style: 'orthodox',
    dojo_scene: 'dojo_orthodox',
    dojoName: 'Dojo Ortodoxo (Parque de la Glorieta)',
    weaponNote: 'Espada de madera en dojo · Acero fuera',
    description: 'Estilo equilibrado de espada, patadas y combos mixtos.',
  },
  {
    guild_key: 'martial',
    name: 'Gremio de Artes Marciales',
    tag: 'MAR',
    style: 'martial',
    dojo_scene: 'dojo_martial',
    dojoName: 'Dojo de Artes Marciales (Portal del Poniente)',
    weaponNote: 'Siempre a puño limpio (nunca usa espada)',
    description: 'Puños rápidos, patadas, esquives ágiles y mayor movilidad.',
  },
  {
    guild_key: 'swordsmen',
    name: 'Gremio de Espadachines',
    tag: 'ESP',
    style: 'swordsmen',
    dojo_scene: 'dojo_swordsmen',
    dojoName: 'Dojo de Espadachines (Calle de los Gremios)',
    weaponNote: 'Espada de madera en dojo · Acero fuera',
    description: 'Esgrima pura de precisión: cortes pesados, alcance extendido y paradas técnicas.',
  },
];

function getActiveGuildStyle() {
  return (game.guild && game.guild.style) ? game.guild.style : 'orthodox';
}

function getActiveWeaponMode(sceneId) {
  const style = getActiveGuildStyle();
  if (style === 'martial') return 'bare_hands';
  const sc = SCENES[sceneId || game.sceneId];
  if (sc && sc.isDojo) return 'wooden_sword';
  return 'steel_sword';
}

function applyMyGuild(g, silent = false) {
  if (!g) return;
  const fallback = CLIENT_GUILDS.find(x => x.guild_key === g.guild_key || x.style === g.style) || CLIENT_GUILDS[0];
  game.guild = {
    guild_key: g.guild_key || fallback.guild_key,
    name: g.name || fallback.name,
    tag: g.tag || fallback.tag,
    style: g.style || fallback.style,
    dojo_scene: g.dojo_scene || fallback.dojo_scene,
  };
  try { localStorage.setItem('alteva_guild_key', game.guild.guild_key); } catch {}
  updateHUD();
  if (game.guildOpen) renderGuildModal();
  if (!silent) showFloatingNotice(`Gremio activo: ${game.guild.name} [${game.guild.tag}]`);
}

function toggleGuildModal(force) {
  const want = (typeof force === 'boolean') ? force : !game.guildOpen;
  if (want) closeAllModals();
  game.guildOpen = want;
  const el = document.getElementById('guildOverlay');
  if (el) el.classList.toggle('hidden', !want);
  if (want) {
    renderGuildModal();
    audio.mapOpen();
  } else {
    audio.mapClose();
  }
}

function renderGuildModal() {
  const curEl = document.getElementById('guildCurrentBanner');
  const listEl = document.getElementById('guildList');
  if (!listEl) return;
  const activeKey = (game.guild && game.guild.guild_key) || 'orthodox';
  const cur = CLIENT_GUILDS.find(x => x.guild_key === activeKey) || CLIENT_GUILDS[0];
  if (curEl) {
    curEl.innerHTML = `<b>Gremio actual:</b> ${cur.name} <span class="font-bold text-[#7a3318]">[${cur.tag}]</span> · <span class="text-[#6b4e34]">${cur.weaponNote}</span>`;
  }
  listEl.innerHTML = '';
  for (const g of CLIENT_GUILDS) {
    const isCur = g.guild_key === activeKey;
    const card = document.createElement('div');
    card.className = 'p-3 border-2 ' + (isCur ? 'bg-[#fbf1da] border-[#b84e24]' : 'bg-[#f4e7cb] border-[#c5a876]');
    card.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <div>
          <div class="text-sm font-bold text-[#2c1a0e]">${g.name} <span class="text-xs text-[#8f381c]">[${g.tag}]</span></div>
          <div class="text-[11px] text-[#5a3820] mt-0.5">${g.description}</div>
          <div class="text-[10px] text-[#7a5031] mt-1"><b>Dojo:</b> ${g.dojoName} · <b>Arma:</b> ${g.weaponNote}</div>
        </div>
        <button type="button" data-join-guild="${g.guild_key}" class="pixel-btn ${isCur ? '' : 'pixel-btn-primary'} px-2.5 py-1.5 text-[11px] font-bold shrink-0" ${isCur ? 'disabled' : ''}>
          ${isCur ? 'Activo ✓' : 'Unirse'}
        </button>
      </div>
    `;
    const btn = card.querySelector('[data-join-guild]');
    if (btn && !isCur) {
      btn.addEventListener('click', () => joinDuelistGuild(g.guild_key));
    }
    listEl.appendChild(card);
  }
}

async function joinDuelistGuild(guildKey) {
  const spec = CLIENT_GUILDS.find(x => x.guild_key === guildKey);
  if (!spec) return;
  if (game.activeDuel) {
    showFloatingNotice('No puedes cambiar de gremio durante un duelo.');
    return;
  }
  if (game.authToken) {
    try {
      const r = await fetch('/api/guilds/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + game.authToken },
        body: JSON.stringify({ guildKey }),
      });
      const data = await r.json();
      if (!r.ok || !data.ok) {
        showFloatingNotice(data.error || 'No se pudo cambiar de gremio.');
        return;
      }
      applyMyGuild(data.guild, false);
      return;
    } catch {}
  }
  if (net.connected) {
    net.sendSetGuildStyle(guildKey);
  }
  applyMyGuild(spec, false);
}

function findNearestDuelTarget() {
  if (!net.connected || !game.remotes || game.remotes.size === 0) return null;
  let best = null, bestDist = 28;
  for (const r of game.remotes.values()) {
    if (r.sceneId !== game.sceneId) continue;
    const d = Math.abs((r.x || 0) - game.player.x);
    if (d <= bestDist) { bestDist = d; best = r; }
  }
  return best;
}

function challengeNearestPlayer() {
  if (game.activeDuel) {
    showFloatingNotice('Ya estás en un duelo activo.');
    return;
  }
  const target = findNearestDuelTarget();
  if (!target) {
    showFloatingNotice('Acércate a otro jugador para retarlo a duelo.');
    return;
  }
  net.sendDuelInvite(target.id, 0);
}

function renderDuelInviteBanner() {
  const banner = document.getElementById('duelInviteBanner');
  const txt = document.getElementById('duelInviteText');
  if (!banner || !txt) return;
  const inv = game.pendingDuelInvite;
  if (!inv || performance.now() >= inv.expiresAt) {
    banner.classList.add('hidden');
    return;
  }
  const tag = inv.fromGuildTag ? `[${inv.fromGuildTag}] ` : '';
  const kind = inv.isDojo ? 'duelo de entrenamiento (tatami)' : (inv.wager > 0 ? `duelo (${inv.wager} oro)` : 'duelo amistoso');
  txt.textContent = `⚔ ${tag}${inv.fromName} te reta a un ${kind}`;
  banner.classList.remove('hidden');
}

function renderDuelHud() {
  const hud = document.getElementById('duelHud');
  if (!hud) return;
  const d = game.activeDuel;
  if (!d) { hud.classList.add('hidden'); return; }
  hud.classList.remove('hidden');
  const p1 = d.p1 || {}, p2 = d.p2 || {};
  const hp1 = Math.max(0, Math.min(100, Math.round((d.hp && d.hp[p1.id] != null) ? d.hp[p1.id] : (p1.hp ?? 100))));
  const hp2 = Math.max(0, Math.min(100, Math.round((d.hp && d.hp[p2.id] != null) ? d.hp[p2.id] : (p2.hp ?? 100))));
  const st1 = Math.max(0, Math.min(100, Math.round((d.stamina && d.stamina[p1.id] != null) ? d.stamina[p1.id] : (p1.stamina ?? 100))));
  const st2 = Math.max(0, Math.min(100, Math.round((d.stamina && d.stamina[p2.id] != null) ? d.stamina[p2.id] : (p2.stamina ?? 100))));
  const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  const setW = (id, v) => { const e = document.getElementById(id); if (e) e.style.width = v + '%'; };
  setTxt('duelP1Name', `${p1.guildTag ? '[' + p1.guildTag + '] ' : ''}${p1.username || 'P1'}`);
  setTxt('duelP2Name', `${p2.guildTag ? '[' + p2.guildTag + '] ' : ''}${p2.username || 'P2'}`);
  setTxt('duelP1HpTxt', hp1 + ' HP');
  setTxt('duelP2HpTxt', hp2 + ' HP');
  setW('duelP1HpBar', hp1);
  setW('duelP2HpBar', hp2);
  setW('duelP1StamBar', st1);
  setW('duelP2StamBar', st2);
  setTxt('duelModeBadge', d.isDojo ? 'TATAMI' : (d.wager > 0 ? `${d.wager}g` : 'DUELO'));
}

function triggerCombatMove(kind) {
  const p = game.player;
  const now = performance.now();
  // STRICT lock: never start a new attack until the previous attack animation has completely finished!
  const isBusy = p.action && (
    p.action.startsWith('sword_') ||
    p.action.startsWith('kick_') ||
    p.action.startsWith('martial_') ||
    p.action === 'fist' ||
    p.action === 'kneel_defeat'
  );
  if (isBusy && p.actionTimer > 0) return;

  const style = getActiveGuildStyle();
  if (now - combatLastTime > 1500) { combatSwordIdx = 0; combatKickIdx = 0; combatMixedIdx = 0; }

  let moveId, serverMove, stamCost;
  if (style === 'martial') {
    // Bare-handed martial arts ONLY: never sword animations
    if (kind === 'sword') {
      moveId = 'fist';
      serverMove = 'punch';
      stamCost = 9;
    } else if (kind === 'kick') {
      moveId = COMBAT_KICK_SEQ[combatKickIdx % COMBAT_KICK_SEQ.length];
      combatKickIdx++;
      serverMove = 'kick';
      stamCost = 15;
    } else {
      const mSeq = ['kick_front', 'fist', 'kick_spin'];
      moveId = mSeq[combatMixedIdx % mSeq.length];
      combatMixedIdx++;
      serverMove = 'combo';
      stamCost = 22;
    }
  } else if (style === 'swordsmen') {
    // Pure swordsmanship: no kicks
    if (kind === 'sword') {
      const sFast = ['sword_thrust', 'sword_uppercut'];
      moveId = sFast[combatSwordIdx % sFast.length];
      combatSwordIdx++;
      serverMove = 'sword';
      stamCost = 12;
    } else if (kind === 'kick') {
      const sHeavy = ['sword_overhead', 'sword_spin'];
      moveId = sHeavy[combatKickIdx % sHeavy.length];
      combatKickIdx++;
      serverMove = 'heavy_sword';
      stamCost = 20;
    } else {
      moveId = COMBAT_SWORD_SEQ[combatMixedIdx % COMBAT_SWORD_SEQ.length];
      combatMixedIdx++;
      serverMove = 'combo';
      stamCost = 24;
    }
  } else {
    // Orthodox: existing balanced sword + kick + mixed style
    if (kind === 'sword') {
      moveId = COMBAT_SWORD_SEQ[combatSwordIdx % COMBAT_SWORD_SEQ.length];
      combatSwordIdx++;
      serverMove = 'sword';
      stamCost = 12;
    } else if (kind === 'kick') {
      moveId = COMBAT_KICK_SEQ[combatKickIdx % COMBAT_KICK_SEQ.length];
      combatKickIdx++;
      serverMove = 'kick';
      stamCost = 15;
    } else {
      moveId = COMBAT_MIXED_SEQ[combatMixedIdx % COMBAT_MIXED_SEQ.length];
      combatMixedIdx++;
      serverMove = 'combo';
      stamCost = 24;
    }
  }

  if ((game.vitals.stamina ?? 100) < stamCost) {
    showFloatingNotice('¡Sin stamina! Mantén la guardia [G] para recuperar.');
    return;
  }

  combatLastTime = now;
  if (!game.activeDuel) {
    game.vitals.stamina = Math.max(0, (game.vitals.stamina ?? 100) - stamCost);
    updateHUD();
  } else {
    net.sendCombatInput(serverMove);
  }

  const dur = moveId === 'fist' ? 0.36
    : moveId.startsWith('kick_') ? 0.60
    : (moveId === 'sword_overhead' || moveId === 'sword_spin') ? 0.62
    : 0.56;
  playPlayerAction(moveId, dur);
  const step = (moveId === 'sword_thrust' || moveId === 'kick_front' || moveId === 'kick_side' || moveId === 'kick_spin') ? 3.2 : 2.0;
  game.combatActive = { moveId, impactFired: false, lungeTotal: step, lungeRem: step };
  audio.init();
}

// === INPUT BINDINGS (KEYBOARD + TOUCH + HUD BUTTONS) ===
window.addEventListener('keydown', (e) => {
  if (!game.entered) return;
  const k = (e.key || '').toLowerCase();
  if (game.chatOpen) { if (k === 'escape') { e.preventDefault(); closeChat(); } return; }
  if (game.cookOpen) {
    if (k === 'escape') { e.preventDefault(); closeCookingModal(); }
    else if (k === ' ' || k === 'e' || k === 'enter') { e.preventDefault(); if (!e.repeat) handleCookActionDown(); }
    return;
  }
  if (game.wheelOpen) {
    if (k === 'escape' || k === 'r') { e.preventDefault(); toggleSocialWheel(false); return; }
    if (k >= '1' && k <= '9') { e.preventDefault(); startSocialInteraction(SOCIAL_ACTIONS[Number(k) - 1].id); return; }
    if (k === '0') { e.preventDefault(); startSocialInteraction(SOCIAL_ACTIONS[9].id); return; }
    return;
  }
  if (k === 'escape') { closeAllModals(); return; }
  if (k === 't' && !isModalBlocking()) { e.preventDefault(); openChat(); return; }
  if (k === 'r') { e.preventDefault(); triggerSocialKey(); return; }
  if (k === 'i') { e.preventDefault(); toggleInvModal(); return; }
  if (k === 'q') {
    e.preventDefault();
    const inGuardQ = !!images[(game.character || 'hero') + '_sword_backdash'] && (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
    if (inGuardQ && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
      triggerBackdash();
    } else {
      toggleQuestModal();
    }
    return;
  }
  if (k === 'v' && !e.repeat && !isModalBlocking()) { e.preventDefault(); toggleEmoteBar(); return; }
  if (k >= '1' && k <= '7' && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();
    triggerEmote(Number(k) - 1);
    return;
  }
  if (k === 'x' && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();
    const inGuardX = !!images[(game.character || 'hero') + '_sword_idle'] && (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
    if (inGuardX) {
      game.player.facing = -(game.player.facing || 1);
    } else if (isSitAction(game.player.action) || game.player.action === 'nap') {
      standUpFromSit(false);
    } else {
      startSit('auto');
    }
    return;
  }
  if (k === 'm') { e.preventDefault(); toggleMap(); return; }
  if (k === 'u' && !e.repeat) { e.preventDefault(); toggleGuildModal(); return; }
  if (k === 'b' && !e.repeat && !isModalBlocking()) { e.preventDefault(); challengeNearestPlayer(); return; }
  if (k === 'c' && !isModalBlocking()) { swapCharacter(); return; }
  if (k === 'n') { audio.init(); audio.muted = !audio.muted; showFloatingNotice(audio.muted ? 'Audio silenciado' : 'Audio activado'); return; }
  if (k === 'shift') {
    game.keys.sprint = true;
    const inGuard = !!images[(game.character || 'hero') + '_sword_idle'] && (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
    if (inGuard && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
      triggerBackdash();
      return;
    }
  }
  if (k === 'arrowleft' || k === 'a') { audio.init(); game.keys.left = true; }
  else if (k === 'arrowright' || k === 'd') { audio.init(); game.keys.right = true; }
  else if (k === 'arrowup' || k === 'w' || k === ' ') { e.preventDefault(); triggerJump(); }
  else if (k === 'arrowdown' || k === 's') { if (!isModalBlocking()) game.player.viewMode = 'front'; }
  else if (k === 'e' || k === 'enter') { e.preventDefault(); triggerInteract(); }
  else if ((k === '?' || k === 'f1') && !e.repeat) {
    e.preventDefault();
    toggleHelpModal();
  }
  else if (k === 'g' && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();
    toggleSwordGuardUI();
  }
  else if (k === 'q' && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();
    triggerBackdash();
  }
  else if ((k === 'f' || k === 'h') && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();

    const p = game.player;
    const isBusy = p.action && (p.action.startsWith('sword_') || p.action.startsWith('kick_'));
    if (isBusy && p.actionDur > 0) {
      const prog = 1 - (p.actionTimer / p.actionDur);
      if (prog < 0.42) return;
      p.action = null; p.actionTimer = 0; game.combatActive = null;
    }
    game.keys.block = true;
    p.blockHoldTime = 0;
    p.parryWindow = 0.22;
    p.viewMode = 'side';
    combatLastTime = performance.now();
    audio.init();
  }
  else if (k === 'x' && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    const inGuard = !!images[(game.character || 'hero') + '_sword_idle'] && (game.combatGuard || (combatLastTime > 0 && performance.now() - combatLastTime < 4500));
    if (inGuard) {
      e.preventDefault();
      game.player.facing = -(game.player.facing || 1);
    }
  }
  else if ((k === 'j' || k === 'k' || k === 'l') && !e.repeat && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
    e.preventDefault();
    triggerCombatMove(k === 'j' ? 'sword' : k === 'k' ? 'kick' : 'mixed');
  }
});

window.addEventListener('keyup', (e) => {
  const k = (e.key || '').toLowerCase();
  if (game.cookOpen && (k === ' ' || k === 'e' || k === 'enter')) handleCookActionUp();
  if (k === 'shift') game.keys.sprint = false;
  if (k === 'f' || k === 'h') {
    const wasHeld = game.keys.block;
    const holdDur = game.player.blockHoldTime || 0;
    game.keys.block = false;
    game.player.blocking = false;
    if (wasHeld && holdDur < 0.22 && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
      triggerParry(false);
    }
  }
  if (k === 'arrowleft' || k === 'a') game.keys.left = false;
  else if (k === 'arrowright' || k === 'd') game.keys.right = false;
});

function bindHoldBtn(id, onDown, onUp) {
  const el = document.getElementById(id);
  if (!el) return;
  const start = (ev) => { ev.preventDefault(); audio.init(); el.classList.add('pressed'); onDown(); };
  const stop = (ev) => { ev.preventDefault(); el.classList.remove('pressed'); onUp(); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointerleave', stop);
  el.addEventListener('pointercancel', stop);
}

function renderCharPreviews() {
  [['previewHeroine', 'heroine'], ['previewHero', 'hero'], ['previewMarina', 'marina'], ['previewAdrian', 'adrian']].forEach(([cid, key]) => {
    const c = document.getElementById(cid);
    const img = images[key];
    if (!c || !img) return;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, 48, 48);
    g.drawImage(img, 0, 0, 48, 48, 0, 0, 48, 48);
  });
}

window.onload = () => {
  if (window.lucide) lucide.createIcons();
  loadProgress();
  try {
    const savedUser = JSON.parse(localStorage.getItem('sendero_faro_user') || 'null');
    if (savedUser) {
      if (savedUser.username) document.getElementById('usernameInput').value = savedUser.username;
      if (savedUser.server) document.getElementById('serverInput').value = savedUser.server;
      if (PLAYABLE_CHARS.includes(savedUser.character)) {
        game.character = savedUser.character;
        document.querySelectorAll('.char-card').forEach(b => b.classList.toggle('selected', b.dataset.pick === game.character));
      }
    }
  } catch (e) {}

  // Bind UI buttons
  document.getElementById('btnCloseDialogue').addEventListener('click', (e) => { e.stopPropagation(); closeDialogue(); });
  document.getElementById('dialogueBox').addEventListener('click', closeDialogue);
  document.getElementById('btnCloseMap').addEventListener('click', () => toggleMap(false));
  document.getElementById('btnSwapChar').addEventListener('click', () => { swapCharacter(); toggleMap(false); });
  document.getElementById('btnCloseWheel').addEventListener('click', () => toggleSocialWheel(false));
document.querySelectorAll('button[data-pose]').forEach(btn => {
  btn.addEventListener('click', () => {
    const pose = btn.dataset.pose;
    toggleSocialWheel(false);
    if (pose === 'sit') {
      if (isSitAction(game.player.action)) standUpFromSit(false);
      else startSit('auto');
    } else if (pose === 'nap') {
      playPlayerAction('nap', 99);
      showFloatingNotice('Tomando una siesta... (+Energía)');
    } else {
      playPlayerAction(pose, pose === 'music' ? 2.4 : 1.4);
      if (pose === 'music') { audio.music(); spawnFx(game.player.x, game.player.y - 14, 'note', 6); }
      else if (pose === 'cheer') { audio.questDone(); spawnFx(game.player.x, game.player.y - 14, 'spark', 6); }
      else if (pose === 'wave') { audio.click(); }
    }
  });
});
  document.getElementById('btnCloseInv').addEventListener('click', () => toggleInvModal(false));
  document.getElementById('btnCloseQuest').addEventListener('click', () => toggleQuestModal(false));
  document.getElementById('btnCloseNpc').addEventListener('click', closeNpcModal);
  document.getElementById('btnCloseCook').addEventListener('click', closeCookingModal);
  document.getElementById('btnKeepPlaying').addEventListener('click', () => document.getElementById('winModal').classList.add('hidden'));
  document.getElementById('btnRestartGame').addEventListener('click', () => {
    game.relics.clear(); game.visited = new Set(['town']); game.quests = { active:['q01','q11','q49'], done:[] };
    game.gold = 60; game.day = 1; game.clock = 9.0; game.vitals = { hunger:88, thirst:88, energy:95 };
    document.getElementById('winModal').classList.add('hidden');
    applyScene('town', 44);
    try { localStorage.removeItem('sendero_faro_exp_v1'); } catch (e) {}
  });

  const btnCookAct = document.getElementById('btnCookAction');
  btnCookAct.addEventListener('pointerdown', (e) => { e.preventDefault(); handleCookActionDown(); });
  btnCookAct.addEventListener('pointerup', (e) => { e.preventDefault(); handleCookActionUp(); });
  btnCookAct.addEventListener('pointerleave', () => handleCookActionUp());

  document.getElementById('btnHudInv').addEventListener('click', () => toggleInvModal());
  document.getElementById('btnHudQuest').addEventListener('click', () => toggleQuestModal());
  document.getElementById('btnHudSocial').addEventListener('click', () => triggerSocialKey());
  document.getElementById('btnHudMap').addEventListener('click', () => toggleMap());
  document.getElementById('btnHudWeather')?.addEventListener('click', () => { audio.init(); cycleTimeWeatherDemo(); });
document.getElementById('btnHudMute').addEventListener('click', () => {
    audio.init(); audio.muted = !audio.muted;
    document.getElementById('btnHudMute').innerHTML = audio.muted
    ? '<svg class="px-ico" viewBox="0 0 12 12"><rect x="2" y="4" width="2" height="4" fill="#c7b8a3"/><rect x="4" y="3" width="2" height="6" fill="#9c7446"/><rect x="6" y="2" width="1" height="8" fill="#9c7446"/><rect x="8" y="4" width="1" height="1" fill="#e05a47"/><rect x="10" y="4" width="1" height="1" fill="#e05a47"/><rect x="9" y="5" width="1" height="2" fill="#e05a47"/><rect x="8" y="7" width="1" height="1" fill="#e05a47"/><rect x="10" y="7" width="1" height="1" fill="#e05a47"/></svg>'
    : '<svg class="px-ico" viewBox="0 0 12 12"><rect x="2" y="4" width="2" height="4" fill="#f3e3c3"/><rect x="4" y="3" width="2" height="6" fill="#dfa948"/><rect x="6" y="2" width="1" height="8" fill="#dfa948"/><rect x="8" y="4" width="1" height="4" fill="#7dd3fc"/><rect x="10" y="3" width="1" height="6" fill="#38bdf8"/></svg>';
  });

  // New HUD buttons
  document.getElementById('btnHudEmotes')?.addEventListener('click', () => { audio.init(); toggleEmoteBar(); });
  document.getElementById('btnHudGuild')?.addEventListener('click', () => { audio.init(); toggleGuildModal(); });
  document.getElementById('btnCloseGuild')?.addEventListener('click', () => toggleGuildModal(false));
  document.getElementById('btnAcceptDuel')?.addEventListener('click', () => {
    if (game.pendingDuelInvite) net.sendDuelAccept(game.pendingDuelInvite.fromId);
  });
  document.getElementById('btnDeclineDuel')?.addEventListener('click', () => {
    if (game.pendingDuelInvite) net.sendDuelDecline(game.pendingDuelInvite.fromId);
  });
  document.getElementById('btnHudGuard')?.addEventListener('click', () => { audio.init(); toggleSwordGuardUI(); });
  document.getElementById('btnHudChat')?.addEventListener('click', () => { audio.init(); openChat(); });
  document.getElementById('btnHudHelp')?.addEventListener('click', () => { audio.init(); toggleHelpModal(); });
  document.getElementById('btnCloseHelp')?.addEventListener('click', () => toggleHelpModal(false));
  try {
    const savedG = localStorage.getItem('alteva_guild_key');
    if (savedG) {
      const found = CLIENT_GUILDS.find(x => x.guild_key === savedG);
      if (found) applyMyGuild(found, true);
    }
  } catch {}

  // Touch preference segmented control inside Help modal
  document.querySelectorAll('[data-touch-pref]').forEach(btn => {
    btn.addEventListener('click', () => {
      touchPref = btn.dataset.touchPref;
      try { localStorage.setItem('alteva_touch_pref', touchPref); } catch (e) {}
      document.querySelectorAll('[data-touch-pref]').forEach(b => {
        b.classList.toggle('pixel-btn-primary', b.dataset.touchPref === touchPref);
      });
      resizeCanvas();
      syncCombatUI();
      audio.blip();
    });
  });

  // Desktop contextual action bar clicks
  document.querySelectorAll('[data-ctx]').forEach(btn => {
    btn.addEventListener('click', () => {
      audio.init();
      const act = btn.dataset.ctx;
      if (act === 'guard') toggleSwordGuardUI();
      else if (act === 'guild') toggleGuildModal();
      else if (act === 'duel') challengeNearestPlayer();
      else if (act === 'emotes') toggleEmoteBar();
      else if (act === 'swap') swapCharacter();
      else if (act === 'help') toggleHelpModal();
      else if (act === 'sword') triggerCombatMove('sword');
      else if (act === 'kick') triggerCombatMove('kick');
      else if (act === 'mixed') triggerCombatMove('mixed');
      else if (act === 'parry') triggerParry(false);
      else if (act === 'backdash') triggerBackdash();
      else if (act === 'flip') { game.player.facing = -(game.player.facing || 1); }
    });
  });

  // Ergonomic Slide-Track D-Pad (supports tap AND sliding thumb smoothly left <-> right!)
  (function initSlideDpad() {
    const track = document.getElementById('mobDpadTrack');
    const bL = document.getElementById('touchLeft');
    const bR = document.getElementById('touchRight');
    if (!track || !bL || !bR) return;
    let activePtr = null;
    function applyDir(clientX) {
      const rect = track.getBoundingClientRect();
      const mid = rect.left + rect.width / 2;
      const goLeft = clientX < mid;
      game.keys.left = goLeft;
      game.keys.right = !goLeft;
      bL.classList.toggle('pressed', goLeft);
      bR.classList.toggle('pressed', !goLeft);
    }
    function releaseDir() {
      activePtr = null;
      game.keys.left = false;
      game.keys.right = false;
      bL.classList.remove('pressed');
      bR.classList.remove('pressed');
    }
    track.addEventListener('pointerdown', (e) => {
      e.preventDefault(); audio.init();
      activePtr = e.pointerId;
      try { track.setPointerCapture(e.pointerId); } catch (_) {}
      applyDir(e.clientX);
    });
    track.addEventListener('pointermove', (e) => {
      if (activePtr !== e.pointerId) return;
      e.preventDefault();
      applyDir(e.clientX);
    });
    track.addEventListener('pointerup', (e) => { if (activePtr === e.pointerId) releaseDir(); });
    track.addEventListener('pointercancel', (e) => { if (activePtr === e.pointerId) releaseDir(); });
    window.addEventListener('blur', releaseDir);
  })();

  // Exploration Touch Buttons
  const bindTap = (id, fn) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); audio.init(); el.classList.add('pressed'); fn(); });
    const clr = () => el.classList.remove('pressed');
    el.addEventListener('pointerup', clr);
    el.addEventListener('pointercancel', clr);
    el.addEventListener('pointerleave', clr);
  };
  bindTap('touchJump', () => triggerJump());
  bindTap('touchInteract', () => triggerInteract());
  bindTap('touchSocial', () => triggerSocialKey());
  bindTap('mobBtnSit', () => {
    if (isModalBlocking()) return;
    if (isSitAction(game.player.action) || game.player.action === 'nap') {
      standUpFromSit(false);
    } else {
      startSit('auto');
    }
  });

  // Mobile Top Utility Strip
  bindTap('mobToggleCombat', () => toggleSwordGuardUI());
  bindTap('mobBtnEmotes', () => toggleEmoteBar());
  bindTap('mobBtnSwap', () => { if (!isModalBlocking()) swapCharacter(); });
  bindTap('mobBtnSprint', () => {
    game.mobileSprintToggle = !game.mobileSprintToggle;
    game.keys.sprint = !!game.mobileSprintToggle;
    syncCombatUI();
    showFloatingNotice(game.mobileSprintToggle ? 'Correr activado' : 'Caminar normal');
  });

  // Combat Touch Pad (Sword, Kick, Combo, Backdash, Flip, and Tap-Parry / Hold-Block!)
  bindTap('mobBtnSword', () => { if (!isModalBlocking()) triggerCombatMove('sword'); });
  bindTap('mobBtnKick', () => { if (!isModalBlocking()) triggerCombatMove('kick'); });
  bindTap('mobBtnMixed', () => { if (!isModalBlocking()) triggerCombatMove('mixed'); });
  bindTap('mobBtnBackdashL', () => { if (!isModalBlocking()) triggerBackdash(); });
  bindTap('mobBtnFlip', () => { if (!isModalBlocking()) { game.player.facing = -(game.player.facing || 1); audio.blip(); } });

  // Parry (tap) / Block (hold) touch button
  (function initTouchParryBlock() {
    const el = document.getElementById('mobBtnParry');
    if (!el) return;
    let activePtr = null;
    const startBlock = (e) => {
      e.preventDefault(); audio.init();
      if (isModalBlocking() || (game.fishing && game.fishing.active)) return;
      activePtr = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      el.classList.add('pressed');
      const p = game.player;
      const isBusy = p.action && (p.action.startsWith('sword_') || p.action.startsWith('kick_'));
      if (isBusy && p.actionDur > 0 && (1 - (p.actionTimer / p.actionDur)) >= 0.42) {
        p.action = null; p.actionTimer = 0; game.combatActive = null;
      }
      game.keys.block = true;
      p.blockHoldTime = 0;
      p.parryWindow = 0.22;
      p.viewMode = 'side';
      combatLastTime = performance.now();
    };
    const endBlock = (e) => {
      if (activePtr !== null && e.pointerId !== undefined && activePtr !== e.pointerId) return;
      activePtr = null;
      el.classList.remove('pressed');
      const wasHeld = game.keys.block;
      const holdDur = game.player.blockHoldTime || 0;
      game.keys.block = false;
      game.player.blocking = false;
      if (wasHeld && holdDur < 0.24 && !isModalBlocking() && !(game.fishing && game.fishing.active)) {
        triggerParry(false);
      }
    };
    el.addEventListener('pointerdown', startBlock);
    el.addEventListener('pointerup', endBlock);
    el.addEventListener('pointercancel', endBlock);
  })();

  document.getElementById('chatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('chatInput');
    net.sendChat(inp.value);
    closeChat();
  });

  document.querySelectorAll('.char-card[data-pick]').forEach(btn => {
    btn.addEventListener('click', () => {
      audio.init(); audio.blip();
      game.character = btn.dataset.pick;
      document.querySelectorAll('.char-card').forEach(b => b.classList.toggle('selected', b === btn));
    });
  });

  let authMode = 'login';
  const tabLogin = document.getElementById('tabAuthLogin');
  const tabReg = document.getElementById('tabAuthRegister');
  const charWrap = document.getElementById('charPickWrap');
  const btnSub = document.getElementById('btnAuthSubmit');
  const authErr = document.getElementById('authError');

  function setAuthMode(mode) {
    authMode = mode;
    if (authErr) authErr.classList.add('hidden');
    const isReg = mode === 'register';
    tabLogin?.classList.toggle('pixel-btn-primary', !isReg);
    tabReg?.classList.toggle('pixel-btn-primary', isReg);
    charWrap?.classList.toggle('hidden', !isReg);
    if (btnSub) btnSub.textContent = isReg ? 'Crear cuenta y entrar' : 'Iniciar sesión';
    const pwd = document.getElementById('passwordInput');
    if (pwd) pwd.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
  }

  window.renderSavedAccountChips = function() {
    const bar = document.getElementById('savedAccountsBar');
    if (!bar) return;
    const accs = Object.values(getAllLocalAccounts());
    if (!accs.length) {
      bar.classList.add('hidden');
      setAuthMode('register');
      return;
    }
    bar.classList.remove('hidden');
    bar.textContent = '';
    const lbl = document.createElement('span');
    lbl.className = 'font-bold';
    lbl.textContent = 'Cuentas: ';
    bar.appendChild(lbl);
    accs.slice(0, 5).forEach(a => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pixel-btn px-1.5 py-0.5 text-[10px] font-bold';
      const uname = String(a.username || '');
      btn.textContent = `${uname} · Día ${Number(a.save?.day) || 1}`;
      btn.addEventListener('click', () => {
        setAuthMode('login');
        document.getElementById('usernameInput').value = uname;
        document.getElementById('passwordInput').focus();
      });
      bar.appendChild(btn);
    });
    const lastKey = localStorage.getItem(LAST_ACCOUNT_KEY);
    const all = getAllLocalAccounts();
    if (lastKey && all[lastKey]) {
      document.getElementById('usernameInput').value = all[lastKey].username;
    }
  };

  tabLogin?.addEventListener('click', () => { audio.init(); audio.blip(); setAuthMode('login'); });
  tabReg?.addEventListener('click', () => { audio.init(); audio.blip(); setAuthMode('register'); });
  document.getElementById('btnLogout')?.addEventListener('click', () => { audio.init(); audio.click(); logoutAccount(); });
  document.getElementById('btnAccountPortal')?.addEventListener('click', async () => {
    audio.init(); audio.click();
    try { await saveProgress(); } catch (e) {}
    window.location.href = '/';
  });
  renderSavedAccountChips();

  document.getElementById('entryForm').addEventListener('submit', async (e) => {
    e.preventDefault(); audio.init();
    const rawName = document.getElementById('usernameInput').value.trim();
    const rawPass = document.getElementById('passwordInput').value;
    const srv = document.getElementById('serverInput').value.trim();
    if (authErr) authErr.classList.add('hidden');

    const res = authMode === 'register'
      ? await registerAccount(rawName, rawPass, game.character)
      : await loginAccount(rawName, rawPass);

    if (!res.ok) {
      audio.error();
      if (authErr) { authErr.textContent = res.error; authErr.classList.remove('hidden'); }
      return;
    }

    try {
      localStorage.removeItem('alteva_active_session');
      if (game.authToken) {
        localStorage.setItem('alteva_session', JSON.stringify({
          token: game.authToken,
          username: game.username,
          server: srv
        }));
      }
    } catch (e) {}

    game.entered = true;
    document.getElementById('entryOverlay').classList.add('hidden');
    document.getElementById('topHud').classList.remove('hidden');
    resizeCanvas();
    syncCombatUI();
    resetParticles(game.sceneId);
    audio.dialogueOpen();
    showZoneToast(`${SCENES[game.sceneId].name} · ${game.username}`);
    updateHUD();
    net.connect(srv);
  });

  window.addEventListener('pointerdown', () => audio.init(), { passive: true });
  window.addEventListener('resize', resizeCanvas);

  resizeCanvas();
  resetParticles(game.sceneId);
  loadAllImages(async () => {
    renderCharPreviews();
    updateHUD();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);

    try {
      localStorage.removeItem('alteva_active_session');
      const base = getApiBaseUrl();
      const sess = JSON.parse(localStorage.getItem('alteva_session') || 'null');
      if (base && sess && sess.token) {
        const r = await fetch(base + '/api/account', {
          headers: { 'Authorization': 'Bearer ' + sess.token }
        });
        if (r.ok) {
          const data = await r.json();
          const acc = data.account;
          game.authToken = sess.token;
          game.username = acc.username;
          game.accountKey = acc.usernameKey || normalizeAccountKey(acc.username);
          applySaveSnapshot(acc.save || {});
          if (acc.character && acc.character.type) game.character = acc.character.type;
          game.entered = true;
          document.getElementById('entryOverlay')?.classList.add('hidden');
          document.getElementById('topHud')?.classList.remove('hidden');
          resizeCanvas();
          syncCombatUI();
          resetParticles(game.sceneId);
          showZoneToast(`${SCENES[game.sceneId].name} · ${game.username}`);
          updateHUD();
          net.connect(sess.server || '');
          return;
        } else {
          localStorage.removeItem('alteva_session');
        }
      }
      // On hosted HTTP/HTTPS server, all login & account management lives on the landing page (/)
      if (base) {
        window.location.replace('/?from=play');
        return;
      }
    } catch (e) {}
  });
};


// === UI DE SASTRERÍA DE LUCÍA Y GUARDARROPA CON VISTA PREVIA ANIMADA ===
let wardrobeTab = 'outfits';
let wardrobeShopMode = true;
let wardrobePrevWalk = true;
let wardrobePrevMode = 'side'; // 'side' | 'front' | 'back'
let wardrobeRaf = null;

function openWardrobeModal(isShop = false) {
  closeAllModals();
  wardrobeShopMode = isShop;
  game.wardrobeOpen = true;
  game.keys.left = false; game.keys.right = false;
  document.getElementById('wardrobeTitle').textContent = isShop ? 'Sastrería de Lucía · Tienda y Probador' : 'Guardarropa del Viajero';
  document.getElementById('wardrobeSub').textContent = isShop
    ? 'Compra nuevos atuendos o equipa los que ya tienes.'
    : 'Cambia tus atuendos comprados en cualquier momento. Visita la Sastrería en el Mercado para más estilos.';
  document.getElementById('wardrobeOverlay').classList.remove('hidden');
  renderWardrobeModal();
  startWardrobePreviewLoop();
  audio.dialogueOpen();
}

function closeWardrobeModal() {
  game.wardrobeOpen = false;
  document.getElementById('wardrobeOverlay').classList.add('hidden');
  if (wardrobeRaf) { cancelAnimationFrame(wardrobeRaf); wardrobeRaf = null; }
}

function startWardrobePreviewLoop() {
  if (wardrobeRaf) cancelAnimationFrame(wardrobeRaf);
  const c = document.getElementById('wardrobePreview');
  if (!c) return;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  let wf = 0, lastT = performance.now();
  function tick(ts) {
    if (!game.wardrobeOpen) return;
    const dt = Math.min(0.05, (ts - lastT) / 1000);
    lastT = ts;
    wf = (wf + dt * 7.5) % 8;
    g.clearRect(0, 0, 96, 96);
    g.fillStyle = '#243045';
    g.fillRect(0, 0, 96, 96);
    g.fillStyle = '#3b2e24';
    g.fillRect(0, 74, 96, 22);
    g.fillStyle = '#5a4534';
    g.fillRect(0, 74, 96, 2);
    g.save();
    g.scale(2, 2);
    const fakeState = {
      facing: 1,
      onGround: true,
      moving: wardrobePrevWalk && wardrobePrevMode === 'side',
      sprinting: false,
      walkFrame: Math.floor(wf),
      viewMode: wardrobePrevMode,
      action: null,
      outfit: game.wardrobe.outfit || 'default'
    };
    drawCharacterSprite(g, game.character, 24, 41, 41, fakeState);
    g.restore();
    wardrobeRaf = requestAnimationFrame(tick);
  }
  wardrobeRaf = requestAnimationFrame(tick);
}

function renderWardrobeModal() {
  const goldEl = document.getElementById('wardrobeGold');
  if (goldEl) goldEl.textContent = `${game.gold} 💰`;

  const tabsEl = document.getElementById('wardrobeTabs');
  tabsEl.innerHTML = `<button type="button" class="pixel-btn pixel-btn-primary px-2.5 py-1 text-xs font-bold">Atuendos (${WARDROBE_OUTFITS.length})</button>`;

  const oName = (WARDROBE_OUTFITS.find(o => o.id === game.wardrobe.outfit) || WARDROBE_OUTFITS[0]).name;
  const infoEl = document.getElementById('wardrobeEquippedInfo');
  if (infoEl) {
    infoEl.innerHTML = `<div><b>Atuendo actual:</b> ${oName}</div>`;
  }

  const grid = document.getElementById('wardrobeGrid');
  const items = WARDROBE_OUTFITS;
  const ownedList = game.wardrobe.ownedOutfits;
  const activeId = game.wardrobe.outfit;
  let htmlCards = '';

  for (const it of items) {
    const owned = it.price === 0 || ownedList.includes(it.id);
    if (!wardrobeShopMode && !owned) continue;
    const equipped = activeId === it.id;
    const swatches = it.swatch ? `<div class="flex gap-1 mt-1">${it.swatch.map(c => `<span style="background:${c};width:12px;height:12px;display:inline-block;border:1px solid #3f2915;"></span>`).join('')}</div>` : '';
    const btnTxt = equipped ? 'Equipado' : (owned ? 'Equipar' : `Comprar ${it.price}💰`);
    const btnCls = equipped ? 'bg-[#d9caa4] text-[#5c3e26]' : (owned ? 'pixel-btn-primary' : '');
    htmlCards += `<div class="bg-[#f6ecd6] border-2 ${equipped ? 'border-[#a65b2a]' : 'border-[#c5a876]'} p-2 flex flex-col justify-between gap-1.5">
      <div>
        <div class="text-xs font-bold text-[#3f2915]">${it.name}</div>
        <div class="text-[10px] text-[#785735] leading-snug">${it.desc}</div>
        ${swatches}
      </div>
      <div class="flex justify-end">
        <button type="button" data-wid="${it.id}" class="pixel-btn ${btnCls} px-2.5 py-1 text-[11px] font-bold">${btnTxt}</button>
      </div>
    </div>`;
  }

  if (!htmlCards) {
    htmlCards = `<div class="col-span-2 text-xs text-[#6d4c2d] p-3 text-center">Aún no has comprado artículos aquí. Visita la <b>Sastrería de Lucía</b> en el Mercado de la Fuente.</div>`;
  }
  grid.innerHTML = htmlCards;

  grid.querySelectorAll('[data-wact="unequip"]').forEach(btn => {
    btn.onclick = () => {
      if (wardrobeTab === 'hats') game.wardrobe.hat = '';
      else if (wardrobeTab === 'accs') game.wardrobe.acc = '';
      saveProgress(); net.syncState(true); renderWardrobeModal(); audio.blip(true);
    };
  });

  grid.querySelectorAll('[data-wid]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.wid;
      const it = items.find(x => x.id === id);
      if (!it) return;
      const owned = it.price === 0 || ownedList.includes(id);
      if (!owned) {
        if (game.gold < it.price) { audio.error(); showFloatingNotice(`Te faltan ${it.price - game.gold} monedas.`); return; }
        game.gold -= it.price;
        ownedList.push(id);
        audio.relic();
        showFloatingNotice(`¡Compraste y equipaste ${it.name}!`);
        game.wardrobe.outfit = id;
        updateHUD(); syncLocalStorageOnly(); net.syncState(true); renderWardrobeModal();
        syncEconomy('outfit', { outfitId: id }, {
          flushFirst: true,
          onFail: () => {
            const idx = ownedList.indexOf(id);
            if (idx !== -1) ownedList.splice(idx, 1);
            game.wardrobe.outfit = 'default';
            if (typeof renderWardrobeModal === 'function') renderWardrobeModal();
          }
        });
        return;
      }
      audio.blip(true);
      showFloatingNotice(`Equipaste: ${it.name}`);
      game.wardrobe.outfit = id;
      updateHUD(); saveProgress(); net.syncState(true); renderWardrobeModal();
    };
  });
}

document.getElementById('btnCloseWardrobe')?.addEventListener('click', closeWardrobeModal);
document.getElementById('btnOpenWardrobeFromInv')?.addEventListener('click', () => openWardrobeModal(false));
document.getElementById('btnWardrobeAnim')?.addEventListener('click', () => {
  wardrobePrevWalk = !wardrobePrevWalk;
  document.getElementById('btnWardrobeAnim').textContent = wardrobePrevWalk ? 'Quieto' : 'Caminar';
});
document.getElementById('btnWardrobeTurn')?.addEventListener('click', () => {
  wardrobePrevMode = wardrobePrevMode === 'side' ? 'front' : (wardrobePrevMode === 'front' ? 'back' : 'side');
});

