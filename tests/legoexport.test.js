import { describe, it, expect } from 'vitest';
import { makeLlsp3, blocklyToScratch } from '../src/lib/legoexport.js';
import { readLegoFile, scratchToBlockly } from '../src/lib/legoimport.js';

const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const chain = (...bs) => {
  for (let i = bs.length - 2; i >= 0; i--) bs[i].next = { block: bs[i + 1] };
  return { block: bs[0] };
};
const program = {
  blocks: {
    blocks: [{
      type: 'nxt_start', x: 20, y: 20,
      inputs: {
        DO: chain(
          { type: 'nxt_drive_rot', fields: { DIR: '1' }, inputs: { ROT: num(2), SPEED: num(60) } },
          { type: 'nxt_turn_deg', fields: { DIR: '1' }, inputs: { ANGLE: num(90), SPEED: num(60) } },
          {
            type: 'controls_repeat_ext', inputs: {
              TIMES: num(3),
              DO: chain({ type: 'nxt_motor_rotate', fields: { PORT: '2' }, inputs: { DEG: num(180), POWER: num(-50) } }, { type: 'nxt_note', fields: { NOTE: 'E4' }, inputs: { MS: num(400) } }),
            },
          },
          { type: 'nxt_wait_until', inputs: { COND: { block: { type: 'nxt_color_is', fields: { PORT: '4', COLOR: '5' } } } } },
          { type: 'nxt_action', fields: { LONG: 'false' } },
          { type: 'nxt_stop' },
        ),
      },
    }],
  },
};

describe('export to .llsp3', () => {
  it('converts blocks and counts what has no counterpart', () => {
    const r = blocklyToScratch(program, { robot: { left: 0, right: 1, wheel: 5.6, axle: 11.2 } });
    expect(r.missing).toEqual({ nxt_action: 1 });
    const ops = Object.values(r.project.targets[1].blocks).map((b) => b.opcode);
    expect(ops).toContain('flipperevents_whenProgramStarts');
    expect(ops).toContain('flippermove_setMovementPair');
    const turn = Object.values(r.project.targets[1].blocks).find((b) => b.opcode === 'flippermove_move' && b.fields.UNIT[0] === 'degrees');
    expect(turn.inputs.VALUE[1][1]).toBe('180'); // 90° of the robot = 180° of the wheels
  });
  it('a file the import reads back to the same program', async () => {
    const { bytes } = makeLlsp3('Квадрат', program, { robot: { left: 0, right: 1, wheel: 5.6, axle: 11.2 } });
    const lego = await readLegoFile(bytes, 'Квадрат.llsp3');
    expect(lego.name).toBe('Квадрат');
    const back = scratchToBlockly(lego.project);
    expect(Object.keys(back.missing)).toEqual([]);
    const types = [];
    (function walk(b) {
      if (!b || typeof b !== 'object') return;
      if (b.type) types.push(b.type);
      Object.values(b).forEach(walk);
    })(back.json.blocks.blocks);
    for (const t of ['nxt_start', 'nxt_drive_rot', 'nxt_turn_deg', 'controls_repeat_ext', 'nxt_motor_rotate', 'nxt_tone', 'nxt_wait_until', 'nxt_color_is', 'nxt_stop']) expect(types).toContain(t);
    const rot = JSON.stringify(back.json).match(/"type":"nxt_turn_deg".*?"NUM":(\d+)/);
    expect(Number(rot[1])).toBe(90);
  });
});
