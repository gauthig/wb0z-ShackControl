/**
 * routes/users.js - User management. Admin only.
 */
const express = require('express');
const router = express.Router();
const storage = require('../storage');
const auth = require('../auth');
const websocket = require('../websocket');

const USERNAME_RE = /^[a-zA-Z0-9_.-]{2,32}$/;

const safe = (u) => ({
  username: u.username,
  displayName: u.displayName || u.username,
  role: u.role,
  disabled: !!u.disabled,
  lastLogin: u.lastLogin || null,
  createdAt: u.createdAt || null
});

// All routes here require admin
router.use(auth.requireAuth, auth.requireRole('admin'));

// GET /api/users
router.get('/', (req, res) => {
  res.json({ users: storage.getUsers().map(safe) });
});

// POST /api/users  { username, password, role, displayName }
router.post('/', async (req, res, next) => {
  try {
    const rawUser = String((req.body && req.body.username) || '').trim();
    const password = String((req.body && req.body.password) || '');
    const role = req.body && req.body.role;
    const displayName = String((req.body && req.body.displayName) || rawUser).trim().slice(0, 64);

    if (!rawUser || !password || !role) {
      return res.status(400).json({ error: 'username, password and role are required' });
    }
    if (!USERNAME_RE.test(rawUser)) {
      return res.status(400).json({ error: 'Username must be 2–32 characters (letters, numbers, _, ., -)' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (!auth.ROLES.includes(role)) {
      return res.status(400).json({ error: `role must be one of: ${auth.ROLES.join(', ')}` });
    }
    if (storage.findUser(rawUser)) {
      return res.status(409).json({ error: 'A user with that username already exists' });
    }
    const newUser = {
      username: rawUser,
      displayName: displayName || rawUser,
      role,
      passwordHash: await auth.hashPassword(password),
      disabled: false,
      createdAt: new Date().toISOString()
    };
    storage.getUsers().push(newUser);
    storage.saveUsers();
    res.status(201).json({ ok: true, user: safe(newUser) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/users/:username  { role, displayName, disabled }
router.put('/:username', (req, res) => {
  const user = storage.findUser(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const { role, displayName, disabled } = req.body || {};
  let disconnectReason = null;

  if (role !== undefined) {
    if (!auth.ROLES.includes(role)) return res.status(400).json({ error: 'Invalid role' });
    if (user.role === 'admin' && role !== 'admin') {
      const admins = storage.getUsers().filter((u) => u.role === 'admin' && !u.disabled);
      if (admins.length <= 1) return res.status(400).json({ error: 'Cannot demote the last admin' });
    }
    if (user.role !== role) disconnectReason = 'role';
    user.role = role;
  }
  if (displayName !== undefined) {
    user.displayName = String(displayName).trim().slice(0, 64) || user.username;
  }
  if (disabled !== undefined) {
    const nextDisabled = !!disabled;
    if (nextDisabled && user.username.toLowerCase() === req.user.sub.toLowerCase()) {
      return res.status(400).json({ error: 'You cannot disable your own account' });
    }
    if (nextDisabled && user.role === 'admin') {
      const admins = storage.getUsers().filter((u) => u.role === 'admin' && !u.disabled);
      if (admins.length <= 1) return res.status(400).json({ error: 'Cannot disable the last admin' });
    }
    if (nextDisabled) disconnectReason = 'revoked';
    user.disabled = nextDisabled;
  }
  storage.saveUsers();
  if (disconnectReason) websocket.disconnectUser(user.username, disconnectReason);
  res.json({ ok: true, user: safe(user) });
});

// POST /api/users/:username/reset-password  { newPassword }
router.post('/:username/reset-password', async (req, res, next) => {
  try {
    const user = storage.findUser(req.params.username);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const newPassword = String((req.body && req.body.newPassword) || '');
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    user.passwordHash = await auth.hashPassword(newPassword);
    user.passwordChangedAt = new Date().toISOString();
    storage.saveUsers();
    websocket.disconnectUser(user.username, 'password');
    res.json({ ok: true, message: 'Password reset' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/users/:username
router.delete('/:username', (req, res) => {
  const users = storage.getUsers();
  const user = storage.findUser(req.params.username);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.username.toLowerCase() === req.user.sub.toLowerCase()) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  if (user.role === 'admin') {
    const admins = users.filter((u) => u.role === 'admin' && !u.disabled);
    if (admins.length <= 1) return res.status(400).json({ error: 'Cannot delete the last admin' });
  }
  storage.setUsers(users.filter((u) => u !== user));
  websocket.disconnectUser(user.username, 'revoked');
  res.json({ ok: true });
});

module.exports = router;
