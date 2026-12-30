/**
 * state.js - Central live state for every device, plus a tiny event bus.
 *
 * Services (serial/rotator/tuner/mqtt/flexradio/homeassistant) push updates
 * here via update(). Unchanged fields are diffed out so identical polling
 * frames do not trigger unnecessary WebSocket broadcasts.
 */
const EventEmitter = require('events');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const bus = new EventEmitter();
bus.setMaxListeners(50);

const state = {
  power: {
    powerSupply: false,
    radioPower: false,
    ampPower: false
  },
  flexradio: {
    connected: false,
    radioLinkOK: false,
    clientName: '',
    txStatus: 'RECEIVE',
    rfpower: 0,
    apd: { enable: 0, configurable: 0, equalizer_active: 0, status: 'off' },
    activeSlice: 'A',
    slices: {
      A: { freq: 0, mode: '', active: 1 },
      B: { freq: 0, mode: '', active: 0 },
      C: { freq: 0, mode: '', active: 0 },
      D: { freq: 0, mode: '', active: 0 }
    },
    meters: {
      swr: 0,
      fwd_power: 0,
      pa_temp: null,
      fan_rpm: null,
      pa_volts: 0,
      pa_current: 0,
      mic_peak: 0,
      comp_peak: 0,
      gain: 0,
      sc_mic: 0
    },
    lastActivity: 0
  },
  rotator: {
    connected: false,
    azimuth: 0,
    target: null,
    moving: false
  },
  amp: {
    connected: false,
    mode: 'standby',
    status: '',
    frequency: 0,
    fwdPower: 0,
    band: '',
    keyStatus: 'Unkeyed',
    temperature: 0,
    antenna: 1
  },
  tuner: {
    connected: false,
    online: false,
    mode: 'BYPASS',
    antenna: 1,
    frequency: 0,
    capacitance: 0,
    inductance: 0,
    swr: 0,
    power: 0,
    peakPower: 0,
    powerRangeLimit: 1000
  },
  mqtt: { connected: false },
  home_assistant: {
    enabled: false,   // integration configured & ready (base_url + token)
    syncing: false,   // a state sync/poll is currently in flight
    lastSync: 0,      // timestamp of last successful state read
    lastError: null,  // last error string (null when healthy)
    source: ''        // 'startup' | 'poll' | 'mqtt' | 'command' (what last updated power)
  },
  serverTime: Date.now()
};

/**
 * Deep-merge a partial update into a section and emit a change event ONLY for
 * keys whose values actually changed. Rejects prototype-pollution keys.
 * @param {string} section  e.g. 'flexradio'
 * @param {object} partial  fields to merge
 */
function update(section, partial) {
  if (!section || FORBIDDEN_KEYS.has(section) || !partial || typeof partial !== 'object') return;
  if (!state[section]) state[section] = {};
  const diff = mergeDiff(state[section], partial);
  if (!diff) return;
  state.serverTime = Date.now();
  bus.emit('change', { section, partial: diff });
}

function mergeDiff(target, src) {
  let diff = null;
  for (const k of Object.keys(src)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    const val = src[k];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) target[k] = {};
      const sub = mergeDiff(target[k], val);
      if (sub) {
        if (!diff) diff = {};
        diff[k] = sub;
      }
    } else if (!Object.is(target[k], val)) {
      target[k] = val;
      if (!diff) diff = {};
      diff[k] = val;
    }
  }
  return diff;
}

function get() {
  state.serverTime = Date.now();
  return state;
}

function onChange(fn) {
  bus.on('change', fn);
  return () => bus.off('change', fn);
}

module.exports = { update, get, onChange, bus };
