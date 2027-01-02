# Contributing

Thanks for your interest in WB0Z Shack Control. Bug reports, fixes and support for
additional station equipment are welcome.

## Safety first

This software switches mains power, drives a 1 kW amplifier and turns an antenna.
Starting the server (`npm start`) opens live COM ports and talks to Home Assistant,
so only run it on a machine where that is safe. `npm run lint` and `npm test` touch
no hardware.

## Getting set up

Linting needs Node.js 20.19 or later (the server itself runs on 18 or later).

```bash
npm ci
npm run lint
npm test
```

## Making a change

1. Open an issue first for anything larger than a small fix.
2. Branch from `main`.
3. Follow the house style, which `eslint.config.js` enforces: CommonJS, 2-space
   indent, single quotes, semicolons, no trailing commas. `npm run lint:fix`
   applies the mechanical rules.
4. Add or update tests under `test/`. Keep protocol parsing in pure functions so it
   can be tested without hardware.
5. If you change how a device protocol is handled, update the byte-map comment at
   the top of that service and the matching file in `.agents/rules/`.
6. Update the docs and the `Unreleased` section of `CHANGELOG.md`.

## Pull requests

Describe what changed, why, and how you verified it. Say explicitly whether it was
tested against real hardware, and which equipment and firmware.

Never commit `.env`, `config/config.json`, `config/users.json`, tokens or passwords.

## Security issues

Do not file them publicly; see [SECURITY.md](SECURITY.md).

## License

Contributions are accepted under the [Apache License 2.0](LICENSE).
