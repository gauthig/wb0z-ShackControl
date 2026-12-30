# Installation Guide — Windows, Linux & macOS

This guide walks through installing and running **WB0Z Shack Control** on the
machine physically connected to your station hardware (Windows 11/10, Linux, or
macOS / OS X).

---

## 1. Prerequisites & Required Libraries

- **Node.js `>= 18.0.0`** (20 LTS or 22/24 LTS recommended) — includes `npm`
- **Git** — for cloning and pulling updates from GitHub
- **Native C/C++ build tools** — required if `serialport` needs to compile its
  native bindings (`@serialport/bindings-cpp`) on your OS/CPU

All JavaScript runtime libraries (`express`, `ws`, `serialport`, `mqtt`,
`jsonwebtoken`, `bcryptjs`) are installed automatically by `npm install`.

---

## 2. Platform Setup

### Windows 11 / 10

1. Download and run the 64-bit **Node.js LTS** `.msi` installer from
   [https://nodejs.org](https://nodejs.org).
   - On the *Tools for Native Modules* screen, leave **"Automatically install
     the necessary tools…"** checked so `serialport` can build if needed.
2. Verify in PowerShell or Command Prompt:
   ```powershell
   node --version
   npm --version
   git --version
   ```
3. Open **Device Manager → Ports (COM & LPT)** and note your serial port numbers
   (defaults: LA-1K amp `COM7`, ERC-Mini rotator `COM5`, HF-Auto tuner `COM4`).
4. Allow TCP port `3000` through Windows Firewall on **Private** networks:
   ```powershell
   New-NetFirewallRule -DisplayName "WB0Z Shack Control" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```

### Linux (Ubuntu / Debian / Raspberry Pi OS / Fedora)

1. Install Node.js LTS, Git, and native build dependencies:
   ```bash
   # Ubuntu / Debian / Raspberry Pi OS
   sudo apt update
   sudo apt install -y git build-essential python3 make g++ libudev-dev curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs

   # Fedora / RHEL
   # sudo dnf install -y git gcc-c++ make python3 systemd-devel nodejs
   ```
2. Add your user to the `dialout` group so Node.js can open USB-serial ports
   without running as `root`:
   ```bash
   sudo usermod -aG dialout "$USER"
   ```
   Log out and back in for the new group membership to take effect.
3. Identify persistent serial device paths (preferred over `/dev/ttyUSB0` because
   they stay stable across reboots):
   ```bash
   ls -l /dev/serial/by-id/
   ```
4. If UFW is enabled, allow LAN access on port `3000`:
   ```bash
   sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
   ```

### macOS (OS X)

1. Install Xcode Command Line Tools and Node.js LTS via Homebrew:
   ```bash
   xcode-select --install
   brew install node git
   ```
2. If you use CH340 or CP210x USB-to-serial adapters, install the vendor macOS
   VCP driver (FTDI and standard CDC adapters work out of the box).
3. List connected serial ports:
   ```bash
   ls /dev/cu.usbserial-* /dev/cu.usbmodem*
   ```

---

## 3. Download & Install the Application

```bash
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl
npm install
```

*(Optional — on your development PC only, if using the Antigravity/Claude MCP server):*
```bash
cd mcp
npm install
cd ..
```

---

## 4. Configure Local Credentials & Station Settings

1. *(Optional)* Copy `.env.example` to `.env` (gitignored) and set your preferred
   first-run admin credentials and MQTT password:
   ```bash
   cp .env.example .env
   ```
   If `ADMIN_DEFAULT_PASSWORD` is left unset on a brand-new install,
   `server/setup.js` generates a random one-time admin password and prints it
   once in the startup console output.
2. Start the server once (`npm start`). On first launch it automatically:
   - Clones `config/config.template.json` → `config/config.json` (gitignored)
   - Generates a random `site.jwt_secret`
   - Seeds `config/users.json` (gitignored) with the initial admin user
3. Open **`http://localhost:3000`** in your browser, sign in, and change the
   admin password immediately from **Change Password** in the top bar.
4. Open **Settings** (`/settings`) to configure:
   - Station callsign & site name
   - Serial COM ports / `/dev/serial/by-id/...` / `/dev/cu.*` paths and baud rates
   - FlexRadio discovery/manual IP & amplifier RF drive limits
   - Antenna names, HF-Auto default modes, and rotator heading presets
   - Home Assistant base URL, long-lived access token, entity IDs, and MQTT broker
5. Restart the server so hardware and network changes take effect.

See **[CONFIGURATION.md](CONFIGURATION.md)** for full details on every setting.

---

## 5. Run Automatically on Boot

### Windows — Task Scheduler or PM2
- **Task Scheduler:** Create a task triggered *At startup* running
  `C:\Program Files\nodejs\node.exe` with argument `server\index.js` and
  *Start in* set to the repo directory.
- **PM2:**
  ```powershell
  npm install -g pm2 pm2-windows-startup
  pm2-startup install
  pm2 start server/index.js --name shack-control
  pm2 save
  ```

### Linux — `systemd`
Create `/etc/systemd/system/shack-control.service`:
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
Then run:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now shack-control
```

### macOS — PM2 or `launchd`
```bash
npm install -g pm2
pm2 start server/index.js --name shack-control
pm2 startup
pm2 save
```

---

## 6. Updating an Existing Installation

```bash
git pull origin main
npm install
# Restart the ShackControl service
```

Your server-local `config/config.json`, `config/users.json`, and `.env` files
are gitignored and are preserved across updates.

---

## Troubleshooting

| Problem | Fix |
| :--- | :--- |
| `node` not recognized | Reinstall Node.js LTS and open a new terminal. |
| `npm install` fails building `serialport` | Install OS build tools (Windows Build Tools, Linux `build-essential python3 libudev-dev`, macOS `xcode-select --install`) and re-run `npm install`. |
| Linux `EACCES` opening `/dev/ttyUSB*` | Run `sudo usermod -aG dialout "$USER"` and log out/in. |
| Can't reach from tablet/phone | Confirm TCP port `3000` is allowed on your LAN firewall and both devices are on the same private subnet. |
| Device shows `OFFLINE` | Check equipment power, USB cable, and port name in **Settings**. Serial services auto-reconnect automatically when the port returns. |
| Forgot admin password | Stop the server, delete `config/users.json`, set `ADMIN_DEFAULT_PASSWORD` in `.env` (or watch stdout for the generated password), and start the server. |
