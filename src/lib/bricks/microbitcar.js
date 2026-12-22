// Robot cars with a BBC micro:bit and ZiBrick's own program on it (lib/microbitcar.js):
// two motors, the ultrasonic sensor in front, two line sensors below, lights, a buzzer.
// The chassis is the robot model (lib/robots.js): it tells the program which car it sits in.
import { registerBrick } from './registry.js';
import { MicrobitCar, MicrobitCarBleTransport, MicrobitCarSimTransport } from '../microbitcar.js';
import { t } from '../../i18n/index.js';

// 1 = the line sensor on port L / R sees the dark line → 0 % light, as a light sensor over a black line reads
const line = (side) => ({
  label: 'sensorTypes.lineSensor',
  configure: async () => {},
  read: async (car) => {
    const r = await car.readLine();
    if (!r) return null;
    const dark = r[side] === 1;
    return { value: dark ? 0 : 100, display: t(dark ? 'sensorValues.lineDark' : 'sensorValues.lineNone') };
  },
});

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  ultrasonic: {
    label: 'sensorTypes.ultrasonic',
    configure: async () => {},
    read: async (car) => {
      const cm = await car.readDistance();
      return cm == null ? null : { value: cm, display: cm >= 300 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
    },
  },
  lightActive: line(0),
  lineRight: line(1),
};

registerBrick('microbitCar', {
  family: 'microbit',
  title: 'micro:bit car',
  beta: true, // our own program, built and run in the simulator only
  transports: { ble: MicrobitCarBleTransport, sim: MicrobitCarSimTransport },
  create: (tr) => new MicrobitCar(tr),
  motorPorts: ['L', 'R'],
  sensorPorts: 3,
  portNames: ['US', 'L', 'R'],
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 0 }, // light → L, ultrasonic → US
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['motors', 'sensors', 'tone', 'packetLog', 'microbitHex'],
});
