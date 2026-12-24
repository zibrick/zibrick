// Programs from LEGO's own apps → ZiBrick block programs.
//
// .llsp3 (SPIKE App 3), .llsp (SPIKE 2), .lms (Robot Inventor), .lmsp (EV3 Classroom)
// are zip files: manifest.json (type: word-blocks | icon-blocks | python, name) and
// either scratch.sb3 (a zip with a Scratch 3 project.json) or projectbody.json
// ({ main: python source }). The blocks are Scratch blocks with LEGO opcodes:
// flipper* (SPIKE / Robot Inventor word blocks), horizontal* (SPIKE icon blocks),
// ev3* (EV3 Classroom). Checked against real files of all four kinds.
//
// Blocks with a ZiBrick counterpart are converted; the rest become grey
// "not imported" blocks (lego_unknown) so it's visible what is missing, and
// the result lists them. Pure JS, no Blockly: the output is Blockly JSON.

import { readZip, zipJson, zipText } from './zip.js';
import { SPIKE_TO_NXT_COLOR } from './spike.js';

export const LEGO_EXTENSIONS = ['.llsp3', '.llsp', '.lms', '.lmsp'];
export const isLegoFile = (name) => LEGO_EXTENSIONS.some((e) => name.toLowerCase().endsWith(e));

export class LegoImportError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code; // notLego | python | empty
  }
}

/** File bytes → { name, kind, family, project?, python? } */
export async function readLegoFile(bytes, fileName = '') {
  let files;
  try {
    files = await readZip(bytes);
  } catch {
    throw new LegoImportError('notLego');
  }
  const manifest = zipJson(files, 'manifest.json');
  if (!manifest) throw new LegoImportError('notLego');
  const name = String(manifest.name || fileName.replace(/\.[^.]+$/, '') || 'LEGO').trim();
  const family = fileName.toLowerCase().endsWith('.lmsp') ? 'ev3' : 'spike';
  if (files.has('projectbody.json')) {
    return { name, family, kind: 'python', python: JSON.parse(zipText(files, 'projectbody.json')).main ?? '' };
  }
  if (!files.has('scratch.sb3')) throw new LegoImportError('notLego');
  const project = zipJson(await readZip(files.get('scratch.sb3')), 'project.json');
  return { name, family, kind: manifest.type || 'word-blocks', project };
}

// ---------------------------------------------------------------- helpers

const WHEEL_CM = Math.PI * 5.6; // a SPIKE / EV3 wheel: cm per turn
const NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'];
// EV3 Classroom colors → NXT color numbers of the blocks (brown has none)
const EV3_TO_NXT_COLOR = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };

const num = (n) => ({ shadow: { type: 'math_number', fields: { NUM: Number.isFinite(+n) ? +n : 0 } } });
const midiToHz = (n) => Math.round(440 * 2 ** ((Number(n) - 69) / 12));
const portIndex = (p) => {
  const s = String(p ?? '').trim().toUpperCase();
  if (/^[1-4]$/.test(s)) return Number(s) - 1; // EV3 Classroom: "1".."4"
  if (/^[A-F]$/.test(s)) return s.charCodeAt(0) - 65;
  return null;
};
const portsOf = (p) =>
  String(p ?? '')
    .toUpperCase()
    .split('')
    .map(portIndex)
    .filter((i) => i != null);

/**
 * Scratch project.json → { json (Blockly), total, converted, missing: { opcode: count } }
 * `family`: 'spike' | 'ev3' (port numbering of EV3 Classroom).
 */
export function scratchToBlockly(project, { motorPorts = 6, sensorPorts = 6 } = {}) {
  const target = project?.targets?.find((t) => !t.isStage && t.blocks && Object.keys(t.blocks).length) ?? project?.targets?.find((t) => t.blocks);
  if (!target) throw new LegoImportError('empty');
  const B = target.blocks;
  const comments = target.comments ?? {};
  const stats = { total: 0, converted: 0, missing: Object.create(null) }; // opcodes from the file: no prototype keys
  const variables = new Map(); // id → name
  for (const [id, v] of Object.entries(target.variables ?? {})) variables.set(id, v[0]);

  // ---- reading Scratch inputs
  const blockOf = (id) => (typeof id === 'string' && Object.hasOwn(B, id) ? B[id] : null);
  /** an input → { block } (a reporter covering it) | { value } (a typed-in value or a menu choice) */
  function inputOf(b, name) {
    const inp = b.inputs?.[name];
    if (!inp) return null;
    const [, first, second] = inp;
    if (Array.isArray(first)) return primitive(first);
    const blk = blockOf(first);
    if (blk && !blk.shadow) return { block: first };
    if (blk?.shadow) return { value: menuValue(blk) };
    if (Array.isArray(second)) return primitive(second);
    return null;
  }
  function primitive(p) {
    if (p[0] === 12 || p[0] === 13) return { variable: { name: p[1], id: p[2] } };
    return { value: p[1] };
  }
  const menuValue = (blk) => {
    const f = Object.values(blk.fields ?? {})[0];
    return Array.isArray(f) ? f[0] : f;
  };
  const field = (b, name) => {
    const f = b.fields?.[name];
    return Array.isArray(f) ? f[0] : f;
  };
  /** a fixed value of an input or field (null if it is computed) */
  const valueOf = (b, name) => {
    const i = inputOf(b, name);
    if (i && 'value' in i) return i.value;
    return field(b, name) ?? null;
  };

  const missing = (op) => {
    stats.missing[op] = (stats.missing[op] ?? 0) + 1;
  };

  // ---- expressions → Blockly value inputs
  /** a number input: a fixed value (scaled), or a reporter (multiplied by `scale`) */
  function numIn(b, name, { scale = 1, fallback = 0, map } = {}) {
    const i = inputOf(b, name);
    if (i && 'value' in i) {
      const n = Number(i.value);
      return num(map ? map(Number.isFinite(n) ? n : fallback) : (Number.isFinite(n) ? n : fallback) * scale);
    }
    const expr = i ? exprOf(i) : null;
    if (!expr) return num(fallback * scale);
    if (scale === 1) return { block: expr, ...num(fallback) };
    return {
      block: { type: 'math_arithmetic', fields: { OP: 'MULTIPLY' }, inputs: { A: { block: expr, ...num(0) }, B: num(+scale.toFixed(4)) } },
    };
  }
  function boolIn(b, name) {
    const i = inputOf(b, name);
    const expr = i ? exprOf(i) : null;
    return expr ? { block: expr } : { block: { type: 'logic_boolean', fields: { BOOL: 'FALSE' } } };
  }
  function textIn(b, name) {
    const i = inputOf(b, name);
    if (i && 'value' in i) return { shadow: { type: 'text', fields: { TEXT: String(i.value ?? '') } } };
    const expr = i ? exprOf(i) : null;
    return { block: expr ?? { type: 'text', fields: { TEXT: '' } }, shadow: { type: 'text', fields: { TEXT: '' } } };
  }
  function exprOf(i) {
    if (i.variable) return varGet(i.variable);
    if ('value' in i) {
      const n = Number(i.value);
      return i.value !== '' && Number.isFinite(n) ? { type: 'math_number', fields: { NUM: n } } : { type: 'text', fields: { TEXT: String(i.value) } };
    }
    return reporter(i.block);
  }
  function varGet(v) {
    variables.set(v.id, v.name);
    return { type: 'variables_get', fields: { VAR: { id: v.id } } };
  }

  const compare = (a, op, bIn) => ({ type: 'logic_compare', fields: { OP: op }, inputs: { A: a, B: bIn } });
  const COMPARE = { '<': 'LT', '>': 'GT', '=': 'EQ', 0: 'EQ', 2: 'GT', 4: 'LT' };
  const sensor = (type, port, extra = {}) => ({ type, fields: { ...(port != null ? { PORT: String(port) } : {}), ...extra } });
  const sensorPort = (b, name = 'PORT') => portIndex(valueOf(b, name));
  const not = (block) => ({ type: 'logic_negate', inputs: { BOOL: { block } } });

  // a crafted file could make reporters inputs of themselves (endless) or of each other many
  // times over (exponential work): a reporter met again inside itself is not converted, and
  // there is a cap on the work in all (real programs need a few hundred conversions)
  const reporting = new Set();
  let work = 0;
  /** a reporter / boolean block → Blockly block JSON (null: not convertible) */
  function reporter(id) {
    const b = blockOf(id);
    if (!b || reporting.has(id)) return null;
    if (++work > 100000) throw new LegoImportError('notLego', 'too many blocks');
    stats.total++;
    const op = b.opcode;
    reporting.add(id);
    const r = reporterOf(b, op);
    reporting.delete(id);
    if (r) stats.converted++;
    else missing(op);
    if (r && b.comment && comments[b.comment]) r.icons = { comment: { text: comments[b.comment].text, pinned: false, height: 80, width: 160 } };
    return r;
  }
  function reporterOf(b, op) {
    const arith = { operator_add: 'ADD', operator_subtract: 'MINUS', operator_multiply: 'MULTIPLY', operator_divide: 'DIVIDE' };
    if (arith[op]) return { type: 'math_arithmetic', fields: { OP: arith[op] }, inputs: { A: numIn(b, 'NUM1'), B: numIn(b, 'NUM2') } };
    const cmp = { operator_gt: 'GT', operator_lt: 'LT', operator_equals: 'EQ' };
    if (cmp[op]) return compare(numIn(b, 'OPERAND1'), cmp[op], numIn(b, 'OPERAND2'));
    switch (op) {
      case 'operator_and':
      case 'operator_or':
        return { type: 'logic_operation', fields: { OP: op === 'operator_and' ? 'AND' : 'OR' }, inputs: { A: boolIn(b, 'OPERAND1'), B: boolIn(b, 'OPERAND2') } };
      case 'operator_not':
        return { type: 'logic_negate', inputs: { BOOL: boolIn(b, 'OPERAND') } };
      case 'operator_random':
        return { type: 'math_random_int', inputs: { FROM: numIn(b, 'FROM', { fallback: 1 }), TO: numIn(b, 'TO', { fallback: 10 }) } };
      case 'operator_round':
        return { type: 'math_round', fields: { OP: 'ROUND' }, inputs: { NUM: numIn(b, 'NUM') } };
      case 'operator_mod':
        return { type: 'math_modulo', inputs: { DIVIDEND: numIn(b, 'NUM1'), DIVISOR: numIn(b, 'NUM2', { fallback: 1 }) } };
      case 'operator_join':
        return { type: 'text_join', extraState: { itemCount: 2 }, inputs: { ADD0: textIn(b, 'STRING1'), ADD1: textIn(b, 'STRING2') } };
      case 'data_variable':
        return varGet({ name: field(b, 'VARIABLE'), id: b.fields.VARIABLE[1] });

      // timers
      case 'flippersensors_timer':
      case 'ev3sensors_timer':
        return { type: 'nxt_timer' };

      // touch / force
      case 'flippersensors_isPressed': {
        const t = sensor('nxt_touch', sensorPort(b));
        return field(b, 'OPTION') === 'released' ? not(t) : t;
      }
      case 'ev3sensors_isEV3TouchSensorPressed':
        return sensor('nxt_touch', sensorPort(b));

      // distance
      case 'flippersensors_distance':
      case 'ev3sensors_getEV3UltrasonicSensorDistance':
        return field(b, 'UNIT') === '%' ? null : sensor('nxt_distance', sensorPort(b));
      case 'flippersensors_isDistance':
      case 'ev3sensors_isEV3UltrasonicSensorDistance': {
        const unit = field(b, 'UNIT');
        if (unit === '%') return null;
        const opName = COMPARE[field(b, 'COMPARATOR')];
        if (!opName) return null;
        return compare({ block: sensor('nxt_distance', sensorPort(b)) }, opName, numIn(b, 'VALUE', { scale: unit === 'inches' ? 2.54 : 1, fallback: 15 }));
      }

      // light / color
      case 'flippersensors_reflectivity':
      case 'ev3sensors_getEV3ColorSensorReflected':
        return sensor('nxt_light', sensorPort(b), { LED: 'lightActive' });
      case 'flippersensors_isReflectivity': {
        const opName = COMPARE[field(b, 'COMPARATOR')];
        return opName ? compare({ block: sensor('nxt_light', sensorPort(b), { LED: 'lightActive' }) }, opName, numIn(b, 'VALUE', { fallback: 50 })) : null;
      }
      case 'flippersensors_isColor':
      case 'ev3sensors_isEV3ColorSensorColor': {
        const c = Number(valueOf(b, 'VALUE'));
        const nxt = op.startsWith('ev3') ? EV3_TO_NXT_COLOR[c] : SPIKE_TO_NXT_COLOR[c];
        return nxt ? sensor('nxt_color_is', sensorPort(b), { COLOR: String(nxt) }) : null;
      }

      // motors
      case 'flippermotor_absolutePosition':
      case 'flippermoremotor_position':
      case 'ev3motor_position': {
        const [p] = portsOf(valueOf(b, 'PORT'));
        return p == null ? null : sensor('nxt_motor_degrees', p);
      }
      default:
        return null;
    }
  }

  // ---- statements
  // Speeds set by "set movement speed" / "set motor speed" apply to the blocks after them.
  const state = { move: 50, motor: {} };
  const motorSpeed = (p) => state.motor[p] ?? 75;

  const block = (type, fields = {}, inputs = {}) => ({ type, fields, inputs });
  const unknown = (op) => {
    missing(op);
    return block('lego_unknown', { OP: String(op ?? '').replace(/^(flipper|horizontal|ev3)/, '') });
  };
  const dirOf = (d) => ({ forward: 1, back: -1, backward: -1, clockwise: 1, counterclockwise: -1 })[String(d).toLowerCase()];

  /** "move for": distance (rotations / degrees / cm / inches), time or a spin */
  function moveFor(b, dir, spin) {
    const unit = field(b, 'UNIT') ?? 'rotations';
    const speed = num(state.move);
    const D = String(dir);
    if (unit === 'seconds') return block(spin ? 'nxt_turn_for' : 'nxt_drive_for', { DIR: D }, { SPEED: speed, SECS: numIn(b, 'VALUE', { fallback: 1 }) });
    const scale = { rotations: 1, degrees: 1 / 360, cm: 1 / WHEEL_CM, inches: 2.54 / WHEEL_CM }[unit];
    if (scale == null) return null;
    // a spin by wheel turns: the robot turns by about half as many degrees × 360 (wheel 5.6 cm, axle 11.2 cm)
    if (spin) return block('nxt_turn_deg', { DIR: D }, { ANGLE: numIn(b, 'VALUE', { scale: scale * 180, fallback: 1 }), SPEED: speed });
    return block('nxt_drive_rot', { DIR: D }, { ROT: numIn(b, 'VALUE', { scale, fallback: 1 }), SPEED: speed });
  }
  /** motor(s) "run for": degrees / rotations / seconds, one block per port */
  function motorFor(b, ports, dir, power = motorSpeed) {
    const unit = field(b, 'UNIT') ?? 'rotations';
    return ports.flatMap((p) => {
      const pw = typeof power === 'function' ? power(p) : power;
      if (unit === 'seconds') {
        return [
          block('nxt_motor_on', { PORT: String(p) }, { POWER: num(pw * dir) }),
          block('nxt_wait', {}, { SECS: numIn(b, 'VALUE', { fallback: 1 }) }),
          block('nxt_motor_stop', { PORT: String(p) }),
        ];
      }
      const scale = { degrees: 1, rotations: 360 }[unit];
      if (!scale) return [null];
      return [block('nxt_motor_rotate', { PORT: String(p) }, { DEG: numIn(b, 'VALUE', { scale: scale * dir, fallback: 1 }), POWER: num(pw) })];
    });
  }
  /** an event hat ("when pressed", "when color is"…) → start + forever { wait for it, do, wait until over } */
  function eventLoop(cond, bodyId) {
    return block('nxt_start', {}, {
      DO: {
        block: block('nxt_forever', {}, {
          DO: chain(
            [block('nxt_wait_until', {}, { COND: { block: cond } })],
            bodyId,
            [block('nxt_wait_until', {}, { COND: { block: not(JSON.parse(JSON.stringify(cond))) } })],
          ),
        }),
      },
    });
  }

  /** one Scratch statement → Blockly blocks (an array; null items = not convertible) */
  function statementOf(b, op) {
    const ports = () => portsOf(valueOf(b, 'PORT'));
    switch (op) {
      // ---- movement (word blocks: flippermove / ev3move)
      case 'flippermove_move':
      case 'ev3move_move': {
        const d = String(valueOf(b, 'DIRECTION') ?? 'forward');
        const dir = dirOf(d);
        return dir ? [moveFor(b, dir, /clockwise/i.test(d))] : [null];
      }
      case 'flippermove_steer':
      case 'ev3move_steer':
      case 'flippermoremove_steerDistanceAtSpeed':
      case 'ev3move_steerDistanceAtSpeed': {
        const s = Number(valueOf(b, 'STEERING'));
        if (op.endsWith('AtSpeed')) {
          const sp = Number(valueOf(b, 'SPEED'));
          if (Number.isFinite(sp)) state.move = Math.abs(sp);
          const res = s === 0 ? moveFor(withValue(b, 'DISTANCE', 'VALUE'), Math.sign(sp) || 1, false) : Math.abs(s) === 100 ? moveFor(withValue(b, 'DISTANCE', 'VALUE'), Math.sign(s * (sp || 1)), true) : null;
          return [res];
        }
        if (s === 0) return [moveFor(b, 1, false)];
        if (Math.abs(s) === 100) return [moveFor(b, Math.sign(s), true)];
        return [null];
      }
      case 'flippermove_startMove':
      case 'ev3move_startMove': {
        const d = String(valueOf(b, 'DIRECTION') ?? 'forward');
        const dir = dirOf(d);
        if (!dir) return [null];
        if (/clockwise/i.test(d)) return [block('nxt_tracks', {}, { LEFT: num(state.move * dir), RIGHT: num(-state.move * dir) })];
        return [block('nxt_drive', { DIR: String(dir) }, { SPEED: num(state.move) })];
      }
      case 'flippermove_startSteer':
      case 'ev3move_startSteer':
        return [block('nxt_steer', {}, { STEERING: numIn(b, 'STEERING'), SPEED: num(state.move) })];
      case 'ev3move_startSteerAtSpeed':
        return [block('nxt_steer', {}, { STEERING: numIn(b, 'STEERING'), SPEED: numIn(b, 'SPEED', { fallback: 50 }) })];
      case 'flippermoremove_startDualSpeed':
      case 'ev3move_startDualSpeed':
        return [block('nxt_tracks', {}, { LEFT: numIn(b, op.startsWith('ev3') ? 'LEFT_SPEED' : 'LEFT'), RIGHT: numIn(b, op.startsWith('ev3') ? 'RIGHT_SPEED' : 'RIGHT') })];
      case 'flippermove_stopMove':
      case 'ev3move_stopMove':
      case 'horizontalmove_moveStop':
        return [block('nxt_stop')];
      case 'flippermove_movementSpeed':
      case 'ev3move_movementSpeed': {
        const s = Number(valueOf(b, 'SPEED'));
        if (Number.isFinite(s)) state.move = Math.abs(s);
        return [];
      }
      // the wheel ports and the stop mode are settings of the robot in ZiBrick
      case 'flippermove_setMovementPair':
      case 'ev3move_setMovementPair':
      case 'flippermoremove_movementSetStopMethod':
      case 'ev3move_moveSetStopAction':
      case 'flippermoremove_movementSetAcceleration':
        return [];

      // ---- movement (icon blocks)
      case 'horizontalmove_moveForward':
      case 'horizontalmove_moveBackward':
        return [block('nxt_drive_rot', { DIR: op.endsWith('Forward') ? '1' : '-1' }, { ROT: numIn(b, 'ROTATIONS', { fallback: 1 }), SPEED: num(state.move) })];
      case 'horizontalmove_moveTurnClockwiseRotations':
      case 'horizontalmove_moveTurnCounterClockwiseRotations':
        return [block('nxt_turn_deg', { DIR: op.includes('Counter') ? '-1' : '1' }, { ANGLE: numIn(b, 'ROTATIONS', { scale: 180, fallback: 1 }), SPEED: num(state.move) })];
      case 'horizontalmove_moveSetSpeed':
      case 'horizontalmotor_motorSetSpeed': {
        const s = Number(valueOf(b, 'SPEED'));
        // icon speeds are small steps; percent above 10
        const pct = Number.isFinite(s) ? (s <= 10 ? s * 10 : s) : null;
        if (pct != null) {
          if (op.startsWith('horizontalmove')) state.move = pct;
          else state.motor[0] = pct;
        }
        return [];
      }
      case 'horizontalmotor_motorTurnClockwiseRotations':
      case 'horizontalmotor_motorTurnCounterClockwiseRotations':
        // icon motor blocks have no port: the hub's motor on A
        return [block('nxt_motor_rotate', { PORT: '0' }, { DEG: numIn(b, 'ROTATIONS', { scale: op.includes('Counter') ? -360 : 360, fallback: 1 }), POWER: num(motorSpeed(0)) })];
      case 'horizontalmotor_motorStop':
        return [block('nxt_motor_stop', { PORT: '0' })];

      // ---- motors
      case 'flippermotor_motorTurnForDirection':
      case 'ev3motor_motorTurnFor': {
        const ps = ports();
        const dir = dirOf(valueOf(b, 'DIRECTION') ?? 'clockwise') ?? 1;
        return ps.length ? motorFor(b, ps, dir) : [null];
      }
      case 'flippermoremotor_motorTurnForSpeed':
      case 'ev3motor_motorTurnForSpeed': {
        const ps = ports();
        const sp = Number(valueOf(b, 'SPEED'));
        return ps.length ? motorFor(b, ps, Math.sign(sp) || 1, Math.abs(Number.isFinite(sp) ? sp : 75)) : [null];
      }
      case 'flippermotor_motorStartDirection':
      case 'ev3motor_motorStart': {
        const dir = dirOf(valueOf(b, 'DIRECTION') ?? 'clockwise') ?? 1;
        const ps = ports();
        return ps.length ? ps.map((p) => block('nxt_motor_on', { PORT: String(p) }, { POWER: num(motorSpeed(p) * dir) })) : [null];
      }
      case 'flippermotor_motorStop':
      case 'ev3motor_motorStop': {
        const ps = ports();
        return ps.length ? ps.map((p) => block('nxt_motor_stop', { PORT: String(p) })) : [null];
      }
      case 'flippermotor_motorSetSpeed':
      case 'ev3motor_motorSetSpeed': {
        const s = Number(valueOf(b, 'SPEED'));
        for (const p of ports()) if (Number.isFinite(s)) state.motor[p] = Math.abs(s);
        return [];
      }
      case 'flippermoremotor_motorSetDegreeCounted':
      case 'ev3motor_motorReset': {
        const ps = ports();
        return ps.length ? ps.map((p) => block('nxt_motor_reset', { PORT: String(p) })) : [null];
      }

      // ---- control
      case 'control_wait':
        return [block('nxt_wait', {}, { SECS: numIn(b, 'DURATION', { fallback: 1 }) })];
      case 'control_wait_until':
        return [block('nxt_wait_until', {}, { COND: boolIn(b, 'CONDITION') })];
      case 'control_repeat':
        return [block('controls_repeat_ext', {}, { TIMES: numIn(b, 'TIMES', { fallback: 10 }), DO: chain([], substack(b, 'SUBSTACK')) })];
      case 'control_forever':
        return [block('nxt_forever', {}, { DO: chain([], substack(b, 'SUBSTACK')) })];
      case 'control_repeat_until':
        return [{ type: 'controls_whileUntil', fields: { MODE: 'UNTIL' }, inputs: { BOOL: boolIn(b, 'CONDITION'), DO: chain([], substack(b, 'SUBSTACK')) } }];
      case 'control_if':
        return [{ type: 'controls_if', inputs: { IF0: boolIn(b, 'CONDITION'), DO0: chain([], substack(b, 'SUBSTACK')) } }];
      case 'control_if_else':
        return [{
          type: 'controls_if', extraState: { hasElse: true },
          inputs: { IF0: boolIn(b, 'CONDITION'), DO0: chain([], substack(b, 'SUBSTACK')), ELSE: chain([], substack(b, 'SUBSTACK2')) },
        }];

      // ---- waiting for sensors (EV3 Classroom has its own wait blocks)
      case 'ev3sensors_waitEV3TouchSensorTouch': {
        const t = sensor('nxt_touch', sensorPort(b));
        return [block('nxt_wait_until', {}, { COND: { block: Number(valueOf(b, 'EVENT')) === 0 ? not(t) : t } })];
      }
      case 'ev3sensors_waitEV3ColorSensorColor': {
        const c = EV3_TO_NXT_COLOR[Number(valueOf(b, 'VALUE') ?? valueOf(b, 'EVENT'))];
        return c ? [block('nxt_wait_until', {}, { COND: { block: sensor('nxt_color_is', sensorPort(b), { COLOR: String(c) }) } })] : [null];
      }
      case 'ev3sensors_waitEV3UltrasonicSensorDistance': {
        const opName = COMPARE[valueOf(b, 'EVENT')];
        if (!opName || field(b, 'UNIT') === '%') return [null];
        const cond = compare({ block: sensor('nxt_distance', sensorPort(b)) }, opName, numIn(b, 'VALUE', { scale: field(b, 'UNIT') === 'inches' ? 2.54 : 1, fallback: 15 }));
        return [block('nxt_wait_until', {}, { COND: { block: cond } })];
      }

      // ---- timer, variables
      case 'flippersensors_resetTimer':
      case 'ev3sensors_resetTimer':
        return [block('nxt_timer_reset')];
      case 'data_setvariableto': {
        const id = b.fields.VARIABLE[1];
        variables.set(id, field(b, 'VARIABLE'));
        return [{ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: numIn(b, 'VALUE') } }];
      }
      case 'data_changevariableby': {
        const id = b.fields.VARIABLE[1];
        variables.set(id, field(b, 'VARIABLE'));
        return [{ type: 'math_change', fields: { VAR: { id } }, inputs: { DELTA: numIn(b, 'VALUE', { fallback: 1 }) } }];
      }

      // ---- sound and light
      case 'flippersound_beepForTime':
      case 'ev3sound_beepForTime':
        return [block('nxt_tone', {}, { HZ: num(midiToHz(valueOf(b, 'NOTE') ?? 60)), MS: numIn(b, 'DURATION', { scale: 1000, fallback: 0.2 }) })];
      case 'flippersound_beep':
        return [block('nxt_tone', {}, { HZ: num(midiToHz(valueOf(b, 'NOTE') ?? 60)), MS: num(500) })];
      case 'horizontalsound_playMusicSoundUntilDone': {
        const n = Number(valueOf(b, 'SOUND'));
        return NOTES[n - 1] ? [block('nxt_note', { NOTE: NOTES[n - 1] }, { MS: num(400) })] : [null];
      }
      case 'flipperlight_lightDisplayText':
      case 'flipperdisplay_ledText':
        return [block('nxt_say', {}, { TEXT: textIn(b, 'TEXT') })];

      default:
        return [null];
    }
  }
  // a block whose distance input has another name
  const withValue = (b, from, to) => ({ ...b, inputs: { ...b.inputs, [to]: b.inputs[from] ?? b.inputs[to] } });
  const substack = (b, name) => {
    const i = b.inputs?.[name];
    return i && typeof i[1] === 'string' ? i[1] : null;
  };

  const walked = new Set(); // every block is converted once
  /** blocks before + the Scratch chain from `id` + blocks after → a { block } chain for a statement input */
  function chain(before, id, after = []) {
    const list = [...before];
    for (let cur = id; cur; cur = blockOf(cur)?.next) {
      const b = blockOf(cur);
      // a block met again (a broken or crafted file: next → an earlier block, or a loop inside itself) ends the chain
      if (!b || walked.has(cur)) break;
      walked.add(cur);
      stats.total++;
      const out = statementOf(b, b.opcode) ?? [null];
      // an empty list: a setting that needs no block of its own (e.g. the movement speed)
      if (out.every(Boolean)) stats.converted++;
      else out.splice(0, out.length, unknown(b.opcode));
      out.forEach((blk, i) => {
        if (i === 0 && b.comment && comments[b.comment]) blk.icons = { comment: { text: comments[b.comment].text, pinned: false, height: 80, width: 160 } };
        list.push(blk);
      });
    }
    list.push(...after);
    if (!list.length) return undefined;
    for (let i = list.length - 2; i >= 0; i--) list[i].next = { block: list[i + 1] };
    return { block: list[0] };
  }

  // ---- stacks
  const HATS = new Set(['flipperevents_whenProgramStarts', 'horizontalevents_whenProgramStarts', 'ev3events_whenProgramStarts']);
  const out = [];
  let y = 30;
  for (const [id, b] of Object.entries(B)) {
    if (!b || typeof b !== 'object' || !b.topLevel || b.shadow) continue;
    state.move = 50;
    state.motor = {};
    let stack = null;
    const op = String(b.opcode ?? '');
    const cond = eventCondition(b); // once: converting an input twice would count it twice
    if (HATS.has(op)) {
      stats.total++;
      stats.converted++;
      stack = block('nxt_start', {}, { DO: chain([], b.next) });
    } else if (cond) {
      stats.total++;
      stats.converted++;
      stack = eventLoop(cond, b.next);
    } else if (/^(flipper|horizontal|ev3)events_/.test(op) || op.startsWith('event_')) {
      // a hat with no counterpart (messages, timers…): kept, but it doesn't run
      stats.total++;
      stack = { ...unknown(op), next: chain([], b.next) };
    } else continue; // loose blocks: they don't run in the LEGO app either
    if (!stack) continue;
    stack.id = id.replace(/[^\w-]/g, '_');
    stack.x = Math.round(b.x ?? 30);
    stack.y = Math.round(b.y ?? (y += 200));
    out.push(stack);
  }

  // hats waiting for a sensor
  function eventCondition(b) {
    switch (b.opcode) {
      case 'flipperevents_whenPressed':
      case 'horizontalevents_whenPressed': {
        const t = sensor('nxt_touch', b.opcode.startsWith('horizontal') ? null : sensorPort(b));
        return field(b, 'OPTION') === 'released' ? not(t) : t;
      }
      case 'flipperevents_whenColor':
      case 'horizontalevents_whenColor': {
        const c = SPIKE_TO_NXT_COLOR[Number(valueOf(b, b.opcode.startsWith('horizontal') ? 'COLOR' : 'OPTION'))];
        return c ? sensor('nxt_color_is', b.opcode.startsWith('horizontal') ? null : sensorPort(b), { COLOR: String(c) }) : null;
      }
      case 'flipperevents_whenDistance': {
        const opName = COMPARE[field(b, 'COMPARATOR')];
        if (!opName || field(b, 'UNIT') === '%') return null;
        return compare({ block: sensor('nxt_distance', sensorPort(b)) }, opName, numIn(b, 'VALUE', { scale: field(b, 'UNIT') === 'inches' ? 2.54 : 1, fallback: 15 }));
      }
      default:
        return null;
    }
  }

  // ports the chosen model doesn't have (the block editor would quietly show its first port)
  const badPorts = new Set();
  const MOTOR_BLOCKS = /^nxt_motor_/;
  const SENSOR_BLOCKS = new Set(['nxt_touch', 'nxt_distance', 'nxt_light', 'nxt_color_is']);
  (function walk(x) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) return x.forEach(walk);
    if (x.type && x.fields?.PORT != null) {
      const p = Number(x.fields.PORT);
      const max = MOTOR_BLOCKS.test(x.type) ? motorPorts : SENSOR_BLOCKS.has(x.type) ? sensorPorts : Infinity;
      if (p >= max) badPorts.add(`${MOTOR_BLOCKS.test(x.type) ? '⚙' : '◉'} ${String.fromCharCode(65 + p)}`);
    }
    Object.values(x).forEach(walk);
  })(out);

  const json = {
    blocks: { languageVersion: 0, blocks: out },
    ...(variables.size ? { variables: [...variables].map(([id, name]) => ({ id, name })) } : {}),
  };
  return { json, total: stats.total, converted: stats.converted, missing: stats.missing, badPorts: [...badPorts].sort() };
}
