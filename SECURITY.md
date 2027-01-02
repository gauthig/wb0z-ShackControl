# Security Statement

WB0Z Shack Control directly operates **live amateur radio transmitters, a 1 kW linear amplifier, a physical antenna rotator, and AC mains power relays**. Please review and follow these security guidelines carefully.

---

## 1. Intended Deployment Model

- **Trusted Private LAN Only:** Designed for operation inside a private home or club LAN (`192.168.x.x`, `10.x.x.x`, `172.16–31.x.x`).
- **Do Not Expose Port `3000` Directly to the Internet:** This server serves plain HTTP/WS on the LAN. For remote operation away from the shack:
  - Prefer a private encrypted VPN (**WireGuard**, **Tailscale**, or router VPN), **or**
  - Place the app behind a reverse proxy enforcing **HTTPS/WSS (TLS)** and additional authentication.

---

## 2. Implemented Security Controls

- **Password Storage & Hashing:** User passwords are stored exclusively as salted **bcrypt** hashes (`bcryptjs`, async) in gitignored `config/users.json` — never in plaintext.
- **Live Session & Role Revocation:** JWTs (`jsonwebtoken`) are cross-checked against live user storage on every REST request and WebSocket connection. Disabling, deleting, changing the role of, or resetting a user's password immediately revokes their access and closes active WebSockets (`4001`).
- **First-Frame WebSocket Auth:** Clients authenticate via an initial `{ type: 'auth', token }` frame within a 5-second timeout rather than passing JWTs in URL query strings (preventing token leakage in browser history or logs).
- **Login Rate Limiting:** `POST /api/auth/login` limits repeated failed login attempts per IP/username (`429 Too Many Requests`).
- **XSS, Injection & Prototype-Pollution Protections:**
  - Frontend views render user and theme data with DOM APIs/`textContent` (zero untrusted `innerHTML`).
  - Backend routes strictly validate theme slugs, `#RRGGBB` hex colors, usernames, numeric hardware parameters (`Number.isFinite()`), and block `__proto__` / `constructor` / `prototype` keys.
  - Global theme editing and station-default changes are restricted to **Admin** accounts.
- **Same-Origin CORS & Browser Security Headers:** No wildcard `Access-Control-Allow-Origin: *`. Every response includes `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`.
- **Secret Hygiene & Masking:**
  - `.env`, `mcp/.env`, `config/config.json`, `config/users.json`, and `.claude/settings*.json` are gitignored.
  - Saved secrets (`mqtt.password`, `home_assistant.token`, `site.jwt_secret`) are masked on `GET /api/settings` and `GET /api/config` and preserved automatically on partial saves.
  - `server/auth.js` fails closed if `site.jwt_secret` is missing or left as a placeholder.
- **Admin Diagnostic Endpoint Gating:** `/api/admin/*` routes accept only loopback and `192.168.1.x` clients (`server/middleware/lan-only.js`; edit it if your LAN uses another subnet), and `/api/admin/logs`, `/api/admin/status`, and `/api/admin/restart` additionally require an **Admin JWT**.

---

## 3. Operator & Administrator Best Practices

1. **Change Initial Passwords Immediately:** Never keep default or auto-generated passwords. Use unique, strong passwords for every user.
2. **Use Least Privilege:** Assign **View-Only** to display monitors/tablets that only monitor telemetry, **Normal** to operators, and **Admin** only to station maintainers.
3. **Keep Secrets Out of Git:** Never commit `.env`, `config/config.json`, or `config/users.json`. If a password, Home Assistant token, or JWT secret is ever exposed, rotate it immediately (deleting `jwt_secret` or changing it invalidates all existing sessions on restart).
4. **Physical & RF Safety:** Software interlocks (such as Power-OFF confirmation modals, 50 W amp drive cap, and the 2-second rotator jog watchdog) supplement—but never replace—proper station RF grounding, SWR protection, and physical emergency shutoffs.
5. **Keep Dependencies Current:** Periodically run `npm audit` and keep Node.js on an active LTS release.

---

## 4. Reporting a Vulnerability

Please do not open a public issue for a security problem. Report it privately through
GitHub: **Security** tab, then **Report a vulnerability**
([direct link](https://github.com/gauthig/wb0z-ShackControl/security/advisories/new)).

Include the affected version or commit, steps to reproduce, and the impact on the
station (for example, whether it can key a transmitter, move the rotator or switch
mains power). This is a volunteer-maintained project, so responses are best-effort.

Security fixes are made on `main` and included in the next release; older releases
are not patched separately.
