// Xiaomi Mi Robot Builder (Rover): one controller with two wheel motors (A left,
// B right) and built-in sounds, over Bluetooth LE. No rotation sensors, tones,
// files or sensors that we know how to read yet. Battery: the controller reports its
// voltage on its own (lib/mirobot.js), an 11.1 V Li-polymer pack (3 cells). The same controller drives the
// Rover and the self-balancing build (robots 'mirover' / 'mibalance' in lib/robots.js). Protocol: lib/mirobot.js.
import { registerBrick } from './registry.js';
import { MiRobot, BleUartTransport, MiSimTransport } from '../mirobot.js';

registerBrick('mirobot', {
  family: 'xiaomi',
  title: 'Mi Robot Builder',
  beta: true,
  transports: { ble: BleUartTransport, sim: MiSimTransport },
  create: (transport) => new MiRobot(transport),
  motorPorts: ['A', 'B'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'sounds', 'volume', 'balance', 'battery', 'packetLog'],
  batteryLevels: { low: 10800, ok: 11400 }, // 3.6 / 3.8 V a cell
});
