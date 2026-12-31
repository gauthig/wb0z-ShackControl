# Linux Installation Guide

Install and run **WB0Z Shack Control** on Ubuntu, Debian, Raspberry Pi OS, Fedora, or RHEL connected to your station hardware.

---

## 1. Required Software & Libraries

| Requirement | Package / Version | Purpose |
| :--- | :--- | :--- |
| **Node.js (LTS)** | `>= 18.0.0` (20 / 22 / 24 LTS recommended) | Server runtime, `npm`, `fetch`, `node --test` |
| **C/C++ Build Toolchain** | `build-essential`, `python3`, `make`, `g++`, `libudev-dev` (or Fedora `gcc-c++`, `systemd-devel`) | Native compilation & udev detection for `serialport` |
| **Git** | `git` | Cloning and pulling updates |

**Runtime npm libraries** (installed automatically by `npm install`): `express`, `ws`, `serialport`, `mqtt`, `jsonwebtoken`, `bcryptjs`.

---

## 2. Install Prerequisites

### Ubuntu / Debian / Raspberry Pi OS
```bash
sudo apt update
sudo apt install -y git curl build-essential python3 make g++ libudev-dev
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version && npm --version
```

### Fedora / RHEL
```bash
sudo dnf install -y git gcc-c++ make python3 systemd-devel nodejs npm
node --version && npm --version
```

---

## 3. Serial Port Permissions & Persistent Device Paths

1. Grant your Linux user access to USB-serial devices (no `root` required):
   ```bash
   sudo usermod -aG dialout "$USER"
   # On Arch/some distros, use `uucp` instead of `dialout`.
   ```
   **Log out and back in** for the new group membership to take effect.
2. Find persistent device symlinks (strongly preferred over `/dev/ttyUSB0`, which can swap after reboots):
   ```bash
   ls -l /dev/serial/by-id/
   ```
   Record the full paths (e.g., `/dev/serial/by-id/usb-FTDI_FT232R_...`) for your LA-1K amp, ERC-Mini rotator, and HF-Auto tuner.

---

## 4. Clone & Install Dependencies

```bash
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl
npm install
```

*(Optional — dev machine only, for the Antigravity/Claude MCP server):*
```bash
cd mcp && npm install && cd ..
```

---

## 5. Bootstrap Credentials & First Launch

```bash
# Optional: set initial admin/MQTT passwords in untracked .env
cp .env.example .env
nano .env

# Verify environment (zero hardware I/O)
npm run lint
npm test

# Start the server
npm start
```

If `ADMIN_DEFAULT_PASSWORD` is omitted from `.env`, first run prints a randomly generated one-time admin password to stdout. Sign in at **http://localhost:3000**, change your password, and enter your `/dev/serial/by-id/...` paths in **Settings** (`/settings`).

---

## 6. Firewall (UFW)

Allow LAN-only access on TCP port `3000` (adjust subnet to match your LAN):

```bash
sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp
```

---

## 7. Run as a `systemd` Service

Create `/etc/systemd/system/shack-control.service` (replace `youruser` and `/opt/wb0z-ShackControl`):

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

Enable, start, and view logs:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now shack-control
sudo journalctl -u shack-control -f
```

---

## 8. Updating Linux Production

```bash
cd /opt/wb0z-ShackControl
git pull origin main
npm install
sudo systemctl restart shack-control
```

---

## Troubleshooting

| Issue | Fix |
| :--- | :--- |
| `EACCES` opening `/dev/ttyUSB*` | Run `sudo usermod -aG dialout "$USER"` and log out/in (or restart the systemd service). |
| Ports swap after reboot | Use `/dev/serial/by-id/...` paths in **Settings** instead of `/dev/ttyUSB0`. |
| `serialport` fails to compile | Confirm `build-essential`, `python3`, and `libudev-dev` are installed, then run `npm rebuild serialport`. |
| FlexRadio UDP discovery blocked | Allow UDP port `4992` from your LAN subnet in UFW (`sudo ufw allow from 192.168.1.0/24 to any port 4992 proto udp`). |

See also: [Complete User Manual](USER-MANUAL.md) · [Device Setup](DEVICES.md) · [Windows Install](INSTALL-WINDOWS.md) · [macOS Install](INSTALL-MACOS.md)
