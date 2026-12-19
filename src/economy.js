'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function extractConstBlock(source, varName, openChar, closeChar) {
  const needle = `const ${varName} =`;
  const startIdx = source.indexOf(needle);
  if (startIdx === -1) throw new Error(`Catalog constant not found: ${varName}`);
  const valStart = source.indexOf(openChar, startIdx + needle.length);
  if (valStart === -1) throw new Error(`Opening delimiter not found for ${varName}`);

  let depth = 0;
  let inStr = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = valStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (inStr) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }

    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return source.slice(valStart, i + 1);
    }
  }
  throw new Error(`Unterminated literal for ${varName}`);
}

function loadEconomyCatalog() {
  const scenesPath = path.join(__dirname, '..', 'public', 'js', 'scenes.js');
  const enginePath = path.join(__dirname, '..', 'public', 'js', 'engine.js');
  const scenesSrc = fs.readFileSync(scenesPath, 'utf8');
  const engineSrc = fs.readFileSync(enginePath, 'utf8');

  const itemsCode = extractConstBlock(scenesSrc, 'ITEMS', '{', '}');
  const questsCode = extractConstBlock(scenesSrc, 'QUESTS', '[', ']');
  const outfitsCode = extractConstBlock(engineSrc, 'WARDROBE_OUTFITS', '[', ']');

  const ctx = {};
  vm.runInNewContext(
    `ITEMS = ${itemsCode}; QUESTS = ${questsCode}; WARDROBE_OUTFITS = ${outfitsCode};`,
    ctx,
    { timeout: 1000 }
  );

  const itemsById = Object.create(null);
  for (const [id, item] of Object.entries(ctx.ITEMS || {})) {
    if (!item || typeof item !== 'object') continue;
    const price = Number.isFinite(Number(item.price)) ? Math.max(0, Math.floor(Number(item.price))) : 0;
    itemsById[id] = {
      id,
      name: String(item.name || id),
      cat: String(item.cat || 'misc'),
      price,
      museum: Boolean(item.museum),
    };
  }

  const questsById = Object.create(null);
  for (const q of ctx.QUESTS || []) {
    if (!q || !q.id) continue;
    questsById[q.id] = {
      id: String(q.id),
      rewardGold: Number.isFinite(Number(q.rewardGold)) ? Math.max(0, Math.floor(Number(q.rewardGold))) : 0,
    };
  }

  const outfitsById = Object.create(null);
  for (const o of ctx.WARDROBE_OUTFITS || []) {
    if (!o || !o.id) continue;
    outfitsById[o.id] = {
      id: String(o.id),
      price: Number.isFinite(Number(o.price)) ? Math.max(0, Math.floor(Number(o.price))) : 0,
    };
  }

  // Inn bed price (fallback max cap for safety)
  const MAX_INN_PRICE = 25;
  const MUSEUM_REWARD_GOLD = 45;
  const RELIC_REWARD_GOLD = 30;
  const COOK_MASTERPIECE_BONUS = 10;

  return {
    itemsById,
    questsById,
    outfitsById,
    MAX_INN_PRICE,
    MUSEUM_REWARD_GOLD,
    RELIC_REWARD_GOLD,
    COOK_MASTERPIECE_BONUS,
    getSellPrice(itemId) {
      const it = itemsById[itemId];
      if (!it || it.price <= 0 || it.cat === 'tool' || it.cat === 'quest') return null;
      return Math.max(1, Math.round(it.price * 0.75));
    },
  };
}

module.exports = { loadEconomyCatalog };
