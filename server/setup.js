/**
 * setup.js - One-time bootstrap.
 *
 * Run by index.js on every start (and manually via `npm run setup`). Each step
 * only acts when something is missing, so repeat runs change nothing.
 * - Ensures config.json exists (cloned from config.template.json).
 * - Ensures users.json exists with an initial admin account (credentials read
 *   from .env / environment variables, or a one-time random password if unset).
 * - Generates a random JWT secret if the template placeholder is still present.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const storage = require('./storage');

/** Load KEY=VALUE pairs from an untracked local .env file without overriding process.env. */
function _loadEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = val;
  }
}

function run() {
  _loadEnv(path.join(__dirname, '..', '.env'));
  storage.init();

  // 1) Seed users.json if missing or empty
  if (!fs.existsSync(storage.FILES.users) || storage.getUsers().length === 0) {
    const username = process.env.ADMIN_DEFAULT_USER || 'wb0z';
    const configuredPass = process.env.ADMIN_DEFAULT_PASSWORD;
    const password = configuredPass || crypto.randomBytes(12).toString('base64url');
    const admin = {
      username,
      displayName: username.toUpperCase(),
      role: 'admin',
      passwordHash: bcrypt.hashSync(password, 10),
      disabled: false,
      createdAt: new Date().toISOString()
    };
    storage.setUsers([admin]);
    if (configuredPass) {
      console.log(`[setup] Created default admin user '${username}' (password from ADMIN_DEFAULT_PASSWORD).`);
    } else {
      console.log(`[setup] Created default admin user '${username}' with generated password: ${password}`);
      console.log('[setup] Change this password immediately after first login.');
    }
  }

  // 2) Generate a real JWT secret if the placeholder is still there, and optionally seed MQTT password
  const cfg = storage.getConfig();
  let cfgChanged = false;
  if (cfg.site && (!cfg.site.jwt_secret || cfg.site.jwt_secret.startsWith('CHANGE_ME'))) {
    cfg.site.jwt_secret = crypto.randomBytes(48).toString('hex');
    cfgChanged = true;
    console.log('[setup] Generated a random JWT secret.');
  }
  if (cfg.mqtt && !cfg.mqtt.password && process.env.MQTT_PASSWORD) {
    cfg.mqtt.password = process.env.MQTT_PASSWORD;
    cfgChanged = true;
    console.log('[setup] Seeded MQTT password from MQTT_PASSWORD.');
  }
  if (cfgChanged) storage.setConfig(cfg);

  console.log('[setup] Setup complete.');
}

// Allow running standalone
if (require.main === module) {
  run();
}

module.exports = { run };
