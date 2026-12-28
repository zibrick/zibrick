# ZiBrick

**English** · [Русский](README.ru.md)

Drive and program robot construction kits straight from the browser — no install, no account, works offline.

**App:** [zibrick.app](https://zibrick.app) · **Project site:** [zibrick.com](https://zibrick.com)

| Kit | Status | Connection |
|---|---|---|
| LEGO® MINDSTORMS® NXT | ✅ supported | Bluetooth (Web Serial), USB (WebUSB) |
| LEGO® MINDSTORMS® EV3 | ✅ supported | Bluetooth (Web Serial), USB (WebHID) |
| Xiaomi Mi Robot Builder (Rover, self-balancing) | ✅ supported | Bluetooth LE (Web Bluetooth) |
| LEGO® SPIKE™ Prime / MINDSTORMS® Robot Inventor (SPIKE App 3 firmware) | 🧪 beta: sensors, block programs run on the hub | Bluetooth LE (Web Bluetooth) |
| LEGO® BOOST Move Hub, Technic™ Hub, City Hub, SPIKE™ Essential (LEGO firmware, Powered Up protocol) | ✅ Technic Hub, 🧪 beta: BOOST, City Hub, SPIKE Essential. Live driving, motors, Color & Distance sensor; cars with steering (e.g. Technic Audi RS Q e-tron 42160) | Bluetooth LE (Web Bluetooth) |
| LEGO® DUPLO® trains (10874, 10875 and newer) | ✅ supported: forward and back, sounds, light, colored action bricks | Bluetooth LE (Web Bluetooth) |
| LEGO® SPIKE™ Prime / Essential / Robot Inventor, Technic™ Hub, City Hub, BOOST Move Hub with [Pybricks](https://pybricks.com) firmware | 🧪 beta: live driving, motors, sensors, SPIKE light matrix | Bluetooth LE (Web Bluetooth) |
| LEGO® Education WeDo 2.0 | 🧪 beta: live driving, motors, motion and tilt sensor, sound | Bluetooth LE (Web Bluetooth) |
| LEGO® Technic™ Move Hub (Porsche GT4 e-Performance 42176, 42214, 42239) | 🧪 beta: live driving, the hub steers the car itself | Bluetooth LE (Web Bluetooth) |
| LEGO® Education WeDo 1.0 (USB hub 9581) | 🧪 beta: live driving, motors, motion and tilt sensor | USB (WebHID) |
| Sphero Mini, BOLT, SPRK+ | 🧪 beta: live driving, light color | Bluetooth LE (Web Bluetooth) |
| Sphero 2.0, SPRK | 🧪 beta: live driving, light color | Bluetooth (Web Serial) |
| Sphero BB-8, BB-9E, R2-D2, R2-Q5 (Star Wars droids) | 🧪 beta: live driving, lights, droid animations (Action) | Bluetooth LE (Web Bluetooth) |
| ROBOTIS DREAM II (CM-150 / CM-151) | 🧪 beta: live driving, geared motors, touch and ultrasonic sensor | USB cable or BT-210 (Web Serial) |
| BuWizz 3.0 Pro, BuWizz 2.0 | 🧪 beta: live driving; on 3.0 Powered Up motors with rotation sensors (cars with steering) | Bluetooth LE (Web Bluetooth) |
| Clementoni RoboMaker START, Evolution Robot, Cyber Robot | 🧪 beta: live driving, sounds, eyes and lights | Bluetooth LE (Web Bluetooth) |
| LEGO Education Science / Computer Science & AI (Double Motor, Single Motor) | 🧪 beta: live driving, motor angles, tilt, tones | Bluetooth LE (Web Bluetooth) |
| Sphero Ollie, Sphero RVR / RVR+ | 🧪 beta: live driving, light color | Bluetooth LE (Web Bluetooth) |
| SBrick / SBrick Plus, Circuit Cubes | 🧪 beta: live driving (Power Functions / Circuit Cubes motors), battery | Bluetooth LE (Web Bluetooth) |
| LEGO® MINDSTORMS® RCX 1.0 / 1.5 / 2.0 | 🧪 beta: live driving, sensors, sounds, firmware download (your own `.lgo`), RCX remote functions, datalog; the RCX remote (9738) as a remote for any robot | LEGO IR tower: USB (WebUSB) or serial (Web Serial) |
| LEGO® Micro Scout (Droid Developer Kit) | 🧪 beta: drive, stop, beeps over VLL | the phone screen, or the RCX USB tower's VLL lamp |
| LEGO® Power Functions IR receivers (8884, trains) | 🧪 beta: live driving on channels 1–4, red and blue outputs | the RCX serial IR tower 9713 (Web Serial) |
| micro:bit cars: Elecfreaks Cutebot, DFRobot Maqueen Lite / Plus V2, Yahboom Tiny:bit | 🧪 beta: live driving, ultrasonic and line sensors, lights, buzzer; needs the ZiBrick program on the micro:bit (`microbit/`, built by `scripts/build-microbit.sh`) | Bluetooth LE (Web Bluetooth) |

The LEGO Powered Up remote (88010) can drive any of these robots: connect it on the Drive tab.

Programs from LEGO's apps (`.llsp3`, `.llsp`, `.lms`, `.lmsp` block projects) open with **Open** on the Programs tab:
blocks with a ZiBrick counterpart are converted, the rest are marked.

*Beta* means the driver follows the published protocol but hasn't been tried on many real robots yet.
If something doesn't work, open the **Brick** tab, copy the packet log and [file an issue](https://github.com/zibrick/zibrick/issues/new/choose).
Questions, ideas and "it works with my robot" go to [Discussions](https://github.com/orgs/zibrick/discussions).

## Features

- **Connect** by picking your kit from pictures: the wizard shows the ways to connect it and the steps; up to 4 robots the same way.
- **Drive** with an on-screen joystick, keyboard, gamepad (PlayStation, Xbox; buttons can be remapped; a DualSense over WebHID shows the robot's color and number, rumbles and pushes back on L2 / R2 for a car) or by tilting the phone; reversed motor switches; full-screen remote; macros.
- **Up to four robots** at once: a convoy from one stick, a stick (gamepad, keys) for each player, programs with
  a "with robot N" block or started on all robots, all robots on one simulator field.
- **My remote** for your own build: sliders, buttons, switches and positions for any motor of any robot, a button
  that runs a program, named controls that programs read; keys and gamepad bindings; save a remote to a file.
- **Program** with blocks (Blockly, Scratch-like): motors, sensors, sound, speech, loops, variables, functions.
  An icon mode for children who can't read yet. Programs run in the browser and highlight the current block.
- **Test** screen and a **"What goes where?"** wizard: spin each motor, check each sensor, the app learns
  which wheel is which.
- Motors, sensors (charts over time, CSV), sound (piano, melodies), files and programs on the brick, messages (NXT).
- **Screen** tab: the NXT or EV3 screen live, with the brick's buttons; blocks draw pictures, lines and circles on the brick's screen and the SPIKE light matrix.
- Programs show their code in JavaScript or Python; **Check the connection** (⋮) tests the browser, Bluetooth and the brick.
- NXT firmware update over USB (Brick tab), with NXT Improved Firmware 1.29.8 built in or your own `.rfw` file (🧪 beta).
- EV3 firmware update over USB (Brick tab, Chrome or Edge on a computer) with the official LEGO `.bin` file (🧪 beta).
- A **simulator** for every kit, so you can try everything without a robot; a field editor draws lines, walls, crates, colored spots and the start, and shares the field as a file or a link.
- **Mecanum wheels** (EV3, Technic Hub, Pybricks): the joystick drives in any direction, Q/E slide sideways, a "slide sideways" block and tile.
- **Voices**: a recorded sound plays as a chipmunk, monster, robot, echo or alien, or tuned with sliders (pitch, speed, robot, echo); save it to the NXT or EV3 as a sound file.
- **Profiles**: separate programs and settings per kit, child or class; save a profile to a file.
- English, Russian, Lithuanian, Ukrainian, Polish, German and Spanish (or load your own translation from a file); phone, tablet and desktop layouts; installs as a PWA and works without internet.

The UI only shows what the selected kit can do — no greyed-out buttons for features it doesn't have.

## Browser support

| Device | Bluetooth | USB | Simulator |
|---|---|---|---|
| Desktop Chrome / Edge 117+ | ✅ | ✅ | ✅ |
| Android Chrome 137+ | ✅ | ✅ NXT over OTG | ✅ |
| iPhone / iPad (any browser) | ❌ | ❌ | ✅ |

Firefox and Safari don't implement Web Serial, WebUSB, WebHID or Web Bluetooth.

## Development

```bash
npm install
npm run dev        # https://localhost:9000 and https://<your-ip>:9000 (self-signed, for phones on the same Wi-Fi)
npm test           # vitest: protocols, simulators, blocks, translations
npm run build      # PWA in dist/pwa/
npm run serve      # serve dist/pwa on http://localhost:4173
npm run serve:lan  # the same over https on the local network (a phone); self-signed certificate
```

Vue 3, Quasar (Vite), Pinia, Blockly. No backend.

### Architecture

```
src/lib/            plain JS, no Vue — drivers, protocols, simulators (testable in Node)
  bricks/           brick models: ports, sensors, transports, driver, features
  nxt.js ev3.js mirobot.js        drivers;  transport.js  Web Serial / WebUSB
  simulator.js ev3sim.js          simulated bricks on a shared field
  robots.js kits.js sensors.js    registries
src/stores/         Pinia stores; connection.js is the extension point
src/features/       one folder per tab; features/index.js is the tab registry
src/i18n/           en, ru (UI texts and block labels)
tests/              vitest
```

**Adding a kit:** create `src/lib/bricks/<model>.js` with `registerBrick({ transports, create, motorPorts,
sensorPorts, sensors, features })` and import it in `bricks/index.js`. `tests/bricks.test.js` checks that the
driver implements every method its features require (`CONTRACT` in `registry.js`). See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Releases

Pushing a tag `vX.Y.Z` runs the tests, builds the PWA with that version and publishes it to GitHub Pages
(`.github/workflows/pages.yml`, domain in `public/CNAME`). Installed apps offer the update.

## Credits

- NXT protocol from the LEGO MINDSTORMS NXT Bluetooth and Hardware Developer Kits; the idea comes from
  LEGO's MINDdroid app (no code copied).
- EV3 protocol from the LEGO MINDSTORMS EV3 Communication Developer Kit.
- NXT firmware update: SAM-BA commands and flash controller from the Atmel SAM-BA guide and AT91SAM7S datasheet; the page-writing routine is our own.
- Mi Robot Builder protocol from [mi-robot-web-controller](https://github.com/goodteacher1online/mi-robot-web-controller) (MIT).

## License

[MIT](LICENSE).

`public/firmware/nxt-firmware-1.29.8.rfw` is [NXT Improved Firmware](https://nxt-firmware.ni.fr.eu.org/)
by Nicolas Schodet, unchanged, under the LEGO Open Source License (`public/firmware/LICENSE.txt`, sources on its site).

LEGO®, MINDSTORMS® and SPIKE™ are trademarks of the LEGO Group, which does not sponsor, authorize or endorse
this project. Xiaomi and Mi are trademarks of Xiaomi Inc.; this project is not affiliated with Xiaomi.
No LEGO or Xiaomi artwork or sounds are used.
