/**
 * tuner.js - Direct serial control of the Palstar HF-Auto tuner.
 *
 * Replaces the HF-AUTO Controller UDP bridge. Speaks the tuner's native
 * binary protocol directly on the COM port (default COM4, 4800 baud 8N2).
 *
 * Protocol decoded from the HF-AUTO Controller app (MW0LGE) decoder IL, which
 * is authoritative where third-party notes (hexnoctal/hf-auto-tuner) differ:
 *
 *   Status frame — streamed continuously by the tuner, 12 bytes:
 *     [0]  0x77 frame header
 *     [1]  mode: 0=STARTUP 1=AUTO 2=MANUAL 3=BYPASS 4=SETUP
 *     [2]  frequency high byte (kHz; in STARTUP mode bytes 2-3 carry the
 *          firmware version * 100 instead)
 *     [3]  frequency low byte
 *     [4]  capacitance step
 *     [5]  bits 0-1: inductance high bits · bits 2-3: antenna port (1..3)
 *          bits 4-5: stepper-motor selection (1=IND else CAP)
 *     [6]  inductance low byte (L is 10-bit: ((b5 & 3) << 8) | b6)
 *     [7]  bits 0-4: power high bits · bit 5: peak-power display mode
 *          bits 6-7: power range (0=100W 1=250W 2=1000W 3=2500W)
 *     [8]  power low byte (watts; 13-bit: ((b7 & 0x1F) << 8) | b8)
 *     [9]  bits 0-1: VSWR high bits · upper bits: RF-present flags
 *     [10] VSWR low byte (VSWR = (((b9 & 3) << 8) | b10) / 100)
 *     [11] checksum — two's complement of the sum of bytes 0..10
 *
 *   Command frame — 4 bytes: 0x7A, mnemonic, value, checksum (same formula):
 *     mnemonic 0x31..0x33 ('1'..'3') = select antenna port (value 0x00)
 *     mnemonic 0x61 ('a') = AUTO mode   (value 0x00)
 *     mnemonic 0x62 ('b') = BYPASS mode (value 0x00)
 *     mnemonic 0x53/0x4C/0x56 ('S'/'L'/'V') = remote select/left/button-off
 *   MANUAL mode has no serial command — it is set on the front panel.
 *
 *   Set-frequency frame — 10 bytes:
 *     0x7A 0x74 0x00 0x00 + 5 ASCII digits (freq in Hz as "D8", first five
 *     digits = kHz zero-padded) + checksum over the first 9 bytes.
 *     The HF-AUTO Controller app brackets it with 'button off' (0x56) frames
 *     and sends the first frequency after connect twice (firmware quirk:
 *     the first one can recall wrong C/L values).
 */
const state = require('./state');
const { loadSerialPort, createReconnectController } = require('./serial-helper');

const FRAME_LEN = 12;
const STATUS_HEADER = 0x77;
const CMD_HEADER = 0x7a;
const MODE_NAMES = { 0: 'STARTUP', 1: 'AUTO', 2: 'MANUAL', 3: 'BYPASS', 4: 'SETUP' };
const POWER_RANGE = [100, 250, 1000, 2500];
const RF_HANGOVER_MS = 1500; // power dips (SSB/CW) shorter than this stay in the same TX session

let port = null;
let cfg = null;
let fullCfg = null;
let running = false;
let watchdog = null;
let forceModeTimer = null;
let lastData = 0;
let rxBuf = Buffer.alloc(0);
let lastFrameHex = '';
let lastFrameLog = 0;

// Peak power, held per TX session (reset when the next session starts)
let peakPower = 0;
let txActive = false;
let lastRfTime = 0;

// Frequency tracking from the radio
let lastSentKHz = 0;
let freqDebounce = null;
let firstFreqAfterConnect = true;

const reconnect = createReconnectController('tuner', () => {
  if (running && cfg && cfg.enabled) _open();
});

// ---------------------------------------------------------------------------
// Pure protocol helpers (exported for unit tests)
// ---------------------------------------------------------------------------
function checksum(buf, len) {
  let sum = 0;
  for (let i = 0; i < len; i++) sum += buf[i];
  return (-sum) & 0xff; // two's complement → all bytes incl. checksum sum to 0
}

/** Decode a checksum-verified 12-byte HF-Auto status frame into a plain object. */
function decodeStatusFrame(f) {
  if (!f || f.length < FRAME_LEN || f[0] !== STATUS_HEADER) return null;
  if (f[FRAME_LEN - 1] !== checksum(f, FRAME_LEN - 1)) return null;
  const mode = MODE_NAMES[f[1]] || 'UNKNOWN';
  const out = { mode, rawMode: f[1] };
  if (f[1] >= 1 && f[1] <= 3) {
    const antenna = (f[5] >> 2) & 0x03;
    out.frequency = ((f[2] << 8) | f[3]) / 1000; // MHz
    out.capacitance = f[4];
    out.inductance = ((f[5] & 0x03) << 8) | f[6];
    out.power = ((f[7] & 0x1f) << 8) | f[8];
    out.powerRangeLimit = POWER_RANGE[(f[7] >> 6) & 0x03];
    out.swr = (((f[9] & 0x03) << 8) | f[10]) / 100;
    if (antenna >= 1 && antenna <= 3) out.antenna = antenna;
  }
  return out;
}

/** Build a 10-byte set-frequency command frame for a frequency in Hz (0..60 MHz). */
function buildFreqFrame(hz) {
  const rounded = Math.round(Number(hz));
  if (!Number.isFinite(rounded) || rounded <= 0 || rounded >= 60e6) return null;
  const digits = String(rounded).padStart(8, '0').slice(0, 5);
  const frame = Buffer.alloc(10);
  frame[0] = CMD_HEADER;
  frame[1] = 0x74;
  frame[2] = 0x00;
  frame[3] = 0x00;
  for (let i = 0; i < 5; i++) frame[4 + i] = digits.charCodeAt(i);
  frame[9] = checksum(frame, 9);
  return frame;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
function start(config) {
  fullCfg = config || {};
  cfg = config && config.serial && config.serial.palstar_hf_auto_tuner;
  if (!cfg || !cfg.enabled) {
    console.warn('[tuner] serial.palstar_hf_auto_tuner missing or disabled in config.json — service not started');
    return;
  }
  const { SerialPort } = loadSerialPort();
  if (!SerialPort) {
    console.warn('[tuner] serialport package not available — tuner offline');
    state.update('tuner', { connected: false, online: false });
    return;
  }
  running = true;
  _open();
}

function _open() {
  const { SerialPort } = loadSerialPort();
  if (!SerialPort || !cfg) return;
  _cleanupTimers();
  rxBuf = Buffer.alloc(0);

  try {
    port = new SerialPort({
      path: cfg.serial_port || 'COM4',
      baudRate: Number(cfg.baud_rate) || 4800,
      dataBits: 8,
      parity: 'none',
      stopBits: Number(cfg.stop_bits) || 2,
      autoOpen: false
    });

    port.on('data', onData);

    port.on('error', (err) => {
      console.error('[tuner] serial error:', err.message);
      state.update('tuner', { connected: false, online: false });
    });

    port.on('close', () => {
      console.warn('[tuner] port closed');
      _cleanupTimers();
      state.update('tuner', { connected: false, online: false });
      if (running && cfg && cfg.enabled) reconnect.schedule();
    });

    port.open((err) => {
      if (err) {
        console.error('[tuner] cannot open', cfg.serial_port, '-', err.message);
        state.update('tuner', { connected: false, online: false });
        if (running && cfg && cfg.enabled) reconnect.schedule();
        return;
      }
      reconnect.reset();
      console.log(`[tuner] ${cfg.serial_port} opened at ${cfg.baud_rate || 4800} baud 8N2`);
      // The tuner's remote port expects DTR asserted before it streams status.
      port.set({ dtr: true }, () => {});
      firstFreqAfterConnect = true;
      lastSentKHz = 0;
      lastData = Date.now();
      state.update('tuner', { connected: true });
      _startWatchdog();
    });
  } catch (err) {
    console.error('[tuner] start error:', err.message);
    if (running && cfg && cfg.enabled) reconnect.schedule();
  }
}

function _cleanupTimers() {
  if (watchdog) { clearInterval(watchdog); watchdog = null; }
  if (freqDebounce) { clearTimeout(freqDebounce); freqDebounce = null; }
  if (forceModeTimer) { clearTimeout(forceModeTimer); forceModeTimer = null; }
}

function stop() {
  running = false;
  reconnect.cancel();
  _cleanupTimers();
  if (port && port.isOpen) try { port.close(); } catch {}
}

// ---------------------------------------------------------------------------
// Receive path — accumulate bytes, extract checksum-valid 12-byte frames
// ---------------------------------------------------------------------------
function onData(chunk) {
  rxBuf = Buffer.concat([rxBuf, chunk]);

  let i = 0;
  while (i <= rxBuf.length - FRAME_LEN) {
    if (rxBuf[i] !== STATUS_HEADER) { i++; continue; }
    const frame = rxBuf.subarray(i, i + FRAME_LEN);
    if (frame[FRAME_LEN - 1] === checksum(frame, FRAME_LEN - 1)) {
      parseStatusFrame(frame);
      i += FRAME_LEN;
    } else {
      i++; // header byte was data, resync on the next byte
    }
  }
  rxBuf = rxBuf.subarray(i);
  if (rxBuf.length > 256) rxBuf = rxBuf.subarray(rxBuf.length - FRAME_LEN);
}

function parseStatusFrame(f) {
  lastData = Date.now();

  if (cfg && cfg.debug_frames) {
    const hex = f.toString('hex');
    if (hex !== lastFrameHex && Date.now() - lastFrameLog > 1000) {
      console.log('[tuner] frame:', hex.replace(/../g, '$& ').trim());
      lastFrameHex = hex;
      lastFrameLog = Date.now();
    }
  }

  const decoded = decodeStatusFrame(f);
  if (!decoded) return;
  const patch = { connected: true, online: true, mode: decoded.mode };

  if (decoded.rawMode >= 1 && decoded.rawMode <= 3) {
    const now = Date.now();
    if (decoded.power > 0) {
      if (!txActive) { txActive = true; peakPower = 0; }
      if (decoded.power > peakPower) peakPower = decoded.power;
      lastRfTime = now;
    } else if (txActive && now - lastRfTime > RF_HANGOVER_MS) {
      txActive = false;
    }
    patch.frequency = decoded.frequency;
    patch.capacitance = decoded.capacitance;
    patch.inductance = decoded.inductance;
    patch.power = decoded.power;
    patch.peakPower = peakPower;
    patch.powerRangeLimit = decoded.powerRangeLimit;
    patch.swr = decoded.swr;
    if (decoded.antenna) patch.antenna = decoded.antenna;
  }

  state.update('tuner', patch);
}

function _startWatchdog() {
  if (watchdog) clearInterval(watchdog);
  const timeout = ((cfg && cfg.watchdog_timeout_sec) || 10) * 1000;
  watchdog = setInterval(() => {
    if (Date.now() - lastData > timeout) {
      state.update('tuner', { online: false });
    }
  }, 5000);
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
function _isReady() {
  return !!(port && port.isOpen && state.get().tuner.online);
}

function _write(frame) {
  if (!port || !port.isOpen) return false;
  port.write(frame, (err) => {
    if (err) console.warn('[tuner] write error:', err.message);
  });
  return true;
}

function _sendCmd(mnemonic, value = 0) {
  const frame = Buffer.from([CMD_HEADER, mnemonic, value, 0]);
  frame[3] = checksum(frame, 3);
  return _write(frame);
}

function _antennaRulesEnabled() {
  const auto = fullCfg && fullCfg.automation && fullCfg.automation.tuner_antenna_rules;
  return !auto || auto.enabled !== false;
}

/** Select antenna port 1-3, then apply any configured force_mode rule (cancelling any prior timer). */
function selectAntenna(n) {
  const num = Number(n);
  if (!Number.isInteger(num) || num < 1 || num > 3) {
    return { ok: false, error: 'antenna must be 1, 2, or 3' };
  }
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'Palstar HF-Auto Tuner is offline — command not sent.' };
  }
  if (forceModeTimer) { clearTimeout(forceModeTimer); forceModeTimer = null; }
  _sendCmd(0x30 + num); // ASCII '1'..'3'
  state.update('tuner', { antenna: num });
  const rule = cfg && cfg.antenna_rules && cfg.antenna_rules[String(num)];
  if (_antennaRulesEnabled() && rule && rule.force_mode) {
    // Give the tuner time to finish the relay switch before the mode change.
    const modeToApply = rule.force_mode;
    forceModeTimer = setTimeout(() => {
      forceModeTimer = null;
      setMode(modeToApply);
    }, 800);
  }
  return { ok: true, antenna: num };
}

/** Set operating mode: 'AUTO' or 'BYPASS' (MANUAL is front-panel only). */
function setMode(mode) {
  const m = String(mode || '').toUpperCase();
  if (m !== 'AUTO' && m !== 'BYPASS') {
    return { ok: false, error: 'mode must be BYPASS or AUTO' };
  }
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'Palstar HF-Auto Tuner is offline — command not sent.' };
  }
  if (forceModeTimer) { clearTimeout(forceModeTimer); forceModeTimer = null; }
  _sendCmd(m === 'AUTO' ? 0x61 : 0x62);
  state.update('tuner', { mode: m });
  return { ok: true, mode: m };
}

/**
 * Send the operating frequency so the tuner can recall stored C/L before TX.
 */
function setFrequency(hz) {
  const frame = buildFreqFrame(hz);
  if (!frame) return null;
  const t = state.get().tuner;
  if (t.mode === 'SETUP' || t.mode === 'STARTUP') return null;

  const sendOnce = () => {
    _sendCmd(0x56); // 'V' — button off
    _write(frame);
    _sendCmd(0x56);
  };
  sendOnce();
  if (firstFreqAfterConnect) {
    firstFreqAfterConnect = false;
    setTimeout(sendOnce, 150);
  }
  const rounded = Math.round(Number(hz));
  console.log(`[tuner] sent freq ${(rounded / 1e6).toFixed(3)} MHz`);
  return rounded;
}

/** Debounced frequency feed from the FlexRadio active slice (MHz). */
function notifyFrequencyMHz(mhz) {
  if (!cfg || !cfg.enabled || cfg.send_frequency === false) return;
  if (!port || !port.isOpen) return;
  const kHz = Math.round(Number(mhz) * 1000);
  if (!Number.isFinite(kHz) || kHz <= 0 || kHz === lastSentKHz) return;
  if (freqDebounce) clearTimeout(freqDebounce);
  freqDebounce = setTimeout(() => {
    freqDebounce = null;
    lastSentKHz = kHz;
    setFrequency(kHz * 1000);
  }, 400);
}

module.exports = {
  start, stop, selectAntenna, setMode, setFrequency, notifyFrequencyMHz,
  checksum, decodeStatusFrame, buildFreqFrame
};
