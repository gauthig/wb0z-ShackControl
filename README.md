# 📡 WB0Z Shack Control

A standalone, zero-build **Node.js / Express + WebSocket** web application for controlling an amateur radio station from any desktop or tablet browser on your local network. It replaces a Node-RED dashboard by talking directly to your radio, amplifier, rotator, antenna tuner, and Home Assistant power relays — **no Node-RED, database, or frontend bundler required**.

![WB0Z Shack Control Dashboard](docs/images/dashboard.png)

---

## Table of Contents

- [Supported Devices & Configuration](#supported-devices--configuration)
- [Installation (Windows, Linux & macOS)](#installation-windows-linux--macos)
- [User & Operator Guide](#user--operator-guide)
- [Customization Tips](#customization-tips)
- [Using Antigravity (Agents, Skills, Rules & MCP)](#using-antigravity-agents-skills-rules--mcp)
- [Architecture & Development](#architecture--development)
- [Security Statement](#security-statement)
- [License](#license)

---

## Supported Devices & Configuration

Every device can be enabled, disabled, and configured either from the **Admin Settings** page (`/settings`) in the browser or directly in `config/config.json` (auto-created from `config/config.template.json` on first run). Restart the server after changing COM ports, IPs, or network ports.

| Device | Interface & Default Port | Protocol | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **FlexRadio 8600** | UDP `4992` (discovery) + TCP `4992` + ephemeral UDP meters | SmartSDR TCP + VITA-49 (`0x8002`) | Slices A/B freq & mode, PA temp, fan RPM, RX/TX filter passbands, TX/RX status, APD toggle & calibration state, RF drive power slider with amp drive cap |
| **Palstar LA-1K Amplifier** | Serial `COM7` (`9600 8N1`) | ASCII `;`-delimited status (`\r`), `AR1;`/`AM1;`/`AM2;`/`AA{n};` | Operate/Standby (synced with front-panel mode echo), antenna 1–3 selection, forward power, temperature (°F), band & key status, automatic RF-power limiting |
| **Yaesu G-800DXA Rotator (EA4TX ERC-Mini)** | Serial `COM5` (`9600 8N1`) | GS-232B (CR-only `\r` terminator) | Live azimuthal-equidistant beam compass, heading presets, target azimuth with arrival detection, press-and-hold manual jog with 2 s safety watchdog, Stop |
| **Palstar HF-Auto Tuner** | Serial `COM4` (`4800 8N2`, DTR asserted) | Native 12-byte binary frames + 4/10-byte commands | Auto/Bypass mode (Manual is front-panel only), antenna 1–3 with per-antenna default mode rules, SWR, TX watts, session peak hold, C/L stepper readout, automatic FlexRadio frequency feed |
| **Home Assistant Power Switching** | HTTP REST API (`http://<HA_IP>:8123`) | HA `/api/services/switch/turn_on\|off` + `/api/states` | Controls 13.8V supply, FlexRadio power relay, and LA-1K amp smart plug with post-command state confirmation and parallel status polling |
| **MQTT Broker (Mosquitto)** | TCP `1883` (`<HA_IP>`) | MQTT 3.1.1 / 5 (`mqtt` npm package) | Mirrors confirmed station state (`powerSupply`, `radioPower`, `ampPower`, `amp`, `tuner`, `TXStatus`) under `hamcontrol/global/*` and supports optional inbound entity state topics |

### Device-by-Device Configuration

#### 1. FlexRadio 8600 (`config.flexradio` & `/settings`)
- **Discovery (default):** Set `host_mode: "automatic"` with `discovery_port: 4992` and `tcp_port: 4992`. The server listens for VITA-49 broadcasts on the LAN and connects automatically.
- **Fixed IP:** Set `host_mode: "manual"` and enter the radio's IP in `host`.
- **Amp RF Drive Protection (`flexradio.amp_integration`):**
  - `amp_on_rf_power` (default `30` W): RF drive automatically applied when switching the LA-1K to **Operate**.
  - `amp_off_rf_power` (default `90` W): RF drive restored when switching to **Standby**.
  - `max_rf_power_with_amp` (default `50` W): Hard safety cap enforced on both the dashboard RF slider and the backend API while the LA-1K is online and in **Operate**.

#### 2. Palstar LA-1K Amplifier (`config.serial.palstar_la1k_amp` & `/settings`)
- Connect the LA-1K USB/RS-232 cable (`COM7` on Windows, `/dev/ttyUSB*` on Linux, `/dev/cu.usbserial-*` on macOS) at **9600 baud, 8N1**.
- Configure friendly antenna labels (`antenna_names["1".."3"]`, e.g., `HexBeam`, `EFHW`, `ZeroFive`).
- Leave `send_frequency: false` — the LA-1K firmware ignores CAT frequency pre-feed on COM7 and RF-senses the band on first transmit.
- *Note:* If the `serialport` native module is unavailable on a dev machine, the amp falls back to an explicit **SIMULATED** badge so you can test UI workflows safely.

#### 3. Yaesu G-800DXA via EA4TX ERC-Mini (`config.serial.erc_mini_rotator` & `/settings`)
- Connect the ERC-Mini USB port (`COM5` on Windows) at **9600 baud, 8N1** configured for **GS-232B** mode. No PST Rotator software is needed.
- Edit **Heading Presets** in **Settings → Antenna Rotator → Heading Presets** (stored under `config.udp.pst_rotator.presets` for backward compatibility).
- Commands use CR-only (`\r`) framing; manual jog sends `R\r` (CW) / `L\r` (CCW) while held with an 800 ms heartbeat and a 2-second server-side safety watchdog.

#### 4. Palstar HF-Auto Tuner (`config.serial.palstar_hf_auto_tuner` & `/settings`)
- Connect the HF-Auto remote serial port (`COM4` on Windows) at **4800 baud, 8N2** (the service asserts DTR automatically). No HF-AUTO Controller app is needed.
- Under **Settings → Palstar HF-Auto Tuner**, name Antennas `1`–`3` and choose each antenna's automatic `force_mode`:
  - `bypass` for resonant antennas (e.g., HexBeam)
  - `auto` for non-resonant antennas (e.g., EFHW, ZeroFive)
- Frequency changes on the active FlexRadio slice are automatically debounced (400 ms) and forwarded to the tuner so it pre-recalls stored C/L settings before you key down.

#### 5. Home Assistant & MQTT (`config.home_assistant`, `config.mqtt` & `/settings`)
- **Home Assistant REST API:**
  1. In Home Assistant, go to **Profile → Security → Long-Lived Access Tokens** and create a token.
  2. In Shack Control **Settings → Home Assistant**, enter `HA Base URL` (e.g., `http://192.168.1.54:8123`), paste the token, and enter the `entity_id` for `power_supply`, `amplifier`, and `radio_relay`.
  3. Saved tokens and MQTT passwords are **write-only** — they are never sent back to the browser (`✓ Saved` badge confirms storage; use the **Clear** checkbox to remove one).
- **MQTT Status Mirror:** Enter your Mosquitto broker IP, port (`1883`), username/password, and `topic_prefix` (default `hamcontrol/global`). Retained MQTT power topics are published only *after* Home Assistant confirms a switch transition.

For a field-by-field schema reference, see **[docs/CONFIGURATION.md](docs/CONFIGURATION.md)**.

---

## Installation (Windows, Linux & macOS)

### Required Software & Libraries

| Requirement | Version / Package | Purpose |
| :--- | :--- | :--- |
| **Node.js** | `>= 18.0.0` (20 LTS or 22/24 LTS recommended) | Server runtime, built-in `fetch`, `node --test` |
| **npm** | Bundled with Node.js | Package installation |
| **Git** | Any modern version | Cloning and deploying updates |
| **C/C++ Build Tools** | Platform-specific (see below) | Compiling native `serialport` bindings (`@serialport/bindings-cpp`) if prebuilt binaries aren't matched |

**Runtime npm libraries** (installed automatically by `npm install`):
- `express` — HTTP REST API & static frontend server
- `ws` — Real-time WebSocket state streaming
- `serialport` — Direct RS-232 / USB-serial I/O for amp, rotator, and tuner
- `mqtt` — Home Assistant Mosquitto status bridge
- `jsonwebtoken` & `bcryptjs` — JWT session auth & salted password hashing

**Optional MCP server library** (installed via `cd mcp && npm install`, dev workstation only):
- `@modelcontextprotocol/sdk` — Exposes remote station diagnostics to Antigravity / MCP clients

---

### Common Setup Steps (All Operating Systems)

```bash
# 1. Clone the repository
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl

# 2. Install server dependencies
npm install

# 3. (Optional) Configure local bootstrap credentials in untracked .env
cp .env.example .env
# Edit .env to set ADMIN_DEFAULT_USER, ADMIN_DEFAULT_PASSWORD, MQTT_PASSWORD, etc.
# If ADMIN_DEFAULT_PASSWORD is omitted, first startup generates a random password
# and prints it once in the console log.

# 4. Run tests & linter to verify the environment
npm run lint
npm test

# 5. Start the server
npm start
```

Open **`http://localhost:3000`** (or `http://<shack-pc-ip>:3000` from any LAN browser) and sign in.

---

### Windows 11 / 10

1. **Install Node.js LTS:** Download the 64-bit `.msi` from [nodejs.org](https://nodejs.org). On *Tools for Native Modules*, leave **"Automatically install the necessary tools"** checked so `serialport` can compile if needed.
2. **Identify COM Ports:** Open **Device Manager → Ports (COM & LPT)** and note the port numbers for your LA-1K (`COM7`), ERC-Mini (`COM5`), and HF-Auto (`COM4`).
3. **Allow LAN Access (Firewall):** Allow TCP port `3000` on **Private** networks when prompted, or run in an elevated PowerShell:
   ```powershell
   New-NetFirewallRule -DisplayName "WB0Z Shack Control" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```
4. **Run at Startup (Windows Task Scheduler or PM2):**
   - **Task Scheduler:** Create a task triggered *At startup* running `C:\Program Files\nodejs\node.exe` with arguments `server\index.js` and *Start in* set to your repo folder.
   - **PM2 (auto-restart on crash):**
     ```powershell
     npm install -g pm2 pm2-windows-startup
     pm2-startup install
     pm2 start server/index.js --name shack-control
     pm2 save
     ```

---

### Linux (Ubuntu / Debian / Raspberry Pi OS / Fedora)

1. **Install Node.js LTS & native build tools:**
   ```bash
   # Debian / Ubuntu / Raspberry Pi OS
   sudo apt update
   sudo apt install -y git build-essential python3 make g++ libudev-dev curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs

   # Fedora / RHEL
   # sudo dnf install -y git gcc-c++ make python3 systemd-devel nodejs
   ```
2. **Grant serial port permissions** (required for non-root access to USB-serial adapters):
   ```bash
   sudo usermod -aG dialout "$USER"
   # Log out and back in for group membership to take effect
   ```
3. **Find persistent serial device paths** (prefer `/dev/serial/by-id/...` over `/dev/ttyUSB0` so ports never swap across reboots):
   ```bash
   ls -l /dev/serial/by-id/
   ```
   Enter those paths in **Settings** (e.g., `/dev/serial/by-id/usb-FTDI_...`).
4. **Allow LAN firewall access (UFW):**
   ```bash
   sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
   ```
5. **Run as a `systemd` service** (`/etc/systemd/system/shack-control.service`):
   ```ini
   [Unit]
   Description=WB0Z Shack Control
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=simple
   User=youruser
   WorkingDirectory=/opt/wb0z-ShackControl
   ExecStart=/usr/bin/node server/index.js
   Restart=on-failure
   RestartSec=5
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```
   Enable and start:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now shack-control
   sudo journalctl -u shack-control -f
   ```

---

### macOS (OS X)

1. **Install Xcode Command Line Tools & Node.js LTS:**
   ```bash
   xcode-select --install
   brew install node git
   ```
2. **Install USB-Serial Drivers (if needed):** Modern macOS includes built-in FTDI/CDC drivers; for CH340 or Silicon Labs CP210x adapters, install the vendor macOS VCP driver.
3. **Find serial device paths:**
   ```bash
   ls /dev/cu.usbserial-* /dev/cu.usbmodem*
   ```
   Use the `/dev/cu.*` paths in **Settings** for your amp, rotator, and tuner.
4. **Run at Login (`launchd` or PM2):**
   - **PM2:** `npm install -g pm2 && pm2 start server/index.js --name shack-control && pm2 startup && pm2 save`
   - **launchd:** Create `~/Library/LaunchAgents/com.wb0z.shackcontrol.plist` invoking `/opt/homebrew/bin/node` with `server/index.js` and `WorkingDirectory` set to your repo path, then run `launchctl load ~/Library/LaunchAgents/com.wb0z.shackcontrol.plist`.

Full step-by-step installation details: **[docs/INSTALLATION.md](docs/INSTALLATION.md)**.

---

## User & Operator Guide

### Accounts & Roles
| Role | Capabilities |
| :--- | :--- |
| **Admin** | Full equipment control, **User Management** (`Users` tab), **Settings** (`/settings`), station-wide default theme editor, and admin diagnostic APIs |
| **Normal** | Full station equipment control, change own password, personal browser theme selection |
| **View-Only** | Live real-time monitoring of all panels and personal browser theme selection; all station controls are disabled |

- **First Sign-In:** Use your admin account (`wb0z` or `ADMIN_DEFAULT_USER` from `.env`) and immediately update your password via **Change Password** in the top-right bar.
- **Session Notices:** If a 12-hour token expires, an admin resets your password, or your role changes, active sessions disconnect immediately and the sign-in screen explains why.

### Operating Each Panel
1. **⚡ Power:**
   - Badges show live Home Assistant switch states (`ON` green, `OFF` neutral) and sync health (`HA SYNCED`, `VERIFYING…`, `HA ERROR`).
   - Buttons adapt to current state (`Turn ... ON` / `Turn ... OFF`). Turning any device **OFF** asks for confirmation and warns if downstream equipment (e.g., FlexRadio relay or LA-1K in Operate) is still energized.
2. **📻 FlexRadio:**
   - Header displays live `TX` / `RX` and `ONLINE` / `OFFLINE` badges.
   - Displays Slices A & B frequency/mode, PA temperature and fan speed (with non-color `⚠ Warm / High / CRITICAL` cues), RX & TX filter widths, and clickable **APD (Linearity)** toggle (`Off` / `Calibrating` / `Calibrated`).
   - Drag the **RF Drive Power** slider (0–100 W) to adjust output. While the LA-1K is online and in **Operate**, the slider and server automatically cap drive at `max_rf_power_with_amp` (default **50 W**).
3. **🧭 Antenna Rotator:**
   - Azimuthal-equidistant world map shows the 90° HexBeam pattern, 30° degree ticks, live heading, a dashed target marker while slewing, and a `ROTATING…` pill.
   - **Presets & Go:** Pick a preset or type a heading (`0–360`) and press `Enter` or **Go**.
   - **Manual Jog (Press & Hold):** Press and hold **◀ Left (CCW)** or **Right (CW) ▶** (mouse, touch, or Space/Enter key). Rotation stops immediately on release, focus loss, tab switch, or at the `0°` / `360°` travel limits.
   - **Stop:** Sends an immediate `A\r` halt command and remains clickable whenever the server connection is live.
4. **🔊 Palstar LA-1K Amp:**
   - Shows `ONLINE`, `SIMULATED`, or `OFFLINE`, real-time mode synced from the amp's own status record, frequency/band, key status, forward power (`W / 1500 W`), and temperature (`°F`).
   - Switching to **Operate** asks for confirmation and notifies you of the automatic FlexRadio RF drive adjustment.
   - *Hardware note:* The LA-1K does not report physical antenna selection in its serial status stream, so the highlighted antenna reflects the last commanded port.
5. **📶 Palstar HF-Auto Tuner:**
   - Displays `BYPASS` / `AUTO` / `MANUAL`, frequency, capacitance & inductance stepper positions (`N/A` in Bypass), dynamic-color **SWR (`1.0–5.0+`)**, **TX Watts**, and session **Peak Power**.
   - Selecting an antenna automatically applies its configured default mode (`Bypass` or `Auto`), which you can override at any time. **Manual** mode is front-panel only (hardware limitation).

### Administration
- **Appearance Tab:** Every user can click **Use on This Browser** to choose a personal theme (`Dark Amber`, `Midnight Blue`, `Light Slate`, `Matrix Green`, or custom) stored locally in `localStorage`. Admins can edit palettes with live preview, **Save as New Copy**, **Reset Preview**, or **Set Station Default**.
- **Users Tab (Admin):** Add accounts, edit display names/roles, **Enable/Disable** accounts (immediately terminating active sessions), reset passwords via a masked modal, or delete accounts (self-deletion and removing the last admin are blocked).
- **Settings Page (Admin):** Organized with everyday settings up front and collapsible **Advanced** hardware/network sections. Tracks unsaved edits and warns before navigating away.

---

## Customization Tips

1. **Create Custom Themes Without Overwriting Built-Ins:**
   - Open **Appearance**, click **Edit** on a close preset, tweak any of the 13 CSS variables with live preview, and click **Save as New Copy** (keeps built-in themes intact). All 4 built-in themes in `config/themes.json` meet WCAG 2.1 AA contrast (`>= 4.5:1`).
2. **Center the Azimuthal Compass Map on Your Own QTH:**
   - The world map coastlines in `client/js/azmap.js` are an azimuthal-equidistant SVG path projected around Apple Valley, CA (`34.5° N, 117.3° W`). To center the map on your own station QTH, regenerate the SVG path string for your lat/lon (e.g., from Natural Earth 110m coastlines projected onto the `200×200` viewBox, radius `78`) and update `client/js/azmap.js` plus the caption in `client/dashboard.html`.
3. **Tailor Antenna Labels, Tuner Rules & Rotator Presets:**
   - Update all three from **Settings** (`/settings`) — no JSON hand-editing required.
4. **Tune Amp RF Drive Automation & Temperature Units:**
   - Set `amp_on_rf_power`, `amp_off_rf_power`, `max_rf_power_with_amp`, and the automation toggle right inside **Settings → FlexRadio 8600**.
   - If your LA-1K firmware reports °F directly, set `"temperature_in": "F"` under `serial.palstar_la1k_amp` in `config/config.json`.
5. **Enable Verbose Hardware Diagnostics When Troubleshooting:**
   - Routine polling logs are silenced by default so the 500-line log ring buffer preserves startup and fault messages. Temporarily enable any of these per-service flags in `config/config.json` when debugging hardware:
     - `serial.palstar_la1k_amp.debug_raw: true`
     - `serial.erc_mini_rotator.debug_raw: true`
     - `serial.palstar_hf_auto_tuner.debug_frames: true`
     - `flexradio.debug_meters: true`
     - `home_assistant.debug_poll: true`
6. **Extend With New Devices or Automation Rules:**
   - Add a service module under `server/services/` exporting `start(config)` and `stop()`, push updates through `state.update(section, patch)`, and wire cross-device reactions cleanly inside `server/services/automation.js`.

---

## Using Antigravity (Agents, Skills, Rules & MCP)

This repository ships with tracked **Google Antigravity** customizations under `.agents/` and `AGENTS.md`, so anyone who clones the repo immediately gets the same protocol rules, specialist review agents, and workflows.

### Project-Tracked `.agents/` Layout
```text
AGENTS.md                                           # Always-on project guide, style rules & deploy workflow
.agents/
├── rules/                                          # Glob-triggered hardware protocol byte maps
│   ├── amp-la1k.md                                 #   Auto-loads on server/services/serial.js, etc.
│   ├── flexradio-protocol.md                       #   Auto-loads on server/services/flexradio.js, etc.
│   ├── rotator-erc-mini.md                         #   Auto-loads on server/services/rotator.js, etc.
│   └── tuner-hf-auto.md                            #   Auto-loads on server/services/tuner.js, etc.
├── agents/                                         # Read-only specialist review subagents
│   ├── Senior-Software-Architect.md                #   Architecture, security, performance & protocol auditor
│   └── Senior-UIUX-Architect.md                    #   Usability, visual design, data viz & WCAG AA auditor
└── skills/
    └── architecture-ux-review/
        ├── SKILL.md                                #   7-phase collaborative review orchestrator
        └── references/report-template.md           #   Consolidated developer report template
```

### Running the Collaborative Architecture & UX Review Skill
The **`architecture-ux-review`** skill orchestrates `Senior-Software-Architect` and `Senior-UIUX-Architect` through independent read-only audits, cross-discipline peer review, debate, moderator verification, and a prioritized developer improvement report (no code is modified without your approval).

Example prompts in Antigravity:
- *"Run `architecture-ux-review` on the whole project."*
- *"Use `architecture-ux-review` to audit the rotator controls and Settings screen."*

### Setting Up & Using the Remote `shackcontrol` MCP Server
The local MCP server (`mcp/index.js`) runs on your **dev PC** over stdio and connects over the LAN to the live production ShackControl server (e.g., `http://192.168.1.155:3000`) so Antigravity can inspect real-time device state and logs after deploys.

1. **Install MCP dependencies on your dev PC:**
   ```bash
   cd mcp
   npm install
   ```
2. **Create your untracked `.env` in the repo root** (copied from `.env.example`):
   ```env
   SHACK_URL=http://192.168.1.155:3000
   SHACK_USER=wb0z
   SHACK_PASS=your-admin-password
   ```
   `mcp/index.js` loads `mcp/.env` and repo-root `.env` automatically (without overriding explicit `process.env` values), so **no credentials need to be stored in `mcp_config.json` or git**.
3. **Register the MCP server in your Antigravity plugin** (`~/.gemini/config/plugins/wb0z-ShackControl-AG/mcp_config.json`):
   ```json
   {
     "mcpServers": {
       "shackcontrol": {
         "command": "node",
         "args": ["C:\\path\\to\\wb0z-ShackControl-AG\\mcp\\index.js"],
         "env": {}
       }
     }
   }
   ```
4. **Available MCP Tools:**

| Tool | Auth | Purpose |
| :--- | :--- | :--- |
| `health_check` | LAN-only | Verify remote server uptime, PID, and Node.js version |
| `get_status` | LAN + Admin JWT | Server memory usage + live snapshot of all devices |
| `get_logs` | LAN + Admin JWT | Retrieve last N lines (default `100`, max `500`) from the in-memory log ring buffer |
| `get_devices` | JWT | Authenticated live device state snapshot (same payload as the dashboard) |
| `restart_server` | LAN + Admin JWT | **Use with caution** — gracefully exits the process. If the shack PC has no auto-restarting process manager, this takes the server offline until manually restarted. |

5. **Recommended Two-Machine Dev → Prod Workflow:**
   - Edit & test locally (`npm run lint && npm test` — never run `npm start` on a dev PC without hardware) → commit & push to GitHub → `git pull` on the shack PC → restart the service → verify live behavior in Antigravity with `health_check`, `get_status`, and `get_logs`.

---

## Architecture & Development

```text
wb0z-ShackControl/
├── server/
│   ├── index.js                 # Express HTTP, security headers, no-cache static, graceful shutdown
│   ├── setup.js                 # First-run bootstrap (.env / random admin password + JWT secret)
│   ├── storage.js               # Windows-safe atomic JSON persistence (config, users, themes)
│   ├── auth.js                  # Async bcrypt, JWT signing & live user/role/password revocation
│   ├── websocket.js             # First-frame auth WS, 60 ms coalescing (0 ms safety flush), ping/pong
│   ├── middleware/lan-only.js   # Private-LAN IP gate for /api/admin/*
│   ├── routes/                  # auth, users, devices, config, settings, themes, admin
│   └── services/                # serial-helper, serial, rotator, tuner, flexradio, mqtt,
│                                # homeassistant, automation, state, logbuffer
├── client/                      # Vanilla HTML/CSS/JS (zero build step)
│   ├── index.html               # Sign-in page (public branding + expiry reason banners)
│   ├── dashboard.html           # Main operator dashboard, Appearance & Users tabs
│   ├── settings.html            # Admin configuration UI
│   ├── css/styles.css           # Theme-variable CSS, WCAG AA contrast, responsive & touch layout
│   └── js/                      # api, login, dashboard, settings, theme, users, azmap
├── config/
│   ├── config.template.json     # Secret-free default config template (tracked)
│   ├── themes.json              # 4 WCAG AA built-in palettes (tracked)
│   ├── config.json              # Machine-local live config (gitignored)
│   └── users.json               # Local user accounts with bcrypt hashes (gitignored)
├── mcp/                         # Stdio MCP server for remote diagnostics
├── test/                        # Zero-dependency `node --test` unit/integration suite
├── .agents/                     # Antigravity hardware rules, specialist agents & review skill
└── docs/                        # INSTALLATION.md, CONFIGURATION.md & dashboard screenshot
```

```bash
npm run lint      # ESLint house style check (must pass before commit)
npm run lint:fix  # Auto-fix mechanical style violations
npm test          # Run unit/integration tests (zero hardware or network I/O)
```

---

## Security Statement

WB0Z Shack Control operates **real RF transmitters, a high-power linear amplifier, a physical antenna rotator, and AC mains power relays**. Treat security seriously:

### Deployment Model
- **Designed for a trusted private LAN (`192.168.x.x` / `10.x.x.x` / `172.16–31.x.x`).**
- **Do NOT expose port `3000` directly to the public internet.** For remote operation away from the shack, connect over a private VPN (such as **WireGuard** or **Tailscale**) or place the app behind an HTTPS reverse proxy with TLS and additional access controls.

### Implemented Security Controls
- **Authentication & Live Revocation:** Passwords are stored exclusively as salted **bcrypt** hashes (`bcryptjs`, async). JWTs are verified against live user storage on every request and WebSocket connection — disabling, deleting, demoting, or resetting a user's password immediately revokes access and disconnects open WebSockets (`4001`).
- **First-Frame WebSocket Auth:** Tokens are sent in the initial WebSocket auth frame rather than URL query strings, preventing token leakage into browser history or server logs.
- **XSS, Injection & CORS Hardening:** Frontend rendering uses DOM APIs/`textContent` (zero untrusted `innerHTML`), backed by strict server-side input/color/slug/numeric validation, prototype-pollution guards, same-origin CORS policy, login rate limiting (`429`), and `Content-Security-Policy` / `X-Frame-Options: DENY` / `X-Content-Type-Options: nosniff` headers.
- **Secret Hygiene:** `.env`, `mcp/.env`, `config/config.json`, `config/users.json`, and `.claude/settings*.json` are gitignored. Saved secrets (`mqtt.password`, `home_assistant.token`, `site.jwt_secret`) are masked on read APIs and preserved on partial updates.
- **Diagnostic Endpoint Gating:** `/api/admin/*` routes enforce a LAN-only IP check, and `/api/admin/logs`, `/api/admin/status`, and `/api/admin/restart` additionally require an **Admin JWT**.

### Operator & Admin Best Practices
- Set a strong unique admin password on first run and assign **Normal** or **View-Only** roles to non-admin operators.
- Never commit `.env`, `config/config.json`, or `config/users.json` to version control; rotate passwords and Home Assistant tokens immediately if ever exposed.
- Keep Node.js and npm dependencies updated (`npm audit`).
- **Reporting Security Issues:** Please report suspected vulnerabilities privately to the repository maintainer rather than opening a public issue with exploit details.

---

## License

Licensed under the **Apache License, Version 2.0** (the "License"); you may not use this project except in compliance with the License. You may obtain a copy of the License in the **[LICENSE](LICENSE)** file or at:

https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an **"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND**, either express or implied. See [LICENSE](LICENSE) for the specific language governing permissions and limitations under the License.
