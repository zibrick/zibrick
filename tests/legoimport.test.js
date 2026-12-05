// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import * as Blockly from 'blockly/core';
import { writeZip } from '../src/lib/zip.js';
import { readLegoFile, scratchToBlockly, isLegoFile } from '../src/lib/legoimport.js';
import { compile, applyBlocklyLocale, setBlockPorts } from '../src/features/blocks/blocks.js';
import { compilePython } from '../src/features/blocks/python.js';
import { BRICKS } from '../src/lib/bricks/index.js';

// A SPIKE App 3 word-blocks project shaped like the real files (inputs, menu shadows, primitives)
const B = {
  hat: { opcode: 'flipperevents_whenProgramStarts', next: 'speed', parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 0, y: 0 },
  speed: { opcode: 'flippermove_movementSpeed', next: 'move', parent: 'hat', inputs: { SPEED: [1, [4, '30']] }, fields: {}, shadow: false, topLevel: false },
  move: { opcode: 'flippermove_move', next: 'rep', parent: 'speed', inputs: { DIRECTION: [1, 'dir'], VALUE: [1, [4, '2']] }, fields: { UNIT: ['rotations', null] }, shadow: false, topLevel: false, comment: 'c1' },
  dir: { opcode: 'flippermove_custom-icon-direction', next: null, parent: 'move', inputs: {}, fields: { 'field_flippermove_custom-icon-direction': ['back', null] }, shadow: true, topLevel: false },
  rep: { opcode: 'control_repeat', next: 'snd', parent: 'move', inputs: { TIMES: [1, [6, '4']], SUBSTACK: [2, 'mot'] }, fields: {}, shadow: false, topLevel: false },
  mot: { opcode: 'flippermotor_motorTurnForDirection', next: 'wait', parent: 'rep', inputs: { PORT: [1, 'mp'], DIRECTION: [1, 'md'], VALUE: [1, [4, '90']] }, fields: { UNIT: ['degrees', null] }, shadow: false, topLevel: false },
  mp: { opcode: 'flippermotor_multiple-port-selector', next: null, parent: 'mot', inputs: {}, fields: { 'field_flippermotor_multiple-port-selector': ['C', null] }, shadow: true, topLevel: false },
  md: { opcode: 'flippermotor_custom-icon-direction', next: null, parent: 'mot', inputs: {}, fields: { 'field_flippermotor_custom-icon-direction': ['counterclockwise', null] }, shadow: true, topLevel: false },
  wait: { opcode: 'control_wait_until', next: 'steer', parent: 'mot', inputs: { CONDITION: [2, 'dist'] }, fields: {}, shadow: false, topLevel: false },
  dist: { opcode: 'flippersensors_isDistance', next: null, parent: 'wait', inputs: { PORT: [1, 'dp'], VALUE: [1, [4, '10']] }, fields: { COMPARATOR: ['<', null], UNIT: ['cm', null] }, shadow: false, topLevel: false },
  dp: { opcode: 'flippersensors_distance-sensor-selector', next: null, parent: 'dist', inputs: {}, fields: { 'field_flippersensors_distance-sensor-selector': ['D', null] }, shadow: true, topLevel: false },
  steer: { opcode: 'flippermove_startSteer', next: null, parent: 'wait', inputs: { STEERING: [3, 'sub', 'wheel'] }, fields: {}, shadow: false, topLevel: false },
  wheel: { opcode: 'flippermove_rotation-wheel', next: null, parent: null, inputs: {}, fields: { 'field_flippermove_rotation-wheel': ['30', null] }, shadow: true, topLevel: true, x: 1, y: 1 },
  sub: { opcode: 'operator_subtract', next: null, parent: 'steer', inputs: { NUM1: [3, 'refl', [4, '']], NUM2: [1, [4, '40']] }, fields: {}, shadow: false, topLevel: false },
  refl: { opcode: 'flippersensors_reflectivity', next: null, parent: 'sub', inputs: { PORT: [1, 'rp'] }, fields: {}, shadow: false, topLevel: false },
  rp: { opcode: 'flippersensors_color-sensor-selector', next: null, parent: 'refl', inputs: {}, fields: { 'field_flippersensors_color-sensor-selector': ['E', null] }, shadow: true, topLevel: false },
  snd: { opcode: 'flippersound_playSoundUntilDone', next: null, parent: 'rep', inputs: {}, fields: {}, shadow: false, topLevel: false },
  press: { opcode: 'flipperevents_whenPressed', next: 'beep', parent: null, inputs: { PORT: [1, 'pp'] }, fields: { OPTION: ['pressed', null] }, shadow: false, topLevel: true, x: 300, y: 0 },
  pp: { opcode: 'flipperevents_force-sensor-selector', next: null, parent: 'press', inputs: {}, fields: { 'field_flipperevents_force-sensor-selector': ['F', null] }, shadow: true, topLevel: false },
  beep: { opcode: 'flippersound_beepForTime', next: null, parent: 'press', inputs: { NOTE: [1, 'note'], DURATION: [1, [4, '0.5']] }, fields: {}, shadow: false, topLevel: false },
  note: { opcode: 'flippersound_custom-piano', next: null, parent: 'beep', inputs: {}, fields: { 'field_flippersound_custom-piano': ['69', null] }, shadow: true, topLevel: false },
};
const project = { targets: [{ isStage: true, blocks: {} }, { isStage: false, blocks: B, variables: {}, comments: { c1: { text: 'back up' } } }] };

const llsp3 = (manifest, files) => writeZip({ 'manifest.json': JSON.stringify(manifest), 'icon.svg': '<svg/>', ...files });

describe('LEGO app programs', () => {
  it('recognizes the files', async () => {
    expect(isLegoFile('Crane.LLSP3')).toBe(true);
    expect(isLegoFile('x.zibrick')).toBe(false);
    const file = llsp3({ type: 'word-blocks', name: 'Crane' }, { 'scratch.sb3': writeZip({ 'project.json': JSON.stringify(project) }) });
    const r = await readLegoFile(file, 'Crane.llsp3');
    expect(r).toMatchObject({ name: 'Crane', kind: 'word-blocks', family: 'spike' });
    expect(r.project.targets[1].blocks.hat.opcode).toBe('flipperevents_whenProgramStarts');
    const py = await readLegoFile(llsp3({ type: 'python', name: 'P' }, { 'projectbody.json': '{"main":"import motor"}' }), 'P.llsp3');
    expect(py).toMatchObject({ kind: 'python', python: 'import motor' });
    await expect(readLegoFile(new Uint8Array([1, 2, 3]), 'x.llsp3')).rejects.toMatchObject({ code: 'notLego' });
  });

  it('converts blocks, keeps what it cannot as grey blocks, and the result runs', async () => {
    await applyBlocklyLocale('en');
    setBlockPorts(BRICKS.spike);
    const { json, total, converted, missing } = scratchToBlockly(project);
    expect(missing).toEqual({ flippersound_playSoundUntilDone: 1 });
    // ports a smaller hub doesn't have are reported
    expect(scratchToBlockly(project, { motorPorts: 2, sensorPorts: 2 }).badPorts).toEqual(['◉ D', '◉ E', '◉ F', '⚙ C']);
    expect(converted).toBe(total - 1);
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load(json, ws);
    const code = compile(ws);
    expect(code.match(/api\.hat/g)).toHaveLength(2);
    expect(code).toContain('api.driveRot(-1 * (30), 2)'); // speed 30 set before
    expect(code).toContain('api.rotate(2, -90, 75)'); // port C, counterclockwise
    expect(code).toContain('(await api.distance(3)) < 10'); // port D, cm
    expect(code).toContain("api.steer((await api.light(4, 'lightActive')) - 40, 30)"); // computed steering
    expect(code).toContain('// not imported: sound_playSoundUntilDone');
    expect(code).toContain('api.tone(440, 500)'); // MIDI 69, 0.5 s
    expect(code).toMatch(/api\.touch\(5\)/); // "when pressed" on F
    // the comment stays with its block
    expect(ws.getAllBlocks().find((b) => b.type === 'nxt_drive_rot').getCommentText()).toBe('back up');
    // and on a hub the same program compiles to MicroPython
    expect(compilePython(ws, {}).code).toContain('_steer(');
  });

  it('icon blocks and EV3 Classroom ports', () => {
    const icon = {
      targets: [{ isStage: false, blocks: {
        h: { opcode: 'horizontalevents_whenProgramStarts', next: 'f', parent: null, inputs: {}, fields: {}, topLevel: true },
        f: { opcode: 'horizontalmove_moveForward', next: 's', parent: 'h', inputs: { ROTATIONS: [1, 'r'] }, fields: {}, topLevel: false },
        r: { opcode: 'horizontalmove_horizontal-move-positive-number', next: null, parent: 'f', inputs: {}, fields: { 'field_horizontalmove_horizontal-move-positive-number': ['3', null] }, shadow: true, topLevel: false },
        s: { opcode: 'horizontalsound_playMusicSoundUntilDone', next: null, parent: 'f', inputs: { SOUND: [1, 'n'] }, fields: {}, topLevel: false },
        n: { opcode: 'horizontalsound_horizontal-music-sound', next: null, parent: 's', inputs: {}, fields: { 'field_horizontalsound_horizontal-music-sound': ['5', null] }, shadow: true, topLevel: false },
      } }],
    };
    const first = scratchToBlockly(icon).json.blocks.blocks[0].inputs.DO.block;
    expect(first).toMatchObject({ type: 'nxt_drive_rot', fields: { DIR: '1' } });
    expect(first.inputs.ROT.shadow.fields.NUM).toBe(3);
    expect(first.next.block).toMatchObject({ type: 'nxt_note', fields: { NOTE: 'G4' } });

    const ev3 = {
      targets: [{ isStage: false, blocks: {
        h: { opcode: 'ev3events_whenProgramStarts', next: 'm', parent: null, inputs: {}, fields: {}, topLevel: true },
        m: { opcode: 'ev3motor_motorTurnForSpeed', next: null, parent: 'h', inputs: { PORT: [1, 'p'], VALUE: [1, [4, '1']], SPEED: [1, [4, '-40']] }, fields: { UNIT: ['rotations', null] }, topLevel: false },
        p: { opcode: 'ev3motor_menu_outputPort', next: null, parent: 'm', inputs: {}, fields: { outputPort: ['4', null] }, shadow: true, topLevel: false },
      } }],
    };
    const m = scratchToBlockly(ev3).json.blocks.blocks[0].inputs.DO.block;
    expect(m).toMatchObject({ type: 'nxt_motor_rotate', fields: { PORT: '3' } }); // "4" = D
    expect(m.inputs.DEG.shadow.fields.NUM).toBe(-360);
    expect(m.inputs.POWER.shadow.fields.NUM).toBe(40);
  });
});
