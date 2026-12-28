// LEGO MINDSTORMS NXT (2006–2013): 3 motor ports A–C, 4 sensor ports 1–4,
// Bluetooth (serial port profile) or USB, NXT direct/system commands.
import { registerBrick } from './registry.js';
import { Nxt } from '../nxt.js';
import { SerialTransport, UsbTransport } from '../transport.js';
import { SimTransport } from '../simulator.js';

registerBrick('nxt', {
  family: 'mindstorms',
  title: 'MINDSTORMS NXT',
  transports: { serial: SerialTransport, usb: UsbTransport, sim: SimTransport },
  create: (transport) => new Nxt(transport),
  motorPorts: ['A', 'B', 'C'],
  diagram: 'nxt', // wiring picture in the "What goes where" wizard (components/BrickDiagram.vue)
  sensorPorts: 4,
  programExt: ['rxe', 'nxj', 'rpg', 'rtm'],
  soundExt: 'rso',
  sensors: ['none', 'touch', 'touchCount', 'lightActive', 'lightAmbient', 'soundDb', 'soundDba',
    'colorFull', 'colorRed', 'colorGreen', 'colorBlue', 'colorAmbient', 'temperature', 'raw', 'ultrasonic'],
  features: ['motors', 'tacho', 'sensors', 'tone', 'battery', 'soundFiles', 'files', 'programs', 'mailbox', 'rename', 'lejos', 'i2cDetect', 'rxePrograms', 'firmware', 'screen', 'display'],
});
