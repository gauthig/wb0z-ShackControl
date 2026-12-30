/**
 * routes/themes.js - Theme/color palette storage & customization.
 *
 * Reading themes: any authenticated user (supports per-browser personal selection).
 * Creating/updating/deleting station themes & setting station default: admin only.
 */
const express = require('express');
const router = express.Router();
const storage = require('../storage');
const auth = require('../auth');

const THEME_ID_RE = /^[a-z0-9-]{1,40}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_COLOR_KEYS = new Set([
  'bg', 'surface', 'surface2', 'border', 'text', 'text-muted',
  'primary', 'primary-text', 'accent', 'success', 'warning', 'danger', 'gauge-track'
]);

function validateThemePayload(body) {
  const rawId = String((body && body.id) || '').trim().toLowerCase();
  const rawName = String((body && body.name) || rawId).trim().slice(0, 60);
  const colors = body && body.colors;
  if (!THEME_ID_RE.test(rawId) || FORBIDDEN_KEYS.has(rawId)) {
    return { error: 'Theme id must be 1–40 lowercase letters, numbers, or hyphens' };
  }
  if (!colors || typeof colors !== 'object' || Array.isArray(colors)) {
    return { error: 'colors object is required' };
  }
  const cleanColors = {};
  for (const [k, v] of Object.entries(colors)) {
    if (FORBIDDEN_KEYS.has(k) || !ALLOWED_COLOR_KEYS.has(k)) continue;
    if (typeof v !== 'string' || !HEX_COLOR_RE.test(v.trim())) {
      return { error: `Invalid hex color for '${k}' (expected #RRGGBB)` };
    }
    cleanColors[k] = v.trim();
  }
  if (Object.keys(cleanColors).length === 0) {
    return { error: 'At least one valid theme color is required' };
  }
  return { id: rawId, name: rawName || rawId, colors: cleanColors };
}

// GET /api/themes
router.get('/', auth.requireAuth, (req, res) => {
  res.json(storage.getThemes());
});

// PUT /api/themes/active  { active }  (admin only — station-wide default)
router.put('/active', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
  const t = storage.getThemes();
  const active = String((req.body && req.body.active) || '').trim();
  if (!active || FORBIDDEN_KEYS.has(active) || !Object.prototype.hasOwnProperty.call(t.themes, active)) {
    return res.status(404).json({ error: 'Theme not found' });
  }
  t.active = active;
  storage.saveThemes();
  res.json({ ok: true, active });
});

// POST /api/themes  { id, name, colors }  (admin only — create or update)
router.post('/', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
  const parsed = validateThemePayload(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const t = storage.getThemes();
  t.themes[parsed.id] = { name: parsed.name, colors: parsed.colors };
  storage.saveThemes();
  res.json({ ok: true, id: parsed.id });
});

// DELETE /api/themes/:id  (admin only)
router.delete('/:id', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
  const id = req.params.id;
  const t = storage.getThemes();
  if (FORBIDDEN_KEYS.has(id) || !Object.prototype.hasOwnProperty.call(t.themes, id)) {
    return res.status(404).json({ error: 'Theme not found' });
  }
  if (Object.keys(t.themes).length <= 1) {
    return res.status(400).json({ error: 'Cannot delete the last theme' });
  }
  delete t.themes[id];
  if (t.active === id) t.active = Object.keys(t.themes)[0];
  storage.saveThemes();
  res.json({ ok: true });
});

module.exports = router;
module.exports.validateThemePayload = validateThemePayload;
