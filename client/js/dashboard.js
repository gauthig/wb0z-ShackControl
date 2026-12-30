/* dashboard.js - auth guard, first-frame WS auth, rAF section-scoped rendering,
   press-and-hold rotator jog, power/amp safety confirmations, RF power slider,
   and accessible tab/modal workflows. */
(function () {
  if (!API.getToken()) { location.href = '/'; return; }

  const user = API.getUser() || {};
  const canControl = user.role === 'admin' || user.role === 'normal';
  let publicCfg = { rotator_presets: [], tuner_antennas: {}, amp_antennas: {}, amp_integration: {}, amp_rf_limiting_enabled: true };
  let state = {};
  let wsConnected = false;
  let ws = null;
  let reconnectDelay = 1000;
  let reconnectTimer = null;

  // Section-scoped rAF scheduler
  const dirtySections = new Set();
  let rafId = null;

  // Shortest-path needle rotation tracking
  let needleAngle = null;
  let jogController = null;

  /* ---------- Header & Role Setup ---------- */
  document.getElementById('userName').textContent = user.displayName || user.username;
  document.getElementById('roleBadge').textContent = user.role || '';
  if (user.role === 'admin') {
    document.getElementById('tabBtn-users').classList.remove('hidden');
    document.getElementById('settingsTab').classList.remove('hidden');
  }
  if (!canControl) {
    document.getElementById('viewOnlyBanner').classList.remove('hidden');
  }

  document.getElementById('logoutBtn').onclick = () => {
    if (jogController) jogController.stop();
    API.clearToken();
    location.href = '/';
  };

  UI.wirePasswordToggles(document);

  /* ---------- Compass 30° degree ticks ---------- */
  (function buildCompassTicks() {
    const g = document.getElementById('compassTicks');
    if (!g) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const major = deg % 90 === 0;
      const r1 = major ? 80 : 84;
      const r2 = 91;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', (100 + r1 * Math.cos(rad)).toFixed(1));
      line.setAttribute('y1', (100 + r1 * Math.sin(rad)).toFixed(1));
      line.setAttribute('x2', (100 + r2 * Math.cos(rad)).toFixed(1));
      line.setAttribute('y2', (100 + r2 * Math.sin(rad)).toFixed(1));
      line.setAttribute('stroke', 'var(--border)');
      line.setAttribute('stroke-width', major ? '2' : '1');
      g.appendChild(line);
    }
  })();

  /* ---------- Tabs (with URL hash & keyboard support) ---------- */
  const tabButtons = Array.from(document.querySelectorAll('.nav-tabs button[data-tab]'));
  function activateTab(tabName) {
    const targetBtn = tabButtons.find((b) => b.dataset.tab === tabName && !b.classList.contains('hidden')) || tabButtons[0];
    if (!targetBtn) return;
    const resolved = targetBtn.dataset.tab;
    if (jogController && resolved !== 'dash') jogController.stop();
    tabButtons.forEach((b) => {
      const active = b === targetBtn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-pane').forEach((p) => {
      p.classList.toggle('hidden', p.id !== 'tab-' + resolved);
    });
    if (history.replaceState) history.replaceState(null, '', '#' + resolved);
    window.dispatchEvent(new CustomEvent('shack:tabchange', { detail: { tab: resolved } }));
  }

  tabButtons.forEach((b) => {
    b.addEventListener('click', () => activateTab(b.dataset.tab));
    b.addEventListener('keydown', (ev) => {
      const visible = tabButtons.filter((x) => !x.classList.contains('hidden'));
      const i = visible.indexOf(b);
      if (ev.key === 'ArrowRight') { ev.preventDefault(); const next = visible[(i + 1) % visible.length]; next.focus(); activateTab(next.dataset.tab); }
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); const prev = visible[(i - 1 + visible.length) % visible.length]; prev.focus(); activateTab(prev.dataset.tab); }
    });
  });

  const initialHash = location.hash.replace(/^#/, '');
  if (initialHash) activateTab(initialHash);

  /* ---------- Load public config & build dynamic UI ---------- */
  async function loadConfig() {
    try { publicCfg = await API.get('/api/config/public'); } catch {}
    document.getElementById('siteName').textContent = publicCfg.site_name || 'Shack Control';
    if (publicCfg.callsign) document.getElementById('callsign').textContent = publicCfg.callsign;
    if (publicCfg.site_name) document.title = publicCfg.site_name + ' — Dashboard';

    // Rotator presets
    const sel = document.getElementById('rotPreset');
    sel.textContent = '';
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '— select heading —';
    sel.appendChild(blank);
    (publicCfg.rotator_presets || []).forEach((p) => {
      const o = document.createElement('option');
      o.value = p.value;
      o.textContent = `${p.label} (${p.value}°)`;
      sel.appendChild(o);
    });

    // Tuner antennas (with .btn class and aria-pressed)
    const tg = document.getElementById('tunAntGroup');
    tg.textContent = '';
    const rules = publicCfg.tuner_antennas || {};
    for (let n = 1; n <= 3; n++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ctl';
      btn.dataset.act = 'tunant';
      btn.dataset.ant = String(n);
      btn.setAttribute('aria-pressed', 'false');
      const nm = rules[n] && rules[n].name ? rules[n].name : 'Ant ' + n;
      const fm = rules[n] && rules[n].force_mode ? rules[n].force_mode : '';
      const fmLabel = fm ? ` · ${fm.charAt(0).toUpperCase()}${fm.slice(1).toLowerCase()}` : '';
      btn.textContent = `${n}: ${nm}${fmLabel}`;
      btn.title = fm ? `Defaults tuner to ${fm.toUpperCase()} (can be overridden with mode buttons)` : '';
      tg.appendChild(btn);
    }

    // Amp antennas (with .btn class and aria-pressed)
    const ag = document.getElementById('ampAntGroup');
    ag.textContent = '';
    const ampNames = publicCfg.amp_antennas || {};
    for (let n = 1; n <= 3; n++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ctl';
      btn.dataset.act = 'ampant';
      btn.dataset.ant = String(n);
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = ampNames[n] ? `${n}: ${ampNames[n]}` : 'Ant ' + n;
      ag.appendChild(btn);
    }

    // Slice cards A-B (built via DOM APIs)
    const sr = document.getElementById('sliceRow');
    sr.textContent = '';
    ['A', 'B'].forEach((s) => {
      const box = document.createElement('div');
      box.className = 'slice-box';

      const head = document.createElement('div');
      head.className = 'slice-head';
      const b = document.createElement('b');
      b.textContent = 'Slice ' + s;
      const tag = document.createElement('span');
      tag.className = 'tag neutral';
      tag.id = 'sl_' + s + '_act';
      tag.textContent = 'IDLE';
      head.appendChild(b);
      head.appendChild(tag);

      const kvF = document.createElement('div');
      kvF.className = 'kv';
      kvF.innerHTML = `<span class="k">Freq</span><span class="v" id="sl_${s}_freq">—</span>`;
      const kvM = document.createElement('div');
      kvM.className = 'kv';
      kvM.innerHTML = `<span class="k">Mode</span><span class="v" id="sl_${s}_mode">—</span>`;

      box.appendChild(head);
      box.appendChild(kvF);
      box.appendChild(kvM);
      sr.appendChild(box);
    });

    applyGlobalControlState();
  }

  /* ---------- Formatting & Gauge Helpers ---------- */
  function setText(id, val) { const e = document.getElementById(id); if (e) e.textContent = (val ?? '—'); }
  function setSemanticTag(id, text, kind) {
    const e = document.getElementById(id);
    if (!e) return;
    e.className = 'tag ' + kind; // 'on' | 'neutral' | 'warn' | 'danger'
    e.textContent = text;
  }
  function fmtFreq(mhz) {
    if (!mhz) return '—';
    return Number(mhz).toFixed(3) + ' MHz';
  }
  function fmtPassband(lo, hi) {
    if (lo === undefined || lo === null || hi === undefined || hi === null) return '—';
    const loR = Math.round(lo);
    const hiR = Math.round(hi);
    const bw = Math.abs(hiR - loR);
    const bwStr = bw >= 1000 ? ((bw / 1000).toFixed(1) + ' kHz') : (bw + ' Hz');
    return `${bwStr} (${loR}–${hiR} Hz)`;
  }
  function setValClass(el, cls) { if (el) el.className = 'v' + (cls ? ' ' + cls : ''); }

  function setGaugeBar(fillId, valId, pct, labelText, fillClass) {
    const f = document.getElementById(fillId);
    if (f) {
      f.style.width = Math.max(0, Math.min(100, pct)) + '%';
      if (fillClass !== undefined) f.className = 'fill' + (fillClass ? ' ' + fillClass : '');
    }
    const t = document.getElementById(valId);
    if (t) t.textContent = labelText;
  }

  function highlightGroup(groupId, attr, value, isText) {
    const grp = document.getElementById(groupId);
    if (!grp) return;
    grp.querySelectorAll('button').forEach((b) => {
      const v = b.dataset[attr];
      const match = value != null && (isText
        ? (String(v).toUpperCase() === String(value).toUpperCase())
        : (Number(v) === Number(value)));
      b.classList.toggle('active', match);
      b.setAttribute('aria-pressed', String(match));
    });
  }

  function setControlsDisabled(selector, disabled) {
    document.querySelectorAll(selector).forEach((el) => { el.disabled = disabled; });
  }

  function applyGlobalControlState() {
    if (!canControl || !wsConnected) {
      document.querySelectorAll('.ctl').forEach((el) => { el.disabled = true; });
    }
  }

  /* ---------- Section-Scoped Renderers ---------- */
  let pendingPower = 0;
  const powerInFlight = {};

  function renderPower() {
    const p = state.power || {};
    const ha = state.home_assistant || {};

    setSemanticTag('psTag', p.powerSupply ? 'ON' : 'OFF', p.powerSupply ? 'on' : 'neutral');
    setSemanticTag('radioTag', p.radioPower ? 'ON' : 'OFF', p.radioPower ? 'on' : 'neutral');
    setSemanticTag('ampPwrTag', p.ampPower ? 'ON' : 'OFF', p.ampPower ? 'on' : 'neutral');

    const devs = [
      { id: 'pwrBtnSupply', key: 'powerSupply', dev: 'supply', name: '13.8V Supply' },
      { id: 'pwrBtnRadio',  key: 'radioPower',  dev: 'radio',  name: 'Radio Relay' },
      { id: 'pwrBtnAmp',    key: 'ampPower',    dev: 'amp',    name: 'Amp Power' }
    ];
    devs.forEach((d) => {
      const btn = document.getElementById(d.id);
      if (!btn) return;
      const isOn = !!p[d.key];
      if (powerInFlight[d.dev]) {
        btn.disabled = true;
        return;
      }
      btn.textContent = isOn ? `Turn ${d.name} OFF` : `Turn ${d.name} ON`;
      btn.className = 'btn ctl' + (isOn ? ' danger' : '');
      btn.disabled = !canControl || !wsConnected;
    });

    const tag = document.getElementById('haSyncTag');
    const note = document.getElementById('haSyncNote');
    if (!tag) return;
    if (pendingPower > 0) {
      setSemanticTag('haSyncTag', 'VERIFYING…', 'warn');
      if (note) note.textContent = 'Confirming switch state with Home Assistant…';
    } else if (!ha.enabled) {
      setSemanticTag('haSyncTag', 'HA OFF', 'neutral');
      if (note) note.textContent = 'Home Assistant not configured — power states are local only.';
    } else if (ha.syncing) {
      setSemanticTag('haSyncTag', 'SYNCING…', 'warn');
      if (note) note.textContent = 'Synchronizing with Home Assistant…';
    } else if (ha.lastError) {
      setSemanticTag('haSyncTag', 'HA ERROR', 'danger');
      if (note) note.textContent = 'Home Assistant error: ' + ha.lastError;
    } else {
      setSemanticTag('haSyncTag', 'HA SYNCED', 'on');
      if (note) {
        const when = ha.lastSync ? new Date(ha.lastSync).toLocaleTimeString() : '—';
        note.textContent = 'Live from Home Assistant · last sync ' + when;
      }
    }
  }

  function renderTemp(c, connected) {
    const e = document.getElementById('flex_temp');
    if (!e) return;
    if (!connected || c === undefined || c === null) {
      e.textContent = '—';
      setValClass(e, '');
      e.classList.remove('blink');
      return;
    }
    const f = Math.round((Number(c) * 9) / 5 + 32);
    if (f >= 180) {
      e.textContent = `${f} °F ⚠ CRITICAL`;
      setValClass(e, 'val-bad');
      e.classList.add('blink');
    } else if (f > 158) {
      e.textContent = `${f} °F ⚠ High`;
      setValClass(e, 'val-bad');
      e.classList.remove('blink');
    } else if (f >= 140) {
      e.textContent = `${f} °F ⚠ Warm`;
      setValClass(e, 'val-warn');
      e.classList.remove('blink');
    } else {
      e.textContent = `${f} °F`;
      setValClass(e, 'val-ok');
      e.classList.remove('blink');
    }
  }

  function renderFan(rpm, connected) {
    const e = document.getElementById('flex_fan');
    if (!e) return;
    if (!connected || rpm === undefined || rpm === null) {
      e.textContent = '—';
      setValClass(e, '');
      return;
    }
    const r = Math.round(Number(rpm));
    if (r > 2500) {
      e.textContent = `${r} RPM ⚠ High`;
      setValClass(e, 'val-bad');
    } else if (r > 1600) {
      e.textContent = `${r} RPM (Fast)`;
      setValClass(e, 'val-warn');
    } else {
      e.textContent = `${r} RPM`;
      setValClass(e, 'val-ok');
    }
  }

  function apdStatus(apd) {
    if (!apd) return 'off';
    if (apd.status === 'off' || apd.status === 'calibrating' || apd.status === 'calibrated') return apd.status;
    if (!apd.enable) return 'off';
    return apd.equalizer_active ? 'calibrated' : 'calibrating';
  }

  let rfSliderDragging = false;
  function renderFlex() {
    const f = state.flexradio || {};
    const online = !!(f.connected && f.radioLinkOK);
    const tx = String(f.txStatus || 'RECEIVE').toUpperCase().startsWith('TRANS');

    setSemanticTag('flexConn', online ? 'ONLINE' : 'OFFLINE', online ? 'on' : 'danger');
    setSemanticTag('flexTxTag', tx ? 'TX' : 'RX', tx ? 'danger' : 'neutral');

    ['A', 'B'].forEach((k) => {
      const sl = (f.slices && f.slices[k]) || {};
      const active = online && (sl.active === 1 || sl.active === '1');
      setText('sl_' + k + '_freq', online ? fmtFreq(sl.freq) : '—');
      setText('sl_' + k + '_mode', online ? (sl.mode || '—') : '—');
      setSemanticTag('sl_' + k + '_act', active ? 'ACTIVE' : 'IDLE', active ? 'on' : 'neutral');
    });

    const m = f.meters || {};
    renderTemp(m.pa_temp, online);
    renderFan(m.fan_rpm, online);
    const active = (f.slices && f.slices[f.activeSlice]) || {};
    setText('flex_rx_bw', online ? fmtPassband(active.filter_lo, active.filter_hi) : '—');
    setText('flex_tx_bw', online ? fmtPassband(f.tx_filter_lo, f.tx_filter_hi) : '—');

    const apdBtn = document.getElementById('flex_apd');
    if (apdBtn) {
      const st = online ? apdStatus(f.apd) : 'off';
      const view = {
        off:         { label: online ? 'Off' : '—', cls: 'off',  pressed: false },
        calibrating: { label: 'Calibrating',        cls: 'warn', pressed: true  },
        calibrated:  { label: 'Calibrated',         cls: 'on',   pressed: true  }
      }[st];
      apdBtn.textContent = view.label;
      apdBtn.className = 'tag-btn ctl ' + view.cls;
      apdBtn.setAttribute('aria-pressed', String(view.pressed));
      apdBtn.disabled = !canControl || !wsConnected || !online;
    }

    // RF Power slider + Amp Operate drive cap
    const amp = state.amp || {};
    const ampOperating = !!(amp.connected && amp.mode === 'operate');
    const limitEnabled = publicCfg.amp_rf_limiting_enabled !== false;
    const capMax = (limitEnabled && ampOperating && publicCfg.amp_integration &&
      Number.isFinite(Number(publicCfg.amp_integration.max_rf_power_with_amp)))
      ? Number(publicCfg.amp_integration.max_rf_power_with_amp)
      : 100;

    const slider = document.getElementById('flexRfSlider');
    const rfVal = document.getElementById('flexRfVal');
    const capNote = document.getElementById('flexRfCapNote');
    if (slider && rfVal) {
      slider.max = String(capMax);
      slider.disabled = !canControl || !wsConnected || !online;
      if (!rfSliderDragging) {
        const curPwr = online && Number.isFinite(Number(f.rfpower)) ? Math.min(capMax, Number(f.rfpower)) : 0;
        slider.value = String(curPwr);
        rfVal.textContent = online ? `${Number(f.rfpower || 0)} W` : '— W';
      }
    }
    if (capNote) {
      capNote.textContent = `Drive capped at ${capMax} W (Amp Operate)`;
      capNote.classList.toggle('hidden', !(limitEnabled && ampOperating && capMax < 100));
    }

    const offNote = document.getElementById('flexOfflineNote');
    if (offNote) offNote.classList.toggle('hidden', online);
  }

  function renderRotator() {
    const r = state.rotator || {};
    const online = !!r.connected;
    const az = Math.round(Number(r.azimuth) || 0);

    document.getElementById('azReadout').textContent = String(az);
    const svg = document.getElementById('compassSvg');
    if (svg) svg.setAttribute('aria-label', `Antenna heading ${az} degrees${r.moving ? ', rotating' : ''}`);

    // Shortest-path angle interpolation so crossing 359° <-> 1° never spins backwards
    if (needleAngle === null) {
      needleAngle = az;
    } else {
      const currentMod = ((needleAngle % 360) + 360) % 360;
      let delta = az - currentMod;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      needleAngle += delta;
    }
    const needleEl = document.getElementById('needle');
    if (needleEl) needleEl.style.transform = `rotate(${needleAngle}deg)`;

    // Target ghost marker & ROTATING pill
    const targetMarker = document.getElementById('targetMarker');
    const movingTag = document.getElementById('rotMovingTag');
    const caption = document.getElementById('rotTargetCaption');
    const showTarget = online && r.target != null && Number.isFinite(Number(r.target));
    if (targetMarker) {
      targetMarker.classList.toggle('hidden', !showTarget);
      if (showTarget) targetMarker.setAttribute('transform', `rotate(${Math.round(Number(r.target))} 100 100)`);
    }
    if (movingTag) movingTag.classList.toggle('hidden', !(online && r.moving));
    if (caption) {
      caption.textContent = showTarget
        ? `Target: ${Math.round(Number(r.target))}° · QTH: Apple Valley, CA`
        : 'QTH: Apple Valley, CA · 90° beamwidth';
    }

    setSemanticTag('rotConn', online ? 'ONLINE' : 'OFFLINE', online ? 'on' : 'danger');
    const offNote = document.getElementById('rotOfflineNote');
    if (offNote) offNote.classList.toggle('hidden', online);

    // Disable Go/Presets/Jog when offline, keep Stop clickable whenever WS is live
    const lockRot = !canControl || !wsConnected || !online;
    document.getElementById('rotPreset').disabled = lockRot;
    document.getElementById('azInput').disabled = lockRot;
    document.getElementById('rotGoBtn').disabled = lockRot;
    document.getElementById('rotStopBtn').disabled = !canControl || !wsConnected;

    const ccwBtn = document.getElementById('jogCCWBtn');
    const cwBtn = document.getElementById('jogCWBtn');
    if (ccwBtn) {
      const atMin = online && az <= 0;
      ccwBtn.disabled = lockRot || atMin;
      ccwBtn.title = atMin ? 'At 0° limit' : '';
    }
    if (cwBtn) {
      const atMax = online && az >= 360;
      cwBtn.disabled = lockRot || atMax;
      cwBtn.title = atMax ? 'At 360° limit' : '';
    }

    // If server auto-stopped a jog at 0°/360°, clear client heartbeat immediately
    if (jogController && !r.moving && jogController.isActive()) {
      jogController.syncStoppedAtLimit(az);
    }
  }

  function renderAmp() {
    const a = state.amp || {};
    const sim = a.status === 'sim';
    const online = !!a.connected;
    const controllable = online || sim;

    if (sim) setSemanticTag('ampConn', 'SIMULATED', 'warn');
    else setSemanticTag('ampConn', online ? 'ONLINE' : 'OFFLINE', online ? 'on' : 'danger');

    if (controllable) {
      const isOp = a.mode === 'operate';
      setSemanticTag('ampMode', isOp ? 'OPERATE' : 'STANDBY', isOp ? 'on' : 'neutral');
      setText('ampFreq', fmtFreq(a.frequency));
      setText('ampBand', a.band || '—');
      setText('ampKey', a.keyStatus || 'Unkeyed');
      const fwd = Math.round(Number(a.fwdPower) || 0);
      setGaugeBar('gf_ampfwd', 'g_ampfwd', (fwd / 1500) * 100, `${fwd} W / 1500 W`, fwd > 1200 ? 'warn' : '');
      const tempF = Math.round(Number(a.temperature) || 0);
      const tempCls = tempF > 160 ? 'danger' : tempF >= 130 ? 'warn' : 'ok';
      setGaugeBar('gf_amptemp', 'g_amptemp', (tempF / 220) * 100, `${tempF} °F`, tempCls);
      highlightGroup('ampAntGroup', 'ant', a.antenna);
    } else {
      setSemanticTag('ampMode', '—', 'neutral');
      setText('ampFreq', '—');
      setText('ampBand', '—');
      setText('ampKey', '—');
      setGaugeBar('gf_ampfwd', 'g_ampfwd', 0, '0 W / 1500 W', '');
      setGaugeBar('gf_amptemp', 'g_amptemp', 0, '— °F', 'ok');
      highlightGroup('ampAntGroup', 'ant', null);
    }

    const opBtn = document.getElementById('ampOperateBtn');
    const sbBtn = document.getElementById('ampStandbyBtn');
    const isOp = controllable && a.mode === 'operate';
    const isSb = controllable && a.mode !== 'operate';
    opBtn.classList.toggle('active', isOp);
    opBtn.setAttribute('aria-pressed', String(isOp));
    sbBtn.classList.toggle('active', isSb);
    sbBtn.setAttribute('aria-pressed', String(isSb));

    const lockAmp = !canControl || !wsConnected || !controllable;
    opBtn.disabled = lockAmp;
    sbBtn.disabled = lockAmp;
    setControlsDisabled('#ampAntGroup button', lockAmp);
    const offNote = document.getElementById('ampOfflineNote');
    if (offNote) offNote.classList.toggle('hidden', controllable);

    // Re-sync FlexRadio drive cap display whenever amp mode/connectivity changes
    renderFlex();
  }

  function renderTuner() {
    const t = state.tuner || {};
    const online = !!t.online;
    setSemanticTag('tunConn', online ? 'ONLINE' : 'OFFLINE', online ? 'on' : 'danger');

    if (online) {
      const m = String(t.mode || '—').toUpperCase();
      setSemanticTag('tunMode', m, m === 'AUTO' ? 'on' : (m === 'MANUAL' ? 'warn' : 'neutral'));
      setText('tunFreq', t.frequency ? Number(t.frequency).toFixed(3) + ' MHz' : '—');
      const inBypass = m === 'BYPASS';
      setText('tunCap', inBypass ? 'N/A (Bypass)' : (t.capacitance ?? '—'));
      setText('tunInd', inBypass ? 'N/A (Bypass)' : (t.inductance ?? '—'));

      const swr = Number(t.swr) || 0;
      const swrPct = swr >= 1 ? Math.min(100, ((swr - 1) / 4) * 100) : 0; // 1.0..5.0+ scale
      const swrCls = swr > 2.5 ? 'danger' : swr >= 1.5 ? 'warn' : 'ok';
      const swrTxt = swr >= 1 ? `${swr.toFixed(2)}:1` : '—';
      setGaugeBar('gf_tswr', 'g_tswr', swrPct, swrTxt, swrCls);

      const maxW = Number(t.powerRangeLimit) || 1000;
      const pwr = Math.round(Number(t.power) || 0);
      const peak = Math.round(Number(t.peakPower) || 0);
      setGaugeBar('gf_tpwr', 'g_tpwr', (pwr / maxW) * 100, `${pwr} W / ${maxW} W`, '');
      setGaugeBar('gf_tpeak', 'g_tpeak', (peak / maxW) * 100, `${peak} W`, 'accent');

      highlightGroup('tunModeGroup', 'mode', m, true);
      highlightGroup('tunAntGroup', 'ant', t.antenna);
    } else {
      setSemanticTag('tunMode', '—', 'neutral');
      setText('tunFreq', '—');
      setText('tunCap', '—');
      setText('tunInd', '—');
      setGaugeBar('gf_tswr', 'g_tswr', 0, '—', 'ok');
      setGaugeBar('gf_tpwr', 'g_tpwr', 0, '0 W', '');
      setGaugeBar('gf_tpeak', 'g_tpeak', 0, '0 W', 'accent');
      highlightGroup('tunModeGroup', 'mode', null, true);
      highlightGroup('tunAntGroup', 'ant', null);
    }

    const lockTun = !canControl || !wsConnected || !online;
    setControlsDisabled('#tunModeGroup button, #tunAntGroup button', lockTun);
    const offNote = document.getElementById('tunOfflineNote');
    if (offNote) offNote.classList.toggle('hidden', online);
  }

  function flushRender() {
    rafId = null;
    if (!state || !state.power) return;
    const all = dirtySections.has('*');
    if (all || dirtySections.has('power') || dirtySections.has('home_assistant')) renderPower();
    if (all || dirtySections.has('flexradio')) renderFlex();
    if (all || dirtySections.has('rotator')) renderRotator();
    if (all || dirtySections.has('amp')) renderAmp();
    if (all || dirtySections.has('tuner')) renderTuner();
    dirtySections.clear();
  }

  function scheduleRender(section = '*') {
    dirtySections.add(section);
    if (!rafId) rafId = requestAnimationFrame(flushRender);
  }

  /* ---------- WebSocket (First-Frame Auth + Exponential Backoff) ---------- */
  function setWsUi(mode) {
    // mode: 'connecting' | 'live' | 'disconnected'
    wsConnected = mode === 'live';
    const dot = document.getElementById('wsDot');
    const txt = document.getElementById('wsState');
    const banner = document.getElementById('wsOfflineBanner');
    if (dot) dot.className = 'conn-dot' + (mode === 'live' ? ' ok' : (mode === 'connecting' ? ' warn' : ''));
    if (txt) txt.textContent = mode === 'live' ? 'live' : (mode === 'connecting' ? 'connecting…' : 'reconnecting…');
    if (banner) banner.classList.toggle('hidden', mode !== 'disconnected');
    if (!wsConnected) {
      if (jogController) jogController.stop();
      applyGlobalControlState();
    }
  }

  function connectWS() {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    const token = API.getToken();
    if (!token) { API.redirectToLogin('expired'); return; }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    setWsUi('connecting');
    ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => {
      // Authenticate via first frame — never put JWT in URL query string.
      ws.send(JSON.stringify({ type: 'auth', token: API.getToken() }));
    };

    ws.onclose = (ev) => {
      if (ev.code === 4001) {
        if (jogController) jogController.stop();
        API.redirectToLogin(ev.reason || 'expired');
        return;
      }
      setWsUi('disconnected');
      const wait = reconnectDelay;
      reconnectDelay = Math.min(10000, reconnectDelay * 2);
      reconnectTimer = setTimeout(connectWS, wait);
    };

    ws.onerror = () => {};

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'snapshot') {
        reconnectDelay = 1000;
        state = msg.data || {};
        setWsUi('live');
        scheduleRender('*');
      } else if (msg.type === 'update') {
        mergeUpdate(msg.section, msg.partial);
        scheduleRender(msg.section);
      }
    };
  }

  function mergeUpdate(section, partial) {
    if (!state[section]) state[section] = {};
    deepMerge(state[section], partial);
  }
  function deepMerge(t, s) {
    for (const k of Object.keys(s || {})) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) {
        if (!t[k] || typeof t[k] !== 'object') t[k] = {};
        deepMerge(t[k], s[k]);
      } else {
        t[k] = s[k];
      }
    }
  }

  /* ---------- Control Actions ---------- */
  async function handlePowerClick(el) {
    const dev = el.dataset.dev;
    const meta = {
      supply: { key: 'powerSupply', name: '13.8V Power Supply' },
      radio:  { key: 'radioPower',  name: 'FlexRadio 8600 Relay' },
      amp:    { key: 'ampPower',    name: 'Palstar LA-1K Amp Power' }
    }[dev];
    if (!meta) return;

    const p = state.power || {};
    const cur = !!p[meta.key];
    const nextOn = !cur;

    // Require confirmation before cutting power OFF
    if (!nextOn) {
      let detail = '';
      if (dev === 'supply' && (p.radioPower || p.ampPower)) {
        detail = 'Warning: FlexRadio Relay or Amplifier Power is currently ON. Power them down first to protect equipment.';
      } else if (dev === 'amp' && state.amp && state.amp.connected && state.amp.mode === 'operate') {
        detail = 'Warning: The LA-1K amplifier is currently in OPERATE mode. Switching to Standby first is recommended.';
      }
      const ok = await UI.confirm({
        title: `Turn OFF ${meta.name}?`,
        message: `Are you sure you want to switch ${meta.name} OFF via Home Assistant?`,
        detail,
        confirmText: `Turn ${meta.name} OFF`,
        danger: true
      });
      if (!ok) return;
    }

    pendingPower++;
    powerInFlight[dev] = true;
    el.disabled = true;
    el.textContent = nextOn ? 'Turning ON…' : 'Turning OFF…';
    renderPower();
    try {
      const res = await API.post('/api/devices/power/' + dev, { on: nextOn });
      if (res && typeof res[meta.key] === 'boolean') {
        mergeUpdate('power', { [meta.key]: res[meta.key] });
        if (res.confirmed !== nextOn) {
          UI.toast(`${meta.name}: requested ${nextOn ? 'ON' : 'OFF'}, but Home Assistant reported ${res.confirmed ? 'ON' : 'OFF'}.`, 'warn');
        }
      }
    } catch (err) {
      UI.toast(err.message, 'error');
    } finally {
      pendingPower = Math.max(0, pendingPower - 1);
      delete powerInFlight[dev];
      scheduleRender('power');
    }
  }

  async function handleAmpMode(mode) {
    if (mode === 'operate') {
      const lim = publicCfg.amp_integration && publicCfg.amp_integration.amp_on_rf_power;
      const detail = (publicCfg.amp_rf_limiting_enabled !== false && lim)
        ? `FlexRadio RF drive will automatically be set to ${lim} W (capped at ${(publicCfg.amp_integration && publicCfg.amp_integration.max_rf_power_with_amp) || 50} W).`
        : '';
      const ok = await UI.confirm({
        title: 'Switch Amplifier to OPERATE?',
        message: 'Place the Palstar LA-1K 1 kW amplifier online in OPERATE mode?',
        detail,
        confirmText: 'Switch to OPERATE',
        danger: false
      });
      if (!ok) return;
    }
    const res = await API.post('/api/devices/amp/mode', { mode });
    if (mode === 'operate') {
      const note = res && res.rfpower_applied != null ? ` (FlexRadio drive set to ${res.rfpower_applied} W)` : '';
      UI.toast(`LA-1K switched to OPERATE${note}.`, 'ok');
    } else {
      UI.toast('LA-1K switched to STANDBY — full FlexRadio RF drive available.', 'info');
    }
  }

  async function submitAzimuth() {
    if (!canControl || !wsConnected) return;
    const rawStr = document.getElementById('azInput').value.trim();
    const raw = rawStr === '' ? NaN : Number(rawStr);
    if (!Number.isFinite(raw) || raw < 0 || raw > 360) {
      UI.toast('Enter a valid heading between 0 and 360 degrees.', 'warn');
      return;
    }
    const clamped = Math.round(raw);
    document.getElementById('azInput').value = String(clamped);
    try {
      await API.post('/api/devices/rotator/azimuth', { degrees: clamped });
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  }

  document.body.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || !canControl || !wsConnected) return;
    const act = el.dataset.act;
    try {
      if (act === 'power') {
        await handlePowerClick(el);
      } else if (act === 'ampmode') {
        await handleAmpMode(el.dataset.mode);
      } else if (act === 'ampant') {
        await API.post('/api/devices/amp/antenna', { antenna: Number(el.dataset.ant) });
      } else if (act === 'rotset') {
        await submitAzimuth();
      } else if (act === 'rotstop') {
        if (jogController) jogController.stop();
        await API.post('/api/devices/rotator/stop', {});
      } else if (act === 'tunmode') {
        await API.post('/api/devices/tuner/mode', { mode: el.dataset.mode });
      } else if (act === 'tunant') {
        await API.post('/api/devices/tuner/antenna', { antenna: Number(el.dataset.ant) });
      } else if (act === 'apd') {
        const enable = apdStatus(state.flexradio && state.flexradio.apd) === 'off';
        el.disabled = true;
        try { await API.post('/api/devices/flex/apd', { enable }); }
        finally { scheduleRender('flexradio'); }
      }
    } catch (err) {
      UI.toast(err.message, 'error');
    }
  });

  // Azimuth Enter key & preset selector
  document.getElementById('azInput').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); submitAzimuth(); }
  });
  document.getElementById('rotPreset').addEventListener('change', async (e) => {
    if (!canControl || !wsConnected || !e.target.value) return;
    document.getElementById('azInput').value = e.target.value;
    try { await API.post('/api/devices/rotator/azimuth', { degrees: Number(e.target.value) }); }
    catch (err) { UI.toast(err.message, 'error'); }
  });

  // Debounced FlexRadio RF Power slider
  let rfSendTimer = null;
  const rfSlider = document.getElementById('flexRfSlider');
  if (rfSlider) {
    rfSlider.addEventListener('input', () => {
      rfSliderDragging = true;
      document.getElementById('flexRfVal').textContent = rfSlider.value + ' W';
      if (rfSendTimer) clearTimeout(rfSendTimer);
      rfSendTimer = setTimeout(() => sendRfPower(Number(rfSlider.value)), 150);
    });
    rfSlider.addEventListener('change', () => {
      rfSliderDragging = false;
      if (rfSendTimer) { clearTimeout(rfSendTimer); rfSendTimer = null; }
      sendRfPower(Number(rfSlider.value));
    });
  }
  async function sendRfPower(val) {
    if (!canControl || !wsConnected) return;
    try {
      const res = await API.post('/api/devices/flex/rfpower', { value: val });
      if (res && res.clamped && res.warning) {
        UI.toast(res.warning, 'warn');
        scheduleRender('flexradio');
      }
    } catch (err) {
      UI.toast(err.message, 'error');
      scheduleRender('flexradio');
    }
  }

  /* ---------- Rotator Press-and-Hold Jog (Pointer + Touch + Keyboard Safe) ---------- */
  jogController = (function () {
    let _jogTimer = null;
    let _activeDir = null;
    let _activeBtn = null;

    function _setBtnActive(btn, active) {
      if (!btn) return;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    function start(dir, btn) {
      if (!canControl || !wsConnected || !btn || btn.disabled) return;
      if (_activeDir === dir) return;
      if (_activeDir) stop();
      _activeDir = dir;
      _activeBtn = btn;
      _setBtnActive(btn, true);

      const beat = () => {
        API.post('/api/devices/rotator/jog', { dir })
          .then((res) => {
            if (res && res.boundary) {
              syncStoppedAtLimit(res.azimuth);
            }
          })
          .catch((err) => {
            stop(true);
            UI.toast(err.message, 'error');
          });
      };
      beat();
      _jogTimer = setInterval(beat, 800);
    }

    function stop(skipRequest = false, useKeepalive = false) {
      const wasActive = !!_activeDir;
      if (_jogTimer) { clearInterval(_jogTimer); _jogTimer = null; }
      if (_activeBtn) _setBtnActive(_activeBtn, false);
      _activeDir = null;
      _activeBtn = null;
      if (!wasActive || skipRequest) return;

      if (useKeepalive) {
        const token = API.getToken();
        try {
          fetch('/api/devices/rotator/jog', {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
            body: JSON.stringify({ dir: 'stop' }),
            keepalive: true
          }).catch(() => {});
        } catch {}
      } else {
        API.post('/api/devices/rotator/jog', { dir: 'stop' }).catch(() => {});
      }
    }

    function syncStoppedAtLimit(az) {
      if (!_activeDir) return;
      const limit = az <= 0 ? '0°' : (az >= 360 ? '360°' : null);
      stop(true);
      if (limit) UI.toast(`Rotator reached ${limit} limit — stopped.`, 'info');
    }

    ['jogCCWBtn', 'jogCWBtn'].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      const dir = btn.dataset.jog;

      btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
      btn.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || btn.disabled) return;
        ev.preventDefault();
        try { btn.setPointerCapture(ev.pointerId); } catch {}
        start(dir, btn);
      });
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((evt) => {
        btn.addEventListener(evt, () => { if (_activeDir === dir) stop(); });
      });
      btn.addEventListener('keydown', (ev) => {
        if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat && !btn.disabled) {
          ev.preventDefault();
          start(dir, btn);
        }
      });
      btn.addEventListener('keyup', (ev) => {
        if ((ev.key === ' ' || ev.key === 'Enter') && _activeDir === dir) {
          ev.preventDefault();
          stop();
        }
      });
    });

    window.addEventListener('blur', () => stop());
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    window.addEventListener('pagehide', () => stop(false, true));

    return { start, stop, syncStoppedAtLimit, isActive: () => !!_activeDir };
  })();

  /* ---------- Change Password Modal ---------- */
  const pwModal = document.getElementById('pwModal');
  const pwForm = document.getElementById('pwForm');
  document.getElementById('pwBtn').onclick = () => {
    document.getElementById('pwErr').textContent = '';
    UI.openModal(pwModal, document.getElementById('curPw'));
  };
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.onclick = () => UI.closeModal(b.closest('.modal-backdrop'));
  });

  pwForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const cur = document.getElementById('curPw').value;
    const n1 = document.getElementById('newPw').value;
    const n2 = document.getElementById('newPw2').value;
    const err = document.getElementById('pwErr');
    err.textContent = '';
    if (n1.length < 6) { err.textContent = 'New password must be at least 6 characters.'; return; }
    if (n1 !== n2) { err.textContent = 'New passwords do not match.'; return; }
    try {
      const res = await API.post('/api/auth/change-password', { currentPassword: cur, newPassword: n1 });
      if (res && res.token) API.setToken(res.token);
      UI.closeModal(pwModal);
      pwForm.reset();
      UI.toast('Password updated successfully.', 'ok');
    } catch (e) {
      err.textContent = e.message;
    }
  });

  /* ---------- Init ---------- */
  loadActiveTheme();
  loadConfig().then(connectWS);

  // Expose for theme.js / users.js
  window.HAM = { user, canControl };
})();
