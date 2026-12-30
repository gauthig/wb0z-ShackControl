/**
 * serial-helper.js - Shared serialport lazy-loader and single-timer exponential
 * backoff scheduler for COM-port services (LA-1K amp, ERC-Mini rotator, HF-Auto tuner).
 */
let _SerialPort = null;
let _ReadlineParser = null;
let _loaded = false;

/** Lazily load `serialport` so the server still starts if native bindings are absent. */
function loadSerialPort() {
  if (!_loaded) {
    _loaded = true;
    try {
      _SerialPort = require('serialport').SerialPort;
    } catch {
      _SerialPort = null;
    }
    try {
      _ReadlineParser = require('@serialport/parser-readline').ReadlineParser;
    } catch {
      _ReadlineParser = null;
    }
  }
  return { SerialPort: _SerialPort, ReadlineParser: _ReadlineParser };
}

/**
 * Create a single-timer exponential backoff controller (default 2s -> 5s -> 15s cap).
 * Calling schedule() while a timer is already pending is a safe no-op.
 */
function createReconnectController(tag, fn, delays = [2000, 5000, 15000]) {
  let timer = null;
  let attempt = 0;

  return {
    schedule() {
      if (timer) return;
      const ms = delays[Math.min(attempt, delays.length - 1)];
      attempt++;
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, ms);
    },
    reset() {
      attempt = 0;
      if (timer) { clearTimeout(timer); timer = null; }
    },
    cancel() {
      if (timer) { clearTimeout(timer); timer = null; }
    }
  };
}

module.exports = { loadSerialPort, createReconnectController };
