/**
 * auth.js - Authentication & role-based authorization.
 *
 * Roles:
 *   - admin     : full control + user management + configuration
 *   - normal    : full device control, can change own password
 *   - viewonly  : read-only, no control actions
 */
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const storage = require('./storage');

const ROLES = ['admin', 'normal', 'viewonly'];

function getSecret() {
  const cfg = storage.getConfig();
  const secret = cfg && cfg.site && cfg.site.jwt_secret;
  if (!secret || typeof secret !== 'string' || secret.startsWith('CHANGE_ME')) {
    throw new Error('JWT secret is not configured');
  }
  return secret;
}

function getExpiry() {
  const cfg = storage.getConfig();
  return (cfg && cfg.site && cfg.site.jwt_expiry) || '12h';
}

async function hashPassword(plain) {
  return bcrypt.hash(String(plain), 10);
}

async function verifyPassword(plain, hash) {
  try {
    return await bcrypt.compare(String(plain), String(hash || ''));
  } catch {
    return false;
  }
}

function issueToken(user) {
  return jwt.sign(
    { sub: user.username, role: user.role, name: user.displayName || user.username },
    getSecret(),
    { expiresIn: getExpiry() }
  );
}

/**
 * Verify a JWT and cross-check live account state in storage so disabled,
 * deleted, demoted, or password-reset users lose access immediately.
 * @returns {{ ok: true, user: object } | { ok: false, reason: string }}
 */
function verifyTokenDetailed(token) {
  if (!token || typeof token !== 'string') return { ok: false, reason: 'invalid' };
  let decoded;
  try {
    decoded = jwt.verify(token, getSecret());
  } catch (err) {
    if (err && err.name === 'TokenExpiredError') return { ok: false, reason: 'expired' };
    return { ok: false, reason: 'invalid' };
  }
  const user = storage.findUser(decoded.sub);
  if (!user || user.disabled) return { ok: false, reason: 'revoked' };
  if (user.passwordChangedAt) {
    const changedMs = Date.parse(user.passwordChangedAt);
    // Allow 1 s tolerance for tokens minted immediately after a password update.
    if (Number.isFinite(changedMs) && changedMs > (decoded.iat * 1000) + 1000) {
      return { ok: false, reason: 'password' };
    }
  }
  if (decoded.role && user.role !== decoded.role) return { ok: false, reason: 'role' };
  return {
    ok: true,
    user: {
      sub: user.username,
      role: user.role,
      name: user.displayName || user.username,
      iat: decoded.iat,
      exp: decoded.exp
    }
  };
}

/** Verify a token string (returns live user payload or null). */
function verifyToken(token) {
  const res = verifyTokenDetailed(token);
  return res.ok ? res.user : null;
}

const AUTH_ERRORS = {
  expired: 'Session expired — please sign in again',
  revoked: 'Account has been disabled or removed',
  password: 'Password was changed — please sign in again',
  role: 'Account permissions changed — please sign in again',
  invalid: 'Invalid or expired token'
};

/** Express middleware: require a valid Bearer JWT. Attaches live req.user. */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Authentication required', code: 'invalid' });
  const result = verifyTokenDetailed(token);
  if (!result.ok) {
    return res.status(401).json({
      error: AUTH_ERRORS[result.reason] || AUTH_ERRORS.invalid,
      code: result.reason
    });
  }
  req.user = result.user;
  next();
}

/** Express middleware factory: require one of the given roles. */
function requireRole(...allowed) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required', code: 'invalid' });
    if (!allowed.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}

/** Middleware: block view-only users from control/write actions. */
const requireControl = requireRole('admin', 'normal');

module.exports = {
  ROLES,
  hashPassword,
  verifyPassword,
  issueToken,
  requireAuth,
  requireRole,
  requireControl,
  verifyToken,
  verifyTokenDetailed
};
