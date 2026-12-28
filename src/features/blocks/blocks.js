// NXT blocks for Blockly and their JavaScript generators.
// Every NXT block compiles to `await api.something(...)`; the runtime
// (runtime.js) implements api against the Pinia stores.
//
// To add a block: push a definition to BLOCKS (Blockly JSON format), add a
// generator to GENERATORS, put it in the toolbox (toolbox.js), and implement
// the api method in runtime.js.
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import { javascriptGenerator, Order } from 'blockly/javascript';

// Block texts are message references (%{BKY_NXT_...}) resolved when a block is
// created; the messages live in src/i18n/<lang>/blockly.js.
// Call applyBlocklyLocale() before creating a workspace.
import { LANGUAGES } from '@/i18n/index.js';
import { isClip } from '@/lib/clip.js';
import { normVoice } from '@/lib/voiceFx.js';
import { PICTURE_IDS, PICTURE_EMOJI, matrixBits } from '@/lib/lcd.js';

/** The 25 checkboxes of a "draw on the matrix" block as bits (bit 0 top left). */
export const matrixOf = (b) => Array.from({ length: 25 }, (_, i) => (b.getFieldValue(`P${i}`) === 'TRUE' ? 1 << i : 0)).reduce((a, x) => a | x, 0) >>> 0;

export async function applyBlocklyLocale(code, { icons = false } = {}) {
  const lang = LANGUAGES[code] ?? LANGUAGES.en;
  const [core, own] = await Promise.all([lang.blocklyCore(), lang.blockly()]);
  Blockly.setLocale(core.default ?? core);
  Object.assign(Blockly.Msg, own.default);
  if (icons) Object.assign(Blockly.Msg, (await import('@/i18n/icons.js')).default);
}

// Scratch-like hues, darkened so the white block text has >= 4.5:1 contrast
// (the original Scratch shades are 1.7–3.3:1, the yellow hat was unreadable).
export const COLORS = {
  event: '#8f6d00',
  move: '#2b6fd8',
  motor: '#5254c4',
  sensor: '#1f7fa6',
  sound: '#b03fb0',
  control: '#b35900',
  talk: '#338733',
};

// Same treatment for Blockly's standard categories (Classic theme shades are 2.9–4.1:1).
const READABLE_STYLES = {
  logic_blocks: '#567a9d',
  loop_blocks: '#488348',
  math_blocks: '#5b67a5',
  text_blocks: '#47816d',
  list_blocks: '#745ba5',
  colour_blocks: '#9a6c54',
  variable_blocks: '#a55b80',
  variable_dynamic_blocks: '#a55b99',
  procedure_blocks: '#995ba5',
};
const blockStyles = Object.fromEntries(Object.entries(READABLE_STYLES).map(([k, c]) => [k, { colourPrimary: c }]));
const categoryStyles = Object.fromEntries(
  Object.entries(READABLE_STYLES).map(([k, c]) => [k.replace('_blocks', '_category'), { colour: c }]),
);
export const lightTheme = Blockly.Theme.defineTheme('nxt-light', {
  name: 'nxt-light',
  base: Blockly.Themes.Classic,
  blockStyles,
  categoryStyles,
});

// port dropdowns follow the selected brick model (setBlockPorts, called by BlocksPanel)
const ports = { motor: [['A', '0'], ['B', '1'], ['C', '2']], sensor: [['1', '0'], ['2', '1'], ['3', '2'], ['4', '3']] };
export function setBlockPorts({ motorPorts, sensorPorts, portNames, usualSensorPorts }) {
  ports.motor = motorPorts.map((name, i) => [name, String(i)]);
  ports.usual = usualSensorPorts ?? {};
  if (sensorPorts) ports.sensor = Array.from({ length: sensorPorts }, (_, i) => [portNames?.[i] ?? String(i + 1), String(i)]);
}
const MOTOR_OPTS = () => ports.motor;
/** Sensor ports with the usual port of that sensor first (the default of a new block). */
const sensorOpts = (usual) => () => {
  const port = ports.usual?.[usual] ?? usual; // the model may plug that sensor elsewhere
  const first = ports.sensor.find((o) => o[1] === String(port)) ?? ports.sensor[0];
  return [first, ...ports.sensor.filter((o) => o !== first)];
};
const NOTE_OPTS = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5', 'C6'].map((n) => [
  `%{BKY_NXT_NOTE_${n[0]}} ${n[1]}`,
  n,
]);
export const COLOR_OPTS = [
  ['%{BKY_NXT_COLOR_BLACK}', '1'],
  ['%{BKY_NXT_COLOR_BLUE}', '2'],
  ['%{BKY_NXT_COLOR_GREEN}', '3'],
  ['%{BKY_NXT_COLOR_YELLOW}', '4'],
  ['%{BKY_NXT_COLOR_RED}', '5'],
  ['%{BKY_NXT_COLOR_WHITE}', '6'],
];

const num = (name, check = 'Number') => ({ type: 'input_value', name, check });

const BLOCKS = [
  // ---- events ----
  {
    type: 'nxt_start',
    message0: '%{BKY_NXT_START}',
    message1: '%1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    colour: COLORS.event,
    tooltip: '%{BKY_NXT_START_TOOLTIP}',
    style: { hat: 'cap' },
  },

  // ---- movement ----
  {
    type: 'nxt_drive',
    message0: '%{BKY_NXT_DRIVE}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_FORWARD}', '1'], ['%{BKY_NXT_BACKWARD}', '-1']] }, num('SPEED')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_DRIVE_TOOLTIP}',
  },
  {
    type: 'nxt_drive_for',
    message0: '%{BKY_NXT_DRIVE_FOR}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_FORWARD}', '1'], ['%{BKY_NXT_BACKWARD}', '-1']] }, num('SPEED'), num('SECS')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_DRIVE_FOR_TOOLTIP}',
  },
  {
    type: 'nxt_turn_for',
    message0: '%{BKY_NXT_TURN_FOR}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_LEFT}', '-1'], ['%{BKY_NXT_RIGHT}', '1']] }, num('SPEED'), num('SECS')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_TURN_FOR_TOOLTIP}',
  },
  // by distance and angle: exact with rotation sensors (the wheels' degrees),
  // estimated from time on models without them
  {
    type: 'nxt_drive_rot',
    message0: '%{BKY_NXT_DRIVE_ROT}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_FORWARD}', '1'], ['%{BKY_NXT_BACKWARD}', '-1']] }, num('ROT'), num('SPEED')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_DRIVE_ROT_TOOLTIP}',
  },
  // mecanum wheels: sideways, the robot keeps facing the same way
  {
    type: 'nxt_strafe',
    message0: '%{BKY_NXT_STRAFE}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_LEFT}', '-1'], ['%{BKY_NXT_RIGHT}', '1']] }, num('ROT'), num('SPEED')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_STRAFE_TOOLTIP}',
  },
  {
    type: 'nxt_turn_deg',
    message0: '%{BKY_NXT_TURN_DEG}',
    args0: [{ type: 'field_dropdown', name: 'DIR', options: [['%{BKY_NXT_LEFT}', '-1'], ['%{BKY_NXT_RIGHT}', '1']] }, num('ANGLE'), num('SPEED')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_TURN_DEG_TOOLTIP}',
  },
  // steering like the SPIKE / EV3 apps: 0 straight, ±50 one wheel stands, ±100 spin on the spot
  {
    type: 'nxt_steer',
    message0: '%{BKY_NXT_STEER}',
    args0: [num('STEERING'), num('SPEED')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_STEER_TOOLTIP}',
  },
  // a block of an imported LEGO program that ZiBrick has no counterpart for: does nothing
  {
    type: 'lego_unknown',
    message0: '%{BKY_LEGO_UNKNOWN}',
    args0: [{ type: 'field_label_serializable', name: 'OP', text: '' }],
    previousStatement: null, nextStatement: null, colour: '#5b5b66',
    tooltip: '%{BKY_LEGO_UNKNOWN_TOOLTIP}',
  },
  {
    type: 'nxt_tracks',
    message0: '%{BKY_NXT_TRACKS}',
    args0: [num('LEFT'), num('RIGHT')],
    previousStatement: null, nextStatement: null, colour: COLORS.move, inputsInline: true,
    tooltip: '%{BKY_NXT_TRACKS_TOOLTIP}',
  },
  {
    type: 'nxt_stop',
    message0: '%{BKY_NXT_STOP}',
    previousStatement: null, nextStatement: null, colour: COLORS.move,
  },
  {
    type: 'nxt_action',
    message0: '%{BKY_NXT_ACTION}',
    args0: [{ type: 'field_dropdown', name: 'LONG', options: [['%{BKY_NXT_SHORT}', 'false'], ['%{BKY_NXT_LONG}', 'true']] }],
    previousStatement: null, nextStatement: null, colour: COLORS.move,
    tooltip: '%{BKY_NXT_ACTION_TOOLTIP}',
  },

  // ---- motors ----
  {
    type: 'nxt_motor_on',
    message0: '%{BKY_NXT_MOTOR_ON}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }, num('POWER')],
    previousStatement: null, nextStatement: null, colour: COLORS.motor, inputsInline: true,
  },
  {
    type: 'nxt_motor_rotate',
    message0: '%{BKY_NXT_MOTOR_ROTATE}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }, num('DEG'), num('POWER')],
    previousStatement: null, nextStatement: null, colour: COLORS.motor, inputsInline: true,
    tooltip: '%{BKY_NXT_MOTOR_ROTATE_TOOLTIP}',
  },
  {
    type: 'nxt_motor_stall',
    message0: '%{BKY_NXT_MOTOR_STALL}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }, num('POWER')],
    previousStatement: null, nextStatement: null, colour: COLORS.motor, inputsInline: true,
    tooltip: '%{BKY_NXT_MOTOR_STALL_TOOLTIP}',
  },
  {
    type: 'nxt_motor_stop',
    message0: '%{BKY_NXT_MOTOR_STOP}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }],
    previousStatement: null, nextStatement: null, colour: COLORS.motor,
  },
  {
    type: 'nxt_motor_reset',
    message0: '%{BKY_NXT_MOTOR_RESET}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }],
    previousStatement: null, nextStatement: null, colour: COLORS.motor,
  },
  {
    type: 'nxt_motor_degrees',
    message0: '%{BKY_NXT_MOTOR_DEGREES}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: MOTOR_OPTS }],
    output: 'Number', colour: COLORS.motor,
  },

  // ---- sensors ----
  {
    type: 'nxt_touch',
    message0: '%{BKY_NXT_TOUCH}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(0) }],
    output: 'Boolean', colour: COLORS.sensor,
  },
  {
    type: 'nxt_distance',
    message0: '%{BKY_NXT_DISTANCE}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(3) }],
    output: 'Number', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_DISTANCE_TOOLTIP}',
  },
  {
    type: 'nxt_gyro',
    message0: '%{BKY_NXT_GYRO}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(1) }],
    output: 'Number', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_GYRO_TOOLTIP}',
  },
  {
    type: 'nxt_infrared',
    message0: '%{BKY_NXT_INFRARED}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(3) }],
    output: 'Number', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_INFRARED_TOOLTIP}',
  },
  // the EV3 IR sensor with the beacon (45508): direction / distance, seen, its buttons
  {
    type: 'nxt_beacon',
    message0: '%{BKY_NXT_BEACON}',
    args0: [
      { type: 'field_dropdown', name: 'WHAT', options: [['%{BKY_NXT_BEACON_HEADING}', 'heading'], ['%{BKY_NXT_BEACON_DISTANCE}', 'distance']] },
      { type: 'field_dropdown', name: 'CH', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] },
      { type: 'field_dropdown', name: 'PORT', options: sensorOpts(3) },
    ],
    output: 'Number', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_BEACON_TOOLTIP}',
  },
  {
    type: 'nxt_beacon_seen',
    message0: '%{BKY_NXT_BEACON_SEEN}',
    args0: [
      { type: 'field_dropdown', name: 'CH', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] },
      { type: 'field_dropdown', name: 'PORT', options: sensorOpts(3) },
    ],
    output: 'Boolean', colour: COLORS.sensor,
  },
  {
    type: 'nxt_ir_button',
    message0: '%{BKY_NXT_IR_BUTTON}',
    args0: [
      { type: 'field_dropdown', name: 'BUTTON', options: [['%{BKY_NXT_IR_RED_UP}', 'redUp'], ['%{BKY_NXT_IR_RED_DOWN}', 'redDown'], ['%{BKY_NXT_IR_BLUE_UP}', 'blueUp'], ['%{BKY_NXT_IR_BLUE_DOWN}', 'blueDown'], ['%{BKY_NXT_IR_BEACON}', 'beacon']] },
      { type: 'field_dropdown', name: 'CH', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] },
      { type: 'field_dropdown', name: 'PORT', options: sensorOpts(3) },
    ],
    output: 'Boolean', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_IR_BUTTON_TOOLTIP}',
  },
  {
    type: 'nxt_light',
    message0: '%{BKY_NXT_LIGHT}',
    args0: [
      { type: 'field_dropdown', name: 'PORT', options: sensorOpts(2) },
      { type: 'field_dropdown', name: 'LED', options: [['%{BKY_NXT_ON}', 'lightActive'], ['%{BKY_NXT_OFF}', 'lightAmbient']] },
    ],
    output: 'Number', colour: COLORS.sensor,
  },
  {
    type: 'nxt_on_line',
    message0: '%{BKY_NXT_ON_LINE}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(2) }],
    output: 'Boolean', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_ON_LINE_TOOLTIP}',
  },
  {
    type: 'nxt_sound_level',
    message0: '%{BKY_NXT_SOUND_LEVEL}',
    args0: [{ type: 'field_dropdown', name: 'PORT', options: sensorOpts(1) }],
    output: 'Number', colour: COLORS.sensor,
  },
  {
    type: 'nxt_color_is',
    message0: '%{BKY_NXT_COLOR_IS}',
    args0: [
      { type: 'field_dropdown', name: 'PORT', options: sensorOpts(2) },
      { type: 'field_dropdown', name: 'COLOR', options: COLOR_OPTS },
    ],
    output: 'Boolean', colour: COLORS.sensor,
    tooltip: '%{BKY_NXT_COLOR_IS_TOOLTIP}',
  },
  {
    type: 'nxt_battery',
    message0: '%{BKY_NXT_BATTERY}',
    output: 'Number', colour: COLORS.sensor,
  },
  {
    type: 'nxt_timer',
    message0: '%{BKY_NXT_TIMER}',
    output: 'Number', colour: COLORS.sensor,
  },
  {
    type: 'nxt_timer_reset',
    message0: '%{BKY_NXT_TIMER_RESET}',
    previousStatement: null, nextStatement: null, colour: COLORS.sensor,
  },

  // ---- control ----
  {
    type: 'nxt_wait',
    message0: '%{BKY_NXT_WAIT}',
    args0: [num('SECS')],
    previousStatement: null, nextStatement: null, colour: COLORS.control, inputsInline: true,
  },
  {
    type: 'nxt_wait_until',
    message0: '%{BKY_NXT_WAIT_UNTIL}',
    args0: [num('COND', 'Boolean')],
    previousStatement: null, nextStatement: null, colour: COLORS.control,
  },
  {
    type: 'nxt_forever',
    message0: '%{BKY_NXT_FOREVER}',
    message1: '%1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    previousStatement: null, colour: COLORS.control,
  },
  {
    // several robots (stores/fleet.js): the blocks inside work with robot N instead of the one
    // the program runs on
    type: 'nxt_with_robot',
    message0: '%{BKY_NXT_WITH_ROBOT}',
    args0: [{ type: 'field_dropdown', name: 'ROBOT', options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] }],
    message1: '%1',
    args1: [{ type: 'input_statement', name: 'DO' }],
    previousStatement: null, nextStatement: null, colour: COLORS.control,
    tooltip: '%{BKY_NXT_WITH_ROBOT_TOOLTIP}',
  },

  // ---- sound ----
  {
    type: 'nxt_note',
    message0: '%{BKY_NXT_NOTE}',
    args0: [{ type: 'field_dropdown', name: 'NOTE', options: NOTE_OPTS }, num('MS')],
    previousStatement: null, nextStatement: null, colour: COLORS.sound, inputsInline: true,
  },
  {
    type: 'nxt_tone',
    message0: '%{BKY_NXT_TONE}',
    args0: [num('HZ'), num('MS')],
    previousStatement: null, nextStatement: null, colour: COLORS.sound, inputsInline: true,
  },
  {
    type: 'nxt_play_sound',
    message0: '%{BKY_NXT_PLAY_SOUND}',
    args0: [num('N')],
    previousStatement: null, nextStatement: null, colour: COLORS.sound, inputsInline: true,
  },
  // a recorded sound: the audio lives in the block's `data` (made by the "my sound" tile)
  {
    type: 'nxt_play_clip',
    message0: '%{BKY_NXT_PLAY_CLIP}',
    previousStatement: null, nextStatement: null, colour: COLORS.sound,
  },
  {
    type: 'nxt_sound_file',
    message0: '%{BKY_NXT_SOUND_FILE}',
    args0: [{ type: 'field_input', name: 'FILE', text: 'Hello.rso' }],
    previousStatement: null, nextStatement: null, colour: COLORS.sound,
  },

  // ---- talk ----
  {
    type: 'nxt_say',
    message0: '%{BKY_NXT_SAY}',
    args0: [{ type: 'input_value', name: 'TEXT' }],
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
    tooltip: '%{BKY_NXT_SAY_TOOLTIP}',
  },
  {
    type: 'nxt_print',
    message0: '%{BKY_NXT_PRINT}',
    args0: [{ type: 'input_value', name: 'TEXT' }],
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
  },
  // ---- the brick's screen (NXT, EV3) and the hub's 5 × 5 light matrix (SPIKE Prime)
  {
    type: 'nxt_screen_picture',
    message0: '%{BKY_NXT_SCREEN_PICTURE}',
    args0: [{ type: 'field_dropdown', name: 'PIC', options: PICTURE_IDS.map((id) => [PICTURE_EMOJI[id], id]) }],
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
  },
  {
    type: 'nxt_screen_line',
    message0: '%{BKY_NXT_SCREEN_LINE}',
    args0: [num('X1'), num('Y1'), num('X2'), num('Y2')],
    inputsInline: true,
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
    tooltip: '%{BKY_NXT_SCREEN_TOOLTIP}',
  },
  {
    type: 'nxt_screen_circle',
    message0: '%{BKY_NXT_SCREEN_CIRCLE}',
    args0: [num('X'), num('Y'), num('R')],
    inputsInline: true,
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
    tooltip: '%{BKY_NXT_SCREEN_TOOLTIP}',
  },
  {
    type: 'nxt_screen_dot',
    message0: '%{BKY_NXT_SCREEN_DOT}',
    args0: [num('X'), num('Y')],
    inputsInline: true,
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
    tooltip: '%{BKY_NXT_SCREEN_TOOLTIP}',
  },
  {
    type: 'nxt_screen_clear',
    message0: '%{BKY_NXT_SCREEN_CLEAR}',
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
  },
  {
    type: 'nxt_matrix_image',
    message0: '%{BKY_NXT_MATRIX_IMAGE}',
    args0: [{ type: 'field_dropdown', name: 'PIC', options: PICTURE_IDS.map((id) => [PICTURE_EMOJI[id], id]) }],
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
  },
  {
    type: 'nxt_matrix_draw',
    message0: '%{BKY_NXT_MATRIX_DRAW}',
    ...Object.fromEntries(
      [0, 1, 2, 3, 4].flatMap((r) => [
        [`message${r + 1}`, '%1 %2 %3 %4 %5'],
        [`args${r + 1}`, [0, 1, 2, 3, 4].map((c) => ({ type: 'field_checkbox', name: `P${r * 5 + c}`, checked: false }))],
      ]),
    ),
    previousStatement: null, nextStatement: null, colour: COLORS.talk,
    tooltip: '%{BKY_NXT_MATRIX_TOOLTIP}',
  },
  {
    type: 'nxt_mail_send',
    message0: '%{BKY_NXT_MAIL_SEND}',
    args0: [{ type: 'field_number', name: 'BOX', value: 1, min: 1, max: 10, precision: 1 }, { type: 'input_value', name: 'TEXT' }],
    previousStatement: null, nextStatement: null, colour: COLORS.talk, inputsInline: true,
  },
  {
    type: 'nxt_mail_read',
    message0: '%{BKY_NXT_MAIL_READ}',
    args0: [{ type: 'field_number', name: 'BOX', value: 11, min: 11, max: 20, precision: 1 }],
    output: 'String', colour: COLORS.talk,
    tooltip: '%{BKY_NXT_MAIL_READ_TOOLTIP}',
  },
];

Blockly.common.defineBlocksWithJsonArray(BLOCKS);

// "my sound" keeps its voice (pitch, speed, robot, echo: lib/voiceFx.js) next to the recording
Object.assign(Blockly.Blocks.nxt_play_clip, {
  saveExtraState() {
    return this.voice_ ? { voice: this.voice_ } : null;
  },
  loadExtraState(state) {
    this.voice_ = normVoice(state?.voice);
  },
});

// ---- "My remote" parameters: a slider or button with a name gives its value to programs ----
let remoteParams = () => [];
/** Where the names come from (the remote's current scheme; set by the Programs tab). */
export function setRemoteParams(fn) {
  remoteParams = fn;
}
// a dropdown that keeps any name, also one the remote doesn't have (yet, or any more): the
// program stays as written and reads null… 0 until a control with that name is back
class FieldParam extends Blockly.FieldDropdown {
  constructor() {
    super(function () {
      const names = [...new Set([...remoteParams(), this.kept, this.getValue?.()].filter(Boolean))];
      return names.length ? names.map((n) => [n, n]) : [[Blockly.Msg.NXT_REMOTE_NONE || '—', '']];
    });
  }
  doClassValidation_(v) {
    if (typeof v !== 'string') return null;
    this.kept = v;
    return v;
  }
  doValueUpdate_(v) {
    this.getOptions(false); // the cached options may not have this name yet
    super.doValueUpdate_(v);
  }
}
Blockly.Blocks.nxt_remote_value = {
  init() {
    this.appendDummyInput().appendField(Blockly.Msg.NXT_REMOTE_VALUE || 'remote').appendField(new FieldParam(), 'NAME');
    this.setOutput(true, 'Number');
    this.setColour(COLORS.sensor);
    this.setTooltip(Blockly.Msg.NXT_REMOTE_VALUE_TOOLTIP || '');
  },
};

// ---- generators ----
const g = javascriptGenerator;
const val = (b, name, fallback = '0') => g.valueToCode(b, name, Order.NONE) || fallback;
const f = (b, name) => b.getFieldValue(name);
const str = (s) => g.quote_(String(s));

const GENERATORS = {
  nxt_start: (b) => `api.hat(async () => {\n${g.statementToCode(b, 'DO')}});\n`,

  nxt_drive: (b) => `await api.drive(${f(b, 'DIR')} * (${val(b, 'SPEED', '50')}));\n`,
  nxt_drive_for: (b) => `await api.driveFor(${f(b, 'DIR')} * (${val(b, 'SPEED', '50')}), ${val(b, 'SECS', '1')});\n`,
  nxt_turn_for: (b) => `await api.turnFor(${f(b, 'DIR')} * (${val(b, 'SPEED', '50')}), ${val(b, 'SECS', '1')});\n`,
  nxt_strafe: (b) => `await api.strafeRot(${Number(f(b, 'DIR')) < 0 ? -1 : 1}, ${val(b, 'SPEED', '50')}, ${val(b, 'ROT', '1')});\n`,
  nxt_drive_rot: (b) => `await api.driveRot(${f(b, 'DIR')} * (${val(b, 'SPEED', '50')}), ${val(b, 'ROT', '1')});\n`,
  nxt_turn_deg: (b) => `await api.turnDeg(${f(b, 'DIR')} * (${val(b, 'SPEED', '50')}), ${val(b, 'ANGLE', '90')});\n`,
  nxt_steer: (b) => `await api.steer(${val(b, 'STEERING', '0')}, ${val(b, 'SPEED', '50')});\n`,
  lego_unknown: (b) => `// not imported: ${String(f(b, 'OP')).replace(/[^\w-]/g, '')}\n`,
  nxt_tracks: (b) => `await api.tracks(${val(b, 'LEFT')}, ${val(b, 'RIGHT')});\n`,
  nxt_stop: () => 'await api.stop();\n',
  nxt_action: (b) => `await api.action(${f(b, 'LONG')});\n`,

  nxt_motor_on: (b) => `await api.motor(${f(b, 'PORT')}, ${val(b, 'POWER', '75')});\n`,
  nxt_motor_rotate: (b) => `await api.rotate(${f(b, 'PORT')}, ${val(b, 'DEG', '360')}, ${val(b, 'POWER', '75')});\n`,
  nxt_motor_stall: (b) => `await api.untilStalled(${f(b, 'PORT')}, ${val(b, 'POWER', '30')});\n`,
  nxt_motor_stop: (b) => `await api.motor(${f(b, 'PORT')}, 0);\n`,
  nxt_motor_reset: (b) => `await api.resetMotor(${f(b, 'PORT')});\n`,
  nxt_motor_degrees: (b) => [`(await api.motorDegrees(${f(b, 'PORT')}))`, Order.AWAIT],

  nxt_touch: (b) => [`(await api.touch(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_distance: (b) => [`(await api.distance(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_gyro: (b) => [`(await api.gyro(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_infrared: (b) => [`(await api.infrared(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_beacon: (b) => [`(await api.beacon(${f(b, 'PORT')}, ${Number(f(b, 'CH'))}, ${str(f(b, 'WHAT'))}))`, Order.AWAIT],
  nxt_beacon_seen: (b) => [`(await api.beaconSeen(${f(b, 'PORT')}, ${Number(f(b, 'CH'))}))`, Order.AWAIT],
  nxt_ir_button: (b) => [`(await api.irButton(${f(b, 'PORT')}, ${Number(f(b, 'CH'))}, ${str(f(b, 'BUTTON'))}))`, Order.AWAIT],
  nxt_on_line: (b) => [`(await api.onLine(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_light: (b) => [`(await api.light(${f(b, 'PORT')}, ${str(f(b, 'LED'))}))`, Order.AWAIT],
  nxt_sound_level: (b) => [`(await api.soundLevel(${f(b, 'PORT')}))`, Order.AWAIT],
  nxt_color_is: (b) => [`((await api.color(${f(b, 'PORT')})) === ${f(b, 'COLOR')})`, Order.EQUALITY],
  nxt_battery: () => ['(await api.battery())', Order.AWAIT],
  nxt_remote_value: (b) => [`api.remote(${str(f(b, 'NAME'))})`, Order.FUNCTION_CALL],
  nxt_timer: () => ['api.timer()', Order.FUNCTION_CALL],
  nxt_timer_reset: () => 'api.resetTimer();\n',

  nxt_wait: (b) => `await api.wait(${val(b, 'SECS', '1')});\n`,
  nxt_wait_until: (b) => `while (!(${val(b, 'COND', 'false')})) {\n  await api.tick(20);\n}\n`,
  nxt_forever: (b) => `while (true) {\n${g.statementToCode(b, 'DO')}  await api.tick();\n}\n`,
  // the blocks inside see `api` of robot N (the parameter hides the program's own)
  nxt_with_robot: (b) => `await api.withRobot(${Number(f(b, 'ROBOT')) || 1}, async (api) => {\n${g.statementToCode(b, 'DO')}});\n`,

  nxt_note: (b) => `await api.note(${str(f(b, 'NOTE'))}, ${val(b, 'MS', '300')});\n`,
  nxt_tone: (b) => `await api.tone(${val(b, 'HZ', '440')}, ${val(b, 'MS', '300')});\n`,
  nxt_play_sound: (b) => `await api.playSound(${val(b, 'N', '1')});\n`,
  nxt_play_clip: (b) => {
    if (!isClip(b.data)) return '';
    const v = normVoice(b.voice_);
    return `await api.playClip(${str(b.data)}${v ? ', ' + JSON.stringify(v) : ''});\n`;
  },
  nxt_sound_file: (b) => `await api.soundFile(${str(f(b, 'FILE'))});\n`,

  nxt_say: (b) => `await api.say(${val(b, 'TEXT', "''")});\n`,
  nxt_print: (b) => `api.print(${val(b, 'TEXT', "''")});\n`,
  nxt_screen_picture: (b) => `await api.picture(${str(f(b, 'PIC'))});\n`,
  nxt_screen_line: (b) => `await api.drawLine(${val(b, 'X1')}, ${val(b, 'Y1')}, ${val(b, 'X2', '99')}, ${val(b, 'Y2', '63')});\n`,
  nxt_screen_circle: (b) => `await api.drawCircle(${val(b, 'X', '50')}, ${val(b, 'Y', '32')}, ${val(b, 'R', '20')});\n`,
  nxt_screen_dot: (b) => `await api.drawDot(${val(b, 'X', '50')}, ${val(b, 'Y', '32')});\n`,
  nxt_screen_clear: () => 'await api.clearScreen();\n',
  nxt_matrix_image: (b) => `await api.matrix(${matrixBits(f(b, 'PIC'))});\n`,
  nxt_matrix_draw: (b) => `await api.matrix(${matrixOf(b)});\n`,
  nxt_mail_send: (b) => `await api.mailSend(${Number(f(b, 'BOX')) - 1}, ${val(b, 'TEXT', "''")});\n`,
  nxt_mail_read: (b) => [`(await api.mailRead(${Number(f(b, 'BOX')) - 1}))`, Order.AWAIT],
};

for (const [type, fn] of Object.entries(GENERATORS)) g.forBlock[type] = fn;

// User functions ("Functions" category) must be async because NXT blocks await.
const callReturn = g.forBlock.procedures_callreturn;
g.forBlock.procedures_callreturn = function (block, gen) {
  const [code] = callReturn.call(this, block, gen);
  return [`(await ${code})`, Order.AWAIT];
};

// Highlight the running block and let the runtime pause / stop between statements.
g.STATEMENT_PREFIX = 'await api.step(%1);\n';
// Programs come from links, QR codes and files, so nothing taken from them may leave its
// place in the generated code: Blockly puts a block's id between quotes unescaped, a comment
// ends at a line break only at \n (while \r, U+2028 and U+2029 end a JS line too), and its
// quote_ leaves \r inside strings.
g.injectId = (msg, block) => msg.replace(/%1/g, () => JSON.stringify(String(block.id)));
const jsPrefixLines = g.prefixLines.bind(g);
g.prefixLines = (text, prefix) => jsPrefixLines(prefix === '// ' ? text.replace(/\r\n?|[\u2028\u2029]/g, '\n') : text, prefix);
const jsQuote = g.quote_.bind(g);
g.quote_ = (s) => jsQuote(String(s).replace(/\r\n?/g, '\n')).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
// Every stock loop yields once per iteration, so "repeat forever" can't freeze the tab.
g.INFINITE_LOOP_TRAP = 'await api.tick();\n';
g.addReservedWords('api');

/**
 * Compile the workspace. Only stacks under a "when start" hat run (like Scratch);
 * loose blocks are ignored.
 */
export function compile(workspace) {
  g.init(workspace);
  let body = '';
  for (const b of workspace.getTopBlocks(true)) {
    if (!b.isEnabled()) continue;
    if (b.type === 'nxt_start') body += g.blockToCode(b);
    else if (b.type.startsWith('procedures_def')) g.blockToCode(b); // registers the definition
  }
  let code = g.finish(body);
  code = code.replace(/^function /gm, 'async function ');
  return code;
}

export const darkTheme = Blockly.Theme.defineTheme('nxt-dark', {
  name: 'nxt-dark',
  base: lightTheme,
  componentStyles: {
    workspaceBackgroundColour: '#08080d',
    toolboxBackgroundColour: '#0d0d13',
    toolboxForegroundColour: '#ecebf5',
    flyoutBackgroundColour: '#14141c',
    flyoutForegroundColour: '#c8c6d6',
    flyoutOpacity: 1,
    scrollbarColour: '#4a4a5a',
    insertionMarkerColour: '#fff',
    insertionMarkerOpacity: 0.3,
    scrollbarOpacity: 0.4,
    cursorColour: '#d0d0d0',
  },
});

// Icons mode: larger text so the emoji are easy to recognize.
const ICON_FONT = { family: 'sans-serif', weight: 'bold', size: 20 };
export const lightIconsTheme = Blockly.Theme.defineTheme('nxt-light-icons', {
  name: 'nxt-light-icons',
  base: lightTheme,
  fontStyle: ICON_FONT,
});
export const darkIconsTheme = Blockly.Theme.defineTheme('nxt-dark-icons', {
  name: 'nxt-dark-icons',
  base: darkTheme,
  fontStyle: ICON_FONT,
});

export { Blockly };

