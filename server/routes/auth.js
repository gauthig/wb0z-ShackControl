/**
 * routes/auth.js - Login (with rate limiting), current-user info, and password change.
 */
const express = require('express');
const router = express.Router();
const storage = require('../storage');
const auth = require('../auth');
const websocket = require('../websocket');

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const _attempts = new Map();

function _rateKey(req, username) {
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return `${ip}:${String(username || '').toLowerCase()}`;
}

function _isRateLimited(key) {
  const now = Date.now();
  const entry = _attempts.get(key);
  if (!entry) return false;
  if (now - entry.first > RATE_WINDOW_MS) {
    _attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function _recordFailure(key) {
  const now = Date.now();
  const entry = _attempts.get(key);
  if (!entry || now - entry.first > RATE_WINDOW_MS) {
    _attempts.set(key, { count: 1, first: now });
  } else {
    entry.count++;
  }
}

// POST /api/auth/login  { username, password }
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const rKey = _rateKey(req, username);
    if (_isRateLimited(rKey)) {
      return res.status(429).json({
        error: 'Too many sign-in attempts — please wait 60 seconds and try again.'
      });
    }
    const user = storage.findUser(username);
    const valid = user && await auth.verifyPassword(password, user.passwordHash);
    if (!valid) {
      _recordFailure(rKey);
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    if (user.disabled) {
      return res.status(403).json({ error: 'Account is disabled' });
    }
    _attempts.delete(rKey);
    user.lastLogin = new Date().toISOString();
    storage.saveUsers();
    const token = auth.issueToken(user);
    res.json({
      token,
      user: { username: user.username, role: user.role, displayName: user.displayName || user.username }
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me
router.get('/me', auth.requireAuth, (req, res) => {
  const user = storage.findUser(req.user.sub);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ username: user.username, role: user.role, displayName: user.displayName || user.username });
});

// POST /api/auth/change-password  { currentPassword, newPassword }
router.post('/change-password', auth.requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password required' });
    }
    if (String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    const user = storage.findUser(req.user.sub);
    if (!user || !(await auth.verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    user.passwordHash = await auth.hashPassword(newPassword);
    user.passwordChangedAt = new Date().toISOString();
    storage.saveUsers();
    // Disconnect older sessions, and issue a fresh token for the active caller.
    websocket.disconnectUser(user.username, 'password');
    const token = auth.issueToken(user);
    res.json({ ok: true, token, message: 'Password updated successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
