# Project: WB0Z Shack Control

## What this is
Standalone Node.js/Express web app that controls the WB0Z ham station from any
browser on the LAN — FlexRadio 8600, Palstar LA-1K amp, Yaesu G-800DXA rotator
(EA4TX ERC-Mini), Palstar HF-Auto tuner, plus Home Assistant power switching.
Replaces a Node-RED dashboard. Runs on Windows 11; production runs on a separate
shack PC (`192.168.1.155:3000`).

## Remote Production Server & Deploy Workflow
- **Two-machine setup:** This dev machine is **not** the server running ShackControl. Production runs on a separate Windows 11 PC at `http://192.168.1.155:3000` with the actual COM ports attached (HF-Auto tuner on COM4, ERC-Mini rotator on COM5, LA-1K amp on COM7).
- **Deploy cycle:** Edit files locally → commit/push → Garrett **manually** pulls on `192.168.1.155` → Garrett **manually** restarts the service (Windows Task Scheduler "Run" or restart script) → hard-refresh the browser (`Ctrl+Shift+R` / `Ctrl+F5`).
- OneDrive sync between the dev PC and server PC is not relied on for deploys; `git push` → `git pull` is the deploy mechanism.
- There is **no** process-manager auto-restart — once the Node.js process exits, it stays offline until Garrett manually restarts it.
- **Browser cache:** After `client/` changes, remind Garrett to hard-refresh (`Ctrl+Shift+R` / `Ctrl+F5`) once the server is back up — stale JS is a recurring trap.
- **Config overwrite gotcha:** Keep the repo's `config/config.json` / `config/config.template.json` in sync with any intentional server-side config sections (such as `serial.erc_mini_rotator`) — pulling overwrote server-local settings once and silently dropped a device section.

## Talking to the Remote Server via MCP (`shackcontrol`)
The local `shackcontrol` MCP server (`mcp/index.js`, configured in the local `wb0z-ShackControl-AG` Antigravity plugin) connects over the LAN to `http://192.168.1.155:3000` (LAN-only, `192.168.1.x`; JWT token cached and refreshed before 12h expiry).

| Tool | Auth needed | Description |
| --- | --- | --- |
| `health_check` | No | Server uptime, PID, Node version |
| `get_logs` | Yes (Admin JWT) | Last N lines from the 500-line log ring buffer (default 100) |
| `get_status` | Yes (Admin JWT) | Full live device state snapshot |
| `get_devices` | Yes (JWT) | Same as `get_status`, via authenticated endpoint |
| `restart_server` | Yes (Admin JWT) | **DO NOT CALL** — exits the Node.js process permanently; nothing auto-restarts it |

- **NEVER call `restart_server`** — it takes the shack server completely offline until Garrett manually restarts it.
- After Garrett confirms a redeploy/restart, use `get_logs`, `get_status`, and `health_check` to verify the new code is running and inspect live device state.

## Architecture
- `server/index.js` — entry point: Express REST API (`/api/*`), static frontend, WebSocket (`/ws`).
- `server/routes/devices.js` — equipment control endpoints.
- `server/routes/admin.js` — health, logs, status, restart (LAN-only via `server/middleware/lan-only.js`).
- `server/services/` — one module per device, each `start(config)/stop()`:
  `serial-helper.js` (shared lazy `serialport` loader & exponential reopen backoff),
  `serial.js` (LA-1K amp, COM7), `rotator.js` (ERC-Mini GS-232B, COM5),
  `tuner.js` (HF-Auto binary protocol, COM4), `flexradio.js` (UDP discovery + TCP),
  `mqtt.js` + `homeassistant.js` (HA status mirror + parallel REST control),
  `automation.js` (centralized cross-device frequency/RF-power rules).
- `server/services/state.js` — central live-state store; services push updates, websocket broadcasts them.
- `server/services/logbuffer.js` — 500-line in-memory ring buffer of console output served by `/api/admin/logs`.
- `client/` — vanilla JS, no build step. Each page script is an IIFE; `api.js` provides shared globals (`API`, `loadActiveTheme`).
- `config/*.json` — file-based storage (config, users, themes). No database.
- `mcp/index.js` — MCP stdio server exposing remote status/logs/health to the agent (loads `SHACK_URL`/`SHACK_USER`/`SHACK_PASS` from untracked `.env` or MCP env config).
- External: Home Assistant at `192.168.1.54` (MQTT 1883 + REST 8123).

## Hardware Protocol References
Detailed protocol byte maps and implementation notes live in `.agents/rules/` and load automatically when working on the corresponding service files:
- `.agents/rules/rotator-erc-mini.md` — ERC-Mini GS-232B serial protocol and jog watchdog (`server/services/rotator.js`)
- `.agents/rules/tuner-hf-auto.md` — Palstar HF-Auto 12-byte binary frames and set-frequency framing (`server/services/tuner.js`)
- `.agents/rules/amp-la1k.md` — Palstar LA-1K `;`-delimited status record and RF-sensing behavior (`server/services/serial.js`)
- `.agents/rules/flexradio-protocol.md` — FlexRadio 8600 SmartSDR `#`-delimited meters, filters, and APD state (`server/services/flexradio.js`)

## Review Agents & Skills
Project-tracked specialist review agents and orchestrator skill live under `.agents/`:
- `.agents/agents/Senior-Software-Architect.md` — Principal Software Engineer, Solutions Architect, Security & Performance Specialist (read-only reviewer).
- `.agents/agents/Senior-UIUX-Architect.md` — Principal UI/UX Designer, HCI Specialist & Product Experience Architect (read-only reviewer).
- `.agents/skills/architecture-ux-review/SKILL.md` — Orchestrates both agents through independent audit, cross-discipline peer review, constructive debate, and consensus to produce a consolidated, prioritized developer improvement report (no code changes without explicit approval).

## Build / run / test
```powershell
npm install          # once
npm start            # run server on http://localhost:3000
npm run lint         # ESLint — must pass before work is "done"
npm run lint:fix     # auto-fix mechanical violations
npm test             # node --test unit/integration suite (zero hardware I/O)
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
- **Naming:** camelCase for JS variables/functions; snake_case for `config.json`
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
- 2026-07-18 — Adopted codified house style + ESLint (flat config, `@stylistic`) — zero churn vs. Airbnb/Standard/Prettier which all fight the existing compact style — rejected: `airbnb-base` (ESM bias, heavy diff), `semistandard` (function-paren spacing churn), Prettier (expands compact guards).
- 2026-07-18 — `docs/README.md` reduced to a pointer at the root README — the two copies had diverged silently.
- 2026-07-18 — Flagged committed credentials (`setup.js` default admin password, `config.template.json` MQTT password) for removal/rotation.
- 2026-12-30 — Removed hardcoded credentials from git (`server/setup.js`, `config/config.template.json`, `README.md`, `docs/INSTALLATION.md`, and untracked `.claude/settings.json`); moved local secrets into gitignored `.env` (documented in `.env.example`).
- 2026-12-30 — Completed full `architecture-ux-review` remediation: eliminated stored XSS (`theme.js`/`users.js`), added live JWT revocation + first-frame WS auth + 60 ms WS coalescing, locked down CORS & admin logs/status, switched rotator jog to press-and-hold with directional limit/arrival fixes, made global themes admin-only with per-browser `localStorage` picker, added COM auto-reconnect + `automation.js` + `Cache-Control: no-cache`, upgraded WCAG AA contrast/accessibility/toasts/confirm modals, and added `node --test` suite.

## Known gotchas
- **ERC-Mini rotator:** commands terminate with CR only (`\r`, no LF); replies are GS-232B `AZ=aaa` format. Jog uses `R`/`L` continuous rotation + a 2 s server-side watchdog fed by client heartbeats.
- **HF-Auto tuner:** 4800 baud **8N2**; 12-byte binary status frames (13-bit power, 10-bit SWR/L); MANUAL mode has no serial command (front panel only); first set-frequency after connect is sent twice (firmware quirk).
- **LA-1K amp:** `;`-delimited status fields, terminate on `\r`; antenna is not reported back; RF-sensing only (no CAT frequency pre-feed). Missing `serialport` package → simulation mode; missing COM port → offline with retry. The app keeps running.
- **FlexRadio:** meter definitions use `#` delimiters; TX filter is `lo`/`hi` but slice filter is `filter_lo`/`filter_hi`; APD "calibrated" state derives from `equalizer_active` across multiple objects.
- **`config.json` `udp.pst_rotator` looks dead but isn't** — rotator/tuner are serial now, yet the dashboard heading presets still live under that legacy key.
- **Browser cache:** after `client/` changes, hard-refresh (`Ctrl+Shift+R` / `Ctrl+F5`) — stale JS is a recurring trap.
- **OneDrive:** this working copy is OneDrive-synced; retry briefly on partial file reads.

## Do / Don't
- DO: run `npm run lint` before calling any change done; update this file (and `CLAUDE.md` if still maintained) after major work.
- DO: keep protocol byte-map comments in service headers authoritative — update them when the protocol handling changes.
- DO: use `shackcontrol` MCP tools (`get_logs`, `get_status`, `health_check`) after Garrett confirms a redeploy to verify live behavior.
- DON'T: call the `restart_server` MCP tool — it kills the remote server permanently.
- DON'T: start `npm start` or `node server/index.js` on this machine without asking — it opens live COM ports and commands Home Assistant devices.
- DON'T: commit real credentials; `.env`, `config/config.json`, `config/users.json`, and `.claude/settings*.json` must stay untracked.
- DON'T: push/deploy without asking — Garrett runs the push → pull → restart cycle to prod.
