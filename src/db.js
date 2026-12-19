'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
function openSqliteDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  let txDepth = 0;
  db.pragma = (sql) => db.exec(`PRAGMA ${sql};`);
  db.transaction = (fn) => (...args) => {
    const sp = `sp_${txDepth++}`;
    db.exec(txDepth === 1 ? 'BEGIN' : `SAVEPOINT ${sp}`);
    try {
      const res = fn(...args);
      db.exec(txDepth === 1 ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
      txDepth--;
      return res;
    } catch (err) {
      try { db.exec(txDepth === 1 ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`); } catch {}
      txDepth--;
      throw err;
    }
  };
  return db;
}
const bcrypt = require('bcryptjs');
const logger = require('./logger');
const whitelist = require('./whitelist.json');
const { DEFAULT_GUILDS, GUILD_BY_KEY } = require('./guilds');
const { loadEconomyCatalog } = require('./economy');

const BCRYPT_ROUNDS = 10;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS_PER_USER = 5;
const STARTING_GOLD = 60;
const MAX_INITIAL_GOLD = 1000;
const MAX_INVENTORY_ITEMS = 200;
const MAX_ITEM_QTY = 9999;
const MAX_SAVE_JSON_BYTES = 64 * 1024;
const VALID_CHARS = new Set(['hero', 'heroine', 'marina', 'adrian']);
const VALID_SCENES = new Set(whitelist.scenes || ['town']);
const ITEM_ID_RE = /^[a-z0-9_:-]{1,48}$/i;

// Precomputed dummy hash to equalize login timing for non-existent usernames
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('lucero-dummy-timing-guard', BCRYPT_ROUNDS);

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function legacyScryptHash(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function clamp(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function createDatabase(options = {}) {
  const dataDir = options.dataDir || path.join(__dirname, '..', 'data');
  const dbPath = options.dbPath || path.join(dataDir, 'lucero.db');
  const defaultBackupDir = options.backupDir || path.join(path.dirname(dataDir), 'backups');
  const legacyAccountsPath = options.legacyAccountsPath || path.join(__dirname, '..', 'accounts.json');

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = openSqliteDb(dbPath);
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
      qty INTEGER NOT NULL CHECK (qty >= 0 AND qty <= 9999),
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

    CREATE TABLE IF NOT EXISTS duel_escrows (
      duel_id TEXT PRIMARY KEY,
      user_a_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wager INTEGER NOT NULL CHECK (wager > 0),
      created_at INTEGER NOT NULL
    );
  `);

  // Idempotent migration for Duelist Guild columns on existing databases
  const guildCols = new Set(db.prepare('PRAGMA table_info(guilds)').all().map(c => c.name));
  if (!guildCols.has('guild_key')) db.exec("ALTER TABLE guilds ADD COLUMN guild_key TEXT");
  if (!guildCols.has('style')) db.exec("ALTER TABLE guilds ADD COLUMN style TEXT NOT NULL DEFAULT 'orthodox'");
  if (!guildCols.has('dojo_scene')) db.exec("ALTER TABLE guilds ADD COLUMN dojo_scene TEXT NOT NULL DEFAULT ''");
  if (!guildCols.has('description')) db.exec("ALTER TABLE guilds ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  if (!guildCols.has('is_default')) db.exec("ALTER TABLE guilds ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_guilds_key ON guilds(guild_key) WHERE guild_key IS NOT NULL");

  // Seed the 3 default Duelist Guilds idempotently
  const seedGuildStmt = db.prepare(`
    INSERT INTO guilds (name, tag, treasury_gold, created_at, guild_key, style, dojo_scene, description, is_default)
    VALUES (?, ?, 0, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(name) DO UPDATE SET
      guild_key = excluded.guild_key,
      style = excluded.style,
      dojo_scene = excluded.dojo_scene,
      description = excluded.description,
      is_default = 1
  `);
  const seedNow = Date.now();
  for (const g of DEFAULT_GUILDS) {
    seedGuildStmt.run(g.name, g.tag, seedNow, g.key, g.style, g.dojoScene, g.description);
  }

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
    updateUsername: db.prepare('UPDATE users SET username_key = ?, username = ? WHERE id = ?'),
    updateSessionUsernameKey: db.prepare('UPDATE sessions SET username_key = ? WHERE user_id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    listUserSessions: db.prepare(`
      SELECT token, created_at, expires_at
      FROM sessions
      WHERE user_id = ? AND expires_at > ?
      ORDER BY created_at DESC
    `),
    deleteOtherUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?'),
    updateCharType: db.prepare('UPDATE characters SET character_type = ?, save_json = ? WHERE user_id = ?'),
    hasActiveEscrow: db.prepare('SELECT 1 AS found FROM duel_escrows WHERE user_a_id = ? OR user_b_id = ? LIMIT 1'),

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
    deleteAllUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    pruneOldUserSessions: db.prepare(`
      DELETE FROM sessions
      WHERE user_id = ? AND token NOT IN (
        SELECT token FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
      )
    `),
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

    insertGuild: db.prepare("INSERT INTO guilds (name, tag, treasury_gold, created_at, style, is_default) VALUES (?, ?, 0, ?, 'orthodox', 0)"),
    insertGuildMember: db.prepare('INSERT INTO guild_members (guild_id, user_id, rank, joined_at) VALUES (?, ?, ?, ?)'),
    deleteGuildMemberByUser: db.prepare('DELETE FROM guild_members WHERE user_id = ?'),
    getGuildByKey: db.prepare(`
      SELECT guild_id, guild_key, name, tag, style, dojo_scene, description, treasury_gold, is_default
      FROM guilds WHERE guild_key = ?
    `),
    getGuildById: db.prepare(`
      SELECT guild_id, guild_key, name, tag, style, dojo_scene, description, treasury_gold, is_default
      FROM guilds WHERE guild_id = ?
    `),
    getGuildByUser: db.prepare(`
      SELECT g.guild_id, g.guild_key, g.name, g.tag, g.style, g.dojo_scene, g.description, g.treasury_gold, g.is_default, gm.rank
      FROM guild_members gm JOIN guilds g ON g.guild_id = gm.guild_id
      WHERE gm.user_id = ?
    `),
    addGuildTreasury: db.prepare('UPDATE guilds SET treasury_gold = treasury_gold + ? WHERE guild_id = ?'),
    listGuilds: db.prepare(`
      SELECT g.guild_id, g.guild_key, g.name, g.tag, g.style, g.dojo_scene, g.description, g.treasury_gold, g.is_default, COUNT(gm.user_id) AS members
      FROM guilds g LEFT JOIN guild_members gm ON gm.guild_id = g.guild_id
      GROUP BY g.guild_id ORDER BY g.is_default DESC, g.guild_id ASC LIMIT 50
    `),

    insertEscrow: db.prepare(`
      INSERT INTO duel_escrows (duel_id, user_a_id, user_b_id, wager, created_at)
      VALUES (?, ?, ?, ?, ?)
    `),
    getEscrow: db.prepare('SELECT * FROM duel_escrows WHERE duel_id = ?'),
    deleteEscrow: db.prepare('DELETE FROM duel_escrows WHERE duel_id = ?'),
    listAllEscrows: db.prepare('SELECT * FROM duel_escrows'),
  };

  function extractCharacterFields(save, { allowFullGold = false } = {}) {
    const s = save && typeof save === 'object' && !Array.isArray(save) ? save : {};
    const rawGold = Number.isFinite(Number(s.gold)) ? Math.max(0, Math.floor(Number(s.gold))) : 0;
    const gold = allowFullGold ? rawGold : 0;
    const stats = {
      hunger: clamp(s.hunger, 0, 100, 100),
      thirst: clamp(s.thirst, 0, 100, 100),
      energy: clamp(s.energy, 0, 100, 100),
      xp: Math.floor(clamp(s.xp, 0, 1_000_000, 0)),
      level: Math.floor(clamp(s.level, 1, 99, 1)),
    };
    const inv = s.inventory && typeof s.inventory === 'object' && !Array.isArray(s.inventory) ? s.inventory : {};
    const invEntries = Object.entries(inv);
    if (invEntries.length > MAX_INVENTORY_ITEMS) {
      throw new Error(`Inventory exceeds max ${MAX_INVENTORY_ITEMS} distinct items`);
    }
    const cleanInv = {};
    for (const [rawId, rawQty] of invEntries) {
      if (!ITEM_ID_RE.test(String(rawId))) {
        throw new Error(`Invalid inventory item id: ${String(rawId).slice(0, 24)}`);
      }
      const qty = Math.floor(Number(rawQty));
      if (!Number.isFinite(qty) || qty < 0 || qty > MAX_ITEM_QTY) {
        throw new Error(`Invalid inventory quantity for ${rawId}`);
      }
      if (qty > 0) cleanInv[rawId] = qty;
    }

    const rawChar = typeof s.character === 'string' ? s.character : 'heroine';
    const character_type = VALID_CHARS.has(rawChar) ? rawChar : 'heroine';
    const rawScene = typeof s.sceneId === 'string' ? s.sceneId : 'town';
    const scene_id = VALID_SCENES.has(rawScene) ? rawScene : 'town';

    return {
      character_type,
      outfit: s.wardrobe && typeof s.wardrobe.outfit === 'string' ? s.wardrobe.outfit.slice(0, 24) : 'default',
      scene_id,
      x: clamp(s.playerX, 0, 112, 44),
      y: clamp(s.playerY, 0, 64, 59),
      gold,
      stats_json: JSON.stringify(stats),
      rawSave: s,
      inventory: cleanInv,
    };
  }

  const saveSnapshotTx = db.transaction((userId, saveObj, opts = {}) => {
    const f = extractCharacterFields(saveObj, opts);
    let ch = stmts.getCharByUserId.get(userId);
    const authoritativeGold = ch ? ch.gold : (opts.allowFullGold ? f.gold : STARTING_GOLD);

    const sanitizedSave = {
      ...f.rawSave,
      gold: authoritativeGold,
      character: f.character_type,
      sceneId: f.scene_id,
      inventory: f.inventory,
    };
    const serializedSave = JSON.stringify(sanitizedSave);
    if (Buffer.byteLength(serializedSave, 'utf8') > MAX_SAVE_JSON_BYTES) {
      throw new Error('Save payload exceeds maximum allowed size');
    }

    if (!ch) {
      stmts.insertChar.run(
        userId, f.character_type, f.outfit, f.scene_id, f.x, f.y,
        authoritativeGold, f.stats_json, serializedSave
      );
      ch = stmts.getCharByUserId.get(userId);
    } else {
      // Preserve server-authoritative gold balance (prevents /api/save gold injection & wager rollback)
      stmts.updateCharPreserveGold.run(
        f.character_type, f.outfit, f.scene_id, f.x, f.y,
        f.stats_json, serializedSave, userId
      );
    }

    stmts.clearInventory.run(ch.char_id);
    let slot = 0;
    for (const [itemId, qty] of Object.entries(f.inventory)) {
      stmts.upsertInventory.run(ch.char_id, itemId, qty, slot++);
    }
    stmts.touchLastSaved.run(Date.now(), userId);
    return { gold: authoritativeGold };
  });

  // Crash-recovery: atomically refund any orphaned duel escrows left over from a prior SIGKILL/crash
  const recoverOrphanedEscrowsTx = db.transaction(() => {
    const orphans = stmts.listAllEscrows.all();
    for (const row of orphans) {
      stmts.updateCharGold.run(row.wager, row.user_a_id);
      stmts.updateCharGold.run(row.wager, row.user_b_id);
      stmts.deleteEscrow.run(row.duel_id);
    }
    return orphans.length;
  });

  const recoveredCount = recoverOrphanedEscrowsTx();
  if (recoveredCount > 0) {
    logger.warn('duel_orphaned_escrows_recovered', { count: recoveredCount });
  }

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

  if (process.env.MIGRATE_LEGACY_ACCOUNTS === '1' && fs.existsSync(legacyAccountsPath)) {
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
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSessionToken(rawToken);
    const now = Date.now();
    stmts.insertSession.run(tokenHash, userId, usernameKey, now + SESSION_TTL_MS, now);
    stmts.pruneOldUserSessions.run(userId, userId, MAX_SESSIONS_PER_USER);
    return rawToken;
  }

  function verifySession(rawToken) {
    if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 32) return null;
    const tokenHash = hashSessionToken(rawToken);
    const row = stmts.getSession.get(tokenHash);
    if (!row) return null;
    if (row.expires_at <= Date.now()) {
      stmts.deleteSession.run(tokenHash);
      return null;
    }
    return row;
  }

  function revokeSession(rawToken) {
    if (!rawToken || typeof rawToken !== 'string') return;
    stmts.deleteSession.run(hashSessionToken(rawToken));
  }

  function revokeAllUserSessions(userId) {
    if (!userId) return 0;
    return stmts.deleteAllUserSessions.run(userId).changes;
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

  // Async bcrypt with constant-time dummy compare prevents username enumeration
  async function loginUser(usernameKey, password) {
    const user = stmts.getUserByKey.get(usernameKey);
    if (!user) {
      await bcrypt.compare(String(password), DUMMY_BCRYPT_HASH);
      return { ok: false, status: 401, error: 'Usuario o contraseña incorrectos.' };
    }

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

  function getAccountOverview(userId, currentRawToken = '') {
    const user = stmts.getUserById.get(userId);
    if (!user) return null;
    const ch = stmts.getCharByUserId.get(userId);
    let save = {};
    let stats = { hunger: 100, thirst: 100, energy: 100, xp: 0, level: 1 };
    if (ch) {
      try { save = JSON.parse(ch.save_json || '{}'); } catch { save = {}; }
      try { stats = { ...stats, ...JSON.parse(ch.stats_json || '{}') }; } catch {}
      save.gold = ch.gold;
      save.character = ch.character_type;
      save.sceneId = ch.scene_id;
    }
    const inv = ch ? stmts.getInventory.all(ch.char_id) : [];
    const guild = stmts.getGuildByUser.get(userId) || null;
    const currentHash = currentRawToken ? hashSessionToken(currentRawToken) : '';
    const sessions = stmts.listUserSessions.all(userId, Date.now()).map((s, idx) => ({
      index: idx + 1,
      createdAt: s.created_at,
      expiresAt: s.expires_at,
      isCurrent: Boolean(currentHash && s.token === currentHash),
    }));
    const completedQuests = Array.isArray(save.completedQuests) ? save.completedQuests.length : 0;
    return {
      userId: user.id,
      username: user.username,
      usernameKey: user.username_key,
      createdAt: user.created_at,
      lastSaved: user.last_saved,
      sessions,
      guild,
      character: ch ? {
        type: ch.character_type,
        outfit: ch.outfit,
        sceneId: ch.scene_id,
        gold: ch.gold,
        stats,
        inventoryCount: inv.reduce((acc, row) => acc + (row.qty || 0), 0),
        distinctItems: inv.length,
        day: Number(save.day) || 1,
        completedQuests,
      } : null,
      save,
    };
  }

  const updateProfileTx = db.transaction((userId, { username, usernameKey, character }) => {
    const user = stmts.getUserById.get(userId);
    if (!user) throw new Error('Cuenta no encontrada.');

    let nextUsername = user.username;
    let nextKey = user.username_key;
    if (typeof username === 'string' && username.trim()) {
      if (!usernameKey || usernameKey.length < 3) {
        throw new Error('El usuario debe tener al menos 3 caracteres válidos.');
      }
      const existing = stmts.getUserByKey.get(usernameKey);
      if (existing && existing.id !== userId) {
        throw new Error('Ese nombre de usuario ya está en uso.');
      }
      nextUsername = username;
      nextKey = usernameKey;
      stmts.updateUsername.run(nextKey, nextUsername, userId);
      stmts.updateSessionUsernameKey.run(nextKey, userId);
    }

    const ch = stmts.getCharByUserId.get(userId);
    let nextChar = ch ? ch.character_type : 'heroine';
    if (typeof character === 'string' && character.trim()) {
      if (!VALID_CHARS.has(character)) {
        throw new Error('Personaje inválido.');
      }
      nextChar = character;
      if (ch) {
        let save = {};
        try { save = JSON.parse(ch.save_json || '{}'); } catch { save = {}; }
        save.character = nextChar;
        stmts.updateCharType.run(nextChar, JSON.stringify(save), userId);
      }
    }

    return { username: nextUsername, usernameKey: nextKey, character: nextChar };
  });

  async function verifyUserPassword(user, password) {
    if (!user) {
      await bcrypt.compare(String(password), DUMMY_BCRYPT_HASH);
      return false;
    }
    if (user.legacy_salt) {
      const legacyHex = legacyScryptHash(password, user.legacy_salt);
      const a = Buffer.from(legacyHex, 'utf8');
      const b = Buffer.from(String(user.password_hash), 'utf8');
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    return bcrypt.compare(String(password), user.password_hash);
  }

  const rotatePasswordTx = db.transaction((userId, usernameKey, newHash) => {
    stmts.upgradePassword.run(newHash, userId);
    const revokedTotal = stmts.deleteAllUserSessions.run(userId).changes;
    const newToken = createSession(userId, usernameKey);
    return { newToken, revokedOthers: Math.max(0, revokedTotal - 1) };
  });

  async function changePassword(userId, currentPassword, newPassword) {
    const user = stmts.getUserById.get(userId);
    if (!user) return { ok: false, status: 404, error: 'Cuenta no encontrada.' };
    if (String(newPassword) === String(currentPassword)) {
      return { ok: false, status: 400, error: 'La nueva contraseña debe ser diferente a la actual.' };
    }
    const valid = await verifyUserPassword(user, currentPassword);
    if (!valid) return { ok: false, status: 401, error: 'La contraseña actual es incorrecta.' };
    const newHash = await bcrypt.hash(String(newPassword), BCRYPT_ROUNDS);
    const { newToken, revokedOthers } = rotatePasswordTx(userId, user.username_key, newHash);
    return { ok: true, token: newToken, revokedOthers };
  }

  async function deleteAccount(userId, password) {
    const user = stmts.getUserById.get(userId);
    if (!user) return { ok: false, status: 404, error: 'Cuenta no encontrada.' };
    const valid = await verifyUserPassword(user, password);
    if (!valid) return { ok: false, status: 401, error: 'Contraseña incorrecta.' };
    if (stmts.hasActiveEscrow.get(userId, userId)) {
      return { ok: false, status: 409, error: 'No puedes eliminar tu cuenta mientras tienes un duelo con apuesta en curso.' };
    }
    stmts.deleteUser.run(userId);
    return { ok: true, username: user.username };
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

  // Crash-safe atomic duel escrow: deducts wager from BOTH fighters and persists escrow ledger row
  const lockDuelEscrowTx = db.transaction((duelId, userAId, userBId, wager) => {
    const amt = Math.floor(Number(wager));
    if (!duelId || typeof duelId !== 'string') throw new Error('ID de duelo inválido');
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Apuesta inválida');
    if (userAId === userBId) throw new Error('No puedes apostar contra ti mismo');
    const chA = stmts.getCharByUserId.get(userAId);
    const chB = stmts.getCharByUserId.get(userBId);
    if (!chA || !chB) throw new Error('Personaje no encontrado');
    if (chA.gold < amt || chB.gold < amt) throw new Error('Oro insuficiente para cubrir la apuesta.');

    stmts.updateCharGold.run(-amt, userAId);
    stmts.updateCharGold.run(-amt, userBId);
    stmts.insertEscrow.run(duelId, userAId, userBId, amt, Date.now());
    return { goldA: chA.gold - amt, goldB: chB.gold - amt };
  });

  // Atomic idempotent duel payout: consumes persistent escrow row and pays 2x wager to winner
  const settleDuelEscrowTx = db.transaction((duelId, winnerUserId, loserUserId) => {
    const row = stmts.getEscrow.get(duelId);
    if (!row) throw new Error('Escrow no encontrado o ya liquidado');
    if (
      !(row.user_a_id === winnerUserId && row.user_b_id === loserUserId) &&
      !(row.user_b_id === winnerUserId && row.user_a_id === loserUserId)
    ) {
      throw new Error('Participantes de escrow no coinciden');
    }
    const del = stmts.deleteEscrow.run(duelId);
    if (del.changes !== 1) throw new Error('Escrow ya liquidado');
    stmts.updateCharGold.run(row.wager * 2, winnerUserId);
    const wCh = stmts.getCharByUserId.get(winnerUserId);
    const lCh = stmts.getCharByUserId.get(loserUserId);
    return { winnerGold: wCh ? wCh.gold : 0, loserGold: lCh ? lCh.gold : 0, wager: row.wager };
  });

  // Atomic idempotent escrow refund (timeout, graceful shutdown, or crash recovery)
  const refundDuelEscrowTx = db.transaction((duelId) => {
    const row = stmts.getEscrow.get(duelId);
    if (!row) return null;
    const del = stmts.deleteEscrow.run(duelId);
    if (del.changes !== 1) return null;
    stmts.updateCharGold.run(row.wager, row.user_a_id);
    stmts.updateCharGold.run(row.wager, row.user_b_id);
    const chA = stmts.getCharByUserId.get(row.user_a_id);
    const chB = stmts.getCharByUserId.get(row.user_b_id);
    return {
      userAId: row.user_a_id,
      userBId: row.user_b_id,
      goldA: chA ? chA.gold : 0,
      goldB: chB ? chB.gold : 0,
      wager: row.wager,
    };
  });

  const createGuildTx = db.transaction((userId, name, tag) => {
    const existing = stmts.getGuildByUser.get(userId);
    if (existing) throw new Error('Ya perteneces a un gremio.');
    const now = Date.now();
    const info = stmts.insertGuild.run(name, tag, now);
    const guildId = info.lastInsertRowid;
    stmts.insertGuildMember.run(guildId, userId, 'leader', now);
    return { guild_id: guildId, guild_key: null, name, tag, style: 'orthodox', dojo_scene: '', description: '', treasury_gold: 0, is_default: 0, rank: 'leader' };
  });

  const joinGuildTx = db.transaction((userId, guildKeyOrId) => {
    if (stmts.hasActiveEscrow.get(userId, userId)) {
      throw new Error('No puedes cambiar de gremio durante un duelo con apuesta.');
    }
    let guild = null;
    if (typeof guildKeyOrId === 'string' && GUILD_BY_KEY[guildKeyOrId]) {
      guild = stmts.getGuildByKey.get(guildKeyOrId);
    } else if (Number.isInteger(Number(guildKeyOrId)) && Number(guildKeyOrId) > 0) {
      guild = stmts.getGuildById.get(Number(guildKeyOrId));
    } else if (typeof guildKeyOrId === 'string' && guildKeyOrId.trim()) {
      guild = stmts.getGuildByKey.get(guildKeyOrId.trim().toLowerCase());
    }
    if (!guild) throw new Error('Gremio no encontrado.');
    const now = Date.now();
    stmts.deleteGuildMemberByUser.run(userId);
    stmts.insertGuildMember.run(guild.guild_id, userId, 'member', now);
    return { ...guild, rank: 'member' };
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

  const economy = loadEconomyCatalog();

  function parseSaveJson(ch) {
    try {
      const parsed = JSON.parse(ch.save_json || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function loadCharInvMap(charId) {
    const map = {};
    for (const row of stmts.getInventory.all(charId)) {
      if (row && row.item_id && row.qty > 0) map[row.item_id] = row.qty;
    }
    return map;
  }

  function persistEconomyState(userId, ch, newGold, invMap, saveObj) {
    const cleanInv = {};
    for (const [k, v] of Object.entries(invMap)) {
      const q = Math.floor(Number(v));
      if (ITEM_ID_RE.test(k) && Number.isFinite(q) && q > 0) {
        cleanInv[k] = Math.min(MAX_ITEM_QTY, q);
      }
    }
    saveObj.gold = newGold;
    saveObj.inventory = cleanInv;
    const serialized = JSON.stringify(saveObj);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_SAVE_JSON_BYTES) {
      throw new Error('Save payload exceeds maximum allowed size');
    }
    db.prepare('UPDATE characters SET gold = ?, save_json = ? WHERE user_id = ?').run(newGold, serialized, userId);
    stmts.clearInventory.run(ch.char_id);
    let slot = 0;
    for (const [itemId, qty] of Object.entries(cleanInv)) {
      stmts.upsertInventory.run(ch.char_id, itemId, qty, slot++);
    }
    stmts.touchLastSaved.run(Date.now(), userId);
    return { gold: newGold, inventory: cleanInv };
  }

  const buyItemTx = db.transaction((userId, itemId, rawQty = 1) => {
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch) throw new Error('Personaje no encontrado.');
    const it = economy.itemsById[String(itemId || '')];
    if (!it || it.price <= 0) throw new Error('Objeto no comprable.');
    const qty = Math.floor(Number(rawQty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 99) throw new Error('Cantidad inválida.');
    const total = it.price * qty;
    if (ch.gold < total) throw new Error('Oro insuficiente.');
    const inv = loadCharInvMap(ch.char_id);
    const nextQty = (inv[it.id] || 0) + qty;
    if (nextQty > MAX_ITEM_QTY) throw new Error('Límite de inventario alcanzado.');
    inv[it.id] = nextQty;
    const save = parseSaveJson(ch);
    const res = persistEconomyState(userId, ch, ch.gold - total, inv, save);
    return { ok: true, gold: res.gold, inventory: res.inventory, itemId: it.id, qty, cost: total };
  });

  const sellItemTx = db.transaction((userId, itemId, rawQty = 1) => {
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch) throw new Error('Personaje no encontrado.');
    const id = String(itemId || '');
    const unitSell = economy.getSellPrice(id);
    if (unitSell === null) throw new Error('Objeto no vendible.');
    const qty = Math.floor(Number(rawQty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 99) throw new Error('Cantidad inválida.');
    const inv = loadCharInvMap(ch.char_id);
    const owned = inv[id] || 0;
    if (owned < qty) throw new Error('No tienes suficientes unidades para vender.');
    const nextQty = owned - qty;
    if (nextQty > 0) inv[id] = nextQty; else delete inv[id];
    const earned = unitSell * qty;
    const save = parseSaveJson(ch);
    const res = persistEconomyState(userId, ch, ch.gold + earned, inv, save);
    return { ok: true, gold: res.gold, inventory: res.inventory, itemId: id, qty, earned };
  });

  const donateMuseumTx = db.transaction((userId, itemId) => {
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch) throw new Error('Personaje no encontrado.');
    const id = String(itemId || '');
    const it = economy.itemsById[id];
    if (!it || !it.museum) throw new Error('Este objeto no se puede donar al museo.');
    const save = parseSaveJson(ch);
    const museum = Array.isArray(save.museum) ? save.museum : [];
    if (museum.includes(id)) throw new Error('Ese objeto ya está exhibido en el museo.');
    const inv = loadCharInvMap(ch.char_id);
    if ((inv[id] || 0) < 1) throw new Error('No tienes ese objeto en la mochila.');
    if (inv[id] === 1) delete inv[id]; else inv[id] -= 1;
    museum.push(id);
    save.museum = museum;
    const res = persistEconomyState(userId, ch, ch.gold + economy.MUSEUM_REWARD_GOLD, inv, save);
    return { ok: true, gold: res.gold, inventory: res.inventory, museum, earned: economy.MUSEUM_REWARD_GOLD };
  });

  const buyOutfitTx = db.transaction((userId, outfitId) => {
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch) throw new Error('Personaje no encontrado.');
    const id = String(outfitId || '');
    const outfit = economy.outfitsById[id];
    if (!outfit) throw new Error('Atuendo desconocido.');
    const save = parseSaveJson(ch);
    const w = save.wardrobe && typeof save.wardrobe === 'object' ? save.wardrobe : {};
    const owned = Array.isArray(w.ownedOutfits) ? Array.from(new Set(['default', ...w.ownedOutfits])) : ['default'];
    if (outfit.price === 0 || owned.includes(id)) {
      return { ok: true, gold: ch.gold, ownedOutfits: owned, alreadyOwned: true };
    }
    if (ch.gold < outfit.price) throw new Error('Oro insuficiente.');
    owned.push(id);
    save.wardrobe = { ...w, outfit: id, ownedOutfits: owned };
    const inv = loadCharInvMap(ch.char_id);
    const res = persistEconomyState(userId, ch, ch.gold - outfit.price, inv, save);
    return { ok: true, gold: res.gold, ownedOutfits: owned, cost: outfit.price };
  });

  const applyEconomyRewardTx = db.transaction((userId, payload = {}) => {
    const ch = stmts.getCharByUserId.get(userId);
    if (!ch) throw new Error('Personaje no encontrado.');
    const kind = String(payload.kind || '');
    const save = parseSaveJson(ch);
    const inv = loadCharInvMap(ch.char_id);

    if (kind === 'quest') {
      const q = economy.questsById[String(payload.id || '')];
      if (!q) throw new Error('Encargo desconocido.');
      const done = Array.isArray(save.questsCompleted) ? save.questsCompleted : [];
      if (done.includes(q.id)) return { ok: true, gold: ch.gold, alreadyClaimed: true };
      done.push(q.id);
      save.questsCompleted = done;
      const res = persistEconomyState(userId, ch, ch.gold + q.rewardGold, inv, save);
      return { ok: true, gold: res.gold, earned: q.rewardGold };
    }

    if (kind === 'relic') {
      const relicId = String(payload.id || '');
      if (!ITEM_ID_RE.test(relicId)) throw new Error('Recuerdo inválido.');
      const relics = Array.isArray(save.relics) ? save.relics : [];
      if (relics.includes(relicId)) return { ok: true, gold: ch.gold, alreadyClaimed: true };
      relics.push(relicId);
      save.relics = relics;
      const res = persistEconomyState(userId, ch, ch.gold + economy.RELIC_REWARD_GOLD, inv, save);
      return { ok: true, gold: res.gold, earned: economy.RELIC_REWARD_GOLD };
    }

    if (kind === 'cook_bonus') {
      const res = persistEconomyState(userId, ch, ch.gold + economy.COOK_MASTERPIECE_BONUS, inv, save);
      return { ok: true, gold: res.gold, earned: economy.COOK_MASTERPIECE_BONUS };
    }

    if (kind === 'inn_bed') {
      const price = Math.floor(Number(payload.price || 0));
      if (!Number.isFinite(price) || price < 0 || price > economy.MAX_INN_PRICE) {
        throw new Error('Precio de posada inválido.');
      }
      if (ch.gold < price) throw new Error('Oro insuficiente.');
      const res = persistEconomyState(userId, ch, ch.gold - price, inv, save);
      return { ok: true, gold: res.gold, cost: price };
    }

    throw new Error('Operación de economía inválida.');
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
    revokeAllUserSessions,
    hasRegisteredUser,
    getAccountOverview,
    updateAccountProfile: (userId, fields) => updateProfileTx(userId, fields),
    changePassword,
    deleteAccount,
    savePlayerSnapshot: (userId, saveObj) => saveSnapshotTx(userId, saveObj),
    buyItem: (userId, itemId, qty) => buyItemTx(userId, itemId, qty),
    sellItem: (userId, itemId, qty) => sellItemTx(userId, itemId, qty),
    donateMuseum: (userId, itemId) => donateMuseumTx(userId, itemId),
    buyOutfit: (userId, outfitId) => buyOutfitTx(userId, outfitId),
    applyEconomyReward: (userId, payload) => applyEconomyRewardTx(userId, payload),
    transferGold: (fromId, toId, amt) => transferGoldTx(fromId, toId, amt),
    lockDuelEscrow: (duelId, userAId, userBId, wager) => lockDuelEscrowTx(duelId, userAId, userBId, wager),
    settleDuelEscrow: (duelId, winnerUserId, loserUserId) => settleDuelEscrowTx(duelId, winnerUserId, loserUserId),
    refundDuelEscrow: (duelId) => refundDuelEscrowTx(duelId),
    recoverOrphanedEscrows: () => recoverOrphanedEscrowsTx(),
    createGuild: (userId, name, tag) => createGuildTx(userId, name, tag),
    joinGuild: (userId, guildKeyOrId) => joinGuildTx(userId, guildKeyOrId),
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

module.exports = { createDatabase, hashSessionToken };
