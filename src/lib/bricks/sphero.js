// Sphero robot balls (lib/sphero.js), Bluetooth LE or classic Bluetooth (Sphero 2.0 / SPRK): two wheels inside, driven like a
// two-wheel robot (no rotation sensors), a colored light, no speaker (the browser plays tones).
import { registerBrick } from './registry.js';
import { Sphero, SpheroMiniBle, SpheroBoltBle, SpheroSprkBle, SpheroSerialTransport, SpheroSimTransport, SpheroV1SimTransport, SpheroClassicSimTransport } from '../sphero.js';

const common = {
  family: 'sphero',
  beta: true, // from open-source libraries, not yet tried on a ball
  motorPorts: ['L', 'R'],
  sensorPorts: 0,
  sensors: ['none'],
  features: ['motors', 'tone', 'batteryPct', 'packetLog'],
};

registerBrick('spheroMini', {
  ...common,
  title: 'Sphero Mini',
  transports: { ble: SpheroMiniBle, sim: SpheroSimTransport },
  create: (tr) => new Sphero(tr, { kind: 'mini' }),
});

registerBrick('spheroBolt', {
  ...common,
  title: 'Sphero BOLT',
  transports: { ble: SpheroBoltBle, sim: SpheroSimTransport },
  create: (tr) => new Sphero(tr, { kind: 'bolt' }),
});

registerBrick('spheroSprk', {
  ...common,
  title: 'Sphero SPRK+',
  transports: { ble: SpheroSprkBle, sim: SpheroV1SimTransport },
  create: (tr) => new Sphero(tr, { kind: 'sprk' }),
});

// the first ball (2013) and its clear SPRK edition: classic Bluetooth, paired in the system settings
registerBrick('spheroClassic', {
  ...common,
  title: 'Sphero 2.0 / SPRK',
  transports: { serial: SpheroSerialTransport, sim: SpheroClassicSimTransport },
  create: (tr) => new Sphero(tr, { kind: 'classic' }),
});
