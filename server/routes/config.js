/**
 * routes/config.js - Read/update app configuration & expose UI-relevant bits.
 *
 * - /api/config/branding : minimal unauthenticated branding + active theme palette
 *                          for the login screen (zero secrets, zero hardware state).
 * - /api/config/public   : sanitized UI config for authenticated users.
 * - /api/config          : admin-only full config with secrets masked on GET and
 *                          preserved if redacted/omitted on PUT.
 */
const express = require('express');
const router = express.Router();
const storage = require('../storage');
const auth = require('../auth');

const REDACTED = '[REDACTED]';

// GET /api/config/branding - minimal public branding for login page (no secrets)
router.get('/branding', (req, res) => {
  const c = storage.getConfig() || {};
  const t = storage.getThemes() || { active: '', themes: {} };
  const activeTheme = (t.themes && t.themes[t.active]) || null;
  res.json({
    site_name: (c.site && c.site.site_name) || 'Shack Control',
    callsign: (c.site && c.site.station_callsign) || '',
    theme: activeTheme ? { id: t.active, name: activeTheme.name, colors: activeTheme.colors } : null
  });
});

// GET /api/config/public - safe subset for the dashboard UI
router.get('/public', auth.requireAuth, (req, res) => {
  const c = storage.getConfig();
  const ampAuto = c.automation && c.automation.amp_rf_power_limiting;
  res.json({
    site_name: c.site && c.site.site_name,
    callsign: c.site && c.site.station_callsign,
    rotator_presets: (c.udp && c.udp.pst_rotator && c.udp.pst_rotator.presets) || [],
    tuner_antennas: (c.serial && c.serial.palstar_hf_auto_tuner && c.serial.palstar_hf_auto_tuner.antenna_rules) || {},
    amp_antennas: (c.serial && c.serial.palstar_la1k_amp && c.serial.palstar_la1k_amp.antenna_names) || {},
    flex_meters: (c.flexradio && c.flexradio.meters) || {},
    amp_integration: (c.flexradio && c.flexradio.amp_integration) || {},
    amp_rf_limiting_enabled: !ampAuto || ampAuto.enabled !== false
  });
});

// GET /api/config - full config with secrets masked (admin only)
router.get('/', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
  const clone = JSON.parse(JSON.stringify(storage.getConfig() || {}));
  if (clone.site && clone.site.jwt_secret) clone.site.jwt_secret = REDACTED;
  if (clone.mqtt && clone.mqtt.password) clone.mqtt.password = REDACTED;
  if (clone.home_assistant && clone.home_assistant.token) clone.home_assistant.token = REDACTED;
  res.json(clone);
});

// PUT /api/config - replace config safely while preserving masked secrets (admin only)
router.put('/', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
  const incoming = req.body;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) || !incoming.site || typeof incoming.site !== 'object') {
    return res.status(400).json({ error: 'Invalid config payload — top-level site section is required' });
  }
  const existing = storage.getConfig() || {};
  const next = JSON.parse(JSON.stringify(incoming));

  // Preserve secrets if omitted, blank, or still marked [REDACTED].
  if (existing.site && existing.site.jwt_secret && (!next.site.jwt_secret || next.site.jwt_secret === REDACTED)) {
    next.site.jwt_secret = existing.site.jwt_secret;
  }
  if (next.mqtt && existing.mqtt && existing.mqtt.password && (!next.mqtt.password || next.mqtt.password === REDACTED)) {
    next.mqtt.password = existing.mqtt.password;
  }
  if (next.home_assistant && existing.home_assistant && existing.home_assistant.token &&
      (!next.home_assistant.token || next.home_assistant.token === REDACTED)) {
    next.home_assistant.token = existing.home_assistant.token;
  }

  storage.setConfig(next);
  res.json({ ok: true, message: 'Configuration saved. Restart the server to apply hardware changes.' });
});

module.exports = router;
