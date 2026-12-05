// LEGO SPIKE hubs with the SPIKE App 3 firmware, Bluetooth LE only. Protocol: lib/spike.js.
//   'spike'           SPIKE Prime (45678) / MINDSTORMS Robot Inventor (51515): 6 ports A–F,
//                     5×5 light matrix, speaker
//   'spikeEssential'  SPIKE Essential (45345, small hub 45609): 2 ports A–B, no matrix, no speaker
// Every port takes a motor or a sensor, which the hub recognises.
//
// The protocol has telemetry and program upload, but no live motor control, so:
// no Drive / Motors tabs; block programs are compiled to MicroPython
// (features/blocks/python.js) and run on the hub ('hubPrograms').
import { registerBrick } from './registry.js';
import { Spike, SpikeBleTransport, PORTS, SPIKE_COLORS, SPIKE_TO_NXT_COLOR } from '../spike.js';
import { SpikeSimTransport, SpikeEssentialSimTransport } from '../spikesim.js';
import { t } from '../../i18n/index.js';

/** A sensor read from the hub's telemetry (sent a few times a second). */
const telemetry = (label, kind, format) => ({
  label,
  configure: async () => {},
  read: async (hub, port) => {
    const d = hub.device(port);
    return d?.kind === kind ? format(d) : null;
  },
});

// raw RGB 0..1023 → brightness %, as a stand-in for reflected light
const brightness = (rgb) => Math.round(Math.min(100, ((rgb[0] + rgb[1] + rgb[2]) / 3 / 1024) * 100));

const SENSOR_DRIVERS = {
  none: { label: '—', configure: async () => {}, read: async () => null },
  touch: telemetry('sensorTypes.spikeForce', 'force', (d) => ({
    value: d.pressed ? 1 : 0,
    display: d.pressed ? `${t('sensorValues.pressed')} · ${d.force} %` : t('sensorValues.released'),
  })),
  ultrasonic: telemetry('sensorTypes.spikeDistance', 'distance', (d) => {
    const cm = d.mm < 0 ? 255 : Math.round(d.mm / 10);
    return { value: cm, display: cm >= 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
  }),
  colorFull: telemetry('sensorTypes.spikeColor', 'color', (d) => {
    const name = SPIKE_COLORS[d.color];
    return { value: SPIKE_TO_NXT_COLOR[d.color] ?? 0, display: name ? t(`colors.${name}`) : t('colors.none'), color: name };
  }),
  lightActive: telemetry('sensorTypes.spikeLight', 'color', (d) => {
    const v = brightness(d.rgb);
    return { value: v, display: `${v} %` };
  }),
  motorAngle: telemetry('sensorTypes.motorAngle', 'motor', (d) => ({ value: d.position, display: `${d.position}°` })),
};

const common = {
  beta: true, // written from LEGO's protocol documentation, not yet tried on a hub
  create: (transport) => new Spike(transport),
  nameMax: 29, // hub name: string[30] with the terminating zero (bytes; ASCII is safest)
  sensors: Object.keys(SENSOR_DRIVERS),
  sensorDrivers: SENSOR_DRIVERS,
  features: ['sensors', 'sensorDetect', 'batteryPct', 'rename', 'hubPrograms', 'packetLog'],
};

registerBrick('spike', {
  family: 'spike',
  ...common,
  title: 'SPIKE Prime / Robot Inventor',
  transports: { ble: SpikeBleTransport, sim: SpikeSimTransport },
  motorPorts: PORTS,
  sensorPorts: 6,
  portNames: PORTS, // sensor ports are A–F too
  // where a new sensor block points (NXT's usual port → here): wheels take A and B,
  // as in the simulator: C distance, D color, E force
  usualSensorPorts: { 0: 4, 1: 5, 2: 3, 3: 2 },
  // what a program running on the hub can do (blocks only, no live control)
  programFeatures: ['motors', 'tacho', 'tone'],
  hub: { matrix: true, speaker: true }, // for the MicroPython compiler
});

registerBrick('spikeEssential', {
  family: 'spike',
  ...common,
  title: 'SPIKE Essential',
  transports: { ble: SpikeBleTransport, sim: SpikeEssentialSimTransport },
  motorPorts: PORTS.slice(0, 2),
  sensorPorts: 2,
  portNames: PORTS.slice(0, 2),
  usualSensorPorts: { 0: 1, 1: 1, 2: 1, 3: 1 }, // the sensor usually goes on B
  programFeatures: ['motors', 'tacho'], // no speaker: no tone blocks
  hub: { matrix: false, speaker: false },
});
