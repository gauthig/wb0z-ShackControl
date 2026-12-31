# Windows 11 / 10 Installation Guide

Install and run **WB0Z Shack Control** on the Windows PC connected to your station hardware.

---

## 1. Required Software & Libraries

| Requirement | Version | Purpose |
| :--- | :--- | :--- |
| **Node.js (LTS)** | `>= 18.0.0` (20 / 22 / 24 LTS recommended) | Server runtime, `npm`, `fetch`, `node --test` |
| **Windows Build Tools** | Bundled option in Node.js MSI | Compiles native `serialport` bindings (`@serialport/bindings-cpp`) if prebuilt binaries are unavailable |
| **Git for Windows** | Latest | Cloning and pulling updates from GitHub |

**Runtime npm libraries** (installed automatically by `npm install`): `express`, `ws`, `serialport`, `mqtt`, `jsonwebtoken`, `bcryptjs`.  
**Optional dev-PC MCP library** (`cd mcp && npm install`): `@modelcontextprotocol/sdk`.

---

## 2. Install Prerequisites

1. Download the 64-bit **Node.js LTS** `.msi` installer from [nodejs.org](https://nodejs.org).
2. Run the installer. On the *Tools for Native Modules* screen, leave **"Automatically install the necessary tools…"** checked.
3. Install Git from [git-scm.com](https://git-scm.com/download/win) if not already installed.
4. Open **PowerShell** and verify:
   ```powershell
   node --version
   npm --version
   git --version
   ```

---

## 3. Identify Your COM Ports

Open **Device Manager → Ports (COM & LPT)** and note the assigned COM ports:
- **Palstar LA-1K Amplifier:** default `COM7` (9600 8N1)
- **EA4TX ERC-Mini Rotator:** default `COM5` (9600 8N1)
- **Palstar HF-Auto Tuner:** default `COM4` (4800 8N2)

---

## 4. Clone & Install Dependencies

```powershell
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl
npm install
```

*(Optional — dev workstation only, for the Antigravity/Claude MCP server):*
```powershell
cd mcp
npm install
cd ..
```

---

## 5. Bootstrap Credentials & First Launch

1. *(Optional)* Copy `.env.example` to `.env` (gitignored) and set `ADMIN_DEFAULT_USER`, `ADMIN_DEFAULT_PASSWORD`, and `MQTT_PASSWORD`:
   ```powershell
   Copy-Item .env.example .env
   ```
   If `ADMIN_DEFAULT_PASSWORD` is omitted on a brand-new install, `server/setup.js` generates a random one-time password and prints it once in the startup log.
2. Start the server:
   ```powershell
   npm start
   ```
   On first start, the server creates `config/config.json` (from `config/config.template.json`), generates a random JWT secret, and creates `config/users.json`.
3. Open **http://localhost:3000**, sign in, change your admin password, and configure ports/IPs under **Settings** (`/settings`).

---

## 6. Allow LAN Access (Windows Firewall)

To reach the dashboard from tablets, laptops, or phones on your home network, allow TCP port `3000` on **Private** networks (run in an elevated PowerShell):

```powershell
New-NetFirewallRule -DisplayName "WB0Z Shack Control" `
  -Direction Inbound -Protocol TCP -LocalPort 3000 `
  -Action Allow -Profile Private
```

---

## 7. Run Automatically at Startup

### Option A — Windows Task Scheduler
1. Open **Task Scheduler → Create Task**.
2. **General:** Run whether user is logged on or not.
3. **Triggers:** New → *At startup*.
4. **Actions:** Start a program:
   - Program/script: `C:\Program Files\nodejs\node.exe`
   - Arguments: `server\index.js`
   - Start in: `C:\path\to\wb0z-ShackControl`
5. *(Note)* Task Scheduler does not automatically restart the process if stopped manually unless configured under **Settings → If the task fails, restart every…**.

### Option B — PM2 (Automatic Restart on Crash)
```powershell
npm install -g pm2 pm2-windows-startup
pm2-startup install
cd C:\path\to\wb0z-ShackControl
pm2 start server/index.js --name shack-control
pm2 save
```

---

## 8. Updating Windows Production

```powershell
cd C:\path\to\wb0z-ShackControl
git pull origin main
npm install
# Restart via Task Scheduler or: pm2 restart shack-control
```

`config/config.json`, `config/users.json`, and `.env` are gitignored and stay intact across pulls.

---

## Troubleshooting

| Issue | Fix |
| :--- | :--- |
| `node` not recognized | Reinstall Node.js LTS and open a new PowerShell window. |
| `serialport` build error during `npm install` | Install Node's *Tools for Native Modules* (Visual Studio C++ Build Tools) and re-run `npm install`. |
| COM port busy / access denied | Close any legacy app (PST Rotator, HF-AUTO Controller, Node-RED) holding the COM port. |
| Tablet cannot connect | Confirm Windows Firewall allows TCP `3000` on Private networks and check `ipconfig` for the server's LAN IP. |
| Forgot admin password | Stop the server, delete `config\users.json`, set `ADMIN_DEFAULT_PASSWORD` in `.env` (or check console output for the generated password), and start again. |

See also: [Complete User Manual](USER-MANUAL.md) · [Device Setup](DEVICES.md) · [Linux Install](INSTALL-LINUX.md) · [macOS Install](INSTALL-MACOS.md)
