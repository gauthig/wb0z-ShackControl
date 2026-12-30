/**
 * flexradio.js - FlexRadio 8600 (SmartSDR) integration.
 *
 * Connection model:
 *   1. Discover the radio via VITA-49 broadcast on UDP 4992 (or connect to a
 *      manually configured host).
 *   2. Open a TCP command channel to port 4992 (newline-delimited protocol,
 *      with TCP keepalive + staleness reconnect).
 *   3. Bind a local UDP socket for the realtime VITA-49 data/meter stream and
 *      register it with `client udpport <port>`.
 *   4. Parse `#`-delimited meter definitions and batch VITA-49 0x8002 meter
 *      values once per packet into central state.
 */
const dgram = require('dgram');
const net = require('net');
const state = require('./state');

const MAX_TCP_BUFFER = 65536;

let cfg = null;
let fullCfg = null;
let running = false;
let discoverySock = null;
let meterSock = null;        // UDP socket that receives VITA-49 meter/data stream
let meterUdpPort = 0;        // local port the radio streams meters to
let tcpClient = null;
let reconnectTimer = null;
let watchdog = null;
let radioHost = null;
let lastActivityMs = 0;      // kept internal to avoid broadcasting per-packet timestamps
let meterDefs = {};          // meter_id -> { src, num, nam, unit, topic }

/**
 * Meter routing table - mirrors the Node-RED "Flex Meters" switch (10 meters).
 *   watts:true -> value is in dBm, convert to Watts for display.
 */
const METER_ROUTES = [
  { re: /RAD\/[^/\n]+\/MAINFAN/i,   key: 'fan_rpm' },
  { re: /TX-\/3\/SWR/i,             key: 'swr' },
  { re: /TX-\/1\/FWDPWR/i,          key: 'fwd_power', watts: true },
  { re: /TX-\/[^/\n]+\/PATEMP/i,    key: 'pa_temp' },
  { re: /COD-\/[^/\n]+\/MICPEAK/i,  key: 'mic_peak' },
  { re: /COD-\/[^/\n]+\/COMPPEAK/i, key: 'comp_peak' },
  { re: /COD-\/[^/\n]+\/GAIN/i,     key: 'gain' },
  { re: /COD-\/[^/\n]+\/SC_MIC1/i,  key: 'sc_mic' },
  { re: /RAD\/300\/PACURRENT/i,     key: 'pa_current' },
  { re: /RAD\/334\/\+13\.8A/i,      key: 'pa_volts' }
];

function start(config) {
  fullCfg = config || {};
  cfg = config && config.flexradio;
  if (!cfg || !cfg.enabled) { console.log('[flex] disabled in config.'); return; }
  running = true;

  if (cfg.host_mode === 'manual' && cfg.host) {
    radioHost = cfg.host;
    console.log(`[flex] manual host mode -> ${radioHost}`);
    connectTCP(radioHost);
  } else {
    startDiscovery();
  }
  startWatchdog();
}

/** Listen for FlexRadio VITA-49 discovery packets on UDP 4992. */
function startDiscovery() {
  try {
    discoverySock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    discoverySock.on('message', (msg, rinfo) => {
      lastActivityMs = Date.now();
      state.update('flexradio', { radioLinkOK: true });
      if (!radioHost) {
        radioHost = rinfo.address;
        console.log(`[flex] discovered radio at ${radioHost}`);
        connectTCP(radioHost);
      }
    });
    discoverySock.on('error', (e) => console.warn('[flex] discovery error:', e.message));
    discoverySock.bind(cfg.discovery_port || 4992, () => {
      console.log(`[flex] listening for discovery on ${cfg.discovery_port || 4992}`);
    });
  } catch (err) {
    console.warn('[flex] discovery failed:', err.message);
  }
}

function setupMeterSocket(cb) {
  if (meterSock && meterUdpPort) { cb(meterUdpPort); return; }
  try {
    meterSock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    meterSock.on('message', (msg) => {
      lastActivityMs = Date.now();
      try { decodeVitaPacket(msg); }
      catch (e) { console.warn('[flex][meter] VITA decode error:', e.message); }
    });
    meterSock.on('error', (e) => console.warn('[flex][meter] UDP socket error:', e.message));
    meterSock.bind(0, () => {
      meterUdpPort = meterSock.address().port;
      console.log(`[flex][meter] UDP meter stream socket bound on local port ${meterUdpPort}`);
      cb(meterUdpPort);
    });
  } catch (err) {
    console.warn('[flex][meter] failed to bind meter UDP socket:', err.message);
    cb(0);
  }
}

function _scheduleReconnect() {
  if (reconnectTimer || !running || !radioHost) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (running && radioHost) connectTCP(radioHost);
  }, 5000);
}

function connectTCP(host) {
  if (!running) return;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  // Clear stale meter definitions so reconnect re-registers fresh meter IDs.
  meterDefs = {};

  try {
    const client = net.createConnection({ host, port: cfg.tcp_port || 4992 }, () => {
      console.log(`[flex] TCP connected to ${host}:${cfg.tcp_port || 4992}`);
      client.setKeepAlive(true, 10000);
      lastActivityMs = Date.now();
      state.update('flexradio', { connected: true, radioLinkOK: true });

      setupMeterSocket((port) => {
        if (port) {
          console.log(`[flex] registering UDP meter port with radio: client udpport ${port}`);
          sendCommand(`client udpport ${port}`);
        } else {
          console.warn('[flex] no UDP meter port available - meter values will not stream.');
        }
        const subs = cfg.subscriptions || [];
        console.log(`[flex] sending ${subs.length} subscription command(s): ${subs.join(', ')}`);
        subs.forEach((sub) => {
          sendCommand(sub.replace('{Client_ID}', state.get().flexradio.clientName || '0'));
        });
      });
    });
    tcpClient = client;

    let buf = '';
    client.on('data', (data) => {
      lastActivityMs = Date.now();
      buf += data.toString('utf8');
      if (buf.length > MAX_TCP_BUFFER) {
        console.warn('[flex] TCP line buffer overflow — resetting');
        buf = '';
        return;
      }
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line) handleLine(line);
      }
    });
    client.on('error', (e) => console.warn('[flex] tcp error:', e.message));
    client.on('close', () => {
      console.warn('[flex] TCP connection closed - will retry in 5s.');
      if (tcpClient === client) tcpClient = null;
      state.update('flexradio', { connected: false, radioLinkOK: false });
      _scheduleReconnect();
    });
  } catch (err) {
    console.warn('[flex] tcp connect failed:', err.message);
    _scheduleReconnect();
  }
}

let cmdSeq = 1;
function sendCommand(cmd) {
  if (tcpClient && !tcpClient.destroyed) {
    tcpClient.write(`C${cmdSeq++}|${cmd}\n`);
    return true;
  }
  return false;
}

/**
 * Parse a status/meter line from the TCP command stream.
 */
function handleLine(line) {
  if (/\|meter\s/i.test(line) || /^meter\s/i.test(line)) {
    parseMeterDefs(line);
    return;
  }
  // Slice updates
  const sliceMatch = line.match(/slice (\d+) (.+)/);
  if (sliceMatch) {
    const idx = parseInt(sliceMatch[1], 10);
    const key = ['A', 'B', 'C', 'D'][idx];
    if (key) {
      const props = parseKeyVals(sliceMatch[2]);
      const patch = {};
      if (props.RF_frequency) patch.freq = parseFloat(props.RF_frequency);
      if (props.mode) patch.mode = props.mode;
      if (props.active !== undefined) patch.active = parseInt(props.active, 10);
      if (props.filter_lo !== undefined) patch.filter_lo = parseFloat(props.filter_lo);
      if (props.filter_hi !== undefined) patch.filter_hi = parseFloat(props.filter_hi);
      const topPatch = { slices: { [key]: patch } };
      if (props.active === '1') topPatch.activeSlice = key;
      state.update('flexradio', topPatch);
    }
    return;
  }
  // TX status object: bare `lo`/`hi`, `state=`, and `rfpower=` readback.
  if (/(^|\|)transmit\s/i.test(line)) {
    const txProps = parseHashKeyVals(line);
    const txPatch = {};
    if (txProps.state) txPatch.txStatus = txProps.state.toUpperCase();
    if (txProps.lo !== undefined) txPatch.tx_filter_lo = parseFloat(txProps.lo);
    if (txProps.hi !== undefined) txPatch.tx_filter_hi = parseFloat(txProps.hi);
    if (txProps.rfpower !== undefined) {
      const pwr = parseInt(txProps.rfpower, 10);
      if (Number.isFinite(pwr)) txPatch.rfpower = pwr;
    }
    if (Object.keys(txPatch).length) state.update('flexradio', txPatch);
    return;
  }
  // APD (Adaptive Pre-Distortion)
  if (/\bapd\b/i.test(line) || /\bapd_status=/i.test(line)) {
    const patch = {};
    const mRep = line.match(/\bapd_status=(\w+)/i);
    if (mRep) patch.reported = mRep[1].toLowerCase();
    const mEn = line.match(/(?:^|\s)enable=(\d)/i);
    if (mEn) patch.enable = parseInt(mEn[1], 10);
    const mEq = line.match(/\bequalizer_active=(\d)/i);
    if (mEq) patch.equalizer_active = parseInt(mEq[1], 10);
    const mCfg = line.match(/\bconfigurable=(\d)/i);
    if (mCfg) patch.configurable = parseInt(mCfg[1], 10);
    if (Object.keys(patch).length) {
      state.update('flexradio', { apd: patch });
      const apd = state.get().flexradio.apd;
      let status;
      if (!apd.enable) status = 'off';
      else if (apd.reported === 'calibrating' || apd.reported === 'calibrated') status = apd.reported;
      else status = apd.equalizer_active ? 'calibrated' : 'calibrating';
      if (status !== apd.status) state.update('flexradio', { apd: { status } });
    }
  }
}

/** Parse `#`- or space-delimited meter definitions into meterDefs. */
function parseMeterDefs(line, targetMap = meterDefs) {
  const re = /(\d+)\.(\w+)=([^\s#]*)/g;
  const touched = new Set();
  let m;
  while ((m = re.exec(line)) !== null) {
    const id = m[1];
    const field = m[2].toLowerCase();
    const value = m[3];
    if (!targetMap[id]) targetMap[id] = {};
    targetMap[id][field] = value;
    touched.add(id);
  }
  touched.forEach((id) => {
    const d = targetMap[id];
    if (d.src && d.num !== undefined && d.nam) {
      d.topic = `${d.src}/${d.num}/${d.nam}`;
    }
    if (cfg && cfg.debug_meters) {
      console.log(`[flex][meter] definition: id=${id} topic=${d.topic || '(incomplete)'} unit=${d.unit || '?'}`);
    }
  });
  return targetMap;
}

function parseKeyVals(str) {
  const out = {};
  str.split(/\s+/).forEach((kv) => {
    const i = kv.indexOf('=');
    if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1);
  });
  return out;
}

function parseHashKeyVals(str) {
  const out = {};
  const re = /([A-Za-z_]\w*)=([^\s#]*)/g;
  let m;
  while ((m = re.exec(str)) !== null) out[m[1]] = m[2];
  return out;
}

function dbmToWatts(dbm) {
  return Math.pow(10, (dbm - 30) / 10);
}

function scaleMeter(raw, unit) {
  const u = (unit || '').toLowerCase();
  if (u.includes('dbm') || u.includes('dbfs') || u === 'swr' || u === 'db') return raw / 128;
  if (u.includes('volt') || u.includes('amp')) return raw / 1024;
  if (u.includes('deg')) return raw / 64;
  if (u.includes('rpm') || u.includes('percent')) return raw;
  return raw / 128;
}

function decodeVitaPacket(buf, defs = meterDefs) {
  if (!buf || buf.length < 8) return null;
  const header = buf.readUInt32BE(0);
  const ptype = (header >>> 28) & 0xF;
  const hasClass = (header >>> 27) & 0x1;
  const hasTrailer = (header >>> 26) & 0x1;
  const tsi = (header >>> 22) & 0x3;
  const tsf = (header >>> 20) & 0x3;
  const sizeWords = header & 0xFFFF;

  let off = 4;
  if (ptype === 1 || ptype === 3 || ptype === 4 || ptype === 5) off += 4;

  let classCode = null;
  if (hasClass) {
    if (off + 8 > buf.length) return null;
    classCode = buf.readUInt32BE(off + 4) & 0xFFFF;
    off += 8;
  }
  if (tsi) off += 4;
  if (tsf) off += 8;

  if (classCode !== 0x8002) return null;

  let end = sizeWords > 0 ? Math.min(buf.length, sizeWords * 4) : buf.length;
  if (hasTrailer) end -= 4;

  return decodeMeterPayload(buf, off, end, defs);
}

/** Decode all (uint16 id, int16 raw) pairs and emit ONE batched state update per packet. */
function decodeMeterPayload(buf, start, end, defs = meterDefs) {
  const metersPatch = {};
  let hasPatch = false;
  for (let p = start; p + 4 <= end; p += 4) {
    const id = buf.readUInt16BE(p);
    const raw = buf.readInt16BE(p + 2);
    const def = defs[id];
    if (!def) continue;
    const topic = def.topic || `${def.src}/${def.num}/${def.nam}`;
    const route = METER_ROUTES.find((r) => r.re.test(topic));
    if (!route) continue;
    const scaled = scaleMeter(raw, def.unit);
    let out = route.watts ? dbmToWatts(scaled) : scaled;
    out = Math.round(out * 100) / 100;
    metersPatch[route.key] = out;
    hasPatch = true;
    if (cfg && cfg.debug_meters) {
      console.log(`[flex][meter] ${route.key} <- ${out} (topic=${topic})`);
    }
  }
  if (hasPatch) state.update('flexradio', { meters: metersPatch });
  return hasPatch ? metersPatch : null;
}

function startWatchdog() {
  if (watchdog) clearInterval(watchdog);
  const interval = ((cfg && cfg.watchdog_interval_sec) || 5) * 1000;
  const stale = (cfg && cfg.staleness_timeout_ms) || 15000;
  watchdog = setInterval(() => {
    const f = state.get().flexradio;
    if (lastActivityMs && Date.now() - lastActivityMs > stale) {
      if (f.radioLinkOK) state.update('flexradio', { radioLinkOK: false });
      // Tear down half-open TCP sockets so `close` triggers reconnect.
      if (tcpClient && !tcpClient.destroyed) {
        console.warn('[flex] radio link stale — destroying TCP socket to reconnect');
        try { tcpClient.destroy(); } catch {}
      }
    }
  }, interval);
}

function _isAmpLimitingEnabled() {
  const auto = fullCfg && fullCfg.automation && fullCfg.automation.amp_rf_power_limiting;
  return !auto || auto.enabled !== false;
}

function _isReady() {
  return !!(tcpClient && !tcpClient.destroyed);
}

/* ---- Control API ---- */
function setRfPower(percent) {
  const num = Number(percent);
  if (!Number.isFinite(num)) return { ok: false, error: 'value must be a number between 0 and 100' };
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'FlexRadio 8600 is offline — command not sent.' };
  }
  let p = Math.max(0, Math.min(100, Math.round(num)));
  let clamped = false;
  let maxAllowed = 100;
  let warning = null;

  const amp = state.get().amp || {};
  const ai = cfg && cfg.amp_integration;
  if (_isAmpLimitingEnabled() && ai && Number.isFinite(Number(ai.max_rf_power_with_amp)) &&
      amp.connected && amp.mode === 'operate') {
    maxAllowed = Math.max(0, Math.min(100, Math.round(Number(ai.max_rf_power_with_amp))));
    if (p > maxAllowed) {
      p = maxAllowed;
      clamped = true;
      warning = `RF drive limited to ${maxAllowed} W while Palstar LA-1K is in Operate mode.`;
    }
  }

  sendCommand(`transmit set rfpower=${p}`);
  state.update('flexradio', { rfpower: p });
  return { ok: true, rfpower: p, clamped, maxAllowed, warning };
}

function toggleApd(enable) {
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'FlexRadio 8600 is offline — command not sent.' };
  }
  const en = !!enable;
  sendCommand(`apd enable=${en ? 1 : 0}`);
  if (en) {
    const apd = state.get().flexradio.apd;
    state.update('flexradio', { apd: { enable: 1, status: apd.equalizer_active ? 'calibrated' : 'calibrating' } });
  } else {
    state.update('flexradio', { apd: { enable: 0, status: 'off' } });
  }
  return { ok: true, enable: en };
}

/**
 * Apply amp RF-power-limiting rule when the amp operate/standby mode changes.
 * Safe when FlexRadio is disabled or offline (returns null without crashing).
 */
function applyAmpRfRule(ampMode) {
  if (!cfg || !cfg.amp_integration || !_isAmpLimitingEnabled()) return null;
  if (!_isReady()) return null;
  const ai = cfg.amp_integration;
  const target = ampMode === 'operate' ? ai.amp_on_rf_power : ai.amp_off_rf_power;
  if (!Number.isFinite(Number(target))) return null;
  const p = Math.max(0, Math.min(100, Math.round(Number(target))));
  sendCommand(`transmit set rfpower=${p}`);
  state.update('flexradio', { rfpower: p });
  return p;
}

function stop() {
  running = false;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (watchdog) { clearInterval(watchdog); watchdog = null; }
  if (discoverySock) try { discoverySock.close(); } catch {}
  if (meterSock) try { meterSock.close(); } catch {}
  if (tcpClient) try { tcpClient.destroy(); } catch {}
  discoverySock = null;
  meterSock = null;
  tcpClient = null;
  meterUdpPort = 0;
}

module.exports = {
  start, stop, setRfPower, toggleApd, applyAmpRfRule,
  handleLine, parseMeterDefs, parseHashKeyVals, scaleMeter, dbmToWatts, decodeVitaPacket
};
