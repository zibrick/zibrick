// LEGO MINDSTORMS EV3 (2013–2020, sets 31313 and 45544): 4 motor ports A–D,
// 4 sensor ports 1–4 that recognise the sensor, Bluetooth (serial port profile,
// same framing as the NXT) or USB (HID). Protocol: lib/ev3.js.
import { registerBrick } from './registry.js';
import { Ev3, Ev3HidTransport } from '../ev3.js';
import { Ev3SimTransport } from '../ev3sim.js';
import { SerialTransport } from '../transport.js';
import { t } from '../../i18n/index.js';
import { COLOR_NAMES } from '../sensors.js';
import { IR_SEEK, IR_REMOTE, IR_CHANNELS, parseSeek, irButtonsOf } from '../irbeacon.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round1 = (v) => Math.round(v * 10) / 10;

/** A sensor read in SI units in one mode; the EV3 keeps the type it detected. */
const si = (label, mode, format) => ({
  label,
  async configure(ev3, port) {
    await ev3.readSi(port, mode).catch(() => {}); // switches the mode
    await sleep(50);
  },
  read: async (ev3, port) => format(await ev3.readSi(port, mode)),
});
const pct = (v) => ({ value: Math.round(v), display: `${Math.round(v)} %` });

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  touch: si('sensorTypes.touch', 0, (v) => ({
    value: v >= 0.5 ? 1 : 0,
    display: v >= 0.5 ? t('sensorValues.pressed') : t('sensorValues.released'),
  })),
  // EV3 color sensor (or NXT light/color): reflected light, ambient light, color
  lightActive: si('sensorTypes.ev3Reflected', 0, pct),
  lightAmbient: si('sensorTypes.ev3Ambient', 1, pct),
  colorFull: si('sensorTypes.ev3Color', 2, (v) => {
    const c = Math.round(v);
    return { value: c, display: COLOR_NAMES[c] ? t(`colors.${COLOR_NAMES[c]}`) : t('colors.none'), color: COLOR_NAMES[c] };
  }),
  ultrasonic: si('sensorTypes.ultrasonic', 0, (v) => {
    const cm = round1(v);
    return { value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
  }),
  soundDb: si('sensorTypes.soundDb', 0, pct),
  gyro: si('sensorTypes.gyro', 0, (v) => ({ value: Math.round(v), display: `${Math.round(v)}°` })),
  gyroRate: si('sensorTypes.gyroRate', 1, (v) => ({ value: Math.round(v), display: `${Math.round(v)} °/s` })),
  infrared: si('sensorTypes.infrared', 0, pct),
  // the IR sensor finding the beacon: value = distance to the nearest beacon (100 = none seen)
  irBeacon: {
    label: 'sensorTypes.irBeacon',
    configure: (ev3, port) => si('', IR_SEEK, () => null).configure(ev3, port),
    async read(ev3, port) {
      const channels = parseSeek(await ev3.readSiValues(port, IR_SEEK, IR_CHANNELS * 2));
      const seen = channels.map((c, i) => ({ ...c, ch: i + 1 })).filter((c) => c.seen);
      const near = seen.reduce((a, c) => (!a || c.distance < a.distance ? c : a), null);
      return {
        value: near ? near.distance : 100,
        display: seen.length ? seen.map((c) => t('sensorValues.beacon', { ch: c.ch, h: c.heading, d: c.distance })).join(' · ') : t('sensorValues.noBeacon'),
        channels,
      };
    },
  },
  // the IR sensor reading the beacon's buttons: value = the first channel's code that isn't 0
  irRemote: {
    label: 'sensorTypes.irRemote',
    configure: (ev3, port) => si('', IR_REMOTE, () => null).configure(ev3, port),
    async read(ev3, port) {
      const codes = (await ev3.readSiValues(port, IR_REMOTE, IR_CHANNELS)).map((v) => Math.round(v));
      const held = codes.map((code, i) => ({ ch: i + 1, b: irButtonsOf(code) })).filter((x) => x.b.length);
      return {
        value: codes.find(Boolean) ?? 0,
        display: held.length ? held.map((x) => `${x.ch}: ${x.b.map((b) => t('ir.' + b)).join(' + ')}`).join(' · ') : t('sensorValues.released'),
        codes,
      };
    },
  },
};

registerBrick('ev3', {
  family: 'mindstorms',
  title: 'MINDSTORMS EV3',
  beta: true, // written from LEGO's documentation, not yet tried on every brick
  transports: { serial: SerialTransport, usb: Ev3HidTransport, sim: Ev3SimTransport },
  create: (transport) => new Ev3(transport),
  motorPorts: ['A', 'B', 'C', 'D'],
  sensorPorts: 4,
  nameMax: 12,
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'tacho', 'sensors', 'sensorDetect', 'tone', 'battery', 'files', 'programs', 'rbfPrograms', 'rename', 'packetLog'],
  programExt: ['rbf'],
});
