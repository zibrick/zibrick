// Sensor driver registry. Add a sensor with registerSensor(); it shows up in the UI.
//
// A sensor driver:
// {
//   label: string,          // plain text or an i18n key (sensorTypes.*)
//   configure(nxt, port): Promise   — set the input mode, wake the sensor up
//   read(nxt, port): Promise<{ value: number, display: string, color?: string }>
// }

import { SENSOR_TYPE as T, SENSOR_MODE as M } from './nxt.js';

export const SENSORS = {};

export function registerSensor(id, def) {
  SENSORS[id] = def;
}

/**
 * The driver of sensor `id` on a brick model: the model's own (brick.sensorDrivers)
 * or the NXT one registered here. Same id = same meaning (blocks use 'touch',
 * 'ultrasonic'…), so programs run on any model that has the sensor.
 */
export const sensorDriver = (brick, id) => brick?.sensorDrivers?.[id] ?? SENSORS[id];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Helper for the built-in analog/digital sensors read via GET_INPUT_VALUES. */
export function inputSensor(label, type, mode, format) {
  return {
    label,
    configure: (nxt, port) => nxt.setInputMode(port, type, mode),
    async read(nxt, port) {
      const v = await nxt.getInputValues(port);
      return format(v);
    },
  };
}

import { t } from '../i18n/index.js';

const pct = (v) => ({ value: v.scaled, display: `${v.scaled} %` });

export const COLOR_NAMES = { 1: 'black', 2: 'blue', 3: 'green', 4: 'yellow', 5: 'red', 6: 'white', 7: 'brown' };

registerSensor('none', {
  label: '—',
  configure: (nxt, port) => nxt.setInputMode(port, T.NONE, M.RAW),
  read: async () => null,
});

registerSensor('touch', inputSensor('sensorTypes.touch', T.SWITCH, M.BOOLEAN, (v) => ({
  value: v.scaled ? 1 : 0,
  display: v.scaled ? t('sensorValues.pressed') : t('sensorValues.released'),
})));

registerSensor('touchCount', inputSensor('sensorTypes.touchCount', T.SWITCH, M.TRANSITION_COUNT, (v) => ({
  value: v.scaled,
  display: t('sensorValues.presses', Math.floor(v.scaled / 2)),
})));

registerSensor('lightActive', inputSensor('sensorTypes.lightActive', T.LIGHT_ACTIVE, M.PCT_FULL_SCALE, pct));
registerSensor('lightAmbient', inputSensor('sensorTypes.lightAmbient', T.LIGHT_INACTIVE, M.PCT_FULL_SCALE, pct));
registerSensor('soundDb', inputSensor('sensorTypes.soundDb', T.SOUND_DB, M.PCT_FULL_SCALE, pct));
registerSensor('soundDba', inputSensor('sensorTypes.soundDba', T.SOUND_DBA, M.PCT_FULL_SCALE, pct));

registerSensor('colorFull', inputSensor('sensorTypes.colorFull', T.COLOR_FULL, M.RAW, (v) => ({
  value: v.scaled,
  display: COLOR_NAMES[v.scaled] ? t(`colors.${COLOR_NAMES[v.scaled]}`) : `? (${v.scaled})`,
  color: COLOR_NAMES[v.scaled],
})));
registerSensor('colorRed', inputSensor('sensorTypes.colorRed', T.COLOR_RED, M.PCT_FULL_SCALE, pct));
registerSensor('colorGreen', inputSensor('sensorTypes.colorGreen', T.COLOR_GREEN, M.PCT_FULL_SCALE, pct));
registerSensor('colorBlue', inputSensor('sensorTypes.colorBlue', T.COLOR_BLUE, M.PCT_FULL_SCALE, pct));
registerSensor('colorAmbient', inputSensor('sensorTypes.colorAmbient', T.COLOR_NONE, M.PCT_FULL_SCALE, pct));

registerSensor('temperature', inputSensor('sensorTypes.temperature', T.TEMPERATURE, M.CELSIUS, (v) => ({
  value: v.scaled / 10,
  display: `${(v.scaled / 10).toFixed(1)} °C`,
})));

registerSensor('raw', inputSensor('sensorTypes.raw', T.CUSTOM, M.RAW, (v) => ({
  value: v.raw,
  display: `raw ${v.raw} / norm ${v.normalized}`,
})));

registerSensor('ultrasonic', {
  label: 'sensorTypes.ultrasonic',
  async configure(nxt, port) {
    await nxt.setInputMode(port, T.LOWSPEED_9V, M.RAW);
    await sleep(100);
    // continuous measurement mode
    await nxt.lsTransaction(port, [0x02, 0x41, 0x02], 0).catch(() => {});
  },
  async read(nxt, port) {
    const cm = await nxt.readUltrasonic(port);
    return { value: cm, display: cm === 255 ? t('sensorValues.outOfRange') : t('sensorValues.cm', { v: cm }) };
  },
});
