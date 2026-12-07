// BuWizz 3.0 Pro and BuWizz 2.0 (lib/buwizz.js): battery + Bluetooth motor controller by Fortronik.
// BuWizz 3: ports 1–4 Powered Up (rotation sensors), A and B Power Functions. BuWizz 2: four
// Power Functions ports. No sensors, no speaker. Driven live, programs run in the browser.
import { registerBrick } from './registry.js';
import { BuWizz, BuWizzBleTransport, BuWizz2BleTransport, BuWizzSimTransport, BuWizz2SimTransport } from '../buwizz.js';

const none = { none: { label: '—', configure: async () => {}, read: async () => null } };

registerBrick('buwizz3', {
  family: 'buwizz',
  title: 'BuWizz 3.0 Pro',
  beta: true, // from the published API, not tried on a real BuWizz
  transports: { ble: BuWizzBleTransport, sim: BuWizzSimTransport },
  create: (tr) => new BuWizz(tr, { version: 3 }),
  motorPorts: ['1', '2', '3', '4', 'A', 'B'],
  sensorPorts: 0,
  sensors: ['none'],
  sensorDrivers: none,
  features: ['motors', 'tacho', 'batteryPct', 'packetLog'],
});

registerBrick('buwizz2', {
  family: 'buwizz',
  title: 'BuWizz 2.0',
  beta: true,
  transports: { ble: BuWizz2BleTransport, sim: BuWizz2SimTransport },
  create: (tr) => new BuWizz(tr, { version: 2 }),
  motorPorts: ['1', '2', '3', '4'],
  sensorPorts: 0,
  sensors: ['none'],
  sensorDrivers: none,
  features: ['motors', 'batteryPct', 'packetLog'],
});
