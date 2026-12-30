---
trigger: glob
globs: "**/server/services/tuner.js, **/server/routes/devices.js, **/client/js/dashboard.js"
description: "Palstar HF-Auto tuner binary serial protocol (COM4, 4800 8N2)"
---

# Palstar HF-Auto Tuner Serial Protocol

Connected on server **COM4**, **4800 baud, 8N2**, DTR asserted. Authoritative byte map verified by decompiling `HFAutoController.exe` (`ramdor/HF-AUTO-Controller`, `decode_twelveByteHeader`); note that third-party repos such as `hexnoctal/hf-auto-tuner` had several fields wrong.

## 12-Byte Status Frame
- Byte 0: `0x77`
- Byte 1: mode (`0`=STARTUP, `1`=AUTO, `2`=MANUAL, `3`=BYPASS, `4`=SETUP)
- Bytes 2–3: `freq-hi`, `freq-lo` (kHz; in STARTUP mode, carries firmware version × 100)
- Byte 4: capacitance
- Byte 5 (packed): bits 0–1 = L high bits; bits 2–3 = antenna 1–3; bits 4–5 = stepper select
- Byte 6: L-low (**L is 10-bit**)
- Byte 7 (packed): bits 0–4 = power high bits; bit 5 = peak-display flag; bits 6–7 = power range `0..3` → `100 / 250 / 1000 / 2500 W`
- Byte 8: power-lo (**power is 13-bit**)
- Byte 9: bits 0–1 = SWR high bits; upper bits = RF-present flags
- Byte 10: swr-lo (**SWR = 10-bit value ÷ 100**)
- Byte 11: checksum = two's complement of byte sum

## Commands
- **4-byte commands:** `0x7A`, mnemonic, `0x00`, checksum.
  - Mnemonics: `'1'`–`'3'` antenna, `'a'` AUTO, `'b'` BYPASS, `'S'`/`'L'`/`'V'` remote select / left / button-off.
  - **No MANUAL serial command exists** — MANUAL mode is front-panel only.
- **10-byte set frequency:** `7A 74 00 00` + 5 ASCII chars of Hz formatted `"D8"` (first 5 digits = kHz zero-padded) + checksum over first 9 bytes.
  - Bracket with `'V'` (`0x56`) frames before and after.
  - Send the **first frequency after connect twice** (firmware recalls wrong C/L on the first one).
  - Valid range: `0–60 MHz`.

## Service Behavior (`server/services/tuner.js`)
- Holds peak power per TX session with a 1.5 s RF hangover.
- Frequency is fed from the FlexRadio active slice, debounced 400 ms and deduped at kHz resolution.
