// LEGO Education WeDo 2.0 (45300, Smart Hub 45301), LEGO's own firmware. Protocol: lib/wedo2.js.
// Two ports A, B for the motor (no rotation sensor), the motion sensor or the tilt sensor;
// a piezo speaker and a light in the hub. Driven live, programs run in the browser.
import { registerBrick } from './registry.js';
import { WedoHub, WedoBleTransport, WedoSimTransport, WEDO_DEVICE, motionCm, NAME_MAX } from '../wedo2.js';
import { t } from '../../i18n/index.js';

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  ultrasonic: {
    label: 'sensorTypes.wedoMotion',
    configure: (hub, port) => hub.readSensor(port, WEDO_DEVICE.MOTION, 0),
    read: async (hub, port) => {
      const b = await hub.readSensor(port, WEDO_DEVICE.MOTION, 0);
      if (!b) return null;
      const cm = motionCm(b);
      return { value: cm, display: t('sensorValues.cm', { v: cm }) };
    },
  },
  // tilt angles (mode 0): no blocks use them yet, the Sensors tab shows them
  tilt: {
    label: 'sensorTypes.wedoTilt',
    configure: (hub, port) => hub.readSensor(port, WEDO_DEVICE.TILT, 0),
    read: async (hub, port) => {
      const b = await hub.readSensor(port, WEDO_DEVICE.TILT, 0);
      if (!b || b.length < 4) return null;
      const x = new Int8Array([b[2]])[0];
      const y = new Int8Array([b[3]])[0];
      return { value: Math.max(Math.abs(x), Math.abs(y)), display: `↔ ${x}° ↕ ${y}°` };
    },
  },
};

registerBrick('wedo2', {
  family: 'wedo',
  title: 'LEGO WeDo 2.0',
  beta: true, // from node-poweredup's reading of the protocol, not yet tried on a hub
  transports: { ble: WedoBleTransport, sim: WedoSimTransport },
  create: (tr) => new WedoHub(tr),
  motorPorts: ['A', 'B'],
  sensorPorts: 2,
  portNames: ['A', 'B'],
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 },
  nameMax: NAME_MAX,
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'sensors', 'sensorDetect', 'tone', 'batteryPct', 'rename', 'packetLog'],
});
