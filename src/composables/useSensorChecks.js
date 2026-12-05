import { reactive, watch } from 'vue';
import { useSensorsStore } from '@/stores/sensors.js';
import { t, tr } from '@/i18n/index.js';

/**
 * "Does this sensor work?" — remembers the range of values seen on each port and
 * ticks the port once the sensor reacts the way its instruction asks
 * (button pressed, clap, hand over the light sensor…).
 * Used by the Test tab and the wiring wizard.
 */
/**
 * Feeds one reading into `seen` ({min, max} so far) and says whether the sensor
 * has now reacted. Pure, so it is unit-tested.
 */
export function sensorReacted(id, v, seen) {
  if (v == null || !id || id === 'none') return false;
  // the ultrasonic sensor reports 255 when nothing is in front of it: not a distance
  if (id === 'ultrasonic' && v >= 255) return false;
  seen.min = Math.min(seen.min, v);
  seen.max = Math.max(seen.max, v);
  const range = seen.max - seen.min;
  if (id.startsWith('touch')) return v >= 1;
  if (id.startsWith('sound')) return range >= 25;
  if (id.startsWith('light')) return range >= 15;
  if (id === 'ultrasonic') return range >= 10;
  if (id.startsWith('color')) return range > 0;
  if (id.startsWith('gyro')) return range >= 15;
  if (id === 'infrared') return range >= 15;
  if (id === 'motorAngle') return range >= 30;
  return false;
}

export function useSensorChecks() {
  const sensors = useSensorsStore();
  const checks = reactive([]);
  const seen = [];
  const blank = () => ({ min: Infinity, max: -Infinity });

  function reset() {
    const n = sensors.settings.ports.length;
    checks.splice(0, checks.length, ...Array(n).fill(false));
    seen.splice(0, seen.length, ...Array.from({ length: n }, blank));
  }
  reset();
  watch(() => sensors.settings.ports.length, reset);

  watch(
    () => sensors.values.map((v) => v?.value),
    (vals) =>
      vals.forEach((v, p) => {
        if (seen[p] && sensorReacted(sensors.settings.ports[p], v, seen[p])) checks[p] = true;
      }),
  );
  // another driver on a port: start that port over
  watch(
    () => [...sensors.settings.ports],
    (now, before) =>
      now.forEach((id, p) => {
        if (id !== before?.[p] && seen[p]) {
          checks[p] = false;
          Object.assign(seen[p], blank());
        }
      }),
  );

  const sensorName = (p) => (sensors.settings.ports[p] === 'none' ? t('wiring.empty') : tr(sensors.label(sensors.settings.ports[p])));

  function instruction(p) {
    const id = sensors.settings.ports[p];
    if (id.startsWith('touch')) return t('wiring.doTouch');
    if (id.startsWith('sound')) return t('wiring.doSound');
    if (id.startsWith('light')) return t('wiring.doLight');
    if (id === 'ultrasonic') return t('wiring.doUltrasonic');
    if (id.startsWith('color')) return t('wiring.doColor');
    if (id.startsWith('gyro')) return t('wiring.doGyro');
    if (id === 'infrared') return t('wiring.doUltrasonic');
    if (id === 'motorAngle') return t('wiring.doMotor');
    return t('wiring.doNone');
  }

  return { checks, reset, sensorName, instruction };
}
