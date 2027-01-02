# 📡 WB0Z Shack Control

[![CI](https://github.com/gauthig/wb0z-ShackControl/actions/workflows/ci.yml/badge.svg)](https://github.com/gauthig/wb0z-ShackControl/actions/workflows/ci.yml)
[![Security](https://github.com/gauthig/wb0z-ShackControl/actions/workflows/security.yml/badge.svg)](https://github.com/gauthig/wb0z-ShackControl/actions/workflows/security.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
![Node.js >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)

A lightweight, standalone **Node.js / Express + WebSocket** web application for controlling an amateur radio station from any desktop or tablet browser on your local network. It talks directly to your radio, amplifier, rotator, antenna tuner, and Home Assistant power relays — replacing Node-RED with zero database and zero frontend build step.

![WB0Z Shack Control Dashboard](docs/images/dashboard.png)

---

## What It Connects To

| Equipment / Service | Connection | Capabilities |
| :--- | :--- | :--- |
| **FlexRadio 8600** | UDP `4992` discovery + TCP `4992` + VITA-49 meters | Live Slices A/B, PA temp & fan RPM, RX/TX passbands, TX/RX status, APD toggle, RF drive slider with automatic amp drive cap |
| **Palstar LA-1K Amplifier** | Serial (`9600 8N1`, default `COM7`) | Operate/Standby (synced with front panel), Antenna 1–3, FWD power, temperature (°F), band & key status |
| **Yaesu G-800DXA Rotator (EA4TX ERC-Mini)** | Serial (`9600 8N1`, GS-232B, default `COM5`) | Azimuthal world-map beam compass, heading presets, target azimuth, press-and-hold manual jog with 2 s safety watchdog, Stop |
| **Palstar HF-Auto Tuner** | Serial (`4800 8N2` + DTR, default `COM4`) | Auto/Bypass mode, Antenna 1–3 with auto mode rules, SWR, TX watts, session peak hold, C/L stepper readout, automatic FlexRadio frequency feed |
| **Home Assistant** | REST API (`:8123` + Long-Lived Token) | Confirmed ON/OFF switching and live status sync for 13.8V supply, FlexRadio relay, and LA-1K amp smart plug |
| **MQTT Broker (Mosquitto)** | TCP `1883` | Mirrors confirmed station state to Home Assistant under `hamcontrol/global/*` |

---

## Quick Start

Requires **Node.js `>= 18`** (LTS recommended).

```bash
git clone https://github.com/gauthig/wb0z-ShackControl.git
cd wb0z-ShackControl
npm install
npm start
```

Open **`http://localhost:3000`** in your browser. See your OS install guide below for native `serialport` build tools, serial permissions, firewall rules, and auto-start setup.

---

## Documentation

### Installation Guides
- **[Windows 11 / 10 Installation](docs/INSTALL-WINDOWS.md)** — Node.js LTS + Build Tools, COM ports, Firewall, Task Scheduler / PM2
- **[Linux Installation](docs/INSTALL-LINUX.md)** — Debian/Ubuntu/Raspberry Pi/Fedora dependencies, `dialout` group, `/dev/serial/by-id/*`, UFW, `systemd`
- **[macOS (OS X) Installation](docs/INSTALL-MACOS.md)** — Homebrew, Xcode CLT, USB-serial drivers, `/dev/cu.*`, PM2 / `launchd`

### Operator, Configuration & Customization Manuals
- **[Complete User Manual](docs/USER-MANUAL.md)** — Dashboard controls, **Appearance** menu (all 13 theme colors & personal browser themes), **Users** management, and every field in the **Settings** menu
- **[Supported Devices & Hardware Setup](docs/DEVICES.md)** — Wiring, serial parameters, protocol quirks, and per-device configuration
- **[Configuration File Reference](docs/CONFIGURATION.md)** — Full `config/config.json` JSON schema
- **[Customization Tips](docs/CUSTOMIZATION.md)** — Custom WCAG AA themes, centering the azimuthal map on your QTH, presets, debug flags, and adding devices

### Developer, AI Tooling, Security & Legal
- **[Using Antigravity (Agents, Skills, Rules & MCP)](docs/ANTIGRAVITY.md)** — `.agents/` hardware rules, `Senior-Software-Architect` & `Senior-UIUX-Architect` review skill, and remote `shackcontrol` MCP setup
- **[Security Policy](SECURITY.md)** — Private-LAN model, auth/revocation/XSS protections, secret hygiene, and operator best practices
- **[License & Legal Notice](docs/LICENSE-INFO.md)** — Apache License 2.0 summary (full text in [LICENSE](LICENSE))

---

## Development Checks

```bash
npm run lint   # ESLint house style check
npm test       # Zero-hardware unit & integration test suite (node --test)
```

The server runs on Node.js 18 or later; linting (ESLint 10) needs Node.js 20.19 or later.
See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and
[CHANGELOG.md](CHANGELOG.md) for release history.

---

## License

Licensed under the **Apache License, Version 2.0** — see [LICENSE](LICENSE) and [docs/LICENSE-INFO.md](docs/LICENSE-INFO.md).
