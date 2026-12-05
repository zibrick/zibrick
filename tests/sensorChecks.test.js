import { describe, it, expect, vi } from 'vitest';
vi.mock('@/stores/sensors.js', () => ({ useSensorsStore: () => ({}) }));
vi.mock('@/i18n/index.js', () => ({ t: (k) => k, tr: (k) => k }));
vi.mock('@/lib/sensors.js', () => ({ SENSORS: {} }));
const { sensorReacted } = await import('../src/composables/useSensorChecks.js');

const feed = (id, values) => {
  const seen = { min: Infinity, max: -Infinity };
  return values.map((v) => sensorReacted(id, v, seen)).some(Boolean);
};

describe('sensor checks', () => {
  it('ultrasonic: "nothing seen" (255) does not block the tick', () => {
    expect(feed('ultrasonic', [255, 255, 40, 255, 12])).toBe(true); // brought to the table
    expect(feed('ultrasonic', [255, 255, 255])).toBe(false);
    expect(feed('ultrasonic', [50, 52, 49])).toBe(false); // standing still
  });
  it('touch, sound, light', () => {
    expect(feed('touch', [0, 0, 1])).toBe(true);
    expect(feed('touch', [0, 0])).toBe(false);
    expect(feed('soundDb', [5, 8, 60])).toBe(true);
    expect(feed('lightActive', [55, 30])).toBe(true);
    expect(feed('lightActive', [55, 50])).toBe(false);
    expect(feed('none', [1, 100])).toBe(false);
  });
});

it('gyro ticks after a real turn', () => {
  const seen = { min: Infinity, max: -Infinity };
  expect(sensorReacted('gyro', 0, seen)).toBe(false);
  expect(sensorReacted('gyro', 5, seen)).toBe(false);
  expect(sensorReacted('gyro', 30, seen)).toBe(true);
});
