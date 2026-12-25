// LEGO MINDSTORMS RCX (Robotics Invention System 1.0–2.0, 9719 / 9747 / 3804): three motor
// ports A–C, three sensor ports 1–3 (touch, light, temperature, rotation), a speaker. Reached
// through the infrared tower: USB (WebUSB) or serial (Web Serial). Driven live, programs run in
// the app. A brick with new batteries has no firmware: the Brick tab writes one (.lgo).
// Protocol: lib/rcx.js.
import { registerBrick } from './registry.js';
import { Rcx, RcxUsbTowerTransport, RcxSerialTowerTransport, RcxSimTransport, SENSOR_TYPE as T, SENSOR_MODE as M } from '../rcx.js';
import { t } from '../../i18n/index.js';

const sensor = (label, type, mode, format) => ({
  label,
  configure: (rcx, port) => rcx.setSensor(port, type, mode),
  async read(rcx, port) {
    await rcx.setSensor(port, type, mode);
    return format(await rcx.readSensor(port));
  },
});

// same ids as the NXT drivers where the meaning is the same, so blocks and tiles work
const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  touch: sensor('sensorTypes.touch', T.TOUCH, M.BOOLEAN, (v) => ({ value: v ? 1 : 0, display: v ? t('sensorValues.pressed') : t('sensorValues.released') })),
  touchCount: sensor('sensorTypes.touchCount', T.TOUCH, M.TRANSITIONS, (v) => ({ value: v, display: t('sensorValues.presses', Math.floor(v / 2)) })),
  // the RCX light sensor always has its lamp on
  lightActive: sensor('sensorTypes.rcxLight', T.LIGHT, M.PERCENT, (v) => ({ value: v, display: `${v} %` })),
  temperature: sensor('sensorTypes.temperature', T.TEMPERATURE, M.CELSIUS, (v) => ({ value: v / 10, display: `${(v / 10).toFixed(1)} °C` })),
  // 16 counts a turn
  rcxRotation: sensor('sensorTypes.rcxRotation', T.ROTATION, M.ANGLE, (v) => ({ value: v, display: t('sensorValues.rcxTicks', { v, deg: Math.round(v * 22.5) }) })),
  raw: sensor('sensorTypes.raw', T.RAW, M.RAW, (v) => ({ value: v, display: `raw ${v}` })),
};

registerBrick('rcx', {
  family: 'mindstorms',
  title: 'LEGO RCX',
  beta: true, // from the protocol descriptions, not yet tried on a brick
  transports: { usb: RcxUsbTowerTransport, serial: RcxSerialTowerTransport, sim: RcxSimTransport },
  create: (tr) => new Rcx(tr),
  // both towers are infrared; the menu names them so (not "USB cable" / "Bluetooth")
  kindLabels: {
    usb: { icon: 'settings_remote', label: 'connect.rcxUsbTower', hint: 'connect.rcxTowerHint' },
    serial: { icon: 'settings_input_hdmi', label: 'connect.rcxSerialTower', hint: 'connect.rcxTowerHint' },
  },
  motorPorts: ['A', 'B', 'C'],
  sensorPorts: 3,
  usualSensorPorts: { 0: 0, 1: 1, 2: 1, 3: 2 }, // touch → 1, light → 2 (the RIS models)
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  // 6 × AA like the NXT
  features: ['motors', 'sensors', 'tone', 'sounds', 'battery', 'rcxFirmware', 'rcxTools', 'packetLog'],
});
