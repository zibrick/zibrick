// Blocks → MicroPython for hubs that run programs themselves (SPIKE App 3 firmware:
// modules hub, motor, motor_pair, color_sensor, distance_sensor, force_sensor, runloop).
// Used when the model has the 'hubPrograms' feature: the program is uploaded and
// started on the hub, there is no live link to the blocks while it runs.
//
// Units follow the JavaScript runtime, so a program means the same on every model:
// power −100..100 (→ velocity in °/s × 10), distance in cm (255 = nothing in front),
// colors as NXT color numbers, time in seconds.
import * as Blockly from 'blockly/core';
import { pythonGenerator as py, Order } from 'blockly/python';
import { noteToHz } from '@/lib/music.js';
import { matrixOf } from './blocks.js'; // and the block definitions
import { matrixBits } from '@/lib/lcd.js';

const PORTS = ['A', 'B', 'C', 'D', 'E', 'F'];
// NXT color number in the blocks → SPIKE color ids that count as that color
const COLOR_IDS = { 1: [0], 2: [3, 4], 3: [5, 6], 4: [7], 5: [9], 6: [10] };

const matrixPy = (bits) => (ctx.matrix ? `light_matrix.show([${Array.from({ length: 25 }, (_, i) => ((bits >> i) & 1 ? 100 : 0)).join(', ')}])\n` : '');

const DEFAULTS = { left: 0, right: 1, wheel: 5.6, axle: 11.5, actionMotor: null, lightThreshold: 50, matrix: true, speaker: true };
let ctx = DEFAULTS;

const v = (b, name, fallback = '0') => py.valueToCode(b, name, Order.NONE) || fallback;
const f = (b, name) => b.getFieldValue(name);
const port = (b) => `port.${PORTS[Number(f(b, 'PORT'))] ?? 'A'}`;
const body = (b, name) => py.statementToCode(b, name) || py.INDENT + 'pass\n';

const GENERATORS = {
  nxt_start: () => '', // compilePython() turns each hat into a coroutine

  nxt_drive: (b) => `_tank(${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), ${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}))\n`,
  nxt_drive_for: (b) => `await _tank_for(${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), ${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), ${v(b, 'SECS', '1')})\n`,
  nxt_turn_for: (b) => `await _tank_for(${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), -1 * ${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), ${v(b, 'SECS', '1')})\n`,
  nxt_drive_rot: (b) => `await _tank_deg(${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), ${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), (${v(b, 'ROT', '1')}) * 360)\n`,
  nxt_turn_deg: (b) => `await _tank_deg(${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), -1 * ${f(b, 'DIR')} * (${v(b, 'SPEED', '50')}), (${v(b, 'ANGLE', '90')}) * ${+((Number(ctx.axle) || 11.5) / (Number(ctx.wheel) || 5.6)).toFixed(4)})\n`,
  nxt_steer: (b) => `_steer(${v(b, 'STEERING')}, ${v(b, 'SPEED', '50')})\n`,
  lego_unknown: (b) => `pass  # not imported: ${String(f(b, 'OP')).replace(/[^\w-]/g, '')}\n`,
  nxt_tracks: (b) => `_tank(${v(b, 'LEFT')}, ${v(b, 'RIGHT')})\n`,
  nxt_stop: () => '_tank(0, 0)\n',
  nxt_action: (b) => `await _action(${f(b, 'LONG') === 'true' ? 'True' : 'False'})\n`,

  nxt_motor_on: (b) => `_run(${port(b)}, ${v(b, 'POWER', '75')})\n`,
  nxt_motor_rotate: (b) => `await _rotate(${port(b)}, ${v(b, 'DEG', '360')}, ${v(b, 'POWER', '75')})\n`,
  nxt_motor_stop: (b) => `motor.stop(${port(b)})\n`,
  nxt_motor_reset: (b) => `motor.reset_relative_position(${port(b)}, 0)\n`,
  nxt_motor_degrees: (b) => [`motor.relative_position(${port(b)})`, Order.FUNCTION_CALL],

  nxt_touch: (b) => [`force_sensor.pressed(${port(b)})`, Order.FUNCTION_CALL],
  nxt_distance: (b) => [`_distance(${port(b)})`, Order.FUNCTION_CALL],
  nxt_light: (b) => [f(b, 'LED') === 'lightAmbient' ? `_ambient(${port(b)})` : `color_sensor.reflection(${port(b)})`, Order.FUNCTION_CALL],
  nxt_on_line: (b) => [`(color_sensor.reflection(${port(b)}) < ${Number(ctx.lightThreshold) || 50})`, Order.ATOMIC],
  nxt_color_is: (b) => [`(color_sensor.color(${port(b)}) in (${(COLOR_IDS[f(b, 'COLOR')] ?? [-2]).join(', ')},))`, Order.ATOMIC],
  nxt_timer: () => ['_timer()', Order.FUNCTION_CALL],
  nxt_timer_reset: () => '_reset_timer()\n',

  nxt_wait: (b) => `await runloop.sleep_ms(int((${v(b, 'SECS', '1')}) * 1000))\n`,
  nxt_wait_until: (b) => `while not (${v(b, 'COND', 'False')}):\n${py.INDENT}await runloop.sleep_ms(20)\n`,
  nxt_forever: (b) => `while True:\n${py.statementToCode(b, 'DO')}${py.INDENT}await runloop.sleep_ms(1)\n`,

  nxt_note: (b) => !ctx.speaker ? 'pass  # no speaker on this hub\n' : `await sound.beep(${Math.round(noteToHz(f(b, 'NOTE')))}, int(${v(b, 'MS', '300')}), 100)\n`,
  nxt_tone: (b) => !ctx.speaker ? 'pass  # no speaker on this hub\n' : `await sound.beep(int(${v(b, 'HZ', '440')}), int(${v(b, 'MS', '300')}), 100)\n`,

  // no speech on the hub: the text scrolls over the light matrix
  nxt_say: (b) => (ctx.matrix ? `await light_matrix.write(str(${v(b, 'TEXT', "''")}))\n` : `print(${v(b, 'TEXT', "''")})\n`),
  nxt_print: (b) => `print(${v(b, 'TEXT', "''")})\n`,
  // the 5 × 5 matrix: 25 brightness values, row by row
  nxt_matrix_image: (b) => matrixPy(matrixBits(b.getFieldValue('PIC'))),
  nxt_matrix_draw: (b) => matrixPy(matrixOf(b)),
};

/** The helpers every program starts with (4-space indents; block code uses py.INDENT). */
const prelude = () => `from hub import ${['port', ctx.matrix && 'light_matrix', ctx.speaker && 'sound'].filter(Boolean).join(', ')}
import runloop, motor, motor_pair, color_sensor, distance_sensor, force_sensor, time

# Made with ZiBrick (zibrick.app)
motor_pair.pair(motor_pair.PAIR_1, port.${PORTS[ctx.left] ?? 'A'}, port.${PORTS[ctx.right] ?? 'B'})
_t0 = time.ticks_ms()

def _v(power):
    return int(max(-100, min(100, power)) * 10)

def _tank(left, right):
    if left == 0 and right == 0:
        motor_pair.stop(motor_pair.PAIR_1)
    else:
        motor_pair.move_tank(motor_pair.PAIR_1, _v(left), _v(right))

async def _tank_for(left, right, secs):
    _tank(left, right)
    await runloop.sleep_ms(int(secs * 1000))
    _tank(0, 0)

def _steer(steering, speed):
    s = max(-100, min(100, steering))
    inner = speed * (1 - abs(s) / 50)
    _tank(speed if s >= 0 else inner, speed if s <= 0 else inner)

async def _tank_deg(left, right, degrees):
    if degrees < 0:
        left, right, degrees = -left, -right, -degrees
    if degrees > 0 and (left != 0 or right != 0):
        await motor_pair.move_tank_for_degrees(motor_pair.PAIR_1, int(degrees), _v(left), _v(right))

def _run(p, power):
    if power == 0:
        motor.stop(p)
    else:
        motor.run(p, _v(power))

async def _rotate(p, degrees, power):
    if degrees != 0 and power != 0:
        await motor.run_for_degrees(p, int(degrees), abs(_v(power)))

async def _action(long):
${
  ctx.actionMotor == null
    ? ctx.speaker ? '    await sound.beep(440 if long else 880, 200, 100)' : '    pass'
    : `    for i in range(4 if long else 2):
        await motor.run_for_degrees(port.${PORTS[ctx.actionMotor]}, 90, 800)
        await motor.run_for_degrees(port.${PORTS[ctx.actionMotor]}, -90, 800)`
}

def _distance(p):
    mm = distance_sensor.distance(p)
    return 255 if mm < 0 else round(mm / 10)

def _ambient(p):
    return color_sensor.rgbi(p)[3] * 100 // 1024

def _timer():
    return time.ticks_diff(time.ticks_ms(), _t0) / 1000

def _reset_timer():
    global _t0
    _t0 = time.ticks_ms()

`;

for (const [type, fn] of Object.entries(GENERATORS)) py.forBlock[type] = fn;
// A comment ends at \n only, while Python also ends a line at \r: a comment from a link or a
// file could become a statement on the hub. Strings: Blockly's quote_ leaves \r in them.
const pyPrefixLines = py.prefixLines.bind(py);
py.prefixLines = (text, prefix) => pyPrefixLines(prefix === '# ' ? text.replace(/\r\n?/g, '\n') : text, prefix);
const pyQuote = py.quote_.bind(py);
py.quote_ = (s) => pyQuote(String(s).replace(/\r\n?/g, '\n'));

// Blocks the hub can't run are hidden from its toolbox; if an old program still
// has one, it compiles to nothing instead of failing.
for (const type of Object.keys(Blockly.Blocks)) {
  if (!type.startsWith('nxt_') || py.forBlock[type]) continue;
  py.forBlock[type] = (b) => (b.outputConnection ? ['0', Order.ATOMIC] : `pass  # ${type}: not on this hub\n`);
}

// User functions are coroutines because the blocks inside them await.
for (const type of ['procedures_callnoreturn', 'procedures_callreturn']) {
  const stock = py.forBlock[type];
  py.forBlock[type] = function (block, gen) {
    const out = stock.call(this, block, gen);
    return Array.isArray(out) ? [`(await ${out[0]})`, Order.ATOMIC] : `await ${out}`;
  };
}

// every loop gives the other "when started" stacks a turn
py.INFINITE_LOOP_TRAP = 'await runloop.sleep_ms(1)\n';
py.addReservedWords('port,light_matrix,sound,runloop,motor,motor_pair,color_sensor,distance_sensor,force_sensor,time,main');

/**
 * Compile the workspace to a MicroPython program. Each "when started" stack
 * becomes a coroutine; they run together. `context`: robot ports, the light
 * threshold and what the hub has (matrix, speaker: brick.hub). Returns { code, starts } (starts = number of stacks that run).
 */
export function compilePython(workspace, context = {}) {
  ctx = { ...DEFAULTS, ...context };
  py.init(workspace);
  const hats = [];
  for (const b of workspace.getTopBlocks(true)) {
    if (!b.isEnabled()) continue;
    if (b.type === 'nxt_start') hats.push(b);
    else if (b.type.startsWith('procedures_def')) py.blockToCode(b);
  }
  const vars = Blockly.Variables.allUsedVarModels(workspace).map((m) => py.getVariableName(m.getId()));
  const globals = vars.length ? `${py.INDENT}global ${vars.join(', ')}\n` : '';
  let code = hats.map((b, i) => `async def start_${i + 1}():\n${globals}${body(b, 'DO')}${py.INDENT}_tank(0, 0)\n`).join('\n');
  code = py.finish(code).replace(/^def /gm, 'async def ');
  const run = hats.length ? `\nrunloop.run(${hats.map((_, i) => `start_${i + 1}()`).join(', ')})\n` : '';
  return { code: prelude() + code + run, starts: hats.length };
}
