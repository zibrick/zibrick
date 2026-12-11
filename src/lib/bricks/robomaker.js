// Clementoni robots. RoboMaker START: a controller with two motors (1 = left, 2 = right) and eye lights,
// over Bluetooth LE. Sensor and sounds aren't decoded yet. Protocol: lib/robomaker.js.
import { registerBrick } from './registry.js';
import { RoboMaker, RoboMakerBleTransport, RoboMakerSimTransport } from '../robomaker.js';
import { EvolutionRobot, EvoBleTransport, EvoSimTransport, CyberRobot, CyberBleTransport, CyberSimTransport } from '../clementoni.js';

registerBrick('robomaker', {
  family: 'clementoni',
  title: 'Clementoni RoboMaker START',
  beta: true, // from one reverse-engineering write-up, not tried on a robot
  transports: { ble: RoboMakerBleTransport, sim: RoboMakerSimTransport },
  create: (tr) => new RoboMaker(tr),
  motorPorts: ['1', '2'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'packetLog'],
});

// Evolution Robot and Cyber Robot: told a direction (forward / back / left / right), not wheel
// speeds — the drive and program blocks are turned into directions. Protocol: lib/clementoni.js.

registerBrick('evolutionRobot', {
  family: 'clementoni',
  title: 'Clementoni Evolution Robot',
  beta: true, // from read app traffic (QtEvoBot, evobot), not tried on a robot
  transports: { ble: EvoBleTransport, sim: EvoSimTransport },
  create: (tr) => new EvolutionRobot(tr),
  motorPorts: ['L', 'R'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'sounds', 'packetLog'],
});

registerBrick('cyberRobot', {
  family: 'clementoni',
  title: 'Clementoni Cyber Robot',
  beta: true, // from read app traffic (CyberRobotBrain, cyber-robot-web-if), not tried on a robot
  transports: { ble: CyberBleTransport, sim: CyberSimTransport },
  create: (tr) => new CyberRobot(tr),
  motorPorts: ['L', 'R'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'sounds', 'packetLog'],
});
