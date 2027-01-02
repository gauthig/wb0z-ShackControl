# Supported Devices & Hardware Configuration

WB0Z Shack Control speaks directly to every piece of station equipment without Node-RED, PST Rotator, or HF-AUTO Controller. All devices can be enabled and configured from **Settings** (`/settings`) or in `config/config.json` (generated from `config/config.template.json` on first start).

> **Restart note:** Changes to COM ports, baud rates, IP addresses, network ports, or MQTT credentials take effect after restarting the server.

---

## 1. FlexRadio 8600 (`config.flexradio`)

- **Interface:** UDP `4992` (VITA-49 discovery) + TCP `4992` (SmartSDR commands/status) + ephemeral local UDP port (VITA-49 `0x8002` meter stream).
- **Discovery vs. Manual IP:**
  - `host_mode: "automatic"` listens on UDP `4992` and connects automatically when the radio powers on.
  - `host_mode: "manual"` connects directly to the fixed IP entered in `host`.
- **Subscriptions & Telemetry:** Subscribes to slices, meters (PA temperature, fan RPM, SWR, forward power, PA volts/current, mic/comp/gain), transmit status (`TX`/`RX`, TX filter `lo`/`hi`, `rfpower` readback), and APD calibration state (`off` / `calibrating` / `calibrated`).
- **Amp RF-Power Integration (`flexradio.amp_integration`):**
  - `amp_on_rf_power` (default `30` W): Drive set automatically when switching the LA-1K to **Operate** from the dashboard (not from the amp front panel).
  - `amp_off_rf_power` (default `90` W): Drive restored when switching to **Standby**.
  - `max_rf_power_with_amp` (default `50` W): Hard safety ceiling enforced on both the dashboard RF slider and backend API whenever the LA-1K is online and in **Operate**.
- **Auto-Recovery:** Uses TCP keepalive (10 s) and automatically tears down and reconnects stale half-open sockets.

---

## 2. Palstar LA-1K Amplifier (`config.serial.palstar_la1k_amp`)

- **Interface:** Serial — default `COM7` (Windows), `/dev/serial/by-id/...` (Linux), `/dev/cu.usbserial-*` (macOS) at **9600 baud, 8N1**.
- **Protocol:** Polled with `AR1;\r\n`; commands are `AM1;\r\n` (Operate), `AM2;\r\n` (Standby), and `AA{1..3};\r\n` (Antenna 1–3). Streams `;`-delimited 15-field status records terminated by `\r`.
- **Key Behaviors & Quirks:**
  - **Mode sync:** Field `1` (`1`=Operate, `2`=Standby) synchronizes front-panel or fault-triggered standby transitions back to the dashboard automatically.
  - **Antenna selection:** The LA-1K firmware does not report its physical antenna port back in status frames, so the UI tracks the last commanded antenna optimistically.
  - **RF-sensing:** Keep `send_frequency: false` — the LA-1K ignores CAT frequency pre-feed on COM7 and RF-senses the band on first transmit.
  - **Auto-reconnect & Simulation:** Reopens automatically with exponential backoff (`2s → 5s → 15s`) if powered off/unplugged. If `serialport` is absent on a dev machine, enters explicit **SIMULATED** mode.

---

## 3. Yaesu G-800DXA Rotator via EA4TX ERC-Mini (`config.serial.erc_mini_rotator`)

- **Interface:** Serial — default `COM5` at **9600 baud, 8N1** (configured for **GS-232B** mode).
- **Protocol:** All commands terminate with **CR only (`\r`, no LF)**:
  - `C2\r` → `AZ=aaa  EL=eee\r\n` (polled every 2 seconds)
  - `Maaa\r` → Go to 3-digit zero-padded azimuth (with automatic arrival detection)
  - `R\r` / `L\r` → Continuous CW / CCW rotation for press-and-hold jog
  - `A\r` → Immediate stop
- **Safety Features:**
  - **2-second server-side watchdog:** Stops rotation automatically if client jog heartbeats (sent every 800 ms while held) stop for any reason.
  - **Directional travel limits:** Stops CCW at `0°` and CW at `360°` without blocking rotation away from either stop.
  - **Auto-reconnect:** Exponential reopen backoff + 8-second data-staleness watchdog.
- **Heading Presets:** Edited in **Settings → Antenna Rotator → Heading Presets** (persisted under `config.udp.pst_rotator.presets` for backward compatibility).

---

## 4. Palstar HF-Auto Tuner (`config.serial.palstar_hf_auto_tuner`)

- **Interface:** Serial — default `COM4` at **4800 baud, 8N2** with **DTR asserted**.
- **Protocol:** Decodes continuous 12-byte checksum-verified binary status frames (`0x77` header: 13-bit power, 10-bit inductance, 10-bit SWR, antenna 1–3, mode, power range 100/250/1000/2500 W). Sends 4-byte command frames (`0x7A`) for antenna `1`–`3`, `AUTO`, and `BYPASS`.
- **Key Behaviors & Quirks:**
  - **Manual mode:** Front-panel only (no serial command exists).
  - **Per-antenna default mode rules:** Configure each antenna's name and default mode (`bypass` for resonant antennas like HexBeam; `auto` for EFHW/ZeroFive) in **Settings**. Rapid antenna switches cancel pending mode timers cleanly so the wrong mode is never applied.
  - **Automatic frequency tracking:** Active FlexRadio slice changes are debounced (400 ms) and sent as 10-byte set-frequency frames (bracketed with `'V'` button-off frames; first frequency after connect is sent twice per firmware quirk) so stored C/L is recalled before TX.
  - **Session Peak Power:** Holds peak TX power across brief SSB/CW pauses (1.5 s hangover) until the next transmit session.

---

## 5. Home Assistant Power Switching (`config.home_assistant`)

- **Interface:** HTTP REST API (`http://<HA_IP>:8123`) using a Home Assistant **Long-Lived Access Token**.
- **How It Works:**
  - Power buttons call `POST /api/services/switch/turn_on` or `turn_off` on the configured `entity_id`s (`power_supply`, `radio_relay`, `amplifier`).
  - Waits `confirm_delay_ms` (default 600 ms), reads back `/api/states/<entity_id>` to verify the actual hardware state, updates the dashboard, and only *then* mirrors the confirmed state to MQTT.
  - Polls all three switches in parallel every `polling_interval_sec` (default 15 s) so manual flips in Home Assistant stay in sync.
- **Creating a Token:** In Home Assistant, open **Profile → Security → Long-Lived Access Tokens → Create Token**, then paste it into Shack Control **Settings → Home Assistant**.

---

## 6. MQTT Broker (`config.mqtt`)

- **Interface:** TCP `1883` to your Home Assistant Mosquitto broker.
- **Outbound Status Mirror:** Publishes retained values under `<topic_prefix>/*` (default `hamcontrol/global`): `powerSupply`, `radioPower`, `ampPower`, `ampStatus`, `amp`, `tuner`, `TXStatus`, plus `birth_topic` / `will_topic` (`online`/`offline`).
- **Optional Inbound Monitoring:** Adding a `state_topic` to an entity under `config.home_assistant.entities` subscribes for instant MQTT power-state updates alongside REST polling.

For the full JSON schema of `config/config.json`, see **[CONFIGURATION.md](CONFIGURATION.md)**.
