/**
 * serial.js - Palstar LA-1K amplifier control over a serial port (default COM7).
 *
 * Uses `serial-helper.js` to lazy-load `serialport` so the app still runs
 * (in explicit simulation mode) on machines where native bindings are absent.
 *
 * Protocol (Palstar LA-1K firmware 1.09E, 9600 8N1):
 *   poll:      AR1;\r\n   (poll status, ~1/sec)
 *   operate:   AM1;\r\n
 *   standby:   AM2;\r\n
 *   antenna:   AA{1|2|3};\r\n
 *   Response is a ';'-delimited 15-field record terminated by '\r'.
 */
const state = require('./state');
const { loadSerialPort, createReconnectController } = require('./serial-helper');

const DATA_TIMEOUT_MS = 5000; // mark offline after 5 s of silence

let port = null;
let pollTimer = null;
let watchdogTimer = null;
let cfg = null;
let running = false;
let buffer = '';
let lastLoggedSig = '';
let lastDataMs = 0;

const reconnect = createReconnectController('serial', () => {
  if (running && cfg && cfg.enabled) open();
});

function start(config) {
  cfg = config && config.serial && config.serial.palstar_la1k_amp;
  if (!cfg || !cfg.enabled) {
    console.log('[serial] Palstar amp disabled in config.');
    return;
  }
  const { SerialPort } = loadSerialPort();
  if (!SerialPort) {
    console.warn('[serial] serialport package not available — amp running in SIMULATION mode.');
    state.update('amp', { connected: false, status: 'sim' });
    return;
  }
  running = true;
  open();
}

function open() {
  const { SerialPort } = loadSerialPort();
  if (!SerialPort || !cfg) return;
  _cleanupTimers();
  buffer = '';

  try {
    port = new SerialPort({
      path: cfg.serial_port,
      baudRate: Number(cfg.baud_rate) || 9600,
      dataBits: cfg.data_bits || 8,
      parity: cfg.parity || 'none',
      stopBits: cfg.stop_bits || 1,
      autoOpen: false
    });

    port.open((err) => {
      if (err) {
        console.warn(`[serial] Could not open ${cfg.serial_port}: ${err.message}`);
        state.update('amp', { connected: false });
        if (running && cfg && cfg.enabled) reconnect.schedule();
        return;
      }
      reconnect.reset();
      console.log(`[serial] Opened ${cfg.serial_port} @ ${cfg.baud_rate}`);
      lastDataMs = Date.now();
      state.update('amp', { connected: true, status: '' });
      startPolling();
      startWatchdog();
    });

    port.on('data', (data) => {
      buffer += data.toString('utf8');
      // Record terminator is CR/LF; fields within the record are ';'-delimited.
      let m;
      while ((m = buffer.match(/[\r\n]/))) {
        const line = buffer.slice(0, m.index).trim();
        buffer = buffer.slice(m.index + 1);
        if (line) parseResponse(line);
      }
      if (buffer.length > 500) {
        console.warn('[serial] rx buffer overflow without terminator, clearing:', JSON.stringify(buffer.slice(0, 120)));
        buffer = '';
      }
    });

    port.on('close', () => {
      _cleanupTimers();
      state.update('amp', { connected: false });
      if (running && cfg && cfg.enabled) reconnect.schedule();
    });
    port.on('error', (e) => console.warn('[serial] error:', e.message));
  } catch (err) {
    console.warn('[serial] open failed:', err.message);
    if (running && cfg && cfg.enabled) reconnect.schedule();
  }
}

function _cleanupTimers() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
}

function startWatchdog() {
  if (watchdogTimer) clearInterval(watchdogTimer);
  watchdogTimer = setInterval(() => {
    const stale = Date.now() - lastDataMs > DATA_TIMEOUT_MS;
    const cur = state.get().amp || {};
    if (stale && cur.connected) {
      console.log('[serial] no data from amp — marking offline');
      state.update('amp', { connected: false });
    } else if (!stale && !cur.connected && port && port.isOpen) {
      console.log('[serial] amp data resumed — marking online');
      state.update('amp', { connected: true });
    }
  }, 1000);
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  const interval = ((cfg.protocol && cfg.protocol.poll_interval_sec) || 1) * 1000;
  pollTimer = setInterval(() => write(cfg.protocol && cfg.protocol.poll_command), interval);
}

/** Ham band name from a frequency in MHz (covers band edges generously). */
function bandFromMHz(mhz) {
  if (!mhz) return '';
  const bands = [
    [1.7, 2.1, '160M'], [3.4, 4.1, '80M'], [5.2, 5.5, '60M'],
    [6.9, 7.4, '40M'], [10.0, 10.2, '30M'], [13.9, 14.4, '20M'],
    [18.0, 18.2, '17M'], [20.9, 21.5, '15M'], [24.8, 25.0, '12M'],
    [27.9, 29.8, '10M'], [49.9, 54.1, '6M']
  ];
  const hit = bands.find(([lo, hi]) => mhz >= lo && mhz <= hi);
  return hit ? hit[2] : '';
}

/**
 * Pure parser for the LA-1K ';'-delimited 15-field status record (firmware 1.09E):
 *   0  AD14294   "AD" + frequency in kHz   -> 14.294 MHz
 *   1  2         mode echo (1=operate, 2=standby)
 *   2  000       forward power (watts)
 *   8  025       temperature (°C)
 *   10 0         key status (0=Unkeyed ...)
 *   12 1         stays "1" — antenna is NOT read from this record
 *   13 |/-\      activity spinner (ignored)
 *   14 1.09E     firmware version
 */
function parseStatusRecord(line, options = {}) {
  const f = String(line || '').split(';').map((s) => s.trim());
  if (f.length < 13) return null;
  const keyCodes = options.key_status_codes || {};
  const freqMHz = (parseInt(String(f[0]).replace(/\D/g, ''), 10) || 0) / 1000;
  const fwd = parseInt(f[2], 10) || 0;
  const tempC = parseInt(f[8], 10) || 0;
  const keyCode = f[10];

  const patch = {
    frequency: freqMHz,
    band: bandFromMHz(freqMHz),
    fwdPower: fwd,
    temperature: options.temperature_in === 'F' ? tempC : Math.round((tempC * 9) / 5 + 32),
    keyStatus: keyCodes[keyCode] || 'Unkeyed'
  };
  // Sync front-panel or fault-induced mode changes from field 1 (1=operate, 2=standby).
  if (f[1] === '1') patch.mode = 'operate';
  else if (f[1] === '2') patch.mode = 'standby';

  return { fields: f, patch };
}

function parseResponse(line) {
  lastDataMs = Date.now();
  const proto = (cfg && cfg.protocol) || {};
  const parsed = parseStatusRecord(line, {
    key_status_codes: proto.key_status_codes,
    temperature_in: cfg && cfg.temperature_in
  });
  if (!parsed) return;

  if (cfg && cfg.debug_raw) {
    const sig = parsed.fields.filter((_, i) => i !== 13).join(';');
    if (sig !== lastLoggedSig) {
      console.log(`[serial] rx record (${parsed.fields.length} fields):`, JSON.stringify(parsed.fields));
      lastLoggedSig = sig;
    }
  }
  state.update('amp', parsed.patch);
}

function write(command) {
  if (port && port.isOpen && command) {
    port.write(command);
    return true;
  }
  return false;
}

function _isControllable() {
  const cur = state.get().amp || {};
  return cur.status === 'sim' || !!(port && port.isOpen && cur.connected);
}

/* ---- Public control API (called by REST routes) ---- */
function setMode(mode) {
  const m = mode === 'operate' ? 'operate' : 'standby';
  if (!_isControllable()) {
    return { ok: false, offline: true, error: 'Palstar LA-1K Amp is offline — check Amp Power or COM7.' };
  }
  const proto = cfg && cfg.protocol;
  if (state.get().amp.status !== 'sim') {
    write(m === 'operate' ? (proto && proto.operate_command) : (proto && proto.standby_command));
  }
  state.update('amp', { mode: m });
  return { ok: true, mode: m };
}

function selectAntenna(n) {
  const ant = Number(n);
  if (!Number.isInteger(ant) || ant < 1 || ant > 3) {
    return { ok: false, error: 'antenna must be 1, 2, or 3' };
  }
  if (!_isControllable()) {
    return { ok: false, offline: true, error: 'Palstar LA-1K Amp is offline — check Amp Power or COM7.' };
  }
  const proto = cfg && cfg.protocol;
  if (state.get().amp.status !== 'sim' && proto && proto.antenna_select_command) {
    write(proto.antenna_select_command.replace('{n}', String(ant)));
  }
  state.update('amp', { antenna: ant });
  return { ok: true, antenna: ant };
}

function setFrequency(khz) {
  const proto = cfg && cfg.protocol;
  if (!proto || !proto.frequency_command) return;
  const k = Math.round(khz);
  if (!Number.isFinite(k) || k <= 0) return;
  const cmd = proto.frequency_command
    .replace('{freq_khz}', String(k))
    .replace('{freq_mhz}', (k / 1000).toFixed(3))
    .replace('{freq_hz_11}', String(k * 1000).padStart(11, '0'))
    .replace('{freq_padded_8}', String(k).padStart(8, '0'));
  write(cmd);
}

let lastFreqKHz = 0;
let freqDebounce = null;
function notifyFrequencyMHz(mhz) {
  if (!cfg || !cfg.enabled || !cfg.send_frequency) return;
  if (!port || !port.isOpen) return;
  const kHz = Math.round(Number(mhz) * 1000);
  if (!Number.isFinite(kHz) || kHz <= 0 || kHz === lastFreqKHz) return;
  if (freqDebounce) clearTimeout(freqDebounce);
  freqDebounce = setTimeout(() => {
    freqDebounce = null;
    lastFreqKHz = kHz;
    setFrequency(kHz);
  }, 400);
}

function stop() {
  running = false;
  reconnect.cancel();
  _cleanupTimers();
  if (freqDebounce) { clearTimeout(freqDebounce); freqDebounce = null; }
  if (port && port.isOpen) try { port.close(); } catch {}
}

module.exports = {
  start, stop, setMode, selectAntenna, setFrequency, notifyFrequencyMHz,
  bandFromMHz, parseStatusRecord
};
