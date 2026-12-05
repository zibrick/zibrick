// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as Blockly from 'blockly/core';
import { TILES, makeTile, tilesFor, tilesToBlockly, projectToTiles, tilesProject } from '../src/features/blocks/tiles.js';
import { compile, applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { BLOCK_NEEDS } from '../src/features/blocks/toolbox.js';
import { BRICKS, brickCanProgram, brickHas } from '../src/lib/bricks/index.js';

const program = () => {
  const loop = makeTile('repeat');
  loop.n = 3;
  loop.body.push(makeTile('forward'), makeTile('right'));
  const motor = makeTile('motor');
  motor.dir = -1;
  motor.n = 2;
  return { rows: [[makeTile('wait'), loop, makeTile('note'), motor, makeTile('color', { usualPort: () => 2 })], [makeTile('touch')]] };
};

describe('tiles', () => {
  it('compile through blocks, every row is a "when started" stack', async () => {
    await applyBlocklyLocale('en');
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(tilesToBlockly(program()), ws);
    const code = compile(ws);
    expect(code.match(/api\.hat/g)).toHaveLength(2);
    // forward = wheel turns, a turn tile = a quarter turn (by the wheels' rotation sensors)
    expect(code).toContain('api.driveRot(1 * (60), 1)');
    expect(code).toContain('api.turnDeg(1 * (40), 90)');
    expect(code).toContain('api.rotate(0, -720, 75)');
    expect(code).toContain("api.note('C4', 400)");
    expect(code).toContain('api.color(2)) === 5');
    expect(code).toMatch(/for \(var \w+ = 0; \w+ < 3; \w+\+\+\)/);
  });

  it('round-trip: blocks saved by tiles (and by Blockly) open as the same tiles', async () => {
    await applyBlocklyLocale('en');
    const p = program();
    const json = tilesProject(p);
    expect(projectToTiles(json)).toBe(p); // saved tiles are used as they are
    const { tiles, ...blocksOnly } = json;
    expect(projectToTiles(blocksOnly)).toEqual(p);
    // after a trip through the block editor
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(blocksOnly, ws);
    expect(projectToTiles(Blockly.serialization.workspaces.save(ws))).toEqual(p);
  });

  it('on hubs: distance and angle become motor_pair degrees from the wheel size', async () => {
    await applyBlocklyLocale('en');
    const { compilePython } = await import('../src/features/blocks/python.js');
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(tilesToBlockly(program()), ws);
    const { code } = compilePython(ws, { wheel: 5.6, axle: 11.2 });
    expect(code).toContain('await _tank_deg(1 * (60), 1 * (60), (1) * 360)');
    expect(code).toContain('await _tank_deg(1 * (40), -1 * 1 * (40), (90) * 2)');
    expect(code).toContain('motor_pair.move_tank_for_degrees(motor_pair.PAIR_1, int(degrees), _v(left), _v(right))');
  });

  it('a program with blocks that have no tile does not open as tiles', () => {
    expect(projectToTiles({ blocks: { blocks: [{ type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_print' } } } }] } })).toBeNull();
    expect(projectToTiles(null).rows).toEqual([[]]);
  });

  it('palette follows the model', () => {
    const can = (id) => (need) => brickCanProgram(BRICKS[id], need);
    expect(tilesFor(can('nxt'))).not.toContain('sound');
    expect(tilesFor(can('mirobot'))).toEqual(expect.arrayContaining(['forward', 'sound', 'repeat']));
    expect(tilesFor(can('mirobot'))).not.toContain('motor');
    expect(tilesFor(can('spikeEssential'))).not.toContain('note');
    expect(tilesFor(can('spike'))).toEqual(expect.arrayContaining(['forward', 'motor', 'note', 'touch', 'near', 'color']));
    // a tile's needs agree with the blocks it makes
    for (const [id, def] of Object.entries(TILES)) {
      const b = def.blocks(makeTile(id), {});
      const need = BLOCK_NEEDS[b.type];
      if (need) for (const brick of Object.values(BRICKS)) if (brickCanProgram(brick, def.needs)) expect(brickCanProgram(brick, need) || brickHas(brick, need), `${id} on ${brick.id}`).toBe(true);
    }
  });
});
