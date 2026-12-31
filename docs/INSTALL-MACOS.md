# macOS (OS X) Installation Guide

Install and run **WB0Z Shack Control** on a Mac (Apple Silicon or Intel) connected to your station hardware.

---

## 1. Required Software & Libraries

| Requirement | Package / Version | Purpose |
| :--- | :--- | :--- |
| **Xcode Command Line Tools** | `xcode-select --install` | Clang / C++ build toolchain for native `serialport` compilation |
| **Homebrew** | [brew.sh](https://brew.sh) | Package manager for Node.js and Git |
| **Node.js (LTS)** | `>= 18.0.0` (20 / 22 / 24 LTS recommended) | Server runtime, `npm`, `fetch`, `node --test` |
| **USB-Serial Drivers** | Built-in FTDI/CDC, or vendor VCP driver for CH340/CP210x | Exposes RS-232 adapters under `/dev/cu.*` |

**Runtime npm libraries** (installed automatically by `npm install`): `express`, `ws`, `serialport`, `mqtt`, `jsonwebtoken`, `bcryptjs`.

---

## 2. Install Prerequisites

```bash
# Install Apple Command Line Tools (needed if serialport compiles native bindings)
xcode-select --install

# Install Node.js LTS and Git via Homebrew
brew install node git
node --version && npm --version
```

---

## 3. Identify Your Serial Device Paths

Plug in your USB-to-serial cables and list `/dev/cu.*` ports:

```bash
ls /dev/cu.usbserial-* /dev/cu.usbmodem*
```

- Always use **`/dev/cu.*`** (call-out devices) rather than `/dev/tty.*` on macOS so opening the port does not block waiting for DCD.
- FTDI and USB-CDC devices work natively on modern macOS; install the vendor VCP driver for CH340 or Silicon Labs CP210x adapters if they don't appear.

---

## 4. Clone & Install Dependencies

```bash
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl
npm install
```

*(Optional — dev Mac only, for the Antigravity/Claude MCP server):*
```bash
cd mcp && npm install && cd ..
```

---

## 5. Bootstrap Credentials & First Launch

```bash
# Optional: configure initial admin/MQTT passwords in untracked .env
cp .env.example .env
open -e .env

# Run linter and unit tests (zero hardware I/O)
npm run lint
npm test

# Start the server
npm start
```

If `ADMIN_DEFAULT_PASSWORD` is unset on first launch, check the terminal output for the auto-generated one-time admin password. Sign in at **http://localhost:3000**, change your password, and enter your `/dev/cu.*` paths in **Settings** (`/settings`).

If macOS prompts *"Do you want the application 'node' to accept incoming network connections?"*, click **Allow** so other LAN browsers and tablets can connect.

---

## 6. Run Automatically at Login

### Option A — PM2 (Simplest)
```bash
npm install -g pm2
pm2 start server/index.js --name shack-control
pm2 startup
pm2 save
```

### Option B — Native `launchd` LaunchAgent
Create `~/Library/LaunchAgents/com.wb0z.shackcontrol.plist` (verify `which node` — `/opt/homebrew/bin/node` on Apple Silicon, `/usr/local/bin/node` on Intel):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.wb0z.shackcontrol</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>server/index.js</string>
  </array>
  <key>WorkingDirectory</key>
  <string>/Users/youruser/wb0z-ShackControl</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/tmp/shackcontrol.out.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/shackcontrol.err.log</string>
</dict>
</plist>
```

Load and start:
```bash
launchctl load ~/Library/LaunchAgents/com.wb0z.shackcontrol.plist
```

---

## 7. Updating macOS Installation

```bash
cd ~/wb0z-ShackControl
git pull origin main
npm install
# Restart via PM2: pm2 restart shack-control
# Or launchd: launchctl kickstart -k gui/$(id -u)/com.wb0z.shackcontrol
```

---

## Troubleshooting

| Issue | Fix |
| :--- | :--- |
| Serial port missing in `/dev/cu.*` | Check **System Settings → Privacy & Security** for blocked USB-serial kernel/driver extensions. |
| Port hangs on open | Confirm you used `/dev/cu.*` (not `/dev/tty.*`). |
| `node-gyp` / `serialport` compile error | Run `xcode-select --install`, then `npm rebuild serialport`. |

See also: [Complete User Manual](USER-MANUAL.md) · [Device Setup](DEVICES.md) · [Windows Install](INSTALL-WINDOWS.md) · [Linux Install](INSTALL-LINUX.md)
