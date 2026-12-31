# Complete User Manual

This manual covers daily station operation and every setting across the **Dashboard**, **Appearance**, **Users**, and **Settings** menus.

---

## Table of Contents

1. [Signing In, Roles & Navigation](#1-signing-in-roles--navigation)
2. [Dashboard Operations](#2-dashboard-operations)
3. [Appearance Menu (Complete Reference)](#3-appearance-menu-complete-reference)
4. [Users Menu (Admin Only)](#4-users-menu-admin-only)
5. [Settings Menu — Complete Field-by-Field Reference (Admin Only)](#5-settings-menu--complete-field-by-field-reference-admin-only)
6. [Status Badges & Troubleshooting](#6-status-badges--troubleshooting)

---

## 1. Signing In, Roles & Navigation

### Accounts & Roles
| Role | Dashboard Control | Appearance | Users | Settings |
| :--- | :--- | :--- | :--- | :--- |
| **Admin** | Full control | Personal browser theme + edit/create/delete station themes & default | Full user management | Full configuration |
| **Normal** | Full control | Personal browser theme (`Use on This Browser`) | Hidden | Hidden |
| **View-Only** | Read-only monitoring (controls disabled) | Personal browser theme (`Use on This Browser`) | Hidden | Hidden |

### Top Bar & Session Handling
- **Connection Indicator:**
  - **Dashboard:** Green `live` dot when WebSocket telemetry is connected; amber `connecting…` while handshaking; red `reconnecting…` with a top-of-page warning banner (`"Connection to server lost — telemetry may be stale"`) during outages. All controls automatically pause while disconnected.
  - **Settings:** Lightweight `/api/health` server status pill (`server online` / `server unreachable`) checked every 30 seconds.
- **Change Password:** Click **Change Password** in the top bar, enter your current password and a new password (minimum 6 characters; use the **Show / Hide** button to verify), and press **Update Password** (or `Enter`). Older sessions on other devices are signed out automatically while your active tab stays logged in.
- **Session Redirect Notices:** If your 12-hour token expires, an admin disables your account, resets your password, or changes your role, you are redirected to the sign-in screen with a clear banner explaining why.

---

## 2. Dashboard Operations

### ⚡ Power
- Displays live Home Assistant states (`ON` green, `OFF` neutral) for **13.8V Supply**, **FlexRadio 8600**, and **LA-1K Amp**, plus sync health (`HA SYNCED`, `VERIFYING…`, `SYNCING…`, `HA ERROR`, `HA OFF`).
- Buttons show explicit actions (**Turn … ON** or red **Turn … OFF**).
- **Power-OFF Confirmation:** Clicking any **Turn … OFF** button opens a confirmation modal. Turning off the **13.8V Supply** while the radio or amp is still ON—or cutting **Amp Power** while the LA-1K is in **Operate**—displays an extra equipment-safety warning.
- While Home Assistant executes and verifies (~600 ms), buttons read `Turning ON…` / `Turning OFF…` and the header shows `VERIFYING…`.

### 📻 FlexRadio
- **Header Badges:** `TX` (red) / `RX` (neutral) and `ONLINE` (green) / `OFFLINE` (red).
- **Slices A & B:** Live frequency (`MHz`), mode (`USB`, `LSB`, `CW`, etc.), and `ACTIVE` / `IDLE` badge.
- **Telemetry:**
  - **PA Temp:** Color-coded with text/icon warnings (`<140 °F` green, `140–158 °F` amber `⚠ Warm`, `>158 °F` red `⚠ High`, `>=180 °F` `⚠ CRITICAL`). Shows `—` when offline.
  - **Fan Speed:** Color-coded RPM (`<=1600` green, `1601–2500` amber `(Fast)`, `>2500` red `⚠ High`). Shows `—` when offline.
  - **RX Filter & TX Filter:** Total passband width plus low/high edges (e.g., `2.8 kHz (100–2900 Hz)`).
  - **APD (Linearity):** Clickable chip showing `Off`, `Calibrating`, or `Calibrated`. Click to toggle Adaptive Pre-Distortion.
- **RF Drive Power Slider (0–100 W):**
  - Dragging adjusts FlexRadio transmit drive (debounced 150 ms).
  - When **automatic RF limiting** is enabled and the LA-1K is online in **Operate**, the slider visually caps at `Max Safe Drive w/ Amp` (default **50 W**) and displays `Drive capped at 50 W (Amp Operate)`. The server also enforces this cap and displays a warning toast if clamped.

### 🧭 Antenna Rotator
- **Azimuthal Compass:** Displays the world map centered on the station QTH, 30° tick marks, a 90° HexBeam sector pointing at the live heading, a dashed cyan **target marker** while slewing, and an amber **`ROTATING…`** badge until arrival.
- **Preset Heading:** Pick any saved DX heading from the dropdown to slew immediately.
- **Target Azimuth (0–360°) & Go:** Type a heading (`0–360`) and press `Enter` or click **Go**.
- **Manual Jog (Press & Hold):**
  - Press and hold **◀ Left (CCW)** or **Right (CW) ▶** using mouse, touchscreen, or keyboard (`Space` / `Enter`).
  - Rotation stops **immediately** when you release the button, lose window focus, switch tabs, close the page, or reach `0°` / `360°`.
  - The CCW button automatically disables at `0°` (`At 0° limit`), and CW disables at `360°` (`At 360° limit`).
- **Stop:** Immediately sends `A\r` to halt all movement. Remains clickable whenever the WebSocket connection is live.

### 🔊 Palstar LA-1K Amp
- **Status Badge:** `ONLINE` (green), `SIMULATED` (amber — dev fallback without `serialport`), or `OFFLINE` (red — controls disabled).
- **Readouts:** Mode (`OPERATE` / `STANDBY`, synced from the amp's own status echo), Frequency, Band, Key Status, **FWD Power** (`W / 1500 W`), and **Temperature** (`°F`, bar shifts green `<130 °F` → amber `130–160 °F` → red `>160 °F`).
- **Operate / Standby:** Clicking **Operate** opens a confirmation modal noting the automatic FlexRadio RF drive limit (if enabled) and shows a toast confirming the applied drive level.
- **Antenna Selection (1–3):** Switches LA-1K antenna port. *(Note: The LA-1K does not report antenna port back in serial telemetry, so the highlight reflects the last commanded port.)*

### 📶 Palstar HF-Auto Tuner
- **Status Badge:** `ONLINE` (green) or `OFFLINE` (red — controls disabled and stale readings cleared).
- **Readouts:** Mode (`AUTO` / `BYPASS` / `MANUAL`), Frequency, Capacitance & Inductance stepper positions (`N/A (Bypass)` when bypassed), **SWR (`1.0–5.0+` scale**, green `<1.5:1` → amber `1.5–2.5:1` → red `>2.5:1`), **TX Watts**, and session **Peak Power**.
- **Tuner Mode:** Switch between **Bypass** and **Auto** (**Manual** is front-panel only).
- **Antenna Selection (1–3):** Switches antenna and automatically applies that antenna's configured default mode (`Bypass` or `Auto`), which you can override at any time.

---

## 3. Appearance Menu (Complete Reference)

Click the **Appearance** tab in the navigation bar to choose a personal theme or (as an Admin) customize station-wide palettes.

### Saved Themes Panel (All Users)
Displays every saved theme card with its color preview swatches and status badges (`DEFAULT` = station-wide default; `ACTIVE` / `THIS BROWSER` = currently applied in your browser):
- **Use on This Browser** *(All roles — Admin, Normal, View-Only):* Saves your personal preference in `localStorage` (`hamctl_theme_override`) and applies it immediately on this device without changing anyone else's screen.
- **Use Station Default** *(header button, shown when a personal override is active):* Clears your local browser override and reverts to the station-wide default theme.
- **Set Station Default** *(Admin only):* Makes that theme the default for all users and the sign-in screen (`PUT /api/themes/active`).
- **Edit** *(Admin only):* Loads that theme's name, ID, and 13 colors into the Customize Station Palette editor with live preview.
- **Delete** *(Admin only):* Permanently deletes a saved theme (after confirmation). You cannot delete the last remaining theme.

### Customize Station Palette Panel (Admin Only)
Non-admin users see an informational banner explaining that palette editing is Admin-only and pointing them to **Use on This Browser**.

#### Metadata Fields
| Field | Description & Validation |
| :--- | :--- |
| **Theme Name** | Friendly display label shown on theme cards (up to 60 characters, e.g., `Night Contest`). |
| **Theme ID** | Unique identifier slug: `1–40` lowercase letters, numbers, and hyphens (`a–z`, `0–9`, `-`, e.g., `night-contest`). Saving with an existing ID updates that theme; use **Save as New Copy** to avoid overwriting a built-in theme. |

#### Color Swatches (All 13 CSS Variables)
Adjusting any color picker updates the dashboard **live** so you can preview contrast and readability before saving:

| Color Setting | CSS Variable | Where It Is Used |
| :--- | :--- | :--- |
| **Background** | `--bg` | Main page background behind all cards |
| **Surface** | `--surface` | Card backgrounds, top bar, navigation bar, modals, and toasts |
| **Surface 2** | `--surface2` | Secondary surfaces: inputs, slice boxes, unselected buttons, compass dial interior, advanced `<details>` boxes |
| **Border** | `--border` | Card outlines, dividers, input borders, table borders, compass rings |
| **Text** | `--text` | Primary readable text, values, button labels, headings inside modals |
| **Muted Text** | `--text-muted` | Secondary labels, card headers, timestamps, field hints, neutral status badges |
| **Primary** | `--primary` | Active tab underline, primary buttons (`Go`, `Save`), active button-group selections, callsign, compass beam sector, slider thumb, focus outlines |
| **Primary Text** | `--primary-text` | Text color placed *on top of* `--primary` backgrounds (ensure ≥ 4.5:1 contrast with Primary) |
| **Accent** | `--accent` | Compass center QTH dot, target heading marker, Tuner Peak Power bar, info banners |
| **Success** | `--success` | `ON`, `ONLINE`, `OPERATE`, `CALIBRATED`, `HA SYNCED`, healthy temperature/fan/SWR indicators, `ok` toasts |
| **Warning** | `--warning` | `ROTATING…`, `VERIFYING…`, `CALIBRATING`, `SIMULATED`, View-Only banner, warm/medium SWR/temp warnings, amp drive cap notice |
| **Danger** | `--danger` | `OFFLINE`, `HA ERROR`, `TX` badge, critical overheat/high-SWR alerts, validation errors |
| **Gauge Track** | `--gauge-track` | Unfilled background track of linear power, SWR, and temperature bars |

#### Editor Action Buttons
- **Save & Set as Station Default:** Validates the ID and `#RRGGBB` hex colors, saves the theme to `config/themes.json`, and sets it as the station default.
- **Save as New Copy:** Automatically appends `-copy` (or `-copy-2`, etc.) to the Theme ID and `(Copy)` to the Theme Name, saving as a brand-new theme without overwriting the original preset.
- **Reset Preview:** Discards unsaved color picker edits and restores your active theme's colors immediately. *(Navigating away from the Appearance tab also reverts any unsaved preview automatically.)*

---

## 4. Users Menu (Admin Only)

Click the **Users** tab to manage station accounts:
- **+ Add User:** Creates a new account.
  - **Username:** `2–32` characters (`a-z`, `A-Z`, `0-9`, `_`, `.`, `-`).
  - **Display Name:** Shown in the top bar (up to 64 characters).
  - **Role:** `Admin`, `Normal`, or `View-Only`.
  - **Password:** Minimum 6 characters (with **Show / Hide** toggle).
- **Edit:** Update Display Name, Role, or toggle **Disable this account** (hidden for your own row). Changing a user's role or disabling them immediately closes their active WebSocket sessions.
- **Reset PW:** Opens a **masked password modal** (New Password + Confirm Password + Show/Hide toggle) so passwords are never exposed in plaintext browser prompts. Immediately signs out the user's open sessions.
- **Enable / Disable:** One-click toggle (with confirmation before disabling) to suspend or restore login access. Disabled on your own account (`YOU` badge) and blocked on the last active admin.
- **Delete:** Permanently removes an account (with confirmation). Blocked for your own account and the last active admin.

---

## 5. Settings Menu — Complete Field-by-Field Reference (Admin Only)

Click **Settings** in the navigation bar (`/settings`). Everyday station preferences appear at the top of each card, while hardware ports and network options are tucked into collapsible **Advanced** sections.

> **Important:** Unchecking a device's **Enabled** checkbox automatically disables its sub-fields. Navigating away with unsaved edits prompts a confirmation dialog so changes are never lost accidentally. Connection/hardware changes take effect after restarting the server.

### 5.1 Station Identity & Server
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **Site Name** | Main | Station title shown on the Login card, Dashboard header, and browser tab (e.g., `WB0Z - Flex 8600`). |
| **Station Callsign** | Main | Highlighted callsign badge in the top bar (e.g., `WB0Z`). |
| **Server / HTTP Port** | *Advanced* | TCP port the HTTP + WebSocket server listens on (`1–65535`, default `3000`). WebSocket shares `/ws` on this port. |
| **Bind Address** | *Advanced* | Network interface to listen on (`0.0.0.0` for all LAN interfaces, or a specific IP). |
| **Login Token Expiry** | *Advanced* | JWT session lifetime (`s`, `m`, `h`, or `d` — e.g., `12h`, `24h`, `7d`). Validated before saving so bad values cannot lock out logins. |

### 5.2 FlexRadio 8600 & Amp Drive Limits
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **FlexRadio Enabled** | Main | Enables/disables the FlexRadio SmartSDR discovery, TCP, and VITA-49 meter service. |
| **Automatically limit RF drive power when LA-1K is in Operate** | Main | Toggles `automation.amp_rf_power_limiting.enabled`. When checked, switching LA-1K to Operate/Standby adjusts FlexRadio drive and enforces the max drive ceiling. |
| **Amp Operate Drive (W)** | Main | RF drive (`0–100` W, default `30`) automatically sent to the FlexRadio when switching LA-1K to **Operate**. |
| **Amp Standby Drive (W)** | Main | RF drive (`0–100` W, default `90`) automatically restored when switching LA-1K to **Standby**. |
| **Max Safe Drive w/ Amp (W)** | Main | Hard safety cap (`0–100` W, default `50`) enforced on the dashboard RF slider and backend API whenever the LA-1K is online in **Operate**. |
| **Host Mode** | *Advanced* | `Automatic (discovery)` listens for UDP broadcasts; `Manual (fixed IP)` connects directly to **Radio IP**. |
| **Radio IP (manual mode only)** | *Advanced* | Static IPv4 address of the FlexRadio (automatically disabled unless Host Mode is `Manual`). |
| **Discovery Port (UDP)** | *Advanced* | UDP port for VITA-49 discovery broadcasts (`1–65535`, default `4992`). |
| **TCP Command Port** | *Advanced* | SmartSDR TCP control port (`1–65535`, default `4992`). |

### 5.3 Palstar HF-Auto Tuner
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **Tuner Enabled** | Main | Enables/disables direct serial control of the HF-Auto tuner. |
| **Antenna 1 / 2 / 3 Name** | Main | Friendly names displayed on the Dashboard antenna buttons (e.g., `HexBeam`, `EFHW`, `ZeroFive`). |
| **Antenna 1 / 2 / 3 Default Mode** | Main | Mode (`Bypass` or `Auto`) applied automatically 800 ms after selecting that antenna. |
| **COM Port** | *Advanced* | Serial device path (`COM4` on Windows, `/dev/serial/by-id/...` on Linux, `/dev/cu.*` on macOS). |
| **Baud Rate** | *Advanced* | Serial baud rate (`2400`, `4800`, `9600` — HF-Auto standard is **4800**, 8N2). |

### 5.4 Palstar LA-1K Amplifier
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **Amplifier Serial Control Enabled** | Main | Enables/disables COM control and telemetry for the LA-1K. |
| **Antenna 1 / 2 / 3 Name** | Main | Friendly names shown on the LA-1K Antenna Selection buttons. |
| **COM Port** | *Advanced* | Serial device path (default `COM7` on Windows). |
| **Baud Rate** | *Advanced* | Serial baud rate (`1200`–`115200` — LA-1K standard is **9600**, 8N1). |

### 5.5 Antenna Rotator (ERC-Mini) & Presets
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **Rotator Enabled** | Main | Enables/disables direct GS-232B serial control of the ERC-Mini rotator. |
| **Heading Presets** | Main | Dynamic list of quick-slew headings shown in the Dashboard **Preset Heading** dropdown. Click **+ Add Preset** to add a row (requires non-empty **Label** and integer **Azimuth `0–360`**), or **Remove** to delete one. |
| **COM Port** | *Advanced* | Serial device path (default `COM5` on Windows). |
| **Baud Rate** | *Advanced* | Serial baud rate (`1200`–`38400` — ERC-Mini standard is **9600**, 8N1). |

### 5.6 MQTT (Home Assistant Broker)
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **MQTT Status Mirror Enabled** | Main | Enables/disables publishing station state to your Mosquitto broker. |
| **Broker URL / IP** | Main | Hostname or IP of the MQTT broker (required when MQTT is enabled, e.g., `192.168.1.54`). |
| **Port** | Main | Broker TCP port (`1–65535`, default `1883`). |
| **Username** | Main | MQTT broker username (leave blank for anonymous brokers). |
| **Password** (`✓ Saved` / `Not set`) | Main | Write-only secret field (never returned to the browser). Leave blank to keep the saved password, type a new value to replace it (use **Show/Hide** to inspect), or check **Clear saved MQTT password** to remove it. |
| **Topic Prefix** | Main | Base topic for published station state (default `hamcontrol/global`). Single source of truth across the app. |
| **Client ID** | *Advanced* | Unique MQTT client identifier (default `hamcontrol_web`). |
| **Publish Interval (s)** | *Advanced* | Periodic state re-publish interval in seconds (integer `>= 1`, default `60`). |

### 5.7 Home Assistant — Power Switching
| Setting | Location | Description & Validation |
| :--- | :--- | :--- |
| **Home Assistant Integration Enabled** | Main | Enables/disables HA REST power switching and periodic state sync. |
| **HA Base URL** | Main | Full `http://` or `https://` URL of Home Assistant (e.g., `http://192.168.1.54:8123`). |
| **Long-Lived Access Token** (`✓ Saved` / `Not set`) | Main | Write-only HA bearer token. Leave blank to keep saved token, paste a new one to replace, or check **Clear saved Home Assistant token** to remove it. |
| **Power Supply Entity ID** | Main | HA `switch.*` entity controlling the 13.8V power supply smart plug. |
| **Amplifier Entity ID** | Main | HA `switch.*` entity controlling the LA-1K amplifier smart plug. |
| **Radio Relay Entity ID** | Main | HA `switch.*` entity controlling the FlexRadio power relay. |

### 5.8 Sticky Save Bar
- **Reload:** Fetches the latest saved settings from the server, discarding unsaved edits in the form and confirming once reloaded.
- **Save Settings:** Runs client-side validation first, then validates and persists atomically on the server to `config/config.json`.

---

## 6. Status Badges & Troubleshooting

### Semantic Badge Color Key
- **Green (`ON`, `ONLINE`, `ACTIVE`, `OPERATE`, `CALIBRATED`, `HA SYNCED`):** Device online, active, or healthy.
- **Neutral Grey (`OFF`, `IDLE`, `STANDBY`, `BYPASS`, `RX`, `HA OFF`):** Normal non-active / standby state.
- **Amber (`SYNCING…`, `VERIFYING…`, `CALIBRATING`, `ROTATING…`, `SIMULATED`):** In-progress transition or simulation mode.
- **Red (`OFFLINE`, `HA ERROR`, `TX`, `DISABLED`):** Hardware disconnected, error condition, active transmit, or suspended account.

### Quick Troubleshooting
| Symptom | What It Means & What to Do |
| :--- | :--- |
| Top banner: *"Connection to server lost"* | Server restarted or LAN dropped. Controls stay safely locked until the WebSocket auto-reconnects. |
| Redirected to Login with expiry banner | Session expired (default 12 h) or credentials/role changed — sign in again. |
| Device card shows `OFFLINE` and controls are greyed out | Equipment is powered off or serial port is disconnected. Serial services reconnect automatically once power/USB returns. |
| Amp shows `SIMULATED` | Running without native `serialport` bindings (dev machine). UI works in demo mode without touching real hardware. |
| RF slider won't go above 50 W | LA-1K is in **Operate** and RF drive limiting is active. Switch LA-1K to **Standby** (or adjust limit in **Settings**) for full 100 W drive. |
