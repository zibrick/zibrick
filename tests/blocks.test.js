// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';
import { Blockly, compile, applyBlocklyLocale, setRemoteParams } from '../src/features/blocks/blocks.js';
import { toolbox } from '../src/features/blocks/toolbox.js';
import { EXAMPLES, TILE_EXAMPLES } from '../src/features/blocks/examples.js';
import { projectToTiles } from '../src/features/blocks/tiles.js';

describe('block programs', () => {
  beforeAll(() => applyBlocklyLocale('en'));

  for (const [name, make] of [...Object.entries(EXAMPLES), ...Object.entries(TILE_EXAMPLES)]) {
    it(`compiles example "${name}" into valid async JS`, () => {
      const ws = new Blockly.Workspace();
      Blockly.serialization.workspaces.load(make(), ws);
      const code = compile(ws);
      expect(code).toContain('api.hat(async () => {');
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      expect(() => new AsyncFunction('api', code)).not.toThrow();
      ws.dispose();
    });
  }

  for (const [name, make] of Object.entries(TILE_EXAMPLES)) {
    it(`tile example "${name}" opens in the tile editor, sensor ports follow the model`, () => {
      const tiles = projectToTiles(make({ usualPort: (p) => p + 10 }));
      expect(tiles?.rows.length).toBeGreaterThan(0);
      const flat = (l) => l.flatMap((x) => [x, ...flat(x.body ?? [])]);
      for (const tile of flat(tiles.rows.flat())) if ('port' in tile) expect(tile.port).toBeGreaterThanOrEqual(10);
    });
  }

  it('"remote value" keeps a name the remote no longer has', () => {
    setRemoteParams(() => ['speed']);
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load({ blocks: { languageVersion: 0, blocks: [{ type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_say', inputs: { TEXT: { block: { type: 'nxt_remote_value', fields: { NAME: 'gone' } } } } } } } }] } }, ws);
    const b = ws.getAllBlocks().find((x) => x.type === 'nxt_remote_value');
    expect(b.getFieldValue('NAME')).toBe('gone');
    expect(b.getField('NAME').getText()).toBe('gone');
    const js = compile(ws);
    expect(js, js).toContain("api.remote('gone')");
    b.setFieldValue('speed', 'NAME');
    expect(b.getFieldValue('NAME')).toBe('speed');
    ws.dispose();
  });

  it('makes user functions async', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(
      {
        blocks: {
          blocks: [
            { type: 'procedures_defnoreturn', fields: { NAME: 'beep' }, inputs: { STACK: { block: { type: 'nxt_stop' } } } },
            { type: 'nxt_start', inputs: { DO: { block: { type: 'procedures_callnoreturn', extraState: { name: 'beep' } } } } },
          ],
        },
      },
      ws,
    );
    const code = compile(ws);
    expect(code).toMatch(/async function beep\(\)/);
    expect(code).toMatch(/await beep\(\)/);
  });

  it('block texts follow the language', async () => {
    const ws = new Blockly.Workspace();
    const text = () => ws.newBlock('nxt_drive_for').toString();
    expect(text()).toContain('drive ⬆️ forward at speed');
    await applyBlocklyLocale('ru');
    expect(text()).toContain('ехать ⬆️ вперёд со скоростью');
    expect(JSON.stringify(toolbox())).toContain('Привет!'); // shadow texts; category names are %{BKY_} refs
    await applyBlocklyLocale('en');
    ws.dispose();
  });

  it('icons mode: pictures instead of words, simple toolbox', async () => {
    await applyBlocklyLocale('ru', { icons: true });
    const ws = new Blockly.Workspace();
    expect(ws.newBlock('nxt_drive_for').toString()).toBe('🚗 ⬆️ 💨 ? ⏱️ ?');
    const cats = toolbox({ icons: true }).contents.map((c) => c.name);
    expect(cats).not.toContain('%{BKY_NXT_CAT_MATH}');
    // every block of the icons toolbox loads
    for (const c of toolbox({ icons: true }).contents) for (const b of c.contents) Blockly.serialization.blocks.append(b, ws);
    ws.dispose();
    await applyBlocklyLocale('en');
  });
});
