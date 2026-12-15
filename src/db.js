'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const logger = require('./logger');

const BCRYPT_ROUNDS = 10;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_INITIAL_GOLD = 1000;

function legacyScryptHash(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function createDatabase(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, '..', 'data');
  const dbPath = options.dbPath || path.join(dataDir, 'lucero.db');
  const defaultBackupDir = options.backupDir || path.join(path.dirname(dataDir), 'backups');
  const legacyAccountsPath = options.legacyAccountsPath || path.join(__dirname, '..', 'accounts.json');

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username_key TEXT UNIQUE NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      legacy_salt TEXT,
      created_at INTEGER NOT NULL,
      last_saved INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username_key TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS characters (
      char_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      character_type TEXT NOT NULL DEFAULT 'heroine',
      outfit TEXT NOT NULL DEFAULT 'default',
      scene_id TEXT NOT NULL DEFAULT 'town',
      x REAL NOT NULL DEFAULT 44,
      y REAL NOT NULL DEFAULT 59,
      gold INTEGER NOT NULL DEFAULT 0 CHECK (gold >= 0),
      stats_json TEXT NOT NULL DEFAULT '{}',
      save_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS inventory (
      char_id INTEGER NOT NULL REFERENCES characters(char_id) ON DELETE CASCADE,
      item_id TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty >= 0),
      slot INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (char_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS guilds (
      guild_id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      tag TEXT UNIQUE NOT NULL,
      treasury_gold INTEGER NOT NULL DEFAULT 0 CHECK (treasury_gold >= 0),
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guild_members (
      guild_id INTEGER NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
      user_id INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rank TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, user_id)
    );
  `);

  const stmts = {
    getUserByKey: db.prepare('SELECT * FROM users WHERE username_key = ?'),
    getUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
    hasUserByKey: db.prepare('SELECT 1 AS found FROM users WHERE username_key = ?'),
    insertUser: db.prepare(`
      INSERT INTO users (username_key, username, password_hash, legacy_salt, created_at, last_saved)
      VALUES (?, ?, ?, ?, ?, ?)
    `),
    upgradePassword: db.prepare('UPDATE users SET password_hash = ?, legacy_salt = NULL WHERE id = ?'),
    touchLastSaved: db.prepare('UPDATE users SET last_saved = ? WHERE id = ?'),

    insertSession: db.prepare(`
      INSERT INTO sessions (token, user_id, username_key, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    getSession: db.prepare(`
      SELECT s.token, s.user_id, s.username_key, s.expires_at, u.username
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
    pruneExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),

    getCharByUserId: db.prepare('SELECT * FROM characters WHERE user_id = ?'),
    insertChar: db.prepare(`
      INSERT INTO characters (user_id, character_type, outfit, scene_id, x, y, gold, stats_json, save_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    // Server-authoritative gold: client saves NEVER overwrite characters.gold
    updateCharPreserveGold: db.prepare(`
      UPDATE characters SET
        character_type = ?,
        outfit = ?,
        scene_id = ?,
        x = ?,
        y = ?,
        stats_json = ?,
        save_json = ?
      WHERE user_id = ?
    `),
    updateCharGold: db.prepare('UPDATE characters SET gold = gold + ? WHERE user_id = ?'),
    clearInventory: db.prepare('DELETE FROM inventory WHERE char_id = ?'),
    upsertInventory: db.prepare(`
      INSERT INTO inventory (char_id, item_id, qty, slot)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(char_id, item_id) DO UPDATE SET qty = excluded.qty, slot = excluded.slot
    `),
    getInventory: db.prepare('SELECT item_id, qty, slot FROM inventory WHERE char_id = ? ORDER BY slot ASC'),

    insertGuild: db.prepare('INSERT INTO guilds (name, tag, treasury_gold, created_at) VALUES (?, ?, 0, ?)'),
    insertGuildMember: db.prepare('INSERT INTO guild_members (guild_id, user_id, rank, joined_at) VALUES (?, ?, ?, ?)'),
    getGuildByUser: db.prepare(`
      SELECT g.guild_id, g.name, g.tag, g.treasury_gold, gm.rank
      FROM guild_members gm JOIN guilds g ON g.guild_id = gm.guild_id
      WHERE gm.user_id = ?
    `),
    addGuildTreasury: db.prepare('UPDATE guilds SET treasury_gold = treasury_gold + ? WHERE guild_id = ?'),
    listGuilds: db.prepare(`
      SELECT g.guild_id, g.name, g.tag, g.treasury_gold, COUNT(gm.user_id) AS members
      FROM guilds g LEFT JOIN guild_members gm ON gm.guild_id = g.guild_id
      GROUP BY g.guild_id ORDER BY g.treasury_gold DESC, members DESC LIMIT 50
    `),
  };

  function extractCharacterFields(save, { allowFullGold = false } = {}) {
    const s = save && typeof save === 'object' ? save : {};
    const rawGold = Number.isFinite(Number(s.gold)) ? Math.max(0, Math.floor(Number(s.gold))) : 0;
    const gold = allowFullGold ? rawGold : Math.min(MAX_INITIAL_GOLD, rawGold);
    const stats = {
      hunger: Number.isFinite(Number(s.hunger)) ? Number(s.hunger) : 100,
      thirst: Number.isFinite(Number(s.thirst)) ? Number(s.thirst) : 100,
      energy: Number.isFinite(Number(s.energy)) ? Number(s.energy) : 100,
      xp: Number.isFinite(Number(s.xp)) ? Number(s.xp) : 0,
      level: Number.isFinite(Number(s.level)) ? Number(s.level) : 1,
    };
    const inv = s.inventory && typeof s.inventory === 'object' ? s.inventory : {};
    return {
      character_type: typeof s.character === 'string' ? s.character.slice(0, 24) : 'heroine',
      outfit: s.wardrobe && typeof s.wardrobe.outfit === 'string' ? s.wardrobe.outfit.slice(0, 24) : 'default',
      scene_id: typeof s.sceneId === 'string' ? s.sceneId.slice(0, 48) : 'town',
      x: Number.isFinite(Number(s.playerX)) ? Math.max(0, Math.min(112, Number(s.playerX))) : 44,
      y: Number.isFinite(Number(s.playerY)) ? Math.max(0, Math.min(64, Number(s.playerY))) : 59,
      gold,
      stats_json: JSON.stringify(stats),
      rawSave: s,
      inventory: inv,
    };
  }

  const saveSnapshotTx = db.transaction((userId, saveObj, opts = {}) => {
    const f = extractCharacterFields(saveObj, opts);
    let ch = stmts.getCharByUserId.get(userId);
    let authoritativeGold;

    if (!ch) {
      authoritativeGold = f.gold;
      const sanitizedSave = { ...f.rawSave, gold: authoritativeGold };
      stmts.insertChar.run(
        userId, f.character_type, f.outfit, f.scene_id, f.x, f.y,
        authoritativeGold, f.stats_json, JSON.stringify(sanitizedSave)
      );
      ch = stmts.getCharByUserId.get(userId);
    } else {
      // Preserve server-authoritative gold balance (prevents /api/save gold injection & wager rollback)
      authoritativeGold = ch.gold;
      const sanitizedSave = { ...f.rawSave, gold: authoritativeGold };
      stmts.updateCharPreserveGold.run(
        f.character_type, f.outfit, f.scene_id, f.x, f.y,
        f.stats_json, JSON.stringify(sanitizedSave), userId
      );
    }

    stmts.clearInventory.run(ch.char_id);
    let slot = 0;
    for (const [itemId, rawQty] of Object.entries(f.inventory)) {
      const qty = Math.floor(Number(rawQty));
      if (!Number.isFinite(qty) || qty < 0) {
        throw new Error(`Invalid inventory quantity for ${itemId}`);
      }
      if (qty > 0) {
        stmts.upsertInventory.run(ch.char_id, String(itemId).slice(0, 48), qty, slot++);
      }
    }
    stmts.touchLastSaved.run(Date.now(), userId);
    return { gold: authoritativeGold };
  });

  // One-time migration from legacy accounts.json
  const migrateLegacyTx = db.transaction((accountsObj) => {
    let migrated = 0;
    for (const [key, acc] of Object.entries(accountsObj)) {
      if (!acc || typeof acc !== 'object') continue;
      if (stmts.getUserByKey.get(key)) continue;
      const now = Date.now();
      const info = stmts.insertUser.run(
        key,
        String(acc.username || key).slice(0, 18),
        String(acc.passHash || ''),
        acc.salt ? String(acc.salt) : null,
        Number(acc.createdAt) || now,
        Number(acc.lastSaved) || now
      );
      saveSnapshotTx(info.lastInsertRowid, acc.save || {}, { allowFullGold: true });
      migrated++;
    }
    return migrated;
  });

  if (fs.existsSync(legacyAccountsPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(legacyAccountsPath, 'utf8'));
      const count = migrateLegacyTx(raw);
      if (count > 0) {
        logger.info('db_migrated_legacy_accounts', { count, from: legacyAccountsPath, to: dbPath });
      }
    } catch (err) {
      logger.warn('db_legacy_migration_skipped', { error: err.message });
    }
  }

  function createSession(userId, usernameKey) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    stmts.insertSession.run(token, userId, usernameKey, now + SESSION_TTL_MS, now);
    return token;
  }

  function verifySession(token) {
    if (!token || typeof token !== 'string' || token.length < 32) return null;
    const row = stmts.getSession.get(token);
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      stmts.deleteSession.run(token);
      return null;
    }
    return row;
  }

  function revokeSession(token) {
    if (!token || typeof token !== 'string') return;
    stmts.deleteSession.run(token);
  }

  function hasRegisteredUser(usernameKey) {
    if (!usernameKey) return false;
    return Boolean(stmts.hasUserByKey.get(String(usernameKey).toLowerCase()));
  }

  const registerTx = db.transaction((usernameKey, username, passwordHash, initialSave) => {
    if (stmts.getUserByKey.get(usernameKey)) {
      return null;
    }
    const now = Date.now();
    const info = stmts.insertUser.run(usernameKey, username, passwordHash, null, now, now);
    const userId = info.lastInsertRowid;
    const { gold } = saveSnapshotTx(userId, initialSave || {});
    const token = createSession(userId, usernameKey);
    return { userId, token, gold };
  });

  // Async bcrypt prevents blocking the 20Hz game loop during registration
  async function registerUser(usernameKey, username, password, initialSave) {
    if (stmts.getUserByKey.get(usernameKey)) {
      return { ok: false, status: 409, error: 'Ese usuario ya existe.' };
    }
    const passwordHash = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
    const created = registerTx(usernameKey, username, passwordHash, initialSave);
    if (!created) {
      return { ok: false, status: 409, error: 'Ese usuario ya existe.' };
    }
    return { ok: true, userId: created.userId, username, token: created.token, gold: created.gold };
  }

  // Async bcrypt prevents blocking the 20Hz game loop during login
  async function loginUser(usernameKey, password) {
    const user = stmts.getUserByKey.get(usernameKey);
    if (!user) return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos.' };

    let valid = false;
    if (user.legacy_salt) {
      const legacyHex = legacyScryptHash(password, user.legacy_salt);
      const a = Buffer.from(legacyHex, 'utf8');
      const b = Buffer.from(String(user.password_hash), 'utf8');
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (valid) {
        const upgraded = await bcrypt.hash(String(password), BCRYPT_ROUNDS);
        stmts.upgradePassword.run(upgraded, user.id);
        logger.info('auth_password_upgraded_to_bcrypt', { userId: user.id });
      }
    } else {
      valid = await bcrypt.compare(String(password), user.password_hash);
    }

    if (!valid) return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos.' };

    const token = createSession(user.id, user.username_key);
    const ch = stmts.getCharByUserId.get(user.id);
    let save = {};
    if (ch) {
      try { save = JSON.parse(ch.save_json || '{}'); } catch { save = {}; }
      save.gold = ch.gold;
    }
    return { ok: true, userId: user.id, username: user.username, token, save };
  }

  const transferGoldTx = db.transaction((fromUserId, toUserId, amount) => {
    const amt = Math.floor(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Monto inválido');
    const fromChar = stmts.getCharByUserId.get(fromUserId);
    const toChar = stmts.getCharByUserId.get(toUserId);
    if (!fromChar || !toChar) throw new Error('Personaje no encontrado');
    if (fromChar.gold < amt) throw new Error('Oro insuficiente');

    stmts.updateCharGold.run(-amt, fromUserId);
    stmts.updateCharGold.run(amt, toUserId);
    return { fromGold: fromChar.gold - amt, toGold: toChar.gold + amt };
  });

  // Atomic duel escrow: deducts wager from BOTH fighters before the duel starts
  const lockDuelEscrowTx = db.transaction((userAId, userBId, wager) => {
    const amt = Math.floor(Number(wager));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Apuesta inválida');
    if (userAId === userBId) throw new Error('No puedes apostar contra ti mismo');
    const chA = stmts.getCharByUserId.get(userAId);
    const chB = stmts.getCharByUserId.get(userBId);
    if (!chA || !chB) throw new Error('Personaje no encontrado');
    if (chA.gold < amt || chB.gold < amt) throw new Error('Oro insuficiente para cubrir la apuesta.');

    stmts.updateCharGold.run(-amt, userAId);
    stmts.updateCharGold.run(-amt, userBId);
    return { goldA: chA.gold - amt, goldB: chB.gold - amt };
  });

  // Atomic duel payout: awards 2x wager from escrow to the winner
  const settleDuelEscrowTx = db.transaction((winnerUserId, loserUserId, wager) => {
    const amt = Math.floor(Number(wager));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Apuesta inválida');
    stmts.updateCharGold.run(amt * 2, winnerUserId);
    const wCh = stmts.getCharByUserId.get(winnerUserId);
    const lCh = stmts.getCharByUserId.get(loserUserId);
    return { winnerGold: wCh ? wCh.gold : 0, loserGold: lCh ? lCh.gold : 0 };
  });

  // Atomic escrow refund (e.g. graceful server restart during active duel)
  const refundDuelEscrowTx = db.transaction((userAId, userBId, wager) => {
    const amt = Math.floor(Number(wager));
    if (!Number.isFinite(amt) || amt <= 0) return;
    stmts.updateCharGold.run(amt, userAId);
    stmts.updateCharGold.run(amt, userBId);
  });

  const createGuildTx = db.transaction((userId, name, tag) => {
    const existing = stmts.getGuildByUser.get(userId);
    if (existing) throw new Error('Ya perteneces a un gremio.');
    const now = Date.now();
    const info = stmts.insertGuild.run(name, tag, now);
    const guildId = info.lastInsertRowid;
    stmts.insertGuildMember.run(guildId, userId, 'leader', now);
    return { guild_id: guildId, name, tag, treasury_gold: 0, rank: 'leader' };
  });

  const depositGuildTreasuryTx = db.transaction((userId, amount) => {
    const amt = Math.floor(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Monto inválido.');
    const guild = stmts.getGuildByUser.get(userId);
    if (!guild) throw new Error('No perteneces a ningún gremio.');
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch || ch.gold < amt) throw new Error('Oro insuficiente.');

    stmts.updateCharGold.run(-amt, userId);
    stmts.addGuildTreasury.run(amt, guild.guild_id);
    return { guild_id: guild.guild_id, newGold: ch.gold - amt, treasury_gold: guild.treasury_gold + amt };
  });

  function getDbSizeMB() {
    try {
      let bytes = fs.statSync(dbPath).size;
      const walPath = dbPath + '-wal';
      if (fs.existsSync(walPath)) bytes += fs.statSync(walPath).size;
      return Math.round((bytes / (1024 * 1024)) * 1000) / 1000;
    } catch {
      return 0;
    }
  }

  async function runBackup(backupDir) {
    const targetDir = backupDir || defaultBackupDir;
    fs.mkdirSync(targetDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const dest = path.join(targetDir, `lucero-${stamp}.db`);
    await db.backup(dest);
    try {
      const files = fs.readdirSync(targetDir)
        .filter(f => f.startsWith('lucero-') && f.endsWith('.db'))
        .sort();
      while (files.length > 14) {
        const old = files.shift();
        fs.unlinkSync(path.join(targetDir, old));
      }
    } catch {}
    logger.info('db_backup_completed', { dest });
    return dest;
  }

  function checkpointAndClose() {
    try {
      stmts.pruneExpiredSessions.run(Date.now());
      db.pragma('wal_checkpoint(TRUNCATE)');
      db.close();
      logger.info('db_closed_cleanly', { dbPath });
    } catch (err) {
      logger.error('db_close_error', { error: err.message });
    }
  }

  return {
    db,
    dbPath,
    registerUser,
    loginUser,
    verifySession,
    revokeSession,
    hasRegisteredUser,
    savePlayerSnapshot: (userId, saveObj) => saveSnapshotTx(userId, saveObj),
    transferGold: (fromId, toId, amt) => transferGoldTx(fromId, toId, amt),
    lockDuelEscrow: (userAId, userBId, wager) => lockDuelEscrowTx(userAId, userBId, wager),
    settleDuelEscrow: (winnerUserId, loserUserId, wager) => settleDuelEscrowTx(winnerUserId, loserUserId, wager),
    refundDuelEscrow: (userAId, userBId, wager) => refundDuelEscrowTx(userAId, userBId, wager),
    createGuild: (userId, name, tag) => createGuildTx(userId, name, tag),
    depositGuildTreasury: (userId, amt) => depositGuildTreasuryTx(userId, amt),
    getGuildByUser: (userId) => stmts.getGuildByUser.get(userId),
    listGuilds: () => stmts.listGuilds.all(),
    getCharacter: (userId) => stmts.getCharByUserId.get(userId),
    getInventory: (charId) => stmts.getInventory.all(charId),
    pruneExpiredSessions: () => stmts.pruneExpiredSessions.run(Date.now()),
    getDbSizeMB,
    runBackup,
    checkpointAndClose,
  };
}

module.exports = { createDatabase };
