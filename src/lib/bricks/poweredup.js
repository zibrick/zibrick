// LEGO hubs with the "Powered Up" protocol (LWP3) and LEGO's own firmware, Bluetooth LE.
// Protocol: lib/lwp3.js. Motors are driven live, programs run in the browser (like NXT).
//   'boost'       BOOST Move Hub (88006): motors with rotation sensors in the hub (A, B),
//                 ports C and D for the Interactive Motor or the Color & Distance sensor
//   'technichub'  Technic Hub (88012): four ports A–D for Technic / SPIKE motors and the sensor
//   'cityhub'     City Hub (88009): two ports A, B, usually train motors (no rotation sensors)
// No speaker on any of them: tones are played by the browser.
import { registerBrick } from './registry.js';
import { PoweredUpHub, Lwp3BleTransport, BoostSimTransport, TechnicSimTransport, CitySimTransport, CD_MODE, CD_TO_NXT_COLOR, CD_COLORS, cdDistanceCm, NAME_MAX } from '../lwp3.js';
import { t } from '../../i18n/index.js';

const sensor = (label, mode, format) => ({
  label,
  configure: async (hub, port) => {
    await hub.readSensor(port, mode);
  },
  read: async (hub, port) => {
    const v = await hub.readSensor(port, mode);
    return v == null ? null : format(v);
  },
});

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  colorFull: sensor('sensorTypes.boostColor', CD_MODE.COLOR, (v) => {
    const name = CD_COLORS[v];
    return { value: CD_TO_NXT_COLOR[v] ?? 0, display: name ? t(`colors.${name}`) : t('colors.none'), color: name };
  }),
  ultrasonic: sensor('sensorTypes.boostDistance', CD_MODE.DISTANCE, (v) => {
    const cm = cdDistanceCm(v);
    return { value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
  }),
  lightActive: sensor('sensorTypes.boostLight', CD_MODE.REFLECT, (v) => ({ value: v, display: `${v} %` })),
};

const common = {
  beta: true, // written from LEGO's protocol documentation, not yet tried on a hub
  transports: {},
  nameMax: NAME_MAX,
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'tacho', 'sensors', 'sensorDetect', 'tone', 'batteryPct', 'rename', 'packetLog'],
};

registerBrick('boost', {
  family: 'poweredup',
  ...common,
  title: 'LEGO BOOST (Move Hub)',
  transports: { ble: Lwp3BleTransport, sim: BoostSimTransport },
  create: (tr) => new PoweredUpHub(tr, { kind: 'boost', motorPortIds: [0, 1, 2, 3], sensorPortIds: [2, 3] }),
  motorPorts: ['A', 'B', 'C', 'D'],
  sensorPorts: 2,
  portNames: ['C', 'D'],
  usualSensorPorts: { 0: 0, 1: 0, 2: 0, 3: 0 },
});

registerBrick('technichub', {
  family: 'poweredup',
  ...common,
  title: 'LEGO Technic Hub',
  transports: { ble: Lwp3BleTransport, sim: TechnicSimTransport },
  create: (tr) => new PoweredUpHub(tr, { kind: 'technichub', motorPortIds: [0, 1, 2, 3], sensorPortIds: [0, 1, 2, 3] }),
  motorPorts: ['A', 'B', 'C', 'D'],
  sensorPorts: 4,
  portNames: ['A', 'B', 'C', 'D'],
  usualSensorPorts: { 0: 2, 1: 2, 2: 2, 3: 2 },
});

registerBrick('cityhub', {
  family: 'poweredup',
  ...common,
  title: 'LEGO City Hub',
  transports: { ble: Lwp3BleTransport, sim: CitySimTransport },
  create: (tr) => new PoweredUpHub(tr, { kind: 'cityhub', motorPortIds: [0, 1], sensorPortIds: [0, 1] }),
  motorPorts: ['A', 'B'],
  sensorPorts: 2,
  portNames: ['A', 'B'],
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 },
  // train motors have no rotation sensors
  features: common.features.filter((f) => f !== 'tacho'),
});
