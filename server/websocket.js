/**
 * websocket.js - Real-time push of device state to browsers.
 *
 * Security & performance model:
 *   - Clients connect to /ws (no token in URL query string) and send a first
 *     frame `{ type: 'auth', token }` within 5 seconds.
 *   - Unauthenticated sockets are excluded from broadcasts and closed with 4001.
 *   - Live revocation via disconnectUser(username, reason) closes sockets with 4001.
 *   - High-rate telemetry is coalesced at 60 ms, while discrete safety/state
 *     changes (power, TX/RX, amp mode, rotator moving, online/offline) flush immediately.
 *   - Dead connections are reaped via 15 s ws.ping()/pong; slow clients are guarded
 *     by bufferedAmount limits.
 */
const { WebSocketServer } = require('ws');
const auth = require('./auth');
const state = require('./services/state');

const AUTH_TIMEOUT_MS = 5000;
const COALESCE_MS = 60;
const HEARTBEAT_MS = 15000;
const MAX_BUFFERED_BYTES = 256 * 1024;
const IMMEDIATE_KEYS = new Set([
  'txStatus', 'mode', 'moving', 'connected', 'online',
  'status', 'apd', 'target', 'antenna', 'lastError'
]);

let wss = null;
let heartbeatTimer = null;
let flushTimer = null;
let unsubState = null;
let pending = {};

function _isImmediate(section, partial) {
  if (section === 'power') return true;
  if (!partial || typeof partial !== 'object') return false;
  return Object.keys(partial).some((k) => IMMEDIATE_KEYS.has(k));
}

function _mergePending(target, src) {
  for (const k of Object.keys(src)) {
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (!target[k] || typeof target[k] !== 'object') target[k] = {};
      _mergePending(target[k], v);
    } else {
      target[k] = v;
    }
  }
}

function _flushPending() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  const batch = pending;
  pending = {};
  for (const [section, partial] of Object.entries(batch)) {
    broadcast({ type: 'update', section, partial });
  }
}

function _safeSend(ws, data) {
  if (!ws || !ws.authed || ws.readyState !== 1) return;
  if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return;
  try { ws.send(data); } catch {}
}

function init(server) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.authed = false;
    ws.isAlive = true;

    const authTimer = setTimeout(() => {
      if (!ws.authed) try { ws.close(4001, 'expired'); } catch {}
    }, AUTH_TIMEOUT_MS);

    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('close', () => clearTimeout(authTimer));
    ws.on('error', () => clearTimeout(authTimer));

    ws.on('message', (msg) => {
      let parsed;
      try { parsed = JSON.parse(msg.toString()); } catch { return; }
      if (!parsed || typeof parsed !== 'object') return;

      if (!ws.authed) {
        if (parsed.type !== 'auth') {
          clearTimeout(authTimer);
          try { ws.close(4001, 'invalid'); } catch {}
          return;
        }
        const res = auth.verifyTokenDetailed(parsed.token);
        clearTimeout(authTimer);
        if (!res.ok) {
          try { ws.close(4001, res.reason || 'invalid'); } catch {}
          return;
        }
        ws.authed = true;
        ws.user = res.user;
        _safeSend(ws, JSON.stringify({ type: 'snapshot', data: state.get() }));
        return;
      }

      if (parsed.type === 'ping') {
        _safeSend(ws, JSON.stringify({ type: 'pong', t: Date.now() }));
      }
    });
  });

  // Coalesce high-rate telemetry while flushing safety/state transitions immediately.
  unsubState = state.onChange(({ section, partial }) => {
    if (!pending[section]) pending[section] = {};
    _mergePending(pending[section], partial);
    if (_isImmediate(section, partial)) {
      _flushPending();
    } else if (!flushTimer) {
      flushTimer = setTimeout(_flushPending, COALESCE_MS);
    }
  });

  // Periodic heartbeat, token-expiry enforcement, and dead-socket reaping.
  heartbeatTimer = setInterval(() => {
    if (!wss) return;
    const now = Date.now();
    const hb = JSON.stringify({ type: 'heartbeat', t: now });
    wss.clients.forEach((c) => {
      if (!c.isAlive) { try { c.terminate(); } catch {} return; }
      if (c.authed && c.user && c.user.exp && now >= c.user.exp * 1000) {
        try { c.close(4001, 'expired'); } catch {}
        return;
      }
      c.isAlive = false;
      try { c.ping(); } catch {}
      _safeSend(c, hb);
    });
  }, HEARTBEAT_MS);

  console.log('[ws] WebSocket server ready on /ws (first-frame auth, 60ms coalescing)');
}

function broadcast(obj) {
  if (!wss) return;
  const data = JSON.stringify(obj);
  wss.clients.forEach((c) => _safeSend(c, data));
}

/** Immediately terminate all active WebSockets for a user (revocation/password/role change). */
function disconnectUser(username, reason = 'revoked') {
  if (!wss || !username) return;
  const target = String(username).toLowerCase();
  wss.clients.forEach((c) => {
    if (c.user && String(c.user.sub).toLowerCase() === target) {
      try { c.close(4001, reason); } catch {}
    }
  });
}

function stop() {
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (unsubState) { unsubState(); unsubState = null; }
  if (wss) {
    wss.clients.forEach((c) => { try { c.close(1001, 'Server shutting down'); } catch {} });
    try { wss.close(); } catch {}
    wss = null;
  }
}

module.exports = { init, broadcast, disconnectUser, stop };
