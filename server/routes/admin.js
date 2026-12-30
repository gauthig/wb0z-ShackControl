/**
 * routes/admin.js - Internal admin endpoints for remote diagnostics and control.
 *
 * ALL routes here are gated by the lanOnly middleware mounted in index.js.
 * /logs, /status, and /restart additionally require an admin JWT so LAN web
 * pages or lower-privileged users cannot read server logs or cycle the process.
 *
 * Endpoints:
 *   GET  /api/admin/health   - minimal liveness check (LAN-only, no auth)
 *   GET  /api/admin/logs     - recent log lines (LAN + admin JWT)
 *   GET  /api/admin/status   - uptime, memory, device snapshot (LAN + admin JWT)
 *   POST /api/admin/restart  - graceful shutdown/exit (LAN + admin JWT)
 */
const express = require('express');
const auth = require('../auth');
const logbuffer = require('../services/logbuffer');
const state = require('../services/state');

function createRouter(onRestart) {
  const router = express.Router();

  // GET /api/admin/health
  router.get('/health', (req, res) => {
    res.json({
      ok: true,
      uptime: Math.round(process.uptime()),
      time: Date.now(),
      node: process.version,
      pid: process.pid
    });
  });

  // GET /api/admin/logs?lines=100  (admin JWT required)
  router.get('/logs', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
    const n = Math.min(500, Math.max(1, parseInt(req.query.lines, 10) || 100));
    res.json({ lines: logbuffer.tail(n), count: n });
  });

  // GET /api/admin/status  (admin JWT required)
  router.get('/status', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
    const mem = process.memoryUsage();
    res.json({
      uptime: Math.round(process.uptime()),
      pid: process.pid,
      memory: {
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024) + ' MB',
        rss: Math.round(mem.rss / 1024 / 1024) + ' MB'
      },
      devices: state.get()
    });
  });

  // POST /api/admin/restart  (admin JWT required — runs graceful shutdown)
  router.post('/restart', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
    res.json({ ok: true, message: 'Graceful shutdown initiated.' });
    setTimeout(() => {
      console.log('[admin] restart requested via API');
      if (typeof onRestart === 'function') onRestart();
      else process.exit(0);
    }, 300);
  });

  return router;
}

module.exports = { createRouter };
