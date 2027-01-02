# Project: WB0Z Shack Control
<!-- Committed to git. Shared project context. Personal notes go in CLAUDE.local.md (auto-gitignored). -->

## What this is
Standalone Node.js/Express web app that controls the WB0Z ham station from any
browser on the LAN — FlexRadio 8600, Palstar LA-1K amp, Yaesu G-800DXA rotator
(EA4TX ERC-Mini), Palstar HF-Auto tuner, plus Home Assistant power switching.
Replaces a Node-RED dashboard. Runs on Windows 11; production runs on a separate
shack PC (deploy = git push → pull on that machine → restart service).

## Architecture
- `server/index.js` — entry point: Express REST API (`/api/*`), static frontend, WebSocket (`/ws`).
- `server/services/` — one module per device, each `start(config)/stop()`:
  `serial.js` (LA-1K amp, COM7), `rotator.js` (ERC-Mini GS-232B, COM5),
  `tuner.js` (HF-Auto binary protocol, COM4), `flexradio.js` (UDP discovery + TCP),
  `mqtt.js` + `homeassistant.js` (HA status mirror + REST control).
- `server/services/state.js` — central live-state store; services push updates, websocket broadcasts them.
- `client/` — vanilla JS, no build step. Each page script is an IIFE; `api.js` provides shared globals (`API`, `loadActiveTheme`).
- `config/*.json` — file-based storage (config, users, themes). No database.
- `mcp/index.js` — MCP stdio server exposing remote status/logs/health (loads credentials from untracked `.env` or MCP client env config).
- External: Home Assistant at 192.168.1.54 (MQTT 1883 + REST 8123).

## Build / run / test
```powershell
npm install          # once
npm start            # run server on http://localhost:3000
npm run lint         # ESLint — must pass before work is "done"
npm run lint:fix     # auto-fix mechanical violations
npm test             # node --test unit suite (zero hardware I/O)
```
Verify device changes against real hardware cautiously —
starting the server opens live COM ports and talks to Home Assistant.

## Style guide
House style, enforced by `eslint.config.js` (`npm run lint`). Chosen 2026-07-18
over Airbnb/Standard/Prettier to codify the existing consistent style with zero churn.

- **Modules:** CommonJS (`require` / `module.exports`) everywhere; Node ≥ 18.
  Client is plain browser scripts — no bundler, no ESM, no framework.
- **Formatting:** 2-space indent; single quotes (template literals fine);
  semicolons always; no trailing commas; LF line endings.
- **Naming:** camelCase for JS variables/functions; snake_case for config.json
  keys and API/MQTT field names; `_underscore` prefix for module-private
  functions (e.g. `_sendCmd`); UPPER_CASE for module constants.
- **Compact guards are idiomatic:** `if (!port) return;` and
  `try { port.close(); } catch {}` on one line are preferred over expanded blocks.
  Manually aligned object literals / ternary continuations are fine (linter ignores them).
- **Comparisons:** `===`, except `x == null` / `x != null` to test null-or-undefined.
- **Logging:** `console.log('[service] message')` — every line prefixed with its
  `[tag]` (e.g. `[rotator]`, `[power]`). Logs feed the in-memory buffer served by `/api/admin/logs`.
- **Error handling:** services never crash the app — wrap device I/O in
  try/catch, log, mark the device disconnected in `state`, degrade gracefully.
- **Comments:** JSDoc-style block header on every file stating purpose; protocol
  byte maps documented in the service that speaks them; inline comments explain
  hardware quirks and *why*, not *what*.
- **Routes:** thin — validate input, call a service, `res.json({ ok: true, ... })`;
  errors as `res.status(4xx/5xx).json({ error: '...' })`.

## Decisions log
- 2026-07-18 — Adopted codified house style + ESLint (flat config, @stylistic) — zero churn vs. Airbnb/Standard/Prettier which all fight the existing compact style — rejected: airbnb-base (ESM bias, heavy diff), semistandard (function-paren spacing churn), Prettier (expands compact guards).
- 2026-07-18 — docs/README.md reduced to a pointer at the root README — the two copies had diverged silently.
- 2026-07-18 — Flagged committed credentials (`setup.js` default admin password, `config.template.json` MQTT password) for removal/rotation.
- 2026-12-30 — Removed hardcoded credentials from git (`server/setup.js`, `config/config.template.json`, `README.md`, `docs/INSTALLATION.md`, and untracked `.claude/settings.json`); moved local secrets into gitignored `.env` (documented in `.env.example`).
- 2026-12-30 — Completed full `architecture-ux-review` remediation across security, hardware safety, performance, WCAG AA accessibility, press-and-hold rotator jog, admin-only global themes (+ personal browser selector), and `node --test` suite.

## Known gotchas
- **ERC-Mini rotator:** commands terminate with CR only (`\r`, no LF); replies are GS-232B `AZ=aaa` format. Jog uses R/L continuous rotation + a 2 s server-side watchdog fed by client heartbeats.
- **HF-Auto tuner:** 4800 baud **8N2**; 12-byte binary status frames (13-bit power, 10-bit SWR/L); MANUAL mode has no serial command (front panel only); first set-frequency after connect is sent twice (firmware quirk).
- **LA-1K amp:** `;`-delimited status fields, terminate on `\r`; antenna is not reported back; RF-sensing only (no CAT frequency pre-feed). Missing `serialport` package → simulation mode; missing COM port → offline with retry. The app keeps running.
- **FlexRadio:** meter definitions use `#` delimiters; TX filter is `lo`/`hi` but slice filter is `filter_lo`/`filter_hi`; APD "calibrated" state derives from `equalizer_active` across multiple objects.
- **config.json `udp.pst_rotator` looks dead but isn't** — rotator/tuner are serial now, yet the dashboard heading presets still live under that legacy key.
- **Browser cache:** after client/ changes, hard-refresh (Ctrl+F5) — stale JS is a recurring trap.
- **OneDrive:** this working copy is OneDrive-synced; retry briefly on partial file reads.

## Do / Don't for Claude
- DO: run `npm run lint` before calling any change done; follow the spec/test discipline in the global CLAUDE.md; update this file after major work.
- DO: keep protocol byte-map comments in service headers authoritative — update them when the protocol handling changes.
- DON'T: start `npm start` on this machine without asking — it opens live COM ports and commands Home Assistant devices.
- DON'T: commit real credentials; `.env`, `config/config.json`, `config/users.json`, and `.claude/settings*.json` must stay untracked.
- DON'T: push/deploy without asking — Garrett runs the push → pull → restart cycle to prod.
