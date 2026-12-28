// LEGO Micro Scout (Droid Developer Kit 9748, 1999): one motor and a light sensor, no wire, no
// infrared: codes come as flashes of the phone's screen on its light sensor (VLL, lib/vll.js).
import { registerBrick } from './registry.js';
import { MicroScout, VllScreenTransport, VllUsbTowerTransport, VllSimTransport } from '../vll.js';

registerBrick('microScout', {
  family: 'mindstorms',
  title: 'Micro Scout (VLL)',
  beta: true, // from the VLL notes of NQC and others, not tried on a Micro Scout
  straightOnly: true,
  transports: { screen: VllScreenTransport, usb: VllUsbTowerTransport, sim: VllSimTransport },
  kindLabels: {
    screen: { icon: 'smartphone', label: 'connect.vllScreen', hint: 'connect.vllScreenHint' },
    usb: { icon: 'settings_remote', label: 'connect.rcxUsbTower', hint: 'connect.vllTowerHint' },
  },
  create: (tr) => new MicroScout(tr),
  motorPorts: ['M'],
  sensorPorts: 0,
  features: ['motors', 'sounds'],
});
