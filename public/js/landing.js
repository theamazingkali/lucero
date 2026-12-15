'use strict';

(function () {
  const SESSION_KEY = 'alteva_session';
  const CHAR_NAMES = {
    heroine: 'Clara',
    hero: 'Viajero',
    marina: 'Marina',
    adrian: 'Adrián',
  };

  let authMode = 'login';
  let registerChar = 'heroine';
  let profileChar = 'heroine';
  let currentAccount = null;
  let currentToken = null;
  let currentServer = '';
  let manifestAssets = {};
  const loadedCharSheets = {};

  const $ = (id) => document.getElementById(id);

  function loadStoredSession() {
    try {
      localStorage.removeItem('alteva_active_session');
      const raw = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (raw && typeof raw.token === 'string' && raw.token.length >= 32) {
        return raw;
      }
    } catch {}
    return null;
  }

  function saveStoredSession(token, username, server = '') {
    currentToken = token;
    currentServer = server || '';
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        token,
        username,
        server: currentServer,
      }));
    } catch {}
  }

  function clearStoredSession() {
    currentToken = null;
    currentAccount = null;
    try {
      localStorage.removeItem(SESSION_KEY);
      localStorage.removeItem('alteva_active_session');
    } catch {}
  }

  async function apiJson(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (currentToken && opts.auth !== false) headers['Authorization'] = 'Bearer ' + currentToken;
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  function showBox(el, msg, kind) {
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.className = 'alert ' + (kind === 'ok' ? 'alert-ok' : kind === 'info' ? 'alert-info' : 'alert-error');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function formatDate(ts) {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '—';
    }
  }

  // === ASSETS & SPRITE PREVIEWS ===
  function drawSpriteFrame(canvas, charId, frameIdx = 0) {
    const img = loadedCharSheets[charId];
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const sx = (frameIdx % 8) * 48;
    ctx.drawImage(img, sx, 0, 48, 48, 0, 0, canvas.width, canvas.height);
  }

  function renderAllPreviews(frameIdx = 0) {
    document.querySelectorAll('canvas[data-preview]').forEach((c) => {
      drawSpriteFrame(c, c.getAttribute('data-preview'), frameIdx);
    });
    document.querySelectorAll('canvas[data-roster]').forEach((c) => {
      drawSpriteFrame(c, c.getAttribute('data-roster'), frameIdx);
    });
    if (currentAccount && currentAccount.character) {
      drawSpriteFrame($('accountAvatarCanvas'), currentAccount.character.type || 'heroine', frameIdx);
    }
  }

  async function loadVisualAssets() {
    try {
      const res = await fetch('/assets/manifest.json');
      if (!res.ok) return;
      const json = await res.json();
      manifestAssets = json.assets || {};

      // Hero scene
      const heroImg = $('heroSceneImg');
      if (heroImg && manifestAssets.town) {
        heroImg.src = manifestAssets.town.url;
      }

      // Showcase scenes
      document.querySelectorAll('img[data-scene]').forEach((img) => {
        const key = img.getAttribute('data-scene');
        if (manifestAssets[key]) img.src = manifestAssets[key].url;
      });

      // Character idle sheets
      const chars = ['heroine', 'hero', 'marina', 'adrian'];
      chars.forEach((cid) => {
        const entry = manifestAssets[cid + '_idle'] || manifestAssets[cid + '_front'];
        if (!entry) return;
        const im = new Image();
        im.onload = () => {
          loadedCharSheets[cid] = im;
          renderAllPreviews(0);
        };
        im.src = entry.url;
      });

      let frame = 0;
      setInterval(() => {
        frame = (frame + 1) % 8;
        renderAllPreviews(frame);
      }, 220);
    } catch {}
  }

  // === LIVE SERVER STATUS ===
  async function refreshHealth() {
    const dot = $('serverStatusDot');
    const txt = $('serverStatusText');
    const onlineStat = $('statOnlinePlayers');
    try {
      const res = await fetch('/health');
      if (!res.ok) throw new Error('offline');
      const h = await res.json();
      if (dot) dot.classList.remove('offline');
      const count = Number(h.activePlayers) || 0;
      if (txt) txt.textContent = `En línea · ${count} ${count === 1 ? 'viajero' : 'viajeros'} · ${h.activeScenes || 0} escenas`;
      if (onlineStat) onlineStat.textContent = String(count);
    } catch {
      if (dot) dot.classList.add('offline');
      if (txt) txt.textContent = 'Servidor sin conexión';
    }
  }

  // === AUTH VIEW ===
  function setAuthMode(mode) {
    authMode = mode;
    const isReg = mode === 'register';
    $('tabLogin').classList.toggle('tab-active', !isReg);
    $('tabRegister').classList.toggle('tab-active', isReg);
    $('registerCharSection').classList.toggle('hidden', !isReg);
    $('registerConfirmWrap').classList.toggle('hidden', !isReg);
    $('btnAuthSubmit').textContent = isReg ? 'Crear cuenta y continuar' : 'Iniciar sesión';
    $('authPassword').setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    showBox($('authFeedback'), '');
  }

  function setSelectedCharInPicker(pickerId, charId) {
    const wrap = $(pickerId);
    if (!wrap) return;
    wrap.querySelectorAll('.char-option').forEach((btn) => {
      btn.classList.toggle('selected', btn.getAttribute('data-char') === charId);
    });
  }

  function showAuthView() {
    $('authView').classList.remove('hidden');
    $('accountView').classList.add('hidden');
    $('panelHeading').textContent = 'Acceso de Viajeros';
    $('panelBadge').textContent = 'Cuenta en la nube';
  }

  // === ACCOUNT HUB VIEW ===
  function setAccountTab(tabName) {
    document.querySelectorAll('[data-acctab]').forEach((btn) => {
      btn.classList.toggle('tab-active', btn.getAttribute('data-acctab') === tabName);
    });
    $('tabPanelProfile').classList.toggle('hidden', tabName !== 'profile');
    $('tabPanelSecurity').classList.toggle('hidden', tabName !== 'security');
    $('tabPanelGuild').classList.toggle('hidden', tabName !== 'guild');
    $('tabPanelDanger').classList.toggle('hidden', tabName !== 'danger');
    showBox($('accountFeedback'), '');
    if (tabName === 'guild') refreshGuilds();
  }

  function renderAccount(acc) {
    currentAccount = acc;
    $('authView').classList.add('hidden');
    $('accountView').classList.remove('hidden');
    $('panelHeading').textContent = 'Gestión de Cuenta';
    $('panelBadge').textContent = acc.guild ? `[${acc.guild.tag}] ${acc.guild.name}` : 'Sesión activa';

    const ch = acc.character || { type: 'heroine', gold: 0, day: 1, stats: { level: 1 }, inventoryCount: 0, sceneId: 'town' };
    $('accUsername').textContent = acc.username;
    $('accMeta').textContent = `${CHAR_NAMES[ch.type] || ch.type} · Escena: ${ch.sceneId} · Guardado: ${formatDate(acc.lastSaved)}`;
    $('accGold').textContent = `${ch.gold} oro`;
    $('accDayLevel').textContent = `Día ${ch.day || 1} · Nv ${(ch.stats && ch.stats.level) || 1}`;
    $('accInv').textContent = `${ch.inventoryCount || 0} ítems`;

    // Profile form defaults
    $('profileUsername').value = acc.username;
    profileChar = ch.type || 'heroine';
    setSelectedCharInPicker('profileCharPicker', profileChar);
    renderAllPreviews(0);

    // Sessions list
    const sessions = Array.isArray(acc.sessions) ? acc.sessions : [];
    $('sessionCount').textContent = String(sessions.length);
    const sList = $('sessionList');
    sList.textContent = '';
    sessions.forEach((s) => {
      const li = document.createElement('li');
      const left = document.createElement('span');
      left.textContent = `Sesión #${s.index} · Inicio ${formatDate(s.createdAt)}`;
      const right = document.createElement('span');
      if (s.isCurrent) {
        right.className = 'badge';
        right.textContent = 'Actual';
      } else {
        right.style.color = 'var(--mute)';
        right.textContent = `Expira ${formatDate(s.expiresAt)}`;
      }
      li.appendChild(left);
      li.appendChild(right);
      sList.appendChild(li);
    });

    // Current guild status
    const gBox = $('currentGuildBox');
    const gForm = $('createGuildForm');
    if (acc.guild) {
      gBox.textContent = `Perteneces al gremio [${acc.guild.tag}] ${acc.guild.name} · Rango: ${acc.guild.rank} · Tesorería: ${acc.guild.treasury_gold} oro.`;
      gForm.classList.add('hidden');
    } else {
      gBox.textContent = 'Aún no perteneces a ningún gremio. Puedes fundar uno nuevo aquí abajo.';
      gForm.classList.remove('hidden');
    }
  }

  async function refreshAccount() {
    if (!currentToken) {
      showAuthView();
      return false;
    }
    const res = await apiJson('/api/account');
    if (!res.ok || !res.data.account) {
      clearStoredSession();
      showAuthView();
      return false;
    }
    renderAccount(res.data.account);
    return true;
  }

  async function refreshGuilds() {
    const list = $('guildList');
    if (!list) return;
    list.textContent = '';
    try {
      const res = await apiJson('/api/guilds', { auth: false });
      const guilds = (res.data && res.data.guilds) || [];
      if (!guilds.length) {
        const li = document.createElement('li');
        li.textContent = 'Todavía no hay gremios fundados en el valle.';
        list.appendChild(li);
        return;
      }
      guilds.slice(0, 10).forEach((g) => {
        const li = document.createElement('li');
        const left = document.createElement('span');
        left.textContent = `[${g.tag}] ${g.name} (${g.members} ${g.members === 1 ? 'miembro' : 'miembros'})`;
        const right = document.createElement('span');
        right.className = 'badge badge-gold';
        right.textContent = `${g.treasury_gold} oro`;
        li.appendChild(left);
        li.appendChild(right);
        list.appendChild(li);
      });
    } catch {}
  }

  // === EVENT WIRING ===
  function bindEvents() {
    $('tabLogin').addEventListener('click', () => setAuthMode('login'));
    $('tabRegister').addEventListener('click', () => setAuthMode('register'));

    $('registerCharPicker').querySelectorAll('.char-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        registerChar = btn.getAttribute('data-char') || 'heroine';
        setSelectedCharInPicker('registerCharPicker', registerChar);
      });
    });

    $('profileCharPicker').querySelectorAll('.char-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        profileChar = btn.getAttribute('data-char') || 'heroine';
        setSelectedCharInPicker('profileCharPicker', profileChar);
      });
    });

    document.querySelectorAll('[data-acctab]').forEach((btn) => {
      btn.addEventListener('click', () => setAccountTab(btn.getAttribute('data-acctab')));
    });

    // Login / Register Submit
    $('authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showBox($('authFeedback'), '');
      const username = $('authUsername').value.trim();
      const password = $('authPassword').value;
      const serverUrl = $('authServerUrl').value.trim();

      if (username.length < 3) {
        return showBox($('authFeedback'), 'El usuario debe tener al menos 3 caracteres.', 'error');
      }
      if (password.length < 8) {
        return showBox($('authFeedback'), 'La contraseña debe tener al menos 8 caracteres.', 'error');
      }
      if (serverUrl && !/^(wss?|https?):\/\//i.test(serverUrl)) {
        return showBox($('authFeedback'), 'La URL de servidor personalizado debe empezar por ws://, wss://, http:// o https://.', 'error');
      }
      if (authMode === 'register' && password !== $('authPasswordConfirm').value) {
        return showBox($('authFeedback'), 'Las contraseñas no coinciden.', 'error');
      }

      const btn = $('btnAuthSubmit');
      btn.disabled = true;
      try {
        const endpoint = authMode === 'register' ? '/api/register' : '/api/login';
        const payload = authMode === 'register'
          ? { username, password, save: { character: registerChar, sceneId: 'town', day: 1 } }
          : { username, password };

        const res = await apiJson(endpoint, { method: 'POST', body: payload, auth: false });
        if (!res.ok) {
          return showBox($('authFeedback'), res.data.error || 'No se pudo completar la operación.', 'error');
        }
        saveStoredSession(res.data.token, res.data.username || username, serverUrl);
        $('authPassword').value = '';
        $('authPasswordConfirm').value = '';
        showBox($('globalNotice'), '');
        await refreshAccount();
        setAccountTab('profile');
      } finally {
        btn.disabled = false;
      }
    });

    // Update Profile
    $('profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = $('profileUsername').value.trim();
      const res = await apiJson('/api/account/profile', {
        method: 'POST',
        body: { username, character: profileChar },
      });
      if (!res.ok) {
        return showBox($('accountFeedback'), res.data.error || 'No se pudo guardar el perfil.', 'error');
      }
      saveStoredSession(currentToken, res.data.username, currentServer);
      await refreshAccount();
      showBox($('accountFeedback'), 'Perfil y personaje actualizados correctamente.', 'ok');
    });

    // Change Password
    $('passwordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = $('curPassword').value;
      const newPassword = $('newPassword').value;
      const confirmNew = $('confirmNewPassword').value;
      if (newPassword.length < 8) {
        return showBox($('accountFeedback'), 'La nueva contraseña debe tener al menos 8 caracteres.', 'error');
      }
      if (newPassword !== confirmNew) {
        return showBox($('accountFeedback'), 'La confirmación de nueva contraseña no coincide.', 'error');
      }
      const res = await apiJson('/api/account/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      if (!res.ok) {
        return showBox($('accountFeedback'), res.data.error || 'No se pudo cambiar la contraseña.', 'error');
      }
      if (res.data && res.data.token && currentAccount) {
        saveStoredSession(res.data.token, currentAccount.username, currentServer);
      }
      $('curPassword').value = '';
      $('newPassword').value = '';
      $('confirmNewPassword').value = '';
      await refreshAccount();
      const extra = res.data.revokedOthers > 0 ? ` (${res.data.revokedOthers} otras sesiones cerradas)` : '';
      showBox($('accountFeedback'), 'Contraseña actualizada correctamente.' + extra, 'ok');
    });

    // Logout current
    $('btnLogout').addEventListener('click', async () => {
      await apiJson('/api/logout', { method: 'POST', body: {} });
      clearStoredSession();
      showAuthView();
      showBox($('globalNotice'), 'Has cerrado sesión correctamente.', 'info');
    });

    // Logout all devices
    $('btnLogoutAll').addEventListener('click', async () => {
      const res = await apiJson('/api/logout-all', { method: 'POST', body: {} });
      clearStoredSession();
      showAuthView();
      const n = (res.data && res.data.revoked) || 1;
      showBox($('globalNotice'), `Se cerraron ${n} sesiones activas en todos los dispositivos.`, 'info');
    });

    // Create Guild
    $('createGuildForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('guildNameInput').value.trim();
      const tag = $('guildTagInput').value.trim().toUpperCase();
      const res = await apiJson('/api/guilds/create', { method: 'POST', body: { name, tag } });
      if (!res.ok) {
        return showBox($('accountFeedback'), res.data.error || 'No se pudo crear el gremio.', 'error');
      }
      $('guildNameInput').value = '';
      $('guildTagInput').value = '';
      await refreshAccount();
      await refreshGuilds();
      showBox($('accountFeedback'), `Gremio [${res.data.guild.tag}] ${res.data.guild.name} fundado.`, 'ok');
    });

    // Delete Account
    $('deleteAccountForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!$('deleteConfirmCheck').checked) {
        return showBox($('accountFeedback'), 'Debes confirmar la casilla de eliminación permanente.', 'error');
      }
      const password = $('deletePassword').value;
      const res = await apiJson('/api/account/delete', { method: 'POST', body: { password } });
      if (!res.ok) {
        return showBox($('accountFeedback'), res.data.error || 'No se pudo eliminar la cuenta.', 'error');
      }
      $('deletePassword').value = '';
      $('deleteConfirmCheck').checked = false;
      clearStoredSession();
      showAuthView();
      showBox($('globalNotice'), 'Tu cuenta ha sido eliminada permanentemente.', 'info');
    });
  }

  // === BOOTSTRAP ===
  async function init() {
    bindEvents();
    loadVisualAssets();
    refreshHealth();
    setInterval(refreshHealth, 15000);

    const params = new URLSearchParams(window.location.search);
    if (params.get('from') === 'play') {
      showBox($('globalNotice'), 'Inicia sesión o crea una cuenta aquí para entrar al Valle de Alteva.', 'info');
    }

    const stored = loadStoredSession();
    if (stored) {
      currentToken = stored.token;
      currentServer = stored.server || '';
      await refreshAccount();
    } else {
      showAuthView();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

// === PWA Registration & Install Button ===
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
let deferredPwaPrompt = null;
const btnInstallPwa = document.getElementById('btnInstallPwa');
const pwaInstallHint = document.getElementById('pwaInstallHint');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;
  if (btnInstallPwa) btnInstallPwa.textContent = 'Descargar App';
});

window.addEventListener('appinstalled', () => {
  deferredPwaPrompt = null;
  if (btnInstallPwa) btnInstallPwa.textContent = 'App instalada';
  if (pwaInstallHint) pwaInstallHint.textContent = '';
});

if (btnInstallPwa) {
  btnInstallPwa.addEventListener('click', async () => {
    if (deferredPwaPrompt) {
      deferredPwaPrompt.prompt();
      const choice = await deferredPwaPrompt.userChoice.catch(() => null);
      if (choice && choice.outcome === 'accepted') {
        btnInstallPwa.textContent = 'Instalando...';
      }
      deferredPwaPrompt = null;
    } else if (pwaInstallHint) {
      pwaInstallHint.textContent = 'Usa el menú del navegador ("Instalar Alteva" o "Añadir a pantalla de inicio").';
    }
  });
}
