import { BRICKS } from '../src/lib/bricks/index.js';
import { sensorDriver } from '../src/lib/sensors.js';
import { robotsFor } from '../src/lib/robots.js';
// @vitest-environment jsdom
import { describe, test, expect, beforeAll } from 'vitest';
import { KITS } from '../src/lib/kits.js';
import { SENSORS } from '../src/lib/sensors.js';
import { ROBOTS } from '../src/lib/robots.js';
import { Blockly, compile, applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { toolbox } from '../src/features/blocks/toolbox.js';

describe('kits', () => {
  test('every kit refers to existing sensor drivers and robot models', () => {
    for (const [id, k] of Object.entries(KITS)) {
      if (k.sensors) {
        expect(k.sensors, id).toHaveLength(4);
        const brick = BRICKS[k.brick ?? 'nxt'];
        for (const s of k.sensors) {
          expect(sensorDriver(brick, s), `${id}: ${s}`).toBeTruthy();
          expect(brick.sensors, `${id}: ${s}`).toContain(s);
        }
      }
      if (k.robot) expect(robotsFor(k.brick ?? 'nxt'), `${id}: ${k.robot}`).toContain(k.robot);
    }
  });

  test('9797: touch, sound, light, ultrasonic on ports 1–4, no color sensor', () => {
    expect(KITS.edu9797.sensors).toEqual(['touch', 'soundDb', 'lightActive', 'ultrasonic']);
    expect(KITS.edu9797.color).toBe(false);
  });
});

describe('blocks for kits', () => {
  beforeAll(() => applyBlocklyLocale('en'));

  test('toolbox hides the color block for kits without a color sensor', () => {
    for (const icons of [false, true]) {
      const types = (tb) => JSON.stringify(tb);
      expect(types(toolbox(icons, { color: true }))).toContain('nxt_color_is');
      expect(types(toolbox(icons, { color: false }))).not.toContain('nxt_color_is');
      expect(types(toolbox(icons, { color: false }))).toContain('nxt_on_line');
    }
  });

  test('"on the line?" compiles to api.onLine', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      { blocks: { blocks: [{ type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_wait_until', inputs: { COND: { block: { type: 'nxt_on_line', fields: { PORT: '2' } } } } } } } }] } },
      ws,
    );
    expect(compile(ws)).toContain('await api.onLine(2)');
    ws.dispose();
  });
});
