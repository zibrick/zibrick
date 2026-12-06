// ROBOTIS DREAM II with the CM-150 / CM-151 controller (lib/robotis.js): geared motors on ports
// 1 and 2, sensors on ports 3 and 4; USB cable or a paired BT-210 (Web Serial). Driven live by
// writing the controller's control table, programs run in the browser. No rotation sensors,
// no battery reading; tones are played by the browser.
import { registerBrick } from './registry.js';
import { RobotisCM, RobotisSerialTransport, RobotisSimTransport } from '../robotis.js';
import { t } from '../../i18n/index.js';

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  touch: {
    label: 'sensorTypes.robotisTouch',
    configure: async () => {},
    read: async (cm, port) => {
      const v = await cm.readByte('TOUCH', port);
      if (v == null) return null;
      return { value: v ? 1 : 0, display: t(v ? 'sensorValues.pressed' : 'sensorValues.released') };
    },
  },
  ultrasonic: {
    label: 'sensorTypes.robotisUltrasonic',
    configure: async () => {},
    read: async (cm, port) => {
      const v = await cm.readByte('ULTRASONIC', port);
      return v == null ? null : { value: v, display: t('sensorValues.cm', { v }) };
    },
  },
};

registerBrick('robotisDream', {
  family: 'robotis',
  title: 'ROBOTIS DREAM II (CM-150 / CM-151)',
  beta: true, // from the control table and Entry's driver, not yet tried on a controller
  transports: { serial: RobotisSerialTransport, sim: RobotisSimTransport },
  create: (tr) => new RobotisCM(tr),
  motorPorts: ['1', '2'],
  sensorPorts: 2,
  portNames: ['3', '4'],
  usualSensorPorts: { 0: 0, 1: 0, 2: 1, 3: 1 },
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'sensors', 'tone', 'packetLog'],
});
