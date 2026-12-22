// SBrick / SBrick Plus and Circuit Cubes (lib/sbrick.js): Bluetooth LE motor controllers without
// rotation sensors. SBrick: four Power Functions ports A–D. Circuit Cubes: the battery cube's
// three outputs a, b, c. Driven live, programs run in the app.
import { registerBrick } from './registry.js';
import { MotorBox, SBrickBleTransport, CircuitCubesBleTransport, MotorBoxSimTransport, CircuitCubesSimTransport } from '../sbrick.js';

const none = { none: { label: '—', configure: async () => {}, read: async () => null } };
const common = { beta: true, sensorPorts: 0, sensors: ['none'], sensorDrivers: none }; // from published protocols, not tried on a device

registerBrick('sbrick', {
  ...common,
  family: 'sbrick',
  title: 'SBrick / SBrick Plus',
  transports: { ble: SBrickBleTransport, sim: MotorBoxSimTransport },
  create: (tr) => new MotorBox(tr, { kind: 'sbrick' }),
  motorPorts: ['A', 'B', 'C', 'D'],
  features: ['motors', 'battery', 'tone', 'packetLog'],
});

registerBrick('circuitCubes', {
  ...common,
  family: 'circuitCubes',
  title: 'Circuit Cubes',
  transports: { ble: CircuitCubesBleTransport, sim: CircuitCubesSimTransport },
  create: (tr) => new MotorBox(tr, { kind: 'cubes' }),
  motorPorts: ['A', 'B', 'C'],
  features: ['motors', 'batteryPct', 'tone', 'packetLog'],
});
