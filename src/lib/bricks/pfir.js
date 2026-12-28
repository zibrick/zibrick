// LEGO Power Functions through infrared: the IR receivers (8884, the trains' receivers) on channels
// 1–4, driven through the RCX serial tower 9713 (lib/pfir.js). Each channel has a red and a blue
// output: ports 1R, 1B … 4R, 4B. No rotation sensors, no answer from the receiver.
import { registerBrick } from './registry.js';
import { PowerFunctionsIr, PfSerialTowerTransport, PfSimTransport } from '../pfir.js';

registerBrick('pfIr', {
  family: 'pfir',
  title: 'Power Functions IR (RCX tower)',
  beta: true, // from the PF protocol and the notes of others, not tried with a tower
  transports: { serial: PfSerialTowerTransport, sim: PfSimTransport },
  kindLabels: { serial: { icon: 'settings_remote', label: 'connect.rcxSerialTower', hint: 'connect.pfTowerHint' } },
  create: (tr) => new PowerFunctionsIr(tr),
  motorPorts: ['1R', '1B', '2R', '2B', '3R', '3B', '4R', '4B'],
  sensorPorts: 0,
  sensors: ['none'],
  sensorDrivers: { none: { label: '—', configure: async () => {}, read: async () => null } },
  features: ['motors', 'packetLog'],
});
