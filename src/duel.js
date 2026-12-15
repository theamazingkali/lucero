'use strict';

const crypto = require('crypto');
const logger = require('./logger');

const MOVES = {
  sword: { damage: 14, stamina: 12, range: 18, cooldownMs: 420 },
  kick:  { damage: 18, stamina: 16, range: 14, cooldownMs: 560 },
  combo: { damage: 28, stamina: 26, range: 20, cooldownMs: 850 },
  parry: { damage: 0,  stamina: 10, range: 0,  cooldownMs: 650, windowMs: 280 },
  dodge: { damage: 0,  stamina: 18, range: 0,  cooldownMs: 600, windowMs: 360 },
  block: { damage: 0,  stamina: 0,  range: 0,  cooldownMs: 100 },
};

const MAX_HP = 100;
const MAX_STAMINA = 100;
const STAMINA_REGEN_PER_SEC = 18;
const PARRY_STUN_MS = 650;
const DUEL_MAX_DURATION_MS = 180_000; // 3-minute hard cap -> timeout draw + escrow refund
const MAX_PENDING_INVITES_PER_PLAYER = 5;

class DuelManager {
  constructor({ db, broadcastScene, sendJSON }) {
    this.db = db;
    this.broadcastScene = broadcastScene;
    this.sendJSON = sendJSON;
    this.sessions = new Map();       // duelId -> session
    this.playerToDuel = new Map();   // playerId -> duelId
    this.pendingInvites = new Map(); // `${fromId}->${targetId}` -> { fromId, targetId, wager, expiresAt }
  }

  get activeCount() {
    return this.sessions.size;
  }

  invite(fromPlayer, targetPlayer, rawWager = 0) {
    if (!targetPlayer || fromPlayer.id === targetPlayer.id) return;
    if (fromPlayer.sceneId !== targetPlayer.sceneId) return;
    if (this.playerToDuel.has(fromPlayer.id) || this.playerToDuel.has(targetPlayer.id)) {
      this.sendJSON(fromPlayer.ws, { type: 'duel_error', error: 'Uno de los jugadores ya está en duelo.' });
      return;
    }

    // Cap outgoing pending invites per player to prevent invite-flooding
    let outgoing = 0;
    for (const inv of this.pendingInvites.values()) {
      if (inv.fromId === fromPlayer.id) outgoing++;
    }
    if (outgoing >= MAX_PENDING_INVITES_PER_PLAYER) {
      this.sendJSON(fromPlayer.ws, { type: 'duel_error', error: 'Demasiadas invitaciones de duelo pendientes.' });
      return;
    }

    const wager = Math.max(0, Math.min(10000, Math.floor(Number(rawWager) || 0)));
    if (wager > 0) {
      if (!fromPlayer.userId || !targetPlayer.userId) {
        this.sendJSON(fromPlayer.ws, { type: 'duel_error', error: 'Las apuestas requieren cuentas autenticadas.' });
        return;
      }
      if (this.db) {
        const chFrom = this.db.getCharacter(fromPlayer.userId);
        const chTarget = this.db.getCharacter(targetPlayer.userId);
        if (!chFrom || chFrom.gold < wager) {
          this.sendJSON(fromPlayer.ws, { type: 'duel_error', error: 'No tienes suficiente oro para esa apuesta.' });
          return;
        }
        if (!chTarget || chTarget.gold < wager) {
          this.sendJSON(fromPlayer.ws, { type: 'duel_error', error: 'El oponente no tiene suficiente oro para esa apuesta.' });
          return;
        }
      }
    }
    const key = `${fromPlayer.id}->${targetPlayer.id}`;
    this.pendingInvites.set(key, {
      fromId: fromPlayer.id,
      targetId: targetPlayer.id,
      sceneId: fromPlayer.sceneId,
      wager,
      expiresAt: Date.now() + 15_000,
    });
    this.sendJSON(targetPlayer.ws, {
      type: 'duel_invite',
      fromId: fromPlayer.id,
      fromName: fromPlayer.username,
      wager,
    });
  }

  accept(targetPlayer, fromPlayer) {
    if (!fromPlayer || !targetPlayer) return;
    const key = `${fromPlayer.id}->${targetPlayer.id}`;
    const inv = this.pendingInvites.get(key);
    if (!inv || inv.expiresAt < Date.now() || fromPlayer.sceneId !== targetPlayer.sceneId) {
      this.pendingInvites.delete(key);
      return;
    }
    this.pendingInvites.delete(key);

    if (this.playerToDuel.has(fromPlayer.id) || this.playerToDuel.has(targetPlayer.id)) return;

    // Globally unique duel ID for crash-safe persistent escrow ledger
    const duelId = 'd_' + crypto.randomBytes(8).toString('hex');

    // Atomically lock wager escrow from both accounts in SQLite before starting the duel
    let escrowed = false;
    if (inv.wager > 0) {
      if (!fromPlayer.userId || !targetPlayer.userId || !this.db) {
        this.sendJSON(targetPlayer.ws, { type: 'duel_error', error: 'Las apuestas requieren cuentas autenticadas.' });
        return;
      }
      try {
        this.db.lockDuelEscrow(duelId, fromPlayer.userId, targetPlayer.userId, inv.wager);
        escrowed = true;
      } catch (err) {
        const msg = { type: 'duel_error', error: err.message || 'Oro insuficiente para cubrir la apuesta.' };
        this.sendJSON(fromPlayer.ws, msg);
        this.sendJSON(targetPlayer.ws, msg);
        return;
      }
    }

    const now = Date.now();
    const makeFighter = (p) => ({
      player: p,
      hp: MAX_HP,
      stamina: MAX_STAMINA,
      lastAttackAt: 0,
      cooldownUntil: 0,
      parryUntil: 0,
      dodgeUntil: 0,
      stunUntil: 0,
      blocking: false,
    });

    const session = {
      id: duelId,
      sceneId: fromPlayer.sceneId,
      wager: inv.wager,
      escrowed,
      startedAt: now,
      lastTickAt: now,
      fighters: {
        [fromPlayer.id]: makeFighter(fromPlayer),
        [targetPlayer.id]: makeFighter(targetPlayer),
      },
      order: [fromPlayer.id, targetPlayer.id],
    };

    this.sessions.set(duelId, session);
    this.playerToDuel.set(fromPlayer.id, duelId);
    this.playerToDuel.set(targetPlayer.id, duelId);

    this.broadcastScene(session.sceneId, {
      type: 'duel_start',
      duelId,
      sceneId: session.sceneId,
      wager: session.wager,
      p1: { id: fromPlayer.id, username: fromPlayer.username, hp: MAX_HP, stamina: MAX_STAMINA },
      p2: { id: targetPlayer.id, username: targetPlayer.username, hp: MAX_HP, stamina: MAX_STAMINA },
    });
    logger.info('duel_started', { duelId, p1: fromPlayer.username, p2: targetPlayer.username, wager: session.wager, escrowed });
  }

  handleCombatInput(actorPlayer, msg) {
    const duelId = this.playerToDuel.get(actorPlayer.id);
    if (!duelId) return;
    const session = this.sessions.get(duelId);
    if (!session) return;

    const move = String(msg.move || '').toLowerCase();
    const spec = MOVES[move];
    if (!spec) return;

    const now = Date.now();
    const atk = session.fighters[actorPlayer.id];
    const oppId = session.order[0] === actorPlayer.id ? session.order[1] : session.order[0];
    const def = session.fighters[oppId];
    if (!atk || !def) return;

    if (now < atk.stunUntil || now < atk.cooldownUntil) return;

    if (move === 'block') {
      atk.blocking = Boolean(msg.active !== false);
      return;
    }
    atk.blocking = false;

    if (atk.stamina < spec.stamina) {
      this.sendJSON(actorPlayer.ws, { type: 'duel_stamina_low', duelId, stamina: Math.round(atk.stamina) });
      return;
    }

    atk.stamina = Math.max(0, atk.stamina - spec.stamina);
    atk.cooldownUntil = now + spec.cooldownMs;

    if (move === 'parry') {
      atk.parryUntil = now + spec.windowMs;
      this.broadcastScene(session.sceneId, {
        type: 'duel_hit', duelId, attackerId: actorPlayer.id, defenderId: oppId,
        move, outcome: 'parry_stance', damage: 0,
        hp: { [actorPlayer.id]: atk.hp, [oppId]: def.hp },
        stamina: { [actorPlayer.id]: Math.round(atk.stamina), [oppId]: Math.round(def.stamina) },
      });
      return;
    }

    if (move === 'dodge') {
      atk.dodgeUntil = now + spec.windowMs;
      this.broadcastScene(session.sceneId, {
        type: 'duel_hit', duelId, attackerId: actorPlayer.id, defenderId: oppId,
        move, outcome: 'dodge_stance', damage: 0,
        hp: { [actorPlayer.id]: atk.hp, [oppId]: def.hp },
        stamina: { [actorPlayer.id]: Math.round(atk.stamina), [oppId]: Math.round(def.stamina) },
      });
      return;
    }

    const dist = Math.abs(atk.player.x - def.player.x);
    let outcome = 'miss';
    let damage = 0;

    if (dist <= spec.range) {
      if (now <= def.dodgeUntil) {
        outcome = 'dodged';
      } else if (now <= def.parryUntil) {
        outcome = 'parried';
        atk.stunUntil = now + PARRY_STUN_MS;
        def.stamina = Math.min(MAX_STAMINA, def.stamina + 12);
      } else if (def.blocking) {
        // Authoritative block ONLY (client state.blocking is ignored to prevent spoofed permanent block)
        outcome = 'blocked';
        damage = Math.max(2, Math.round(spec.damage * 0.3));
        def.hp = Math.max(0, def.hp - damage);
        def.stamina = Math.max(0, def.stamina - 8);
      } else {
        outcome = 'hit';
        damage = spec.damage;
        def.hp = Math.max(0, def.hp - damage);
      }
    }

    this.broadcastScene(session.sceneId, {
      type: 'duel_hit',
      duelId,
      attackerId: actorPlayer.id,
      defenderId: oppId,
      move,
      outcome,
      damage,
      dist: Math.round(dist * 10) / 10,
      hp: { [actorPlayer.id]: atk.hp, [oppId]: def.hp },
      stamina: { [actorPlayer.id]: Math.round(atk.stamina), [oppId]: Math.round(def.stamina) },
    });

    if (def.hp <= 0) {
      this.finishDuel(session, actorPlayer.id, oppId, 'ko');
    }
  }

  tick(now) {
    for (const [key, inv] of this.pendingInvites.entries()) {
      if (inv.expiresAt <= now) this.pendingInvites.delete(key);
    }
    for (const session of Array.from(this.sessions.values())) {
      if (now - session.startedAt >= DUEL_MAX_DURATION_MS) {
        this.cancelDuelDraw(session, 'timeout');
        continue;
      }
      const dt = Math.min(0.25, Math.max(0, (now - session.lastTickAt) / 1000));
      session.lastTickAt = now;
      for (const f of Object.values(session.fighters)) {
        if (!f.blocking && now >= f.stunUntil) {
          f.stamina = Math.min(MAX_STAMINA, f.stamina + STAMINA_REGEN_PER_SEC * dt);
        }
      }
      const [id1, id2] = session.order;
      const f1 = session.fighters[id1];
      const f2 = session.fighters[id2];
      if (f1.player.sceneId !== session.sceneId) {
        this.finishDuel(session, id2, id1, 'forfeit_scene');
      } else if (f2.player.sceneId !== session.sceneId) {
        this.finishDuel(session, id1, id2, 'forfeit_scene');
      }
    }
  }

  handleDisconnect(playerId) {
    for (const [key, inv] of this.pendingInvites.entries()) {
      if (inv.fromId === playerId || inv.targetId === playerId) {
        this.pendingInvites.delete(key);
      }
    }
    const duelId = this.playerToDuel.get(playerId);
    if (!duelId) return;
    const session = this.sessions.get(duelId);
    if (!session) return;
    const winnerId = session.order[0] === playerId ? session.order[1] : session.order[0];
    this.finishDuel(session, winnerId, playerId, 'disconnect');
  }

  cancelDuelDraw(session, reason) {
    if (!this.sessions.has(session.id)) return;
    this.sessions.delete(session.id);
    for (const pid of session.order) this.playerToDuel.delete(pid);

    let goldSync = null;
    if (session.escrowed && session.wager > 0 && this.db) {
      try {
        const refunded = this.db.refundDuelEscrow(session.id);
        if (refunded) {
          const [id1, id2] = session.order;
          const p1 = session.fighters[id1]?.player;
          goldSync = p1 && p1.userId === refunded.userAId
            ? { [id1]: refunded.goldA, [id2]: refunded.goldB }
            : { [id1]: refunded.goldB, [id2]: refunded.goldA };
        }
      } catch (err) {
        logger.error('duel_escrow_refund_failed', { duelId: session.id, error: err.message });
      }
    }

    this.broadcastScene(session.sceneId, {
      type: 'duel_end',
      duelId: session.id,
      winnerId: null,
      winnerName: '',
      loserId: null,
      reason,
      wagerTransferred: 0,
      gold: goldSync,
    });
    logger.info('duel_draw_refunded', { duelId: session.id, reason, wager: session.wager });
  }

  refundAllOnShutdown() {
    for (const session of Array.from(this.sessions.values())) {
      this.sessions.delete(session.id);
      for (const pid of session.order) this.playerToDuel.delete(pid);
      if (session.escrowed && session.wager > 0 && this.db) {
        try {
          this.db.refundDuelEscrow(session.id);
          logger.info('duel_escrow_refunded_shutdown', { duelId: session.id, wager: session.wager });
        } catch (err) {
          logger.error('duel_escrow_refund_failed', { duelId: session.id, error: err.message });
        }
      }
    }
    this.pendingInvites.clear();
  }

  finishDuel(session, winnerId, loserId, reason) {
    if (!this.sessions.has(session.id)) return;
    this.sessions.delete(session.id);
    for (const pid of session.order) this.playerToDuel.delete(pid);

    const winner = session.fighters[winnerId]?.player;
    const loser = session.fighters[loserId]?.player;
    let wagerTransferred = 0;
    let goldSync = null;

    if (session.wager > 0 && winner?.userId && loser?.userId && this.db) {
      try {
        if (session.escrowed) {
          const settled = this.db.settleDuelEscrow(session.id, winner.userId, loser.userId);
          goldSync = { [winnerId]: settled.winnerGold, [loserId]: settled.loserGold };
        } else {
          const res = this.db.transferGold(loser.userId, winner.userId, session.wager);
          goldSync = { [winnerId]: res.toGold, [loserId]: res.fromGold };
        }
        wagerTransferred = session.wager;
      } catch (err) {
        logger.warn('duel_wager_transfer_failed', { duelId: session.id, error: err.message });
      }
    }

    this.broadcastScene(session.sceneId, {
      type: 'duel_end',
      duelId: session.id,
      winnerId,
      winnerName: winner ? winner.username : '',
      loserId,
      reason,
      wagerTransferred,
      gold: goldSync,
    });
    logger.info('duel_ended', { duelId: session.id, winner: winner?.username, reason, wagerTransferred });
  }
}

module.exports = { DuelManager, MOVES };
