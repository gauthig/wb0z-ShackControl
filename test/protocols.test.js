/**
 * test/protocols.test.js - Unit tests for hardware protocol decoders & helpers.
 * Runs cleanly with `npm test` (node --test) with zero COM ports or network I/O.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const tuner = require('../server/services/tuner');
const serial = require('../server/services/serial');
const flex = require('../server/services/flexradio');
const rotator = require('../server/services/rotator');
const ha = require('../server/services/homeassistant');
const state = require('../server/services/state');

test('HF-Auto tuner: checksum & 12-byte status frame decoding', () => {
  // AUTO mode (1), 14.250 MHz (14250 = 0x37AA), C=120, Ant 2 + L=300 (hi=1, lo=44),
  // Power=350W (hi=1, lo=94) in 1000W range (range=2 -> bits 6-7 = 0x80), SWR=1.25 (hi=0, lo=125)
  const buf = Buffer.alloc(12);
  buf[0] = 0x77;
  buf[1] = 1; // AUTO
  buf[2] = (14250 >> 8) & 0xff;
  buf[3] = 14250 & 0xff;
  buf[4] = 120;
  buf[5] = (2 << 2) | (300 >> 8); // ant 2 + L high bits
  buf[6] = 300 & 0xff;
  buf[7] = (2 << 6) | ((350 >> 8) & 0x1f); // 1000W range + power high
  buf[8] = 350 & 0xff;
  buf[9] = (125 >> 8) & 0x03;
  buf[10] = 125 & 0xff;
  buf[11] = tuner.checksum(buf, 11);

  const decoded = tuner.decodeStatusFrame(buf);
  assert.ok(decoded);
  assert.equal(decoded.mode, 'AUTO');
  assert.equal(decoded.frequency, 14.25);
  assert.equal(decoded.capacitance, 120);
  assert.equal(decoded.inductance, 300);
  assert.equal(decoded.antenna, 2);
  assert.equal(decoded.power, 350);
  assert.equal(decoded.powerRangeLimit, 1000);
  assert.equal(decoded.swr, 1.25);

  // Corrupted checksum must return null
  buf[11] ^= 0x01;
  assert.equal(tuner.decodeStatusFrame(buf), null);
});

test('HF-Auto tuner: 10-byte set-frequency framing', () => {
  const frame = tuner.buildFreqFrame(14250000); // 14.250 MHz -> "14250"
  assert.ok(frame);
  assert.equal(frame.length, 10);
  assert.equal(frame[0], 0x7a);
  assert.equal(frame[1], 0x74);
  assert.equal(frame.subarray(4, 9).toString('ascii'), '14250');
  assert.equal(frame[9], tuner.checksum(frame, 9));

  // Sub-10 MHz zero-padded ("07184")
  const f40 = tuner.buildFreqFrame(7184000);
  assert.equal(f40.subarray(4, 9).toString('ascii'), '07184');

  // Invalid inputs rejected
  assert.equal(tuner.buildFreqFrame(0), null);
  assert.equal(tuner.buildFreqFrame(70e6), null);
  assert.equal(tuner.buildFreqFrame(NaN), null);
});

test('LA-1K amplifier: 15-field record parsing including mode echo f[1]', () => {
  const recOperate = 'AD14298;1;450;11;1;4;50;001;030;1023;2;1;1;|;1.09E';
  const r1 = serial.parseStatusRecord(recOperate, { key_status_codes: { '0': 'Unkeyed', '2': 'TX Amp' } });
  assert.ok(r1);
  assert.equal(r1.patch.frequency, 14.298);
  assert.equal(r1.patch.band, '20M');
  assert.equal(r1.patch.mode, 'operate');
  assert.equal(r1.patch.fwdPower, 450);
  assert.equal(r1.patch.temperature, 86); // 30°C -> 86°F
  assert.equal(r1.patch.keyStatus, 'TX Amp');
  assert.equal('antenna' in r1.patch, false); // never read field 12

  const recStandby = 'AD 7184;2;000;11;1;4;50;001;025;1023;0;1;1;/;1.09E';
  const r2 = serial.parseStatusRecord(recStandby, { key_status_codes: { '0': 'Unkeyed' } });
  assert.equal(r2.patch.frequency, 7.184);
  assert.equal(r2.patch.band, '40M');
  assert.equal(r2.patch.mode, 'standby');
});

test('ERC-Mini rotator: GS-232B/A parsing and directional jog boundary checks', () => {
  assert.equal(rotator.parseAzimuthLine('AZ=071  EL=000'), 71);
  assert.equal(rotator.parseAzimuthLine('+0260'), 260);
  assert.equal(rotator.parseAzimuthLine('garbage'), null);

  // At 0°: CCW is blocked, CW MUST be allowed
  assert.equal(rotator.isAtJogBoundary('ccw', 0), true);
  assert.equal(rotator.isAtJogBoundary('cw', 0), false);

  // At 360°: CW is blocked, CCW MUST be allowed
  assert.equal(rotator.isAtJogBoundary('cw', 360), true);
  assert.equal(rotator.isAtJogBoundary('ccw', 360), false);

  // Mid-range: both allowed
  assert.equal(rotator.isAtJogBoundary('cw', 180), false);
  assert.equal(rotator.isAtJogBoundary('ccw', 180), false);
});

test('FlexRadio 8600: #-delimited meter defs, VITA-49 0x8002 decode, TX/APD parsing', () => {
  const defs = {};
  flex.parseMeterDefs(
    'S1234|meter 1.src=TX-#1.num=4#1.nam=PATEMP#1.unit=degC#2.src=RAD#2.num=3#2.nam=MAINFAN#2.unit=RPM#',
    defs
  );
  assert.equal(defs['1'].topic, 'TX-/4/PATEMP');
  assert.equal(defs['2'].topic, 'RAD/3/MAINFAN');

  // Build VITA-49 packet: ptype=3 (ext data, has StreamID), C=1 (class ID), size=7 words (28 bytes)
  const pkt = Buffer.alloc(28);
  const header = (3 << 28) | (1 << 27) | 7;
  pkt.writeUInt32BE(header >>> 0, 0);
  pkt.writeUInt32BE(0x00000001, 4); // stream ID
  pkt.writeUInt32BE(0x00001c2d, 8); // OUI
  pkt.writeUInt32BE(0x00008002, 12); // class code 0x8002 (meters)
  // Payload starts at offset 16: id=1 (PATEMP 32.0°C = 32*64 = 2048), id=2 (MAINFAN 1400 RPM)
  pkt.writeUInt16BE(1, 16);
  pkt.writeInt16BE(2048, 18);
  pkt.writeUInt16BE(2, 20);
  pkt.writeInt16BE(1400, 22);

  const patch = flex.decodeVitaPacket(pkt, defs);
  assert.ok(patch);
  assert.equal(patch.pa_temp, 32);
  assert.equal(patch.fan_rpm, 1400);

  // TX line with bare lo/hi + rfpower
  flex.handleLine('S1|transmit state=TRANSMITTING lo=100 hi=2900 rfpower=45');
  assert.equal(state.get().flexradio.txStatus, 'TRANSMITTING');
  assert.equal(state.get().flexradio.tx_filter_lo, 100);
  assert.equal(state.get().flexradio.tx_filter_hi, 2900);
  assert.equal(state.get().flexradio.rfpower, 45);

  // APD multi-line derivation
  flex.handleLine('S1|apd enable=1 configurable=1');
  flex.handleLine('S1|apd slice=0 equalizer_active=0');
  assert.equal(state.get().flexradio.apd.status, 'calibrating');
  flex.handleLine('S1|apd slice=0 equalizer_active=1');
  assert.equal(state.get().flexradio.apd.status, 'calibrated');
  flex.handleLine('S1|apd enable=0 configurable=1');
  assert.equal(state.get().flexradio.apd.status, 'off');
});

test('Home Assistant: parseOnOff handles strings, numbers, booleans, and JSON', () => {
  assert.equal(ha.parseOnOff('on'), true);
  assert.equal(ha.parseOnOff('OFF'), false);
  assert.equal(ha.parseOnOff(true), true);
  assert.equal(ha.parseOnOff(0), false);
  assert.equal(ha.parseOnOff('{"state":"on"}'), true);
  assert.equal(ha.parseOnOff('{"POWER":"OFF"}'), false);
  assert.equal(ha.parseOnOff('{"output":true}'), true);
  assert.equal(ha.parseOnOff('unavailable'), null);
});
