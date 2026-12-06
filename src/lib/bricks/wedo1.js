// LEGO Education WeDo 1.0 (9580, USB hub 9581): two ports A, B for the motor, the light
// brick, the tilt sensor or the motion sensor; no rotation sensors, no speaker (the browser
// plays tones). USB only (WebHID). Driven live, programs run in the browser. Protocol: lib/wedo1.js.
import { registerBrick } from './registry.js';
import { Wedo1Hub, Wedo1HidTransport, Wedo1SimTransport, wedo1Cm, wedo1Tilt, TILT_ARROWS } from '../wedo1.js';
import { t } from '../../i18n/index.js';

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  ultrasonic: {
    label: 'sensorTypes.wedoMotion',
    configure: async () => {},
    read: async (hub, port) => {
      const raw = await hub.readPort(port, 'motion');
      if (raw == null) return null;
      const cm = wedo1Cm(raw);
      return { value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
    },
  },
  // 0 level, 1 back, 2 right, 3 forward, 4 left: no blocks use it yet, the Sensors tab shows it
  tilt: {
    label: 'sensorTypes.wedoTilt',
    configure: async () => {},
    read: async (hub, port) => {
      const raw = await hub.readPort(port, 'tilt');
      if (raw == null) return null;
      const v = wedo1Tilt(raw);
      return { value: v, display: TILT_ARROWS[v] };
    },
  },
};

registerBrick('wedo1', {
  family: 'wedo',
  title: 'LEGO WeDo 1.0',
  beta: true, // from the Linux driver's reading of the protocol, not yet tried on a hub
  transports: { usb: Wedo1HidTransport, sim: Wedo1SimTransport },
  create: (tr) => new Wedo1Hub(tr),
  motorPorts: ['A', 'B'],
  sensorPorts: 2,
  portNames: ['A', 'B'],
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 },
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'sensors', 'sensorDetect', 'tone', 'packetLog'], // powered by USB: no battery,
});
