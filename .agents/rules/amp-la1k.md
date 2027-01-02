---
trigger: glob
globs: "**/server/services/serial.js, **/server/routes/devices.js, **/client/js/dashboard.js"
description: "Palstar LA-1K amplifier serial protocol (COM7, 9600 8N1)"
---

# Palstar LA-1K Amplifier Serial Protocol

Connected on server **COM7**, **9600 8N1**, firmware `1.09E` (TI MSP430). Polled with `AR1;`; commands are `AM1;` / `AM2;` (operate / standby) and `AA{n};` (antenna). All commands and the status stream share COM7. If the `serialport` package is absent the service runs in simulation mode; a missing COM port shows offline and is retried.

## Status Record (~9/sec)
Fields are `;`-delimited and the record is terminated by `\r` (**not** `;` — `;` is the field separator). 15 fields:
- `0`: `AD<kHz>` frequency (e.g. `AD14298`; space-padded for <5 digits like `AD 7184`)
- `1`: mode echo (`1`=operate, `2`=standby)
- `2`: forward power (W)
- `3`–`7`: unknown (`6` is often `50`)
- `8`: temperature (°C — convert to °F for display)
- `9`: unknown (often `1023`)
- `10`: key status (`0`=Unkeyed, ...)
- `11`–`12`: unknown (field `12` stays `1`)
- `13`: activity spinner (`|/-\`, changes every frame — exclude when dedup-logging or it floods logs)
- `14`: firmware (`1.09E`)

## Hardware Quirks
- Derive band from frequency rather than the amp's filter-bank code.
- **Antenna is NOT reported in the status record**; track it optimistically in `selectAntenna()`.
- **CAT frequency pre-feed does NOT work** on COM7 (`AD<kHz>;` and Kenwood `FA<11-digit Hz>;` are ignored; field `0` only updates on RF sense during TX). Keep `send_frequency: false` in config — the amp RF-senses the band on first TX with a v1.09E band-mismatch fault check as safety net.
