/**
 * routes/devices.js - Device status (read) and control (write) endpoints.
 *
 * Read endpoints: any authenticated user (including view-only).
 * Control endpoints: admin + normal only (requireControl).
 * Validates all numeric inputs strictly and returns 503 when target hardware is offline.
 */
const express = require('express');
const router = express.Router();
const auth = require('../auth');
const state = require('../services/state');

const serial = require('../services/serial');
const tuner = require('../services/tuner');
const rotator = require('../services/rotator');
const flex = require('../services/flexradio');
const mqtt = require('../services/mqtt');
const homeassistant = require('../services/homeassistant');
const automation = require('../services/automation');

function _sendDeviceResult(res, result) {
  if (result && result.ok) return res.json(result);
  const status = result && result.offline ? 503 : 400;
  return res.status(status).json(result || { ok: false, error: 'Command failed' });
}

// ---- Status (read-only, all roles) ----
router.get('/status', auth.requireAuth, (req, res) => {
  res.json(state.get());
});

// ---- Control (admin + normal) ----
router.use(auth.requireAuth);

// FlexRadio
router.post('/flex/rfpower', auth.requireControl, (req, res) => {
  const raw = req.body && req.body.value;
  const num = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return res.status(400).json({ ok: false, error: 'value must be a number between 0 and 100' });
  }
  _sendDeviceResult(res, flex.setRfPower(num));
});

router.post('/flex/apd', auth.requireControl, (req, res) => {
  _sendDeviceResult(res, flex.toggleApd(!!(req.body && req.body.enable)));
});

// Amplifier (Palstar LA-1K)
router.post('/amp/mode', auth.requireControl, (req, res) => {
  const raw = String((req.body && req.body.mode) || '').toLowerCase();
  if (raw !== 'operate' && raw !== 'standby') {
    return res.status(400).json({ ok: false, error: 'mode must be operate or standby' });
  }
  const r = serial.setMode(raw);
  if (!r.ok) return _sendDeviceResult(res, r);
  const rfpowerApplied = automation.onAmpModeChange(raw);
  res.json({ ok: true, mode: raw, rfpower_applied: rfpowerApplied });
});

router.post('/amp/antenna', auth.requireControl, (req, res) => {
  const raw = req.body && req.body.antenna;
  const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 3) {
    return res.status(400).json({ ok: false, error: 'antenna must be 1, 2, or 3' });
  }
  _sendDeviceResult(res, serial.selectAntenna(n));
});

// Rotator (ERC-Mini serial)
router.post('/rotator/azimuth', auth.requireControl, (req, res) => {
  const raw = req.body && req.body.degrees;
  const d = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isFinite(d) || d < 0 || d > 360) {
    return res.status(400).json({ ok: false, error: 'degrees must be a number between 0 and 360' });
  }
  _sendDeviceResult(res, rotator.setAzimuth(d));
});

router.post('/rotator/stop', auth.requireControl, (req, res) => {
  _sendDeviceResult(res, rotator.stopRotator());
});

// Manual jog — press-and-hold ('cw' | 'ccw') or 'stop'.
// Client sends heartbeats every ~800ms while held; 2s server-side watchdog auto-stops on drop.
router.post('/rotator/jog', auth.requireControl, (req, res) => {
  const dir = String((req.body && req.body.dir) || '').toLowerCase();
  if (dir === 'stop') {
    return _sendDeviceResult(res, rotator.stopRotator());
  }
  if (dir !== 'cw' && dir !== 'ccw') {
    return res.status(400).json({ ok: false, error: 'dir must be cw, ccw, or stop' });
  }
  _sendDeviceResult(res, rotator.jog(dir));
});

// Tuner (Palstar HF-Auto, direct serial)
router.post('/tuner/antenna', auth.requireControl, (req, res) => {
  const raw = req.body && req.body.antenna;
  const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 3) {
    return res.status(400).json({ ok: false, error: 'antenna must be 1, 2, or 3' });
  }
  _sendDeviceResult(res, tuner.selectAntenna(n));
});

router.post('/tuner/mode', auth.requireControl, (req, res) => {
  const mode = String((req.body && req.body.mode) || '').toUpperCase();
  if (mode !== 'BYPASS' && mode !== 'AUTO') {
    return res.status(400).json({ ok: false, error: 'mode must be BYPASS or AUTO' });
  }
  _sendDeviceResult(res, tuner.setMode(mode));
});

// Power (Home Assistant smart plugs / relays).
// Only publish the MQTT status mirror AFTER HA confirms the switch change.
router.post('/power/:device', auth.requireControl, async (req, res) => {
  const map = {
    supply: { stateKey: 'powerSupply', haKey: 'power_supply' },
    radio: { stateKey: 'radioPower', haKey: 'radio_relay' },
    amp: { stateKey: 'ampPower', haKey: 'amplifier' }
  };
  const m = map[req.params.device];
  if (!m) return res.status(400).json({ ok: false, error: 'Unknown power device' });
  const on = !!(req.body && req.body.on);

  console.log(`[power] ${(req.user && req.user.sub) || 'user'} requested ${req.params.device} -> ${on ? 'ON' : 'OFF'}`);

  const ha = await homeassistant.setSwitch(m.haKey, on);

  if (!ha.ok && ha.error !== 'disabled') {
    const actual = state.get().power[m.stateKey];
    return res.status(502).json({
      ok: false,
      [m.stateKey]: actual,
      error: `Home Assistant command failed: ${ha.error}`,
      ha
    });
  }

  const confirmed = (typeof ha.confirmed === 'boolean') ? ha.confirmed : on;
  if (ha.error === 'disabled') {
    state.update('power', { [m.stateKey]: on });
  }
  mqtt.publishValue(m.stateKey, confirmed);
  console.log(`[power] ${req.params.device} result -> requested=${on} confirmed=${confirmed}`);
  res.json({ ok: true, [m.stateKey]: confirmed, requested: on, confirmed, ha });
});

module.exports = router;
