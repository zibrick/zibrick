// LEGO SPIKE hubs with the Pybricks firmware (lib/pybricks.js): live control like the NXT.
//   'pybricksPrime'      SPIKE Prime / Robot Inventor hub: ports A–F, speaker
//   'pybricksEssential'  SPIKE Essential hub: ports A–B, no speaker (the browser beeps)
// Pybricks is installed by the user (code.pybricks.com); the LEGO firmware comes back
// with the SPIKE app. ZiBrick never flashes a hub.
import { registerBrick } from './registry.js';
import { PybricksHub, PybricksBleTransport, PybricksSimTransport, PybricksEssentialSimTransport } from '../pybricks.js';
import { t } from '../../i18n/index.js';

const NXT_COLOR_NAMES = { 1: 'black', 2: 'blue', 3: 'green', 4: 'yellow', 5: 'red', 6: 'white' };

const sensor = (label, what, format) => ({
  label,
  configure: async () => {},
  read: async (hub, port) => {
    const v = await hub.read(port, what);
    return v == null ? null : format(v);
  },
});

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  touch: sensor('sensorTypes.spikeForce', 't', (v) => ({ value: v, display: t(v ? 'sensorValues.pressed' : 'sensorValues.released') })),
  ultrasonic: sensor('sensorTypes.spikeDistance', 'd', (mm) => {
    const cm = mm >= 2000 ? 255 : Math.round(mm / 10);
    return { value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
  }),
  colorFull: sensor('sensorTypes.spikeColor', 'c', (v) => {
    const name = NXT_COLOR_NAMES[v];
    return { value: v, display: name ? t(`colors.${name}`) : t('colors.none'), color: name };
  }),
  lightActive: sensor('sensorTypes.spikeLight', 'r', (v) => ({ value: v, display: `${v} %` })),
};

const PORTS = ['A', 'B', 'C', 'D', 'E', 'F'];
const common = {
  beta: true, // written from the Pybricks documentation, not yet tried on a hub
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'tacho', 'sensors', 'sensorDetect', 'tone', 'batteryPct', 'packetLog'],
};

registerBrick('pybricksPrime', {
  family: 'spike',
  ...common,
  title: 'SPIKE Prime / Robot Inventor (Pybricks)',
  transports: { ble: PybricksBleTransport, sim: PybricksSimTransport },
  create: (tr) => new PybricksHub(tr, { hubs: ['PrimeHub', 'InventorHub'] }),
  motorPorts: PORTS,
  sensorPorts: 6,
  portNames: PORTS,
  usualSensorPorts: { 0: 4, 1: 5, 2: 3, 3: 2 },
});

registerBrick('pybricksEssential', {
  family: 'spike',
  ...common,
  title: 'SPIKE Essential (Pybricks)',
  transports: { ble: PybricksBleTransport, sim: PybricksEssentialSimTransport },
  create: (tr) => new PybricksHub(tr, { hubs: ['EssentialHub'] }),
  motorPorts: PORTS.slice(0, 2),
  sensorPorts: 2,
  portNames: PORTS.slice(0, 2),
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 },
});
