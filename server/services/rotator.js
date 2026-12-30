/**
 * rotator.js - Direct serial control of the Yaesu G-800DXA via EA4TX ERC-Mini.
 *
 * Replaces the PST Rotator UDP bridge. Speaks Yaesu GS-232B directly on the
 * COM port that the ERC-Mini listens on (default COM5, 9600 8N1).
 *
 * Protocol summary (all commands terminated with CR only, no LF):
 *   C2\r   → AZ=aaa  EL=eee\r\n   query azimuth+elevation (GS-232B mode)
 *   Maaa\r → \r                    go to azimuth aaa
 *   R\r    → \r                    rotate CW continuously
 *   L\r    → \r                    rotate CCW continuously
 *   A\r    → \r                    stop all movement
 */
const state = require('./state');
const { loadSerialPort, createReconnectController } = require('./serial-helper');

const POLL_INTERVAL_MS = 2000;
const DATA_TIMEOUT_MS = 8000;
const JOG_WATCHDOG_MS = 2000;
const ARRIVAL_TOLERANCE_DEG = 2;

let port = null;
let cfg = null;
let running = false;
let pollTimer = null;
let dataWatchdog = null;
let jogWatchdog = null;
let jogging = false;
let jogDir = null; // 'cw' | 'ccw' | null
let lastDataMs = 0;
let lastAzimuth = null;
let unchangedPolls = 0;
let targetSetAt = 0;

const reconnect = createReconnectController('rotator', () => {
  if (running && cfg && cfg.enabled) _open();
});

// ---------------------------------------------------------------------------
// Parsing & state logic (pure helpers exported for unit testing)
// ---------------------------------------------------------------------------
/** Parse GS-232B ("AZ=071  EL=000") or GS-232A ("+0071") azimuth reply. */
function parseAzimuthLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return null;
  const m = trimmed.match(/AZ=(\d+)/i) || trimmed.match(/\+0(\d{3})/);
  if (!m) return null;
  const az = parseInt(m[1], 10);
  return Number.isFinite(az) ? az : null;
}

/** True when active jog has reached the travel limit in its current direction. */
function isAtJogBoundary(dir, az) {
  return (dir === 'ccw' && az <= 0) || (dir === 'cw' && az >= 360);
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
function start(config) {
  cfg = config && config.serial && config.serial.erc_mini_rotator;
  if (!cfg || !cfg.enabled) {
    console.warn('[rotator] serial.erc_mini_rotator missing or disabled in config.json — service not started');
    return;
  }
  const { SerialPort, ReadlineParser } = loadSerialPort();
  if (!SerialPort || !ReadlineParser) {
    console.warn('[rotator] serialport package not available — rotator offline');
    state.update('rotator', { connected: false, moving: false });
    return;
  }
  running = true;
  _open();
}

function _open() {
  const { SerialPort, ReadlineParser } = loadSerialPort();
  if (!SerialPort || !ReadlineParser || !cfg) return;
  _cleanupTimers();

  try {
    port = new SerialPort({
      path: cfg.serial_port || 'COM5',
      baudRate: Number(cfg.baud_rate) || 9600,
      dataBits: 8,
      parity: 'none',
      stopBits: 1,
      autoOpen: false
    });

    // ERC-Mini terminates lines with CR only (\r), not CRLF.
    const parser = port.pipe(new ReadlineParser({ delimiter: '\r' }));

    parser.on('data', (line) => {
      const trimmed = line.trim();
      const az = parseAzimuthLine(trimmed);
      if (az === null) {
        if (trimmed && cfg.debug_raw) console.log('[rotator] rx:', JSON.stringify(trimmed));
        return;
      }
      lastDataMs = Date.now();
      if (cfg.debug_raw || az !== lastAzimuth) {
        console.log(`[rotator] az=${az}°`);
      }

      const moved = lastAzimuth !== null && az !== lastAzimuth;
      lastAzimuth = az;
      state.update('rotator', { azimuth: az, connected: true });

      // Hard-stop ONLY when moving into a boundary (never block CW away from 0° or CCW away from 360°).
      if (jogging && isAtJogBoundary(jogDir, az)) {
        console.log(`[rotator] reached ${az}° boundary while jogging ${jogDir} — stopping`);
        stopRotator();
        return;
      }

      // Arrival detection for Go-to-Azimuth (`Maaa\r`): clear `moving` when within
      // tolerance or after 2 unchanged polls once movement has had time to start.
      const cur = state.get().rotator;
      if (!jogging && cur.moving && cur.target != null) {
        const nearTarget = Math.abs(az - cur.target) <= ARRIVAL_TOLERANCE_DEG;
        if (moved) {
          unchangedPolls = 0;
        } else if (Date.now() - targetSetAt >= POLL_INTERVAL_MS) {
          unchangedPolls++;
        }
        if (nearTarget || unchangedPolls >= 2) {
          unchangedPolls = 0;
          state.update('rotator', { moving: false, target: null });
        }
      }
    });

    port.on('error', (err) => {
      console.error('[rotator] serial error:', err.message);
      state.update('rotator', { connected: false, moving: false });
    });

    port.on('close', () => {
      console.warn('[rotator] port closed');
      _cleanupTimers();
      jogging = false;
      jogDir = null;
      state.update('rotator', { connected: false, moving: false });
      if (running && cfg && cfg.enabled) reconnect.schedule();
    });

    port.open((err) => {
      if (err) {
        console.error('[rotator] cannot open', cfg.serial_port, '-', err.message);
        state.update('rotator', { connected: false, moving: false });
        if (running && cfg && cfg.enabled) reconnect.schedule();
        return;
      }
      reconnect.reset();
      lastDataMs = Date.now();
      console.log(`[rotator] ${cfg.serial_port} opened at ${cfg.baud_rate || 9600} baud`);
      state.update('rotator', { connected: true });
      _startPoll();
      _startDataWatchdog();
    });
  } catch (err) {
    console.error('[rotator] start error:', err.message);
    if (running && cfg && cfg.enabled) reconnect.schedule();
  }
}

function _cleanupTimers() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (dataWatchdog) { clearInterval(dataWatchdog); dataWatchdog = null; }
  _clearWatchdog();
}

function stop() {
  running = false;
  reconnect.cancel();
  _cleanupTimers();
  jogging = false;
  jogDir = null;
  if (port && port.isOpen) try { port.close(); } catch {}
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
function _isReady() {
  return !!(port && port.isOpen);
}

function _sendCmd(cmd) {
  if (!_isReady()) return false;
  // ERC-Mini protocol uses CR only as terminator (no LF).
  port.write(cmd + '\r', (err) => {
    if (err) console.warn('[rotator] write error:', err.message);
  });
  return true;
}

function _startPoll() {
  if (pollTimer) clearInterval(pollTimer);
  _sendCmd('C2');
  pollTimer = setInterval(() => _sendCmd('C2'), POLL_INTERVAL_MS);
}

function _startDataWatchdog() {
  if (dataWatchdog) clearInterval(dataWatchdog);
  dataWatchdog = setInterval(() => {
    if (!_isReady()) return;
    const stale = Date.now() - lastDataMs > DATA_TIMEOUT_MS;
    const cur = state.get().rotator;
    if (stale && cur.connected) {
      console.warn('[rotator] no C2 reply from ERC-Mini — marking offline');
      state.update('rotator', { connected: false, moving: false });
    }
  }, 2000);
}

/** Go to a specific azimuth. The ERC-Mini chooses the shortest rotation path. */
function setAzimuth(degrees) {
  if (!Number.isFinite(degrees)) return { ok: false, error: 'degrees must be a number between 0 and 360' };
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'Antenna rotator is offline — check COM5 or ERC-Mini controller.' };
  }
  const d = Math.max(0, Math.min(360, Math.round(degrees)));
  _sendCmd('M' + String(d).padStart(3, '0'));
  unchangedPolls = 0;
  targetSetAt = Date.now();
  state.update('rotator', { target: d, moving: true });
  return { ok: true, target: d };
}

/**
 * Start or refresh a manual jog in the given direction ('cw' or 'ccw').
 * Each call resets the 2-second safety watchdog — if the client stops
 * sending heartbeats (e.g. button released or browser closed) the rotator stops.
 */
function jog(dir) {
  if (dir !== 'cw' && dir !== 'ccw') return { ok: false, error: 'dir must be cw, ccw, or stop' };
  if (!_isReady()) {
    return { ok: false, offline: true, error: 'Antenna rotator is offline — check COM5 or ERC-Mini controller.' };
  }
  const curAz = state.get().rotator.azimuth;
  if (isAtJogBoundary(dir, curAz)) {
    stopRotator();
    return { ok: true, moving: false, boundary: true, azimuth: curAz };
  }
  if (dir !== jogDir) {
    jogDir = dir;
    _sendCmd(dir === 'cw' ? 'R' : 'L');
    state.update('rotator', { moving: true, target: null });
  }
  jogging = true;
  _resetWatchdog();
  return { ok: true, moving: true, dir };
}

/** Stop all rotation immediately. */
function stopRotator() {
  jogging = false;
  jogDir = null;
  unchangedPolls = 0;
  _clearWatchdog();
  const sent = _sendCmd('A');
  state.update('rotator', { moving: false, target: null });
  if (!sent) {
    return { ok: false, offline: true, error: 'Antenna rotator is offline — movement stopped or check COM5.' };
  }
  return { ok: true, moving: false };
}

function _resetWatchdog() {
  _clearWatchdog();
  jogWatchdog = setTimeout(() => {
    console.log('[rotator] jog watchdog expired — stopping');
    stopRotator();
  }, JOG_WATCHDOG_MS);
}

function _clearWatchdog() {
  if (jogWatchdog) { clearTimeout(jogWatchdog); jogWatchdog = null; }
}

module.exports = {
  start, stop, setAzimuth, stopRotator, jog,
  parseAzimuthLine, isAtJogBoundary
};
