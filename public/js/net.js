// Alteva — Multiplayer Network Client (Authenticated WS, Room Snapshots, Authoritative Duels & Auto-Reconnect)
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
    } else if (/^https?:\/\//i.test(u)) {
      u = u.replace(/^http/i, 'ws');
    } else if (!/^wss?:\/\//i.test(u)) {
      u = 'wss://' + u;
    }
    return u;
  },

  isSameOriginWs(wsUrl) {
    try {
      const parsed = new URL(wsUrl);
      return Boolean(location.host) && parsed.host.toLowerCase() === location.host.toLowerCase();
    } catch {
      return false;
    }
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
          guildStyle: game.guild?.style || 'orthodox',
          token: (game.authToken && this.isSameOriginWs(this.serverUrl)) ? game.authToken : undefined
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

  sendDuelDecline(fromId) {
    this.send({ type: 'duel_decline', fromId });
  },

  sendSetGuildStyle(guildKey) {
    this.send({ type: 'set_guild_style', guildKey });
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
    if (typeof msg.guildKey === 'string') r.guildKey = msg.guildKey;
    if (typeof msg.guildStyle === 'string') r.guildStyle = msg.guildStyle;
    if (typeof msg.guildTag === 'string') r.guildTag = msg.guildTag;
  },

  handleMessage(msg) {
    if (msg.type === 'welcome') {
      this.myId = msg.id;
      if (msg.guild && typeof applyMyGuild === 'function') applyMyGuild(msg.guild, true);
      game.remotes.clear();
      (msg.players || []).forEach(pl => {
        if (pl.id !== this.myId) game.remotes.set(pl.id, { ...pl, tx: pl.x, ty: pl.y, bubble: null });
      });
      updateHUD();
    } else if (msg.type === 'guild_updated') {
      if (msg.guild && typeof applyMyGuild === 'function') applyMyGuild(msg.guild, false);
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
      game.pendingDuelInvite = {
        fromId: msg.fromId,
        fromName: msg.fromName,
        fromGuildTag: msg.fromGuildTag || '',
        fromStyle: msg.fromStyle || 'orthodox',
        isDojo: !!msg.isDojo,
        wager: msg.wager || 0,
        expiresAt: performance.now() + 15000
      };
      audio.blip(true);
      const modeTxt = msg.isDojo ? ' de entrenamiento en el tatami' : (msg.wager > 0 ? ` (${msg.wager} oro)` : '');
      addChatMessage('', `${msg.fromName} te reta a un duelo${modeTxt}.`, true);
      if (typeof renderDuelInviteBanner === 'function') renderDuelInviteBanner();
    } else if (msg.type === 'duel_invite_sent') {
      showFloatingNotice(`Reto de duelo enviado a ${msg.targetName}...`);
    } else if (msg.type === 'duel_declined') {
      if (game.pendingDuelInvite && game.pendingDuelInvite.fromId === msg.fromId) {
        game.pendingDuelInvite = null;
      }
      if (typeof renderDuelInviteBanner === 'function') renderDuelInviteBanner();
      const txt = msg.targetId === this.myId
        ? 'Rechazaste la solicitud de duelo.'
        : `${msg.targetName || 'Tu rival'} rechazó el duelo.`;
      showFloatingNotice(txt);
      addChatMessage('', txt, true);
    } else if (msg.type === 'duel_start') {
      const involved = (msg.p1?.id === this.myId || msg.p2?.id === this.myId);
      if (involved) {
        game.pendingDuelInvite = null;
        if (typeof renderDuelInviteBanner === 'function') renderDuelInviteBanner();
        // Pre-duel full restore: hunger, thirst, stamina, energy, and HP
        const rv = msg.restoreVitals || { hp: 100, stamina: 100, hunger: 100, thirst: 100, energy: 100 };
        game.vitals.hunger = rv.hunger ?? 100;
        game.vitals.thirst = rv.thirst ?? 100;
        game.vitals.energy = rv.energy ?? 100;
        game.vitals.hp = rv.hp ?? 100;
        game.vitals.stamina = rv.stamina ?? 100;
        game.activeDuel = {
          duelId: msg.duelId,
          isDojo: !!msg.isDojo,
          p1: msg.p1,
          p2: msg.p2,
          wager: msg.wager || 0,
          hp: { [msg.p1.id]: msg.p1.hp ?? 100, [msg.p2.id]: msg.p2.hp ?? 100 },
          stamina: { [msg.p1.id]: msg.p1.stamina ?? 100, [msg.p2.id]: msg.p2.stamina ?? 100 },
          inGuard: { [msg.p1.id]: true, [msg.p2.id]: true },
        };
        game.combatGuard = true;
        if (typeof renderDuelHud === 'function') renderDuelHud();
        updateHUD();
        showFloatingNotice(msg.isDojo ? '¡Duelo en tatami! Vitales restaurados.' : '¡Duelo iniciado! Vitales restaurados.');
      }
      addChatMessage('', `¡Duelo iniciado: ${msg.p1?.username} vs ${msg.p2?.username}!`, true);
    } else if (msg.type === 'duel_state') {
      if (game.activeDuel && game.activeDuel.duelId === msg.duelId) {
        if (msg.hp) game.activeDuel.hp = msg.hp;
        if (msg.stamina) game.activeDuel.stamina = msg.stamina;
        if (msg.inGuard) game.activeDuel.inGuard = msg.inGuard;
        if (this.myId && msg.hp && Number.isFinite(msg.hp[this.myId])) game.vitals.hp = msg.hp[this.myId];
        if (this.myId && msg.stamina && Number.isFinite(msg.stamina[this.myId])) game.vitals.stamina = msg.stamina[this.myId];
        if (typeof renderDuelHud === 'function') renderDuelHud();
        updateHUD();
      }
    } else if (msg.type === 'duel_hit') {
      if (game.activeDuel && game.activeDuel.duelId === msg.duelId) {
        if (msg.hp) game.activeDuel.hp = msg.hp;
        if (msg.stamina) game.activeDuel.stamina = msg.stamina;
        if (this.myId && msg.hp && Number.isFinite(msg.hp[this.myId])) game.vitals.hp = msg.hp[this.myId];
        if (this.myId && msg.stamina && Number.isFinite(msg.stamina[this.myId])) game.vitals.stamina = msg.stamina[this.myId];
        if (typeof renderDuelHud === 'function') renderDuelHud();
        updateHUD();
      }
      if (msg.outcome === 'hit' || msg.outcome === 'blocked') audio.hitImpact(msg.move === 'combo' || msg.move === 'heavy_sword');
      else if (msg.outcome === 'parried') audio.blip(true);
    } else if (msg.type === 'duel_stamina_low') {
      if (Number.isFinite(msg.stamina)) game.vitals.stamina = msg.stamina;
      showFloatingNotice('¡Sin stamina! Mantén la guardia [G] para recuperar.');
      updateHUD();
    } else if (msg.type === 'duel_end') {
      if (game.activeDuel && game.activeDuel.duelId === msg.duelId) {
        game.activeDuel = null;
        if (typeof renderDuelHud === 'function') renderDuelHud();
      }
      if (msg.reason === 'kneel' && msg.loserId === this.myId) {
        game.vitals.hp = 0;
        game.combatGuard = false;
        if (typeof playPlayerAction === 'function') playPlayerAction('kneel_defeat', 3.4);
      }
      if (msg.gold && this.myId && Number.isFinite(msg.gold[this.myId])) {
        game.gold = msg.gold[this.myId];
      }
      updateHUD();
      const wagerTxt = msg.wagerTransferred > 0 ? ` (+${msg.wagerTransferred} oro)` : '';
      const endMsg = msg.reason === 'kneel'
        ? `${msg.loserName || 'El rival'} cae de rodillas. ¡Victoria para ${msg.winnerName}${wagerTxt}!`
        : `Duelo finalizado — Ganador: ${msg.winnerName || 'Empate'}${wagerTxt}.`;
      showFloatingNotice(endMsg);
      addChatMessage('', endMsg, true);
    } else if (msg.type === 'duel_error') {
      showFloatingNotice(msg.error || 'No se pudo iniciar el duelo.');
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
