/* login.js - Sign-in screen with public branding sync, session-expiry banners,
   password reveal toggle, and friendly rate-limit handling. */
(function () {
  if (API.getToken()) { location.href = '/dashboard'; return; }

  const form = document.getElementById('loginForm');
  const errEl = document.getElementById('error');
  const btn = document.getElementById('loginBtn');
  const reasonBanner = document.getElementById('reasonBanner');

  UI.wirePasswordToggles(form);

  // Show clear explanation when redirected from an expired/revoked session
  const REASON_MESSAGES = {
    expired: 'Your session expired. Please sign in again.',
    revoked: 'Your account was disabled or removed by an administrator.',
    password: 'Your password was changed. Please sign in with your new password.',
    role: 'Your account permissions were updated. Please sign in again.'
  };
  const params = new URLSearchParams(location.search);
  const reason = params.get('reason');
  if (reason && REASON_MESSAGES[reason] && reasonBanner) {
    reasonBanner.textContent = REASON_MESSAGES[reason];
    reasonBanner.classList.remove('hidden');
  }

  // Load minimal public station branding & theme (zero secrets or device state)
  UI.loadBranding().then((branding) => {
    if (!branding) return;
    if (branding.site_name) {
      document.getElementById('siteTitle').textContent = branding.site_name;
      document.title = branding.site_name + ' — Sign In';
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      const data = await API.post('/api/auth/login', {
        username: document.getElementById('username').value.trim(),
        password: document.getElementById('password').value
      });
      API.setToken(data.token);
      API.setUser(data.user);
      location.href = '/dashboard';
    } catch (err) {
      errEl.textContent = err.message || 'Login failed';
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  });
})();
