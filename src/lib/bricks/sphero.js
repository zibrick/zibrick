// Sphero robot balls (lib/sphero.js), Bluetooth LE or classic Bluetooth (Sphero 2.0 / SPRK): two wheels inside, driven like a
// two-wheel robot (no rotation sensors), a colored light, no speaker (the browser plays tones).
import { registerBrick } from './registry.js';
import { Sphero, SpheroOllieBle, SpheroRvrBle, SpheroMiniBle, SpheroBoltBle, SpheroSprkBle, SpheroBb8Ble, SpheroBb9eBle, SpheroR2d2Ble, SpheroR2q5Ble, SpheroSerialTransport, SpheroSimTransport, SpheroV1SimTransport, SpheroClassicSimTransport } from '../sphero.js';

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

// the Star Wars droids (2015–2017; their apps are gone): BB-8 speaks API v1 like SPRK+, the others API v2.
// BB-9E, R2-D2 and R2-Q5 also play animations of their own (the Action button).
registerBrick('spheroBb8', {
  ...common,
  title: 'Sphero BB-8',
  transports: { ble: SpheroBb8Ble, sim: SpheroV1SimTransport },
  create: (tr) => new Sphero(tr, { kind: 'bb8' }),
});

for (const [id, title, ble, kind] of [
  ['spheroBb9e', 'Sphero BB-9E', SpheroBb9eBle, 'bb9e'],
  ['spheroR2d2', 'Sphero R2-D2', SpheroR2d2Ble, 'r2d2'],
  ['spheroR2q5', 'Sphero R2-Q5', SpheroR2q5Ble, 'r2q5'],
]) {
  registerBrick(id, {
    ...common,
    title,
    transports: { ble, sim: SpheroSimTransport },
    create: (tr) => new Sphero(tr, { kind }),
  });
}

// Ollie (2014): a two-wheeled roller, API v1 like SPRK+ and BB-8
registerBrick('spheroOllie', {
  ...common,
  title: 'Sphero Ollie',
  transports: { ble: SpheroOllieBle, sim: SpheroV1SimTransport },
  create: (tr) => new Sphero(tr, { kind: 'ollie' }),
});

// RVR and RVR+ (2019–2023): a tracked robot, still sold; programs with Sphero Edu too
registerBrick('spheroRvr', {
  ...common,
  title: 'Sphero RVR / RVR+',
  transports: { ble: SpheroRvrBle, sim: SpheroSimTransport },
  create: (tr) => new Sphero(tr, { kind: 'rvr' }),
});
