/* settings.js - Admin-only settings screen: unified nav, /api/health indicator,
   dirty-state guard, dependent field disabling, masked secret UX, presets editor,
   and client/server validation parity. */
(function () {
  if (!API.getToken()) { location.href = '/'; return; }
  const user = API.getUser() || {};
  if (user.role !== 'admin') {
    UI.toast('Settings are admin-only.', 'warn');
    location.href = '/dashboard';
    return;
  }

  document.getElementById('userName').textContent = user.displayName || user.username;
  document.getElementById('roleBadge').textContent = user.role || '';
  document.getElementById('logoutBtn').onclick = () => { API.clearToken(); location.href = '/'; };

  UI.wirePasswordToggles(document);

  const form = document.getElementById('settingsForm');
  const okMsg = document.getElementById('okMsg');
  const errMsg = document.getElementById('errMsg');
  let isDirty = false;
  let currentPresets = [];

  const SCHEMA = {
    general: { site_name: 'text', station_callsign: 'text', http_port: 'num', bind_address: 'text', jwt_expiry: 'text' },
    mqtt: { enabled: 'bool', broker: 'text', port: 'num', username: 'text', password: 'text', client_id: 'text', topic_prefix: 'text', publish_interval_sec: 'num' },
    serial: {
      enabled: 'bool', serial_port: 'text', baud_rate: 'num',
      ant1_name: 'text', ant2_name: 'text', ant3_name: 'text'
    },
    flexradio: {
      enabled: 'bool', host_mode: 'text', host: 'text', discovery_port: 'num', tcp_port: 'num',
      amp_rf_limiting_enabled: 'bool', amp_on_rf_power: 'num', amp_off_rf_power: 'num', max_rf_power_with_amp: 'num'
    },
    rotator: { enabled: 'bool', serial_port: 'text', baud_rate: 'num' },
    tuner: {
      enabled: 'bool', serial_port: 'text', baud_rate: 'num',
      ant1_name: 'text', ant1_mode: 'text',
      ant2_name: 'text', ant2_mode: 'text',
      ant3_name: 'text', ant3_mode: 'text'
    },
    home_assistant: {
      enabled: 'bool', base_url: 'text', token: 'text',
      power_supply_id: 'text', amplifier_id: 'text', radio_relay_id: 'text'
    }
  };

  const el = (section, key) => document.getElementById(`${section}_${key}`);

  /* ---------- Lightweight /api/health server status (no second WebSocket) ---------- */
  async function checkHealth() {
    const dot = document.getElementById('healthDot');
    const txt = document.getElementById('healthState');
    try {
      const r = await fetch('/api/health');
      const ok = r.ok;
      if (dot) dot.className = 'conn-dot' + (ok ? ' ok' : '');
      if (txt) txt.textContent = ok ? 'server online' : 'server unreachable';
    } catch {
      if (dot) dot.className = 'conn-dot';
      if (txt) txt.textContent = 'server unreachable';
    }
  }
  checkHealth();
  setInterval(checkHealth, 30000);

  /* ---------- Dependent field disabling ---------- */
  function syncDependentFields() {
    ['mqtt', 'serial', 'flexradio', 'rotator', 'tuner', 'home_assistant'].forEach((sec) => {
      const cb = el(sec, 'enabled');
      const wrap = document.querySelector(`[data-section-fields="${sec}"]`);
      if (!cb || !wrap) return;
      const disabled = !cb.checked;
      wrap.querySelectorAll('input, select, button').forEach((node) => { node.disabled = disabled; });
    });

    const flexEnabled = el('flexradio', 'enabled').checked;
    const hostMode = el('flexradio', 'host_mode').value;
    el('flexradio', 'host').disabled = !flexEnabled || hostMode !== 'manual';
  }

  ['mqtt', 'serial', 'flexradio', 'rotator', 'tuner', 'home_assistant'].forEach((sec) => {
    const cb = el(sec, 'enabled');
    if (cb) cb.addEventListener('change', syncDependentFields);
  });
  el('flexradio', 'host_mode').addEventListener('change', syncDependentFields);

  /* ---------- Rotator Presets Editor ---------- */
  function renderPresets() {
    const list = document.getElementById('presetList');
    list.textContent = '';
    if (!currentPresets.length) {
      const p = document.createElement('p');
      p.className = 'field-hint';
      p.textContent = 'No heading presets configured. Click "+ Add Preset" to add one.';
      list.appendChild(p);
      return;
    }
    currentPresets.forEach((preset, idx) => {
      const row = document.createElement('div');
      row.className = 'preset-row';

      const nameInp = document.createElement('input');
      nameInp.type = 'text';
      nameInp.placeholder = 'Label (e.g. Europe)';
      nameInp.setAttribute('aria-label', `Preset ${idx + 1} label`);
      nameInp.value = preset.label || '';
      nameInp.oninput = () => { preset.label = nameInp.value; markDirty(); };

      const degInp = document.createElement('input');
      degInp.type = 'number';
      degInp.min = '0';
      degInp.max = '360';
      degInp.step = '1';
      degInp.placeholder = 'Deg';
      degInp.setAttribute('aria-label', `Preset ${idx + 1} azimuth degrees`);
      degInp.value = preset.value !== undefined ? String(preset.value) : '';
      degInp.oninput = () => { preset.value = degInp.value === '' ? '' : Number(degInp.value); markDirty(); };

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn sm danger';
      delBtn.textContent = 'Remove';
      delBtn.onclick = () => {
        currentPresets.splice(idx, 1);
        renderPresets();
        syncDependentFields();
        markDirty();
      };

      row.appendChild(nameInp);
      row.appendChild(degInp);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  }

  document.getElementById('addPresetBtn').onclick = () => {
    currentPresets.push({ label: '', value: 0 });
    renderPresets();
    syncDependentFields();
    markDirty();
  };

  /* ---------- Secret status pills ---------- */
  function updateSecretUi(badgeId, clearWrapId, clearCbId, inputEl, isSet, label) {
    const badge = document.getElementById(badgeId);
    const wrap = document.getElementById(clearWrapId);
    const cb = document.getElementById(clearCbId);
    if (badge) {
      badge.className = 'tag ' + (isSet ? 'on' : 'neutral');
      badge.textContent = isSet ? '✓ Saved' : 'Not set';
    }
    if (wrap) wrap.classList.toggle('hidden', !isSet);
    if (cb) cb.checked = false;
    if (inputEl) {
      inputEl.value = '';
      inputEl.placeholder = isSet ? `Leave blank to keep saved ${label}` : `Enter ${label}`;
    }
  }

  /* ---------- Dirty state tracking ---------- */
  function markDirty() { isDirty = true; }
  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);
  window.addEventListener('beforeunload', (ev) => {
    if (!isDirty) return;
    ev.preventDefault();
    ev.returnValue = '';
  });

  document.querySelectorAll('a[data-nav-guard]').forEach((link) => {
    link.addEventListener('click', async (ev) => {
      if (!isDirty) return;
      ev.preventDefault();
      const ok = await UI.confirm({
        title: 'Discard Unsaved Settings?',
        message: 'You have unsaved changes on this page. Leave without saving?',
        confirmText: 'Discard Changes',
        danger: true
      });
      if (ok) {
        isDirty = false;
        location.href = link.getAttribute('href');
      }
    });
  });

  /* ---------- Populate & Gather ---------- */
  function populate(settings) {
    Object.entries(SCHEMA).forEach(([section, keys]) => {
      const data = settings[section] || {};
      Object.entries(keys).forEach(([key, type]) => {
        const node = el(section, key);
        if (!node) return;
        const val = data[key];
        if (type === 'bool') node.checked = !!val;
        else node.value = (val === undefined || val === null) ? '' : val;
      });
    });

    currentPresets = ((settings.rotator && settings.rotator.presets) || []).map((p) => ({
      label: p.label,
      value: p.value
    }));
    renderPresets();

    updateSecretUi(
      'mqttPassBadge', 'mqttClearPassWrap', 'mqtt_clear_password',
      el('mqtt', 'password'), !!(settings.mqtt && settings.mqtt.password_set), 'password'
    );
    updateSecretUi(
      'haTokenBadge', 'haClearTokenWrap', 'home_assistant_clear_token',
      el('home_assistant', 'token'), !!(settings.home_assistant && settings.home_assistant.token_set), 'token'
    );

    syncDependentFields();
    isDirty = false;
  }

  function gather() {
    const out = {};
    Object.entries(SCHEMA).forEach(([section, keys]) => {
      out[section] = {};
      Object.entries(keys).forEach(([key, type]) => {
        const node = el(section, key);
        if (!node) return;
        if (type === 'bool') out[section][key] = node.checked;
        else if (type === 'num') out[section][key] = node.value === '' ? '' : Number(node.value);
        else out[section][key] = node.value.trim();
      });
    });
    out.mqtt.clear_password = document.getElementById('mqtt_clear_password').checked;
    out.home_assistant.clear_token = document.getElementById('home_assistant_clear_token').checked;
    out.rotator.presets = currentPresets.map((p) => ({
      label: String(p.label || '').trim(),
      value: p.value === '' ? NaN : Number(p.value)
    }));
    return out;
  }

  /* ---------- Client Validation (mirrors server/routes/settings.js) ---------- */
  function clientValidate(s) {
    const errs = [];
    const isPort = (v) => v === '' || (Number.isInteger(v) && v >= 1 && v <= 65535);
    const isPct = (v) => v === '' || (Number.isInteger(v) && v >= 0 && v <= 100);
    [
      ['Server port', s.general.http_port],
      ['MQTT port', s.mqtt.port],
      ['FlexRadio discovery port', s.flexradio.discovery_port],
      ['FlexRadio TCP port', s.flexradio.tcp_port]
    ].forEach(([label, v]) => { if (!isPort(v)) errs.push(`${label} must be 1–65535.`); });

    if (s.general.jwt_expiry && !/^\d+(s|m|h|d)?$/i.test(s.general.jwt_expiry)) {
      errs.push('Login Token Expiry must look like 12h, 30m, or 7d.');
    }
    if (s.mqtt.enabled && !s.mqtt.broker) errs.push('MQTT broker is required when MQTT is enabled.');
    if (s.mqtt.publish_interval_sec !== '' && (!Number.isInteger(s.mqtt.publish_interval_sec) || s.mqtt.publish_interval_sec < 1)) {
      errs.push('MQTT publish interval must be >= 1 second.');
    }
    [
      ['Amp baud rate', s.serial.baud_rate],
      ['Rotator baud rate', s.rotator.baud_rate],
      ['Tuner baud rate', s.tuner.baud_rate]
    ].forEach(([label, v]) => {
      if (v !== '' && (!Number.isInteger(v) || v <= 0)) errs.push(`${label} must be a positive integer.`);
    });

    [
      ['Amp Operate Drive', s.flexradio.amp_on_rf_power],
      ['Amp Standby Drive', s.flexradio.amp_off_rf_power],
      ['Max Safe Drive w/ Amp', s.flexradio.max_rf_power_with_amp]
    ].forEach(([label, v]) => { if (!isPct(v)) errs.push(`${label} must be 0–100 W.`); });

    (s.rotator.presets || []).forEach((p, idx) => {
      if (!p.label || !Number.isInteger(p.value) || p.value < 0 || p.value > 360) {
        errs.push(`Rotator preset #${idx + 1} needs a label and integer azimuth 0–360.`);
      }
    });

    if (s.home_assistant.base_url) {
      try {
        const u = new URL(s.home_assistant.base_url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') errs.push('HA Base URL must use http:// or https://.');
      } catch {
        errs.push('HA Base URL is not a valid URL.');
      }
    }
    return errs;
  }

  function showOk(msg) { okMsg.textContent = msg; errMsg.textContent = ''; setTimeout(() => { okMsg.textContent = ''; }, 5000); }
  function showErr(msg) { errMsg.textContent = msg; okMsg.textContent = ''; }

  async function load() {
    try {
      const settings = await API.get('/api/settings');
      populate(settings);
      document.getElementById('siteName').textContent = (settings.general && settings.general.site_name) || 'Shack Control';
      if (settings.general && settings.general.station_callsign) {
        document.getElementById('callsign').textContent = settings.general.station_callsign;
      }
      if (settings.general && settings.general.site_name) {
        document.title = settings.general.site_name + ' — Settings';
      }
      return true;
    } catch (e) {
      showErr('Failed to load settings: ' + e.message);
      UI.toast('Failed to load settings: ' + e.message, 'error');
      return false;
    }
  }

  document.getElementById('reloadBtn').onclick = async () => {
    const ok = await load();
    if (ok) {
      showOk('Reloaded settings from server.');
      UI.toast('Reloaded settings from server.', 'info');
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = gather();
    const errs = clientValidate(data);
    if (errs.length) { showErr(errs.join(' ')); UI.toast(errs[0], 'error'); return; }
    const btn = document.getElementById('saveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const res = await API.put('/api/settings', data);
      populate(res.settings);
      showOk(res.message || 'Settings saved.');
      UI.toast('Settings saved to config.json.', 'ok');
    } catch (err) {
      showErr(err.message || 'Save failed.');
      UI.toast(err.message || 'Save failed.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Settings';
    }
  });

  loadActiveTheme();
  load();
})();
