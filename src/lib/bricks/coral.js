// LEGO Education Science / Computer Science & AI (lib/coral.js): the Double Motor is a small
// driving base by itself (two motors with rotation sensors, an IMU, a light and a beeper); the
// Single Motor turns one thing. Each is its own Bluetooth LE device. Driven live, programs run in the app.
import { registerBrick } from './registry.js';
import { Coral, CoralBleTransport, CoralSingleBleTransport, CoralSimTransport, CoralSingleSimTransport } from '../coral.js';

const none = { none: { label: '—', configure: async () => {}, read: async () => null } };
const common = {
  family: 'coral',
  beta: true, // from LEGO's published Python package, not tried on a real device
  sensorPorts: 0,
  sensors: ['none'],
  sensorDrivers: none,
};

registerBrick('coralDouble', {
  ...common,
  title: 'LEGO Double Motor',
  transports: { ble: CoralBleTransport, sim: CoralSimTransport },
  create: (tr) => new Coral(tr, { kind: 'double' }),
  motorPorts: ['L', 'R'],
  features: ['motors', 'tacho', 'tone', 'imu', 'batteryPct', 'packetLog'],
});

registerBrick('coralSingle', {
  ...common,
  title: 'LEGO Single Motor',
  straightOnly: true, // one motor: forward and back, no turns
  transports: { ble: CoralSingleBleTransport, sim: CoralSingleSimTransport },
  create: (tr) => new Coral(tr, { kind: 'single' }),
  motorPorts: ['M'],
  features: ['motors', 'tacho', 'tone', 'batteryPct', 'packetLog'],
});
