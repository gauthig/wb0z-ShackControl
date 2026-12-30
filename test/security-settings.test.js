/**
 * test/security-settings.test.js - Unit tests for auth revocation, state diffing,
 * theme validation, logbuffer safety, and settings secret masking/validation.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const storage = require('../server/storage');
const auth = require('../server/auth');
const state = require('../server/services/state');
const logbuffer = require('../server/services/logbuffer');
const themesRoute = require('../server/routes/themes');
const settingsRoute = require('../server/routes/settings');

test('state.update diffs unchanged updates and blocks prototype pollution', () => {
  let events = 0;
  const unsub = state.onChange(() => { events++; });
  try {
    state.update('rotator', { azimuth: 123 });
    assert.equal(events, 1);
    // Identical value must emit ZERO events
    state.update('rotator', { azimuth: 123 });
    assert.equal(events, 1);

    // Prototype pollution attempt must be ignored
    const payload = JSON.parse('{"__proto__":{"polluted":true},"azimuth":124}');
    state.update('rotator', payload);
    assert.equal(({}).polluted, undefined);
    assert.equal(state.get().rotator.azimuth, 124);
  } finally {
    unsub();
  }
});

test('logbuffer._formatArg handles Error instances and circular references safely', () => {
  const errText = logbuffer._formatArg(new Error('boom'));
  assert.match(errText, /boom/);

  const circ = { a: 1 };
  circ.self = circ;
  const circText = logbuffer._formatArg(circ);
  assert.equal(typeof circText, 'string');
  assert.match(circText, /Circular/);
});

test('auth: async bcrypt and live user/role/password revocation', async () => {
  // Isolate storage files to a temp directory for this test
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shack-test-'));
  const origFiles = { ...storage.FILES };
  storage.FILES.config = path.join(tmpDir, 'config.json');
  storage.FILES.users = path.join(tmpDir, 'users.json');
  storage.FILES.themes = path.join(tmpDir, 'themes.json');

  try {
    fs.writeFileSync(storage.FILES.config, JSON.stringify({
      site: { jwt_secret: 'test-secret-0123456789abcdef', jwt_expiry: '1h' }
    }));
    fs.writeFileSync(storage.FILES.themes, JSON.stringify({ active: 'dark-amber', themes: {} }));
    const hash = await auth.hashPassword('s3cretPass');
    assert.equal(await auth.verifyPassword('s3cretPass', hash), true);
    assert.equal(await auth.verifyPassword('wrongPass', hash), false);

    fs.writeFileSync(storage.FILES.users, JSON.stringify({
      users: [{ username: 'op1', displayName: 'Op 1', role: 'normal', passwordHash: hash, disabled: false }]
    }));
    storage.init();

    const user = storage.findUser('op1');
    const tok = auth.issueToken(user);
    assert.equal(auth.verifyTokenDetailed(tok).ok, true);

    // Role demotion immediately invalidates token
    user.role = 'viewonly';
    assert.equal(auth.verifyTokenDetailed(tok).reason, 'role');
    user.role = 'normal';

    // Password reset timestamp newer than iat invalidates token
    user.passwordChangedAt = new Date(Date.now() + 5000).toISOString();
    assert.equal(auth.verifyTokenDetailed(tok).reason, 'password');
    delete user.passwordChangedAt;

    // Disabling account immediately revokes token
    user.disabled = true;
    assert.equal(auth.verifyTokenDetailed(tok).reason, 'revoked');

    // Deleting account revokes token
    storage.setUsers([]);
    assert.equal(auth.verifyTokenDetailed(tok).reason, 'revoked');
  } finally {
    Object.assign(storage.FILES, origFiles);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('themes validation blocks XSS colors, bad IDs, and prototype keys', () => {
  const badColor = themesRoute.validateThemePayload({
    id: 'evil-theme',
    name: '<img src=x onerror=alert(1)>',
    colors: { primary: 'red" onclick="alert(1)' }
  });
  assert.ok(badColor.error);

  const badProto = themesRoute.validateThemePayload({
    id: '__proto__',
    name: 'Proto',
    colors: { primary: '#ffb000' }
  });
  assert.ok(badProto.error);

  const good = themesRoute.validateThemePayload({
    id: 'night-ops',
    name: 'Night Ops',
    colors: { primary: '#ffb000', bg: '#0e1116' }
  });
  assert.equal(good.error, undefined);
  assert.equal(good.id, 'night-ops');
  assert.equal(good.colors.primary, '#ffb000');
});

test('settings: masks secrets, avoids in-place mutation, preserves passwords, validates fields', () => {
  const baseCfg = {
    site: { site_name: 'WB0Z', http_port: 3000, jwt_expiry: '12h' },
    mqtt: { enabled: true, broker: '192.168.1.54', port: 1883, password: 'secret-mqtt-password', topic_prefix: 'ham/old', publish_interval_sec: 60 },
    home_assistant: { enabled: true, base_url: 'http://192.168.1.54:8123', token: 'ha-secret-token', entities: {} },
    serial: { palstar_la1k_amp: { enabled: true }, erc_mini_rotator: { enabled: true }, palstar_hf_auto_tuner: { enabled: true } },
    flexradio: { enabled: true, host_mode: 'automatic', amp_integration: { amp_on_rf_power: 30, amp_off_rf_power: 90, max_rf_power_with_amp: 50 } },
    udp: { pst_rotator: { presets: [{ label: 'EU', value: 45 }] } },
    automation: { amp_rf_power_limiting: { enabled: true } }
  };

  // Secrets must never appear in GET /api/settings payload
  const built = settingsRoute.buildSettings(baseCfg);
  assert.equal(built.mqtt.password, '');
  assert.equal(built.mqtt.password_set, true);
  assert.equal(built.home_assistant.token, '');
  assert.equal(built.home_assistant.token_set, true);
  assert.equal('topic_prefix' in built.home_assistant, false);

  // applySettings must clone (not mutate baseCfg) and preserve blank password + keep new topic_prefix
  const updated = settingsRoute.applySettings(baseCfg, {
    mqtt: { enabled: true, broker: '192.168.1.54', password: '', topic_prefix: 'ham/new' },
    home_assistant: { enabled: true, token: '' }
  });
  assert.equal(baseCfg.mqtt.topic_prefix, 'ham/old'); // original untouched
  assert.equal(updated.mqtt.topic_prefix, 'ham/new');
  assert.equal(updated.mqtt.password, 'secret-mqtt-password');
  assert.equal(updated.home_assistant.token, 'ha-secret-token');

  // Explicit clear_password wipes secret
  const cleared = settingsRoute.applySettings(baseCfg, {
    mqtt: { enabled: true, clear_password: true }
  });
  assert.equal(cleared.mqtt.password, '');

  // Validation catches bad expiry, bad URL, zero publish interval, bad preset
  const errs = settingsRoute.validate({
    general: { http_port: 99999, jwt_expiry: 'forever' },
    mqtt: { enabled: true, broker: '', publish_interval_sec: 0 },
    rotator: { presets: [{ label: 'Bad', value: 450 }] },
    home_assistant: { base_url: 'ftp://bad' }
  });
  assert.ok(errs.length >= 5);
});
