# Contributing to Zibrick

Thanks for helping! Bug reports from real robots are the most valuable contribution right now —
especially for the beta kits (EV3, Mi Robot Builder).

## Questions and ideas

Ask in [Discussions](https://github.com/orgs/zibrick/discussions). It's also the place to say that a beta kit works with your robot.

## Reporting a problem

Use the [issue form](https://github.com/zibrick/zibrick/issues/new/choose). Please include:

- the kit and how you connected (Bluetooth / USB / simulator), device and browser;
- for beta kits, the **packet log**: Brick tab → Packet log → Copy.

## Development

```bash
npm install
npm run dev     # https://localhost:9000
npm test        # must pass before a pull request
```

- Keep `src/lib/` free of Vue: drivers and protocols must run in Node (tests use them directly).
- Protocol changes need a source: a manufacturer document, an open-source implementation with a
  compatible license, or a packet log from real hardware. Please link it in the pull request.
- Don't show UI a kit can't use. Gate it with `conn.can('<feature>')`; tabs use `requires`,
  blocks use `BLOCK_NEEDS` in `src/features/blocks/toolbox.js`.
- Every user-visible text goes through i18n, in **both** `src/i18n/en/` and `src/i18n/ru/`
  (`tests/i18n.test.js` checks that keys and placeholders match). Russian help is welcome but optional:
  ask in the pull request.

## Adding a kit

1. Write the driver in `src/lib/<kit>.js` — a class implementing the client contract documented in
   `src/lib/bricks/registry.js` (`connect`, `disconnect`, `getDeviceInfo`, `stopAllMotors`, plus the
   methods of each feature you declare).
2. Register the model in `src/lib/bricks/<kit>.js` with `registerBrick(...)` and import it in
   `src/lib/bricks/index.js`. Mark it `beta: true` until it has been tried on real hardware.
3. Add a simulator transport if you can — it lets everyone try the kit and makes tests possible.
4. Add kits (`src/lib/kits.js`) and robots (`src/lib/robots.js`) with `brick: '<kit>'`.
5. Add tests: `tests/bricks.test.js` checks the contract automatically; add protocol tests for your driver.

## Code style

Plain modern JavaScript (ES modules), Vue 3 `<script setup>`, Quasar components. Two-space indent,
single quotes, semicolons. Short comments that explain *why*.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
