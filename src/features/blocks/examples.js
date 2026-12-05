// Starter programs (Blockly JSON serialization), built with tiny helpers.
// Each entry is a function so texts inside the blocks follow the current language.
// Sensor blocks leave PORT out: the block's default is the usual port on the selected model.
import { t } from '@/i18n/index.js';

const num = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const txt = (v) => ({ shadow: { type: 'text', fields: { TEXT: v } } });
const B = (type, fields = {}, inputs = {}, extra = {}) => ({ type, fields, inputs, ...extra });
const val = (block) => ({ block });

/** Link statement blocks into a stack; returns { block } for a statement input. */
function stack(...blocks) {
  for (let i = blocks.length - 2; i >= 0; i--) blocks[i].next = { block: blocks[i + 1] };
  return { block: blocks[0] };
}

const start = (x, y, ...body) => ({ ...B('nxt_start', {}, { DO: stack(...body) }), x, y });
const program = (...tops) => ({ blocks: { languageVersion: 0, blocks: tops } });

const driveFor = (dir, speed, secs) => B('nxt_drive_for', { DIR: String(dir) }, { SPEED: num(speed), SECS: num(secs) });
const turnFor = (dir, speed, secs) => B('nxt_turn_for', { DIR: String(dir) }, { SPEED: num(speed), SECS: num(secs) });
const compare = (op, a, b) => B('logic_compare', { OP: op }, { A: a, B: b });
const ifElse = (cond, then, otherwise) =>
  B('controls_if', {}, { IF0: val(cond), DO0: stack(...then), ...(otherwise ? { ELSE: stack(...otherwise) } : {}) }, otherwise ? { extraState: { hasElse: true } } : {});

export const EXAMPLES = {
  square: () => program(
    start(30, 30,
      B('nxt_say', {}, { TEXT: txt(t('examples.squareSay')) }),
      B('controls_repeat_ext', {}, { TIMES: num(4), DO: stack(driveFor(1, 50, 1), turnFor(1, 50, 0.75)) }),
      B('nxt_note', { NOTE: 'C5' }, { MS: num(300) }),
      B('nxt_say', {}, { TEXT: txt(t('examples.done')) }),
    ),
  ),

  avoid: () => program(
    start(30, 30,
      B('nxt_forever', {}, {
        DO: stack(
          ifElse(
            compare('LT', val(B('nxt_distance')), num(25)),
            [B('nxt_stop'), B('nxt_note', { NOTE: 'A4' }, { MS: num(150) }), driveFor(-1, 50, 0.5), turnFor(1, 50, 0.75)],
            [B('nxt_drive', { DIR: '1' }, { SPEED: num(50) })],
          ),
        ),
      }),
    ),
  ),

  bumper: () => program(
    start(30, 30,
      B('nxt_forever', {}, {
        DO: stack(
          B('nxt_drive', { DIR: '1' }, { SPEED: num(60) }),
          B('nxt_wait_until', {}, { COND: val(B('nxt_touch')) }),
          B('nxt_say', {}, { TEXT: txt(t('examples.ouch')) }),
          driveFor(-1, 50, 0.7),
          turnFor(-1, 50, 0.5),
        ),
      }),
    ),
  ),

  line: () => program(
    start(30, 30,
      B('nxt_forever', {}, {
        DO: stack(
          ifElse(
            B('nxt_on_line'),
            [B('nxt_tracks', {}, { LEFT: num(50), RIGHT: num(10) })],
            [B('nxt_tracks', {}, { LEFT: num(10), RIGHT: num(50) })],
          ),
        ),
      }),
    ),
  ),

  clap: () => program(
    start(30, 30,
      B('nxt_forever', {}, {
        DO: stack(
          B('nxt_wait_until', {}, { COND: val(compare('GT', val(B('nxt_sound_level')), num(60))) }),
          B('nxt_drive', { DIR: '1' }, { SPEED: num(50) }),
          B('nxt_wait', {}, { SECS: num(0.5) }),
          B('nxt_wait_until', {}, { COND: val(compare('GT', val(B('nxt_sound_level')), num(60))) }),
          B('nxt_stop'),
          B('nxt_wait', {}, { SECS: num(0.5) }),
        ),
      }),
    ),
  ),

  dance: () => program(
    start(30, 30,
      ...['C4', 'E4', 'G4', 'C5', 'G4', 'E4', 'C4'].map((n) => B('nxt_note', { NOTE: n }, { MS: num(200) })),
    ),
    start(400, 30,
      B('controls_repeat_ext', {}, { TIMES: num(3), DO: stack(turnFor(1, 60, 0.4), turnFor(-1, 60, 0.4)) }),
      B('nxt_action', { LONG: 'false' }),
    ),
  ),
};
