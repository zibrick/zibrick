import { Blockly, COLORS } from './blocks.js';

// A function: shadow texts are plain values, read from Blockly.Msg of the current language.

const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const t = (v) => ({ shadow: { type: 'text', fields: { TEXT: v } } });
const block = (type, inputs) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}) });

// What a block needs from the brick model (feature or 'sensor:<id>', see lib/bricks).
// Blocks the model can't run are left out of the toolbox; empty categories vanish.
export const BLOCK_NEEDS = {
  nxt_drive: 'motors', nxt_drive_for: 'motors', nxt_turn_for: 'turn', nxt_drive_rot: 'motors', nxt_strafe: 'mecanum', nxt_turn_deg: 'turn', nxt_steer: 'turn', nxt_tracks: 'turn', nxt_stop: 'motors',
  nxt_action: 'motors',
  nxt_motor_on: 'motors', nxt_motor_stop: 'motors', nxt_motor_rotate: 'tacho', nxt_motor_reset: 'tacho', nxt_motor_degrees: 'tacho', nxt_motor_stall: 'stall', nxt_remote_value: 'remote', nxt_with_robot: 'fleet',
  nxt_touch: 'sensor:touch', nxt_distance: 'sensor:ultrasonic', nxt_gyro: 'sensor:gyro', nxt_infrared: 'sensor:infrared', nxt_beacon: 'sensor:irBeacon', nxt_beacon_seen: 'sensor:irBeacon', nxt_ir_button: 'sensor:irRemote', nxt_light: 'sensor:lightActive', nxt_on_line: 'sensor:lightActive',
  nxt_sound_level: 'sensor:soundDb', nxt_color_is: 'sensor:colorFull',
  nxt_battery: 'battery',
  nxt_tone: 'tone', nxt_note: 'tone', nxt_sound_file: 'soundFiles', nxt_play_sound: 'sounds', nxt_play_clip: 'phone',
  nxt_mail_send: 'mailbox', nxt_mail_read: 'mailbox',
  nxt_screen_picture: 'display', nxt_screen_line: 'display', nxt_screen_circle: 'display', nxt_screen_dot: 'display', nxt_screen_clear: 'display',
  nxt_matrix_image: 'matrix', nxt_matrix_draw: 'matrix',
};

/**
 * Full toolbox, or with `icons` a simplified one for children who can't read yet.
 * `can(need)`: the brick model's capabilities (default: everything).
 * `color: false` hides the color sensor block (kits without that sensor).
 */
export const toolbox = ({ icons = false, color = true, can = () => true, compact = false } = {}) => {
  const tb = filterBlocks(icons ? iconsToolbox() : fullToolbox(), (type) => (color || type !== 'nxt_color_is') && can(BLOCK_NEEDS[type]));
  return compact ? compactNames(tb) : tb;
};

// A narrow phone: categories show only an icon, so the column is narrow and the blocks get the
// width. The category's id is its message key: the full name goes into the row's title
// (categoryTitles in BlocksPanel).
export const CATEGORY_ICONS = {
  NXT_CAT_MOVE: '🚗', NXT_CAT_MOTORS: '⚙️', NXT_CAT_SENSORS: '👀', NXT_CAT_CONTROL: '🔁', NXT_CAT_SOUND: '🎵',
  NXT_CAT_MESSAGES: '💬', NXT_CAT_LOGIC: '⚖️', NXT_CAT_MATH: '🔢', NXT_CAT_TEXT: '🔤', NXT_CAT_VARIABLES: '📦',
  NXT_CAT_FUNCTIONS: '🧩',
};
function compactNames(tb) {
  for (const c of tb.contents) {
    const key = /^%\{BKY_(\w+)\}$/.exec(c.name ?? '')?.[1];
    if (!key || !CATEGORY_ICONS[key]) continue;
    c.name = CATEGORY_ICONS[key];
    c.toolboxitemid = key;
  }
  return tb;
}

/** Keep blocks whose type passes `keep` (also the blocks nested in their inputs); drop emptied categories. */
function filterBlocks(tb, keep) {
  const ok = (b) => keep(b.type) && Object.values(b.inputs ?? {}).every((i) => !i.block || ok(i.block));
  tb.contents = tb.contents.filter((c) => {
    if (!c.contents) return true; // dynamic categories (variables, functions)
    c.contents = c.contents.filter((b) => b.kind !== 'block' || ok(b));
    return c.contents.length > 0;
  });
  return tb;
}

const fullToolbox = () => ({
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MOVE}', colour: COLORS.move,
      contents: [
        block('nxt_start'),
        block('nxt_drive_for', { SPEED: n(50), SECS: n(1) }),
        block('nxt_turn_for', { SPEED: n(50), SECS: n(0.5) }),
        block('nxt_drive_rot', { ROT: n(2), SPEED: n(50) }),
        block('nxt_strafe', { ROT: n(1), SPEED: n(50) }),
        block('nxt_turn_deg', { ANGLE: n(90), SPEED: n(50) }),
        block('nxt_steer', { STEERING: n(30), SPEED: n(50) }),
        block('nxt_drive', { SPEED: n(50) }),
        block('nxt_tracks', { LEFT: n(50), RIGHT: n(-50) }),
        block('nxt_stop'),
        block('nxt_action'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MOTORS}', colour: COLORS.motor,
      contents: [
        block('nxt_motor_rotate', { DEG: n(360), POWER: n(75) }),
        block('nxt_motor_on', { POWER: n(75) }),
        block('nxt_motor_stall', { POWER: n(30) }),
        block('nxt_motor_stop'),
        block('nxt_motor_reset'),
        block('nxt_motor_degrees'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_SENSORS}', colour: COLORS.sensor,
      contents: [
        block('nxt_touch'),
        block('nxt_distance'),
        block('nxt_gyro'),
        block('nxt_infrared'),
        block('nxt_beacon'),
        block('nxt_beacon_seen'),
        block('nxt_ir_button'),
        block('nxt_on_line'),
        block('nxt_light'),
        block('nxt_color_is'),
        block('nxt_sound_level'),
        block('nxt_battery'),
        block('nxt_timer'),
        block('nxt_timer_reset'),
        block('nxt_remote_value'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_CONTROL}', colour: COLORS.control,
      contents: [
        block('nxt_wait', { SECS: n(1) }),
        block('nxt_wait_until'),
        block('nxt_forever'),
        block('controls_repeat_ext', { TIMES: n(4) }),
        block('controls_if'),
        { kind: 'block', type: 'controls_if', extraState: { hasElse: true } },
        block('controls_whileUntil'),
        block('controls_for', { FROM: n(1), TO: n(10), BY: n(1) }),
        block('controls_flow_statements'),
        block('nxt_with_robot'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_SOUND}', colour: COLORS.sound,
      contents: [
        block('nxt_note', { MS: n(300) }),
        block('nxt_tone', { HZ: n(440), MS: n(300) }),
        block('nxt_play_sound', { N: n(1) }),
        block('nxt_sound_file'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MESSAGES}', colour: COLORS.talk,
      contents: [
        block('nxt_say', { TEXT: t(Blockly.Msg.NXT_HELLO) }),
        block('nxt_print', { TEXT: t(Blockly.Msg.NXT_HELLO) }),
        block('nxt_screen_picture'),
        block('nxt_screen_line', { X1: n(0), Y1: n(0), X2: n(99), Y2: n(63) }),
        block('nxt_screen_circle', { X: n(50), Y: n(32), R: n(20) }),
        block('nxt_screen_dot', { X: n(50), Y: n(32) }),
        block('nxt_screen_clear'),
        block('nxt_matrix_image'),
        block('nxt_matrix_draw'),
        block('nxt_mail_send', { TEXT: t('go') }),
        block('nxt_mail_read'),
      ],
    },
    { kind: 'sep' },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_LOGIC}', categorystyle: 'logic_category',
      contents: [
        block('logic_compare', { A: n(0), B: n(0) }),
        block('logic_operation'),
        block('logic_negate'),
        block('logic_boolean'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MATH}', categorystyle: 'math_category',
      contents: [
        block('math_number'),
        block('math_arithmetic', { A: n(1), B: n(1) }),
        block('math_random_int', { FROM: n(1), TO: n(100) }),
        block('math_single', { NUM: n(9) }),
        block('math_round', { NUM: n(3.1) }),
        block('math_modulo', { DIVIDEND: n(64), DIVISOR: n(10) }),
        block('math_constrain', { VALUE: n(50), LOW: n(-100), HIGH: n(100) }),
        block('math_number_property', { NUMBER_TO_CHECK: n(0) }),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_TEXT}', categorystyle: 'text_category',
      contents: [block('text'), block('text_join'), block('text_length', { VALUE: t('abc') })],
    },
    { kind: 'category', name: '%{BKY_NXT_CAT_VARIABLES}', categorystyle: 'variable_category', custom: 'VARIABLE' },
    { kind: 'category', name: '%{BKY_NXT_CAT_FUNCTIONS}', categorystyle: 'procedure_category', custom: 'PROCEDURE' },
  ],
});

// Only blocks that make sense without reading: no math, text, variables, functions.
const iconsToolbox = () => ({
  kind: 'categoryToolbox',
  contents: [
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MOVE}', colour: COLORS.move,
      contents: [
        block('nxt_start'),
        block('nxt_drive_for', { SPEED: n(50), SECS: n(1) }),
        block('nxt_turn_for', { SPEED: n(50), SECS: n(0.5) }),
        block('nxt_drive_rot', { ROT: n(2), SPEED: n(50) }),
        block('nxt_strafe', { ROT: n(1), SPEED: n(50) }),
        block('nxt_turn_deg', { ANGLE: n(90), SPEED: n(50) }),
        block('nxt_drive', { SPEED: n(50) }),
        block('nxt_stop'),
        block('nxt_action'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_MOTORS}', colour: COLORS.motor,
      contents: [
        block('nxt_motor_rotate', { DEG: n(360), POWER: n(75) }),
        block('nxt_motor_on', { POWER: n(75) }),
        block('nxt_motor_stop'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_SENSORS}', colour: COLORS.sensor,
      contents: [
        block('nxt_touch'),
        block('nxt_on_line'),
        block('nxt_color_is'),
        // "closer than 20 cm" ready to drop into "wait until" / "if"
        { ...block('logic_compare', { A: { block: { type: 'nxt_distance' } }, B: n(20) }), fields: { OP: 'LT' } },
        block('nxt_distance'),
        block('nxt_gyro'),
        block('nxt_infrared'),
        block('nxt_beacon'),
        block('nxt_beacon_seen'),
        block('nxt_ir_button'),
        block('nxt_light'),
        block('nxt_sound_level'),
        block('math_number'),
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_CONTROL}', colour: COLORS.control,
      contents: [
        block('nxt_wait', { SECS: n(1) }),
        block('nxt_wait_until', { COND: { block: { type: 'nxt_touch' } } }),
        block('controls_repeat_ext', { TIMES: n(4) }),
        block('nxt_forever'),
        block('controls_if', { IF0: { block: { type: 'nxt_touch' } } }),
        { kind: 'block', type: 'controls_if', extraState: { hasElse: true }, inputs: { IF0: { block: { type: 'nxt_touch' } } } },
      ],
    },
    {
      kind: 'category', name: '%{BKY_NXT_CAT_SOUND}', colour: COLORS.sound,
      contents: [
        block('nxt_note', { MS: n(300) }),
        block('nxt_tone', { HZ: n(440), MS: n(300) }),
        block('nxt_play_sound', { N: n(1) }),
        block('nxt_say', { TEXT: t(Blockly.Msg.NXT_HELLO) }),
        block('nxt_screen_picture'),
        block('nxt_matrix_image'),
      ],
    },
  ],
});
