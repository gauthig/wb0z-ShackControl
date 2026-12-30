/* api.js - shared helpers: token storage, fetch wrapper, theme management,
   non-blocking toasts, accessible confirm/modal helpers, and password toggles. */
const API = {
  tokenKey: 'hamctl_token',
  userKey: 'hamctl_user',
  themeOverrideKey: 'hamctl_theme_override',

  getToken() { return localStorage.getItem(this.tokenKey); },
  setToken(t) { localStorage.setItem(this.tokenKey, t); },
  clearToken() { localStorage.removeItem(this.tokenKey); localStorage.removeItem(this.userKey); },

  getUser() { try { return JSON.parse(localStorage.getItem(this.userKey)); } catch { return null; } },
  setUser(u) { localStorage.setItem(this.userKey, JSON.stringify(u)); },

  redirectToLogin(reason) {
    this.clearToken();
    if (!location.pathname.endsWith('index.html') && location.pathname !== '/') {
      const qs = reason ? ('?reason=' + encodeURIComponent(reason)) : '';
      location.href = '/' + qs;
    }
  },

  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    const token = this.getToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      if (path !== '/api/auth/login') {
        this.redirectToLogin(data.code || 'expired');
      }
      throw new Error(data.error || 'Unauthorized');
    }
    if (!res.ok) {
      let msg = data.error || ('Request failed: ' + res.status);
      if (Array.isArray(data.details) && data.details.length) msg += ' — ' + data.details.join(' ');
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  },
  get(p) { return this.req('GET', p); },
  post(p, b) { return this.req('POST', p, b); },
  put(p, b) { return this.req('PUT', p, b); },
  del(p) { return this.req('DELETE', p); }
};

/* Apply a theme's color object to :root */
function applyThemeColors(colors) {
  const root = document.documentElement;
  Object.entries(colors || {}).forEach(([k, v]) => {
    if (/^[a-z0-9-]+$/i.test(k) && /^#[0-9a-f]{6}$/i.test(String(v || ''))) {
      root.style.setProperty('--' + k, v);
    }
  });
}

/* Shared accessible UI helpers */
const UI = {
  _lastFocus: null,
  _openModalEl: null,

  getPersonalThemeId() {
    return localStorage.getItem(API.themeOverrideKey) || '';
  },
  setPersonalThemeId(id) {
    if (id) localStorage.setItem(API.themeOverrideKey, id);
    else localStorage.removeItem(API.themeOverrideKey);
  },

  /** Show a non-blocking, screen-reader-friendly toast notification. */
  toast(message, kind = 'info', durationMs = 4500) {
    let wrap = document.getElementById('toastContainer');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'toastContainer';
      wrap.className = 'toast-container';
      wrap.setAttribute('aria-live', 'polite');
      wrap.setAttribute('aria-atomic', 'false');
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');

    const msg = document.createElement('div');
    msg.className = 'toast-msg';
    msg.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';
    closeBtn.onclick = () => el.remove();

    el.appendChild(msg);
    el.appendChild(closeBtn);
    wrap.appendChild(el);

    if (durationMs > 0) {
      setTimeout(() => { if (el.parentNode) el.remove(); }, durationMs);
    }
    return el;
  },

  /** Open an accessible dialog modal with focus management & Escape handling. */
  openModal(modalEl, focusEl) {
    if (!modalEl) return;
    this._lastFocus = document.activeElement;
    this._openModalEl = modalEl;
    modalEl.classList.add('show');
    const target = focusEl || modalEl.querySelector('input:not([disabled]), select:not([disabled]), button:not([disabled])');
    if (target) setTimeout(() => target.focus(), 10);
  },

  closeModal(modalEl) {
    if (!modalEl) return;
    modalEl.classList.remove('show');
    if (this._openModalEl === modalEl) this._openModalEl = null;
    if (this._lastFocus && typeof this._lastFocus.focus === 'function') {
      try { this._lastFocus.focus(); } catch {}
    }
    this._lastFocus = null;
  },

  /** Reusable in-app confirmation modal replacing window.confirm(). */
  confirm({ title = 'Confirm Action', message = '', detail = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
    return new Promise((resolve) => {
      let backdrop = document.getElementById('uiConfirmModal');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'uiConfirmModal';
        backdrop.className = 'modal-backdrop';
        backdrop.setAttribute('role', 'dialog');
        backdrop.setAttribute('aria-modal', 'true');
        backdrop.setAttribute('aria-labelledby', 'uiConfirmTitle');
        backdrop.innerHTML =
          '<div class="modal">' +
            '<h2 id="uiConfirmTitle"></h2>' +
            '<p class="modal-body-text" id="uiConfirmMsg"></p>' +
            '<p class="modal-detail hidden" id="uiConfirmDetail"></p>' +
            '<div class="modal-actions">' +
              '<button type="button" class="btn" id="uiConfirmCancel"></button>' +
              '<button type="button" class="btn" id="uiConfirmOk"></button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(backdrop);
      }

      document.getElementById('uiConfirmTitle').textContent = title;
      document.getElementById('uiConfirmMsg').textContent = message;
      const detEl = document.getElementById('uiConfirmDetail');
      detEl.textContent = detail || '';
      detEl.classList.toggle('hidden', !detail);

      const cancelBtn = document.getElementById('uiConfirmCancel');
      const okBtn = document.getElementById('uiConfirmOk');
      cancelBtn.textContent = cancelText;
      okBtn.textContent = confirmText;
      okBtn.className = 'btn ' + (danger ? 'danger' : 'primary');

      const finish = (answer) => {
        document.removeEventListener('keydown', onKey);
        backdrop.onclick = null;
        cancelBtn.onclick = null;
        okBtn.onclick = null;
        this.closeModal(backdrop);
        resolve(answer);
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      };
      document.addEventListener('keydown', onKey);
      backdrop.onclick = (ev) => { if (ev.target === backdrop) finish(false); };
      cancelBtn.onclick = () => finish(false);
      okBtn.onclick = () => finish(true);

      this.openModal(backdrop, danger ? cancelBtn : okBtn);
    });
  },

  /** Wire show/hide password buttons inside a container. */
  wirePasswordToggles(root = document) {
    root.querySelectorAll('.pw-toggle[data-target]').forEach((btn) => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.addEventListener('click', () => {
        const inp = document.getElementById(btn.dataset.target);
        if (!inp) return;
        const show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
        btn.setAttribute('aria-pressed', String(show));
        btn.setAttribute('aria-label', (show ? 'Hide' : 'Show') + ' password');
      });
    });
  },

  /** Load public station branding + active theme for the Login screen. */
  async loadBranding() {
    try {
      const res = await fetch('/api/config/branding');
      if (!res.ok) return null;
      const data = await res.json();
      if (data && data.theme && data.theme.colors) {
        applyThemeColors(data.theme.colors);
      }
      return data;
    } catch { return null; }
  }
};

// Close any open non-confirm modal on Escape or backdrop click
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && UI._openModalEl && UI._openModalEl.id !== 'uiConfirmModal') {
    ev.preventDefault();
    UI.closeModal(UI._openModalEl);
  }
});
document.addEventListener('click', (ev) => {
  if (ev.target && ev.target.classList && ev.target.classList.contains('modal-backdrop') &&
      ev.target.id !== 'uiConfirmModal') {
    UI.closeModal(ev.target);
  }
});

/* Load & apply active theme (personal localStorage override if valid, else station default). */
async function loadActiveTheme() {
  try {
    const data = await API.get('/api/themes');
    const personal = UI.getPersonalThemeId();
    const effectiveId = (personal && data.themes[personal]) ? personal : data.active;
    const t = data.themes[effectiveId];
    if (t) applyThemeColors(t.colors);
    return data;
  } catch { return null; }
}
