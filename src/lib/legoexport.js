// Export a Zibrick program to LEGO's SPIKE App 3 (.llsp3, word blocks) — the reverse of
// lib/legoimport.js. A .llsp3 is a zip: manifest.json, scratch.sb3 (a zip with a Scratch
// project.json using the flipper* opcodes) and icon.svg. Blocks without a counterpart are
// left out and counted, like the import does. Distances: the SPIKE App moves by wheel turns,
// so turns by angle are converted with the robot's wheel and axle sizes.
// Written from LEGO's files as the import reads them; checked by importing back, not yet by
// opening in the SPIKE App.
import { writeZip } from './zip.js';

const NXT_TO_SPIKE_COLOR = { 1: 0, 2: 3, 3: 5, 4: 7, 5: 9, 6: 10 };
const NOTE_MIDI = { C4: 60, D4: 62, E4: 64, F4: 65, G4: 67, A4: 69, B4: 71, C5: 72 };
const letter = (p) => String.fromCharCode(65 + (Number(p) || 0));
const hzToMidi = (hz) => Math.max(48, Math.min(108, Math.round(69 + 12 * Math.log2((Number(hz) || 440) / 440))));

/**
 * Blockly JSON (a Zibrick project) → { project (Scratch project.json), total, converted, missing }.
 * robot: { left, right, wheel, axle } — the wheel motors and sizes.
 */
export function blocklyToScratch(json, { robot = {} } = {}) {
  const wheel = robot.wheel ?? 5.6;
  const axle = robot.axle ?? 11.5;
  const blocks = {};
  const variables = {};
  const stats = { total: 0, converted: 0, missing: {} };
  let n = 0;
  const newId = () => `z${(n++).toString(36).padStart(4, '0')}`;
  for (const v of json.variables ?? []) variables[v.id] = [v.name, 0];
  const varName = (id) => variables[id]?.[0] ?? id;

  const add = (opcode, { inputs = {}, fields = {}, parent = null, shadow = false } = {}) => {
    const id = newId();
    blocks[id] = { opcode, next: null, parent, inputs, fields, shadow, topLevel: false };
    return id;
  };
  // a menu (a shadow block with one field), as the SPIKE App stores port and direction choices
  const menu = (parent, opcode, fieldName, value) => add(opcode, { parent, shadow: true, fields: { [fieldName]: [value, null] } });
  const portMenu = (parent, p) => [1, menu(parent, 'flippermotor_multiple-port-selector', 'field_flippermotor_multiple-port-selector', letter(p))];
  const sensorMenu = (parent, opcode, p) => [1, menu(parent, opcode, `field_${opcode}`, letter(p))];

  // ---- values
  const shadowNum = (input) => input?.shadow?.fields?.NUM ?? input?.block?.fields?.NUM ?? 0;
  /** a number input: [1, [4, "n"]] or [3, reporter, [4, "n"]] (times `scale`) */
  function numInput(parent, input, scale = 1) {
    const b = input?.block;
    if (!b || b.type === 'math_number') return [1, [4, String(+(Number(shadowNum(input)) * scale).toFixed(2))]];
    let id = reporter(parent, b);
    if (id && scale !== 1) {
      const mul = add('operator_multiply', { parent });
      blocks[id].parent = mul;
      blocks[mul].inputs = { NUM1: [3, id, [4, '0']], NUM2: [1, [4, String(+scale.toFixed(4))]] };
      id = mul;
    }
    return id ? [3, id, [4, '0']] : [1, [4, '0']];
  }
  function textInput(parent, input) {
    const b = input?.block;
    if (!b || b.type === 'text') return [1, [10, String((b ?? input?.shadow)?.fields?.TEXT ?? '')]];
    const id = reporter(parent, b);
    return id ? [3, id, [10, '']] : [1, [10, '']];
  }
  function boolInput(parent, input) {
    const id = input?.block ? reporter(parent, input.block) : null;
    return id ? [2, id] : undefined;
  }
  const numOf = (input) => (input?.block && input.block.type !== 'math_number' ? null : Number(shadowNum(input)));

  function reporter(parent, b) {
    stats.total++;
    const id = reporterOf(parent, b);
    if (id) stats.converted++;
    else stats.missing[b.type] = (stats.missing[b.type] ?? 0) + 1;
    return id;
  }
  function reporterOf(parent, b) {
    const f = b.fields ?? {};
    const i = b.inputs ?? {};
    const op2 = (opcode, a, c, names = ['NUM1', 'NUM2']) => {
      const id = add(opcode, { parent });
      blocks[id].inputs = { [names[0]]: numInput(id, a), [names[1]]: numInput(id, c) };
      return id;
    };
    switch (b.type) {
      case 'math_number': {
        // a bare number where a reporter is needed: 0 + n
        const id = add('operator_add', { parent });
        blocks[id].inputs = { NUM1: [1, [4, String(f.NUM ?? 0)]], NUM2: [1, [4, '0']] };
        return id;
      }
      case 'math_arithmetic': {
        const op = { ADD: 'operator_add', MINUS: 'operator_subtract', MULTIPLY: 'operator_multiply', DIVIDE: 'operator_divide' }[f.OP];
        return op ? op2(op, i.A, i.B) : null;
      }
      case 'logic_compare': {
        const op = { GT: 'operator_gt', LT: 'operator_lt', EQ: 'operator_equals' }[f.OP];
        return op ? op2(op, i.A, i.B, ['OPERAND1', 'OPERAND2']) : null;
      }
      case 'logic_operation': {
        const id = add(f.OP === 'OR' ? 'operator_or' : 'operator_and', { parent });
        blocks[id].inputs = { OPERAND1: boolInput(id, i.A), OPERAND2: boolInput(id, i.B) };
        return id;
      }
      case 'logic_negate': {
        const id = add('operator_not', { parent });
        blocks[id].inputs = { OPERAND: boolInput(id, i.BOOL) };
        return id;
      }
      case 'variables_get': {
        const vid = f.VAR?.id ?? f.VAR;
        return add('data_variable', { parent, fields: { VARIABLE: [varName(vid), vid] } });
      }
      case 'nxt_timer':
        return add('flippersensors_timer', { parent });
      case 'nxt_touch': {
        const id = add('flippersensors_isPressed', { parent, fields: { OPTION: ['pressed', null] } });
        blocks[id].inputs = { PORT: sensorMenu(id, 'flippersensors_force-sensor-selector', f.PORT) };
        return id;
      }
      case 'nxt_distance': {
        const id = add('flippersensors_distance', { parent, fields: { UNIT: ['cm', null] } });
        blocks[id].inputs = { PORT: sensorMenu(id, 'flippersensors_distance-sensor-selector', f.PORT) };
        return id;
      }
      case 'nxt_light': {
        const id = add('flippersensors_reflectivity', { parent });
        blocks[id].inputs = { PORT: sensorMenu(id, 'flippersensors_color-sensor-selector', f.PORT) };
        return id;
      }
      case 'nxt_color_is': {
        const c = NXT_TO_SPIKE_COLOR[f.COLOR];
        if (c == null) return null;
        const id = add('flippersensors_isColor', { parent });
        blocks[id].inputs = {
          PORT: sensorMenu(id, 'flippersensors_color-sensor-selector', f.PORT),
          VALUE: [1, menu(id, 'flippersensors_color-selector', 'field_flippersensors_color-selector', String(c))],
        };
        return id;
      }
      case 'nxt_motor_degrees': {
        const id = add('flippermoremotor_position', { parent });
        blocks[id].inputs = { PORT: [1, menu(id, 'flippermoremotor_single-motor-selector', 'field_flippermoremotor_single-motor-selector', letter(f.PORT))] };
        return id;
      }
      default:
        return null;
    }
  }

  // ---- statements: each Blockly block → a list of [opcode, build(id)] steps
  let speed = null; // the movement speed set last in this stack
  const setSpeed = (out, input) => {
    const v = numOf(input);
    if (v != null && Math.abs(v) === speed) return;
    speed = v != null ? Math.abs(v) : null;
    out.push(['flippermove_movementSpeed', (id) => ({ SPEED: v != null ? [1, [4, String(Math.abs(v))]] : numInput(id, input) })]);
  };
  const dirMenu = (dir) => (id) => [1, menu(id, 'flippermove_custom-icon-direction', 'direction', dir)];
  const move = (dir, valueInput, unit, scale = 1) => [
    'flippermove_move',
    (id) => ({ DIRECTION: dirMenu(dir)(id), VALUE: numInput(id, valueInput, scale) }),
    { UNIT: [unit, null] },
  ];

  function statement(b) {
    const f = b.fields ?? {};
    const i = b.inputs ?? {};
    const out = [];
    // a negative speed turns the direction round (the LEGO block takes the speed without a sign)
    const sign = numOf(i.SPEED) < 0 ? -1 : 1;
    const fwd = (d) => (Number(d) * sign >= 0 ? 'forward' : 'back');
    const turn = (d) => (Number(d) * sign >= 0 ? 'clockwise' : 'counterclockwise');
    switch (b.type) {
      case 'nxt_drive_rot':
        setSpeed(out, i.SPEED);
        out.push(move(fwd(f.DIR), i.ROT, 'rotations'));
        return out;
      case 'nxt_drive_for':
        setSpeed(out, i.SPEED);
        out.push(move(fwd(f.DIR), i.SECS, 'seconds'));
        return out;
      case 'nxt_turn_deg':
        // robot degrees → wheel degrees of a spin turn
        setSpeed(out, i.SPEED);
        out.push(move(turn(f.DIR), i.ANGLE, 'degrees', axle / wheel));
        return out;
      case 'nxt_turn_for':
        setSpeed(out, i.SPEED);
        out.push(move(turn(f.DIR), i.SECS, 'seconds'));
        return out;
      case 'nxt_drive':
        setSpeed(out, i.SPEED);
        out.push(['flippermove_startMove', (id) => ({ DIRECTION: dirMenu(fwd(f.DIR))(id) })]);
        return out;
      case 'nxt_steer':
        setSpeed(out, i.SPEED);
        out.push(['flippermove_startSteer', (id) => ({ STEERING: numInput(id, i.STEERING) })]);
        return out;
      case 'nxt_tracks':
        out.push(['flippermoremove_startDualSpeed', (id) => ({ LEFT: numInput(id, i.LEFT), RIGHT: numInput(id, i.RIGHT) })]);
        return out;
      case 'nxt_stop':
        return [['flippermove_stopMove', () => ({})]];
      case 'nxt_motor_on': {
        const v = numOf(i.POWER);
        out.push(['flippermotor_motorSetSpeed', (id) => ({ PORT: portMenu(id, f.PORT), SPEED: v != null ? [1, [4, String(Math.abs(v))]] : numInput(id, i.POWER) })]);
        out.push(['flippermotor_motorStartDirection', (id) => ({ PORT: portMenu(id, f.PORT), DIRECTION: [1, menu(id, 'flippermotor_custom-icon-direction', 'direction', v != null && v < 0 ? 'counterclockwise' : 'clockwise')] })]);
        return out;
      }
      case 'nxt_motor_rotate': {
        const p = numOf(i.POWER);
        const d = numOf(i.DEG);
        const dir = (p ?? 1) * (d ?? 1) < 0 ? 'counterclockwise' : 'clockwise';
        out.push(['flippermotor_motorSetSpeed', (id) => ({ PORT: portMenu(id, f.PORT), SPEED: p != null ? [1, [4, String(Math.abs(p))]] : numInput(id, i.POWER) })]);
        out.push([
          'flippermotor_motorTurnForDirection',
          (id) => ({ PORT: portMenu(id, f.PORT), DIRECTION: [1, menu(id, 'flippermotor_custom-icon-direction', 'direction', dir)], VALUE: d != null ? [1, [4, String(Math.abs(d))]] : numInput(id, i.DEG) }),
          { UNIT: ['degrees', null] },
        ]);
        return out;
      }
      case 'nxt_motor_stop':
        return [['flippermotor_motorStop', (id) => ({ PORT: portMenu(id, f.PORT) })]];
      case 'nxt_motor_reset':
        return [['flippermoremotor_motorSetDegreeCounted', (id) => ({ PORT: portMenu(id, f.PORT), VALUE: [1, [4, '0']] })]];
      case 'nxt_wait':
        return [['control_wait', (id) => ({ DURATION: numInput(id, i.SECS) })]];
      case 'nxt_wait_until':
        return [['control_wait_until', (id) => ({ CONDITION: boolInput(id, i.COND) })]];
      case 'nxt_forever':
        return [['control_forever', (id) => ({ SUBSTACK: substack(id, i.DO) })]];
      case 'controls_repeat_ext':
        return [['control_repeat', (id) => ({ TIMES: numInput(id, i.TIMES), SUBSTACK: substack(id, i.DO) })]];
      case 'controls_whileUntil': {
        const until = f.MODE === 'UNTIL';
        return [['control_repeat_until', (id) => {
          let cond = boolInput(id, i.BOOL);
          if (!until && cond) {
            const not = add('operator_not', { parent: id });
            blocks[cond[1]].parent = not;
            blocks[not].inputs = { OPERAND: cond };
            cond = [2, not];
          }
          return { CONDITION: cond, SUBSTACK: substack(id, i.DO) };
        }]];
      }
      case 'controls_if': {
        if ((b.extraState?.elseIfCount ?? 0) > 0) return null;
        const els = b.extraState?.hasElse;
        return [[els ? 'control_if_else' : 'control_if', (id) => ({
          CONDITION: boolInput(id, i.IF0), SUBSTACK: substack(id, i.DO0), ...(els ? { SUBSTACK2: substack(id, i.ELSE) } : {}),
        })]];
      }
      case 'nxt_tone':
        return [['flippersound_beepForTime', (id) => ({ NOTE: [1, [4, String(hzToMidi(numOf(i.HZ) ?? 440))]], DURATION: numInput(id, i.MS, 0.001) })]];
      case 'nxt_note':
        return [['flippersound_beepForTime', (id) => ({ NOTE: [1, [4, String(NOTE_MIDI[f.NOTE] ?? 60)]], DURATION: numInput(id, i.MS, 0.001) })]];
      case 'nxt_say':
      case 'nxt_print':
        return [['flipperlight_lightDisplayText', (id) => ({ TEXT: textInput(id, i.TEXT) })]];
      case 'nxt_timer_reset':
        return [['flippersensors_resetTimer', () => ({})]];
      case 'variables_set': {
        const vid = f.VAR?.id ?? f.VAR;
        return [['data_setvariableto', (id) => ({ VALUE: textInputNum(id, i.VALUE) }), { VARIABLE: [varName(vid), vid] }]];
      }
      case 'math_change': {
        const vid = f.VAR?.id ?? f.VAR;
        return [['data_changevariableby', (id) => ({ VALUE: numInput(id, i.DELTA) }), { VARIABLE: [varName(vid), vid] }]];
      }
      default:
        return null;
    }
  }
  const textInputNum = (id, input) => {
    const r = numInput(id, input);
    return r[0] === 1 ? [1, [10, r[1][1]]] : [3, r[1], [10, '0']];
  };

  /** a Blockly chain → Scratch blocks linked by next; returns the first id */
  function chainOf(first, parent) {
    let head = null;
    let prev = parent;
    let prevIsParent = true;
    for (let b = first; b; b = b.next?.block) {
      stats.total++;
      const steps = statement(b);
      if (!steps) {
        stats.missing[b.type] = (stats.missing[b.type] ?? 0) + 1;
        continue;
      }
      stats.converted++;
      for (const [opcode, build, fields = {}] of steps) {
        const id = add(opcode, { parent: prev, fields });
        blocks[id].inputs = Object.fromEntries(Object.entries(build(id)).filter(([, v]) => v !== undefined));
        if (!head) head = id;
        if (prev && !prevIsParent) blocks[prev].next = id;
        prev = id;
        prevIsParent = false;
      }
    }
    return head;
  }
  // inside a loop or an "if" the speed set before isn't known on the second pass (or when
  // the branch is skipped): set it again inside, and again after it
  const substack = (id, input) => {
    speed = null;
    const first = chainOf(input?.block, id);
    speed = null;
    return first ? [2, first] : undefined;
  };

  // ---- stacks: "when the program starts"; the wheel motors are set first
  let x = 0;
  for (const top of json.blocks?.blocks ?? []) {
    if (top.type !== 'nxt_start') continue;
    stats.total++;
    stats.converted++;
    speed = null;
    const hat = add('flipperevents_whenProgramStarts');
    Object.assign(blocks[hat], { topLevel: true, x: Math.round(top.x ?? x), y: Math.round(top.y ?? 0) });
    x += 400;
    const pair = add('flippermove_setMovementPair', { parent: hat });
    blocks[pair].inputs = { PAIR: [1, menu(pair, 'flippermove_movement-port-selector', 'field_flippermove_movement-port-selector', letter(robot.left ?? 0) + letter(robot.right ?? 1))] };
    blocks[hat].next = pair;
    const body = chainOf(top.inputs?.DO?.block, pair);
    if (body) blocks[pair].next = body;
  }

  const project = {
    targets: [
      { isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, currentCostume: 0, costumes: [], sounds: [], volume: 100, layerOrder: 0 },
      {
        isStage: false, name: 'Zibrick', variables, lists: {}, broadcasts: {}, blocks, comments: {}, currentCostume: 0, costumes: [], sounds: [], volume: 100,
        layerOrder: 1, visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around',
      },
    ],
    monitors: [],
    extensions: ['flipperevents', 'flippermove', 'flippermoremove', 'flippermotor', 'flippermoremotor', 'flippersensors', 'flippersound', 'flipperlight'],
    meta: { semver: '3.0.0', vm: '0.2.0', agent: 'Zibrick' },
  };
  return { project, ...stats };
}

const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><rect width="60" height="60" fill="#14141c"/><path d="M17 15h6v4h-6zM28 15h6v4h-6zM14 19h28v8H14zM27 29h23v8H27zM15 39h23v8H15zM22 49h16l-15 9z" fill="#c6ff00"/></svg>';

/** → { bytes (the .llsp3 file), total, converted, missing } */
export function makeLlsp3(name, json, opts = {}) {
  const { project, ...stats } = blocklyToScratch(json, opts);
  const sb3 = writeZip({ 'project.json': JSON.stringify(project) });
  const now = new Date().toISOString();
  const manifest = {
    type: 'word-blocks', appType: 'llsp3', autoDelete: false, created: now, lastsaved: now, name, size: sb3.length,
    id: Math.random().toString(36).slice(2, 14), slotIndex: 0, workspaceX: 0, workspaceY: 0, zoomLevel: 0.675,
    hardware: { python: { type: 'flipper' } }, state: { hasMonitors: false }, extraFiles: [], version: 3,
  };
  const bytes = writeZip({ 'manifest.json': JSON.stringify(manifest), 'scratch.sb3': sb3, 'icon.svg': ICON });
  return { bytes, ...stats };
}
