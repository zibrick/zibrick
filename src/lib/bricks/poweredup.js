// LEGO hubs with the "Powered Up" protocol (LWP3) and LEGO's own firmware, Bluetooth LE.
// Protocol: lib/lwp3.js. Motors are driven live, programs run in the browser (like NXT).
//   'boost'       BOOST Move Hub (88006): motors with rotation sensors in the hub (A, B),
//                 ports C and D for the Interactive Motor or the Color & Distance sensor
//   'technichub'  Technic Hub (88012): four ports A–D for Technic / SPIKE motors and the sensor
//   'cityhub'     City Hub (88009): two ports A, B, usually train motors (no rotation sensors)
//   'spikeEssential'  SPIKE Essential hub (45609, set 45345): two ports A, B for motors or SPIKE
//                 sensors, tilt sensor. LEGO's own firmware speaks LWP3 here, not the SPIKE Prime
//                 protocol (LEGO staff in LEGO/spike-prime-docs issue #3; System Type 0x83)
// No speaker on any of them: tones are played by the browser.
import { registerBrick } from './registry.js';
import { PoweredUpHub, Lwp3BleTransport, BoostSimTransport, TechnicSimTransport, CitySimTransport, DuploSimTransport, EssentialSimTransport, CD_TO_NXT_COLOR, CD_COLORS, NAME_MAX } from '../lwp3.js';
import { t } from '../../i18n/index.js';
import { DuploTrain } from '../duplotrain.js';
import { TechnicMoveHub, MoveSimTransport } from '../technicmove.js';

// the hub reads a kind from whatever device is plugged in (lwp3.js SENSOR_MODES):
// the Color & Distance sensor (88007) or the SPIKE color / distance / force sensors
const sensor = (label, kind, format) => ({
  label,
  configure: async (hub, port) => {
    await hub.readSensor(port, kind);
  },
  read: async (hub, port) => {
    const v = await hub.readSensor(port, kind);
    return v == null ? null : format(v);
  },
});
const pct = (v) => ({ value: v, display: `${v} %` });

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  colorFull: sensor('sensorTypes.puColor', 'colorFull', (v) => {
    const name = CD_COLORS[v];
    return { value: CD_TO_NXT_COLOR[v] ?? 0, display: name ? t(`colors.${name}`) : t('colors.none'), color: name };
  }),
  ultrasonic: sensor('sensorTypes.puDistance', 'ultrasonic', (cm) => ({ value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) })),
  lightActive: sensor('sensorTypes.puLight', 'lightActive', pct),
  lightAmbient: sensor('sensorTypes.puAmbient', 'lightAmbient', pct),
  touch: sensor('sensorTypes.spikeForce', 'touch', (v) => ({ value: v, display: v ? t('sensorValues.pressed') : t('sensorValues.released') })),
};

const common = {
  beta: true, // written from LEGO's protocol documentation, not yet tried on a hub
  transports: {},
  nameMax: NAME_MAX,
  // the Color & Distance sensor; hubs that also take the SPIKE sensors list them all
  sensors: ['none', 'colorFull', 'ultrasonic', 'lightActive'],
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
  beta: false, // tried on a real hub: Audi RS Q e-tron 42160
  title: 'LEGO Technic Hub',
  transports: { ble: Lwp3BleTransport, sim: TechnicSimTransport },
  create: (tr) => new PoweredUpHub(tr, { kind: 'technichub', motorPortIds: [0, 1, 2, 3], sensorPortIds: [0, 1, 2, 3] }),
  motorPorts: ['A', 'B', 'C', 'D'],
  sensorPorts: 4,
  portNames: ['A', 'B', 'C', 'D'],
  usualSensorPorts: { 0: 2, 1: 2, 2: 2, 3: 2 },
  sensors: Object.keys(SENSOR_DRIVERS), // SPIKE sensors fit too
  // the hub's own tilt sensor: holding the heading, rollover warning (stores/drive.js)
  features: [...common.features, 'imu'],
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

registerBrick('spikeEssential', {
  family: 'spike',
  ...common,
  title: 'SPIKE Essential',
  transports: { ble: Lwp3BleTransport, sim: EssentialSimTransport },
  create: (tr) => new PoweredUpHub(tr, { kind: 'essential', motorPortIds: [0, 1], sensorPortIds: [0, 1] }),
  motorPorts: ['A', 'B'],
  sensorPorts: 2,
  portNames: ['A', 'B'],
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 }, // the sensor usually goes on B
  sensors: Object.keys(SENSOR_DRIVERS),
  features: [...common.features, 'imu'],
});

// DUPLO train (lib/duplotrain.js): one motor, forward and back only (no turning), a color
// sensor under the train that sees the colored action bricks, built-in sounds and a light.
registerBrick('duplotrain', {
  family: 'poweredup',
  ...common,
  beta: false, // tried on a real train
  title: 'LEGO DUPLO Train',
  transports: { ble: Lwp3BleTransport, sim: DuploSimTransport },
  create: (tr) => new DuploTrain(tr),
  motorPorts: ['M'],
  sensorPorts: 1,
  portNames: ['🎨'],
  usualSensorPorts: { 0: 0, 1: 0, 2: 0, 3: 0 },
  sensors: ['none', 'colorFull'],
  straightOnly: true,
  features: ['motors', 'sensors', 'sensorDetect', 'sounds', 'tone', 'batteryPct', 'packetLog'],
});

// Technic Move Hub (lib/technicmove.js): a car hub with its motors built in — A and B drive,
// C steers. The hub drives the car itself (speed + steering in one command) and finds the
// steering's end stops on its own. No sensor ports.
registerBrick('technicmove', {
  family: 'poweredup',
  ...common,
  title: 'LEGO Technic Move Hub',
  transports: { ble: Lwp3BleTransport, sim: MoveSimTransport },
  create: (tr) => new TechnicMoveHub(tr),
  motorPorts: ['A', 'B', 'C'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'tacho', 'tone', 'batteryPct', 'rename', 'packetLog'],
});
