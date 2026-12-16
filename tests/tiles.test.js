// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as Blockly from 'blockly/core';
import { TILES, makeTile, tilesFor, tilesToBlockly, projectToTiles, tilesProject, emptyLoops } from '../src/features/blocks/tiles.js';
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
  it('finds loops with nothing inside, also inside other loops', () => {
    expect(emptyLoops(program())).toEqual([]);
    const outer = makeTile('repeat');
    const inner = makeTile('forever');
    outer.body.push(makeTile('forward'), inner);
    const lone = makeTile('repeat');
    expect(emptyLoops({ rows: [[outer], [lone]] })).toEqual([inner, lone]);
  });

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
    expect(tilesFor(can('cityhub'))).not.toContain('motor'); // train motors: no degrees
    expect(tilesFor(can('spike'))).toEqual(expect.arrayContaining(['forward', 'motor', 'note', 'touch', 'near', 'color']));
    // a tile's needs agree with the blocks it makes
    for (const [id, def] of Object.entries(TILES)) {
      const b = def.blocks(makeTile(id), {});
      const need = BLOCK_NEEDS[b.type];
      if (need) for (const brick of Object.values(BRICKS)) if (brickCanProgram(brick, def.needs)) expect(brickCanProgram(brick, need) || brickHas(brick, need), `${id} on ${brick.id}`).toBe(true);
    }
  });
});

describe('tile drag and drop', async () => {
  const { holds, moveTile } = await import('../src/features/blocks/tileDrag.js');
  it('moves a tile within a row and into a loop, never a loop into itself', () => {
    const [a, b, c] = ['forward', 'back', 'stop'].map((t) => makeTile(t));
    const loop = makeTile('repeat');
    const row = [a, b, c, loop];
    expect(moveTile(c, row, row, 0)).toBe(true);
    expect(row).toEqual([c, a, b, loop]);
    expect(moveTile(a, row, row, 2)).toBe(false); // right after itself: the same place
    expect(moveTile(c, row, row, 3)).toBe(true); // index counted before the move
    expect(row).toEqual([a, b, c, loop]);
    expect(moveTile(b, row, loop.body, 0)).toBe(true);
    expect(row).toEqual([a, c, loop]);
    expect(loop.body).toEqual([b]);
    const inner = makeTile('forever');
    loop.body.push(inner);
    expect(holds(loop, loop.body)).toBe(true);
    expect(holds(loop, inner.body)).toBe(true);
    expect(holds(loop, row)).toBe(false);
  });
});

describe('"my sound" tile', () => {
  const url = 'data:audio/webm;codecs=opus;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYEC';

  it('accepts only audio data: URLs', async () => {
    const { isClip } = await import('../src/lib/clip.js');
    expect(isClip(url)).toBe(true);
    expect(isClip('data:text/html;base64,PGI+')).toBe(false);
    expect(isClip("data:audio/webm;base64,AA');alert(1)//")).toBe(false);
    expect(isClip('https://example.com/a.mp3')).toBe(false);
  });

  it('keeps the recording through blocks and back, and plays it on the phone', () => {
    const tile = makeTile('voice');
    tile.clip = url;
    const json = tilesProject({ rows: [[tile]] });
    const back = projectToTiles({ blocks: json.blocks });
    expect(back.rows[0][0]).toMatchObject({ type: 'voice', clip: url });
    applyBlocklyLocale('en');
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(json, ws);
    expect(compile(ws)).toContain(`api.playClip('${url}')`);
    ws.dispose();
  });

  it('drops a clip that is not audio', () => {
    expect(projectToTiles({ tiles: { rows: [[{ id: 'a', type: 'voice', clip: 'data:text/html;base64,PGI+' }]] } })).toBeNull();
    const json = tilesProject({ rows: [[{ ...makeTile('voice'), clip: 'javascript:alert(1)' }]] });
    expect(JSON.stringify(json.blocks)).not.toContain('javascript');
  });

  it('is offered only where programs run in the app', () => {
    for (const b of Object.values(BRICKS)) expect(brickHas(b, 'phone'), b.id).toBe(!brickHas(b, 'hubPrograms'));
  });
});
