# Customization Tips

WB0Z Shack Control is intentionally built with plain Node.js, vanilla JS, CSS custom properties, and JSON config files so it is easy to tailor to your own station.

---

## 1. Custom Color Palettes & Themes

- **Built-In Themes:** `config/themes.json` ships with four WCAG 2.1 AA-compliant palettes (`Dark Amber`, `Midnight Blue`, `Light Slate`, `Matrix Green`).
- **Personal Per-Browser Themes:** Any user (`Admin`, `Normal`, or `View-Only`) can open **Appearance** and click **Use on This Browser** to switch themes locally in `localStorage` without affecting other monitors or tablets in the shack.
- **Creating New Station Themes (Admin):**
  1. Open **Appearance**, click **Edit** on a close built-in preset, and adjust any of the 13 color pickers with live preview.
  2. Click **Save as New Copy** so you keep the original built-in theme untouched.
  3. Click **Reset Preview** (or switch tabs) at any time to discard unsaved color edits.
- **Manual Contrast Tip:** Keep text/surface and button foreground/background contrast at **>= 4.5:1** for readability in both sunlit shacks and dark operating rooms.

---

## 2. Center the Azimuthal World Map on Your QTH

The compass coastline map in [client/js/azmap.js](../client/js/azmap.js) is an azimuthal-equidistant SVG `<path>` projected around Apple Valley, CA (`34.5° N, 117.3° W`) onto a `200 × 200` SVG viewBox (center `(100, 100)`, radius `78`).

To customize it for your own QTH:
1. Project Natural Earth `110m` coastlines using an azimuthal-equidistant projection centered on your latitude/longitude, scaled so `180°` maps to radius `78` around `(100, 100)`.
2. Replace the `d` path string in [client/js/azmap.js](../client/js/azmap.js).
3. Update the caption `"QTH: Apple Valley, CA · 90° beamwidth"` in [client/dashboard.html](../client/dashboard.html) (and [client/js/dashboard.js](../client/js/dashboard.js)).

---

## 3. Customize Antenna Labels, Tuner Rules & Rotator Presets

All three are editable directly from **Settings** (`/settings`) without hand-editing JSON:
- **HF-Auto Tuner Antennas:** Name Antennas `1`–`3` and choose each antenna's automatic mode (`Bypass` for resonant antennas, `Auto` for non-resonant antennas).
- **LA-1K Amp Antennas:** Name Antennas `1`–`3` to match your coax switch/ports.
- **Rotator Heading Presets:** Add, rename, adjust azimuths (`0–360°`), or remove quick-slew headings for your favorite DX paths.

---

## 4. Tune Amplifier RF Drive Automation & Temperature Units

- **Amp RF Drive Limits:** In **Settings → FlexRadio 8600**, customize:
  - Toggle automatic RF limiting on/off
  - `Amp Operate Drive (W)` (auto-applied on Operate)
  - `Amp Standby Drive (W)` (restored on Standby)
  - `Max Safe Drive w/ Amp (W)` (hard ceiling on slider & API while amp is in Operate)
- **LA-1K Temperature Units:** The LA-1K reports °C by default and Shack Control converts to °F. If your firmware reports °F directly, add `"temperature_in": "F"` under `serial.palstar_la1k_amp` in `config/config.json`.

---

## 5. Enable Per-Service Debug Logging

Routine polling logs are silenced by default so the 500-line log ring buffer (`/api/admin/logs`) retains startup messages and hardware faults. When troubleshooting a device, temporarily set the corresponding flag to `true` in `config/config.json` and restart:

| Config Key | What It Logs |
| :--- | :--- |
| `serial.palstar_la1k_amp.debug_raw` | LA-1K status records whenever non-spinner fields change |
| `serial.erc_mini_rotator.debug_raw` | All raw ERC-Mini serial replies |
| `serial.palstar_hf_auto_tuner.debug_frames` | Hex dumps of changed 12-byte HF-Auto binary frames (throttled 1/sec) |
| `flexradio.debug_meters` | Per-sample VITA-49 meter decodes and meter definitions |
| `home_assistant.debug_poll` | Every routine HA REST poll result (even when unchanged) |

---

## 6. Adding New Equipment or Automation Rules

The backend follows a clean, modular pattern:
1. Create a service module in `server/services/<device>.js` exporting `start(config)` and `stop()`.
2. For serial hardware, reuse `server/services/serial-helper.js` for lazy `serialport` loading and single-timer exponential reopen backoff.
3. Push live values into `server/services/state.js` via `state.update('<section>', patch)` — diffing and 60 ms WebSocket coalescing happen automatically.
4. Put cross-device reactions (e.g., frequency tracking or interlocks) in `server/services/automation.js` rather than cross-importing services directly.
5. Add thin, input-validated REST routes in `server/routes/devices.js` and add unit tests under `test/`.
