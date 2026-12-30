---
trigger: glob
globs: "**/server/services/rotator.js, **/server/routes/devices.js, **/client/js/azmap.js, **/client/js/dashboard.js"
description: "EA4TX ERC-Mini rotator GS-232B serial protocol and ShackControl rotator implementation"
---

# EA4TX ERC-Mini Rotator Protocol & Implementation

Direct serial control of the Yaesu G-800DXA via EA4TX ERC-Mini on COM5, 9600 baud (replaces the old PST Rotator UDP bridge).

## Serial Protocol (GS-232B Mode)
- **CR-only terminator:** All commands MUST end with `\r`, **NOT** `\r\n`. Sending `\r\n` feeds a spurious empty line after every command and silently aborts `M` (go-to) commands (while `C2` queries still appear to work).
- In `_sendCmd`, always append `\r` only. If a command seems ignored, check the terminator first.
- `ReadlineParser` delimiter is `\r` (responses end with `\r\n`, and `\r` fires the parser).

Confirmed commands (all `<cr>` terminated; Ref: Vibroplex ERC-Mini manual p. 13, Appendix 4):
- `C2\r` → `AZ=aaa  EL=eee\r\n` — position query (GS-232B mode)
- `Maaa\r` → `\r` — go to azimuth (3-digit, zero-padded)
- `R\r` → `\r` — continuous CW rotation (supported by ERC-Mini)
- `L\r` → `\r` — continuous CCW rotation (supported by ERC-Mini)
- `A\r` → `\r` — stop all movement
- `S\r` → `\r` — alternate stop command

## Implementation Details
- `C2` polled every 2 seconds for live position updates (unchanged `AZ=` replies are silent in logs unless `debug_raw` is enabled).
- Arrival detection clears `moving: false, target: null` once within ±2° of target or after 2 unchanged polls.
- Jog uses `R` (CW) and `L` (CCW) continuous rotation with a **2-second server-side watchdog** that auto-stops if client heartbeats stop, and directional boundary stops (CCW at `0°`, CW at `360°` — never blocking movement away from a limit).
- Client sends jog heartbeat every 800 ms while held; server tracks `jogDir` and only sends `R`/`L` on the initial call. Stop sends `A`.
- Config lives in `config/config.json` under `serial.erc_mini_rotator`: `{ "enabled": true, "serial_port": "COM5", "baud_rate": 9600 }`.

## Dashboard UI & Routes
- HexBeam SVG beam pattern (90° V-shape) rotates smoothly via shortest-path angle tracking on `#needle` (`class="needle"`), with 30° ticks, target heading ghost marker, and `ROTATING…` badge.
- CCW / CW jog buttons use **press-and-hold** (`pointerdown` + `setPointerCapture` → start; `pointerup`/`pointercancel`/`lostpointercapture`/`blur`/`visibilitychange`/`pagehide` → immediate stop, plus keyboard Space/Enter hold).
- Go sends `Maaa\r`; Stop sends `A\r`; ONLINE/OFFLINE tag reflects `r.connected` (backend returns `503` if COM5 is offline).
- Routes: `POST /api/devices/rotator/azimuth`, `POST /api/devices/rotator/stop`, `POST /api/devices/rotator/jog` (`{ dir: 'cw'|'ccw'|'stop' }`).
