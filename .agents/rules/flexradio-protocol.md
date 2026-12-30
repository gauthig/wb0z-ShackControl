---
trigger: glob
globs: "**/server/services/flexradio.js, **/server/routes/devices.js, **/client/js/dashboard.js"
description: "FlexRadio 8600 SmartSDR TCP status parsing quirks"
---

# FlexRadio 8600 SmartSDR TCP Protocol Quirks

Non-obvious SmartSDR TCP status formats confirmed against the live Flex 8600 (`server/services/flexradio.js`):

- **Meter definitions are `#`-delimited**, not space-delimited:
  `S<h>|meter 1.src=COD-#1.num=1#1.nam=MICPEAK#1.unit=dBFS#1.fps=40#`
  Split fields on `#` **and** whitespace; otherwise `topic=(incomplete)` and meter values (Temp/Fan/etc.) stay 0. Topic format is `src/num/nam` (e.g. `RAD/3/MAINFAN`, `TX-/4/PATEMP` in degC).
- **TX filter passband** lives on the `transmit` object as bare `lo` / `hi` (Hz), e.g. `...|transmit ... lo=50 hi=3000 tx_filter_changes_allowed=1 ...` — **not** `tx_filter_low`/`tx_filter_high`. Two `transmit` lines arrive on subscribe; the detailed one has `lo`/`hi`, and `state=` only appears on PTT changes.
- **Slice RX filter** is `filter_lo` / `filter_hi` on the space-delimited `slice N ...` object.
- **APD (Adaptive Pre-Distortion) calibration state** spans multiple `apd ...` sub-objects:
  - `apd enable=N configurable=N` — master on/off (the only `apd` line with `enable=`).
  - `apd slice=0 ... equalizer_active=N ...` and `apd ant=ANT1 ... equalizer_active=N` — `equalizer_active=1` when calibrated, `0` while calibrating.
  - Ignore noise lines: `apd sampler ...`, `apd sample_index=N`, `apd freq=... tx_error_mHz=...`, `apd ... linearity=...`, `apd insanity "..."`.
  - Derived `flexradio.apd.status`: `enable=0` → `off`; `enable=1 && equalizer_active=0` → `calibrating`; `enable=1 && equalizer_active=1` → `calibrated`. Toggle via `apd enable=0|1`.
  - This radio does not emit `apd_status=off|calibrating|calibrated` (parser still honors it for forward compatibility).
- Verbose per-sample meter logging is gated behind `flexradio.debug_meters` in config (default off) so it does not flood the 500-line log ring buffer.
