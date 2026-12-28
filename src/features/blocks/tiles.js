// "Tiles": programming for children who can't read yet. A program is one or more
// rows of big picture tiles, read left to right; each row starts with a flag.
// Each tile has at most one or two settings picked by tapping (speed, seconds,
// port, color…). Tiles are saved as block programs (Blockly JSON, plus the tile
// rows under `tiles`), so they run through the same compilers on every model
// and open in the grown-up block editor too.
//
// A tile type:
//   icon, cat                      picture (Material icon) and category (color)
//   params: [{ key, kind, … }]     settings; kind: speed | count | port | motorPort | dir | color | note | sound
//   blocks(tile, ctx) → block      the Blockly JSON block it stands for
//   needs                          what the model must be able to do (as in BLOCK_NEEDS)
//   body?: true                    holds a row of tiles (repeat)

import { isClip } from '@/lib/clip.js';
import { normVoice } from '@/lib/voiceFx.js';

export const CATS = {
  start: { color: '#8f6d00' },
  move: { color: '#2b6fd8' },
  motor: { color: '#5254c4' },
  wait: { color: '#b35900' },
  sound: { color: '#b03fb0' },
  loop: { color: '#488348' },
};

const num = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const SPEEDS = { 1: 30, 2: 60, 3: 100 };
export const NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'];
export const TILE_COLORS = [1, 2, 3, 4, 5, 6]; // NXT color numbers: black, blue, green, yellow, red, white

const sensor = (type, port) => ({ type, fields: { PORT: String(port) } });
const waitUntil = (cond) => ({ type: 'nxt_wait_until', inputs: { COND: { block: cond } } });

export const TILES = {
  forward: {
    icon: 'arrow_upward', cat: 'move', needs: 'motors',
    // secs: how far — wheel turns (the key name stays for tile programs saved before)
    params: [{ key: 'speed', kind: 'speed', def: 2 }, { key: 'secs', kind: 'count', def: 1, min: 1, max: 5 }],
    blocks: (t) => ({ type: 'nxt_drive_rot', fields: { DIR: '1' }, inputs: { ROT: num(t.secs), SPEED: num(SPEEDS[t.speed]) } }),
  },
  back: {
    icon: 'arrow_downward', cat: 'move', needs: 'motors',
    params: [{ key: 'speed', kind: 'speed', def: 2 }, { key: 'secs', kind: 'count', def: 1, min: 1, max: 5 }],
    blocks: (t) => ({ type: 'nxt_drive_rot', fields: { DIR: '-1' }, inputs: { ROT: num(t.secs), SPEED: num(SPEEDS[t.speed]) } }),
  },
  // mecanum wheels: sideways by wheel turns
  slide: {
    icon: 'swap_horiz', cat: 'move', needs: 'mecanum',
    params: [{ key: 'side', kind: 'side', def: 1 }, { key: 'secs', kind: 'count', def: 1, min: 1, max: 5 }],
    blocks: (t) => ({ type: 'nxt_strafe', fields: { DIR: t.side < 0 ? '-1' : '1' }, inputs: { ROT: num(t.secs), SPEED: num(SPEEDS[2]) } }),
  },
  left: {
    icon: 'turn_left', cat: 'move', needs: 'turn',
    params: [{ key: 'n', kind: 'count', def: 1, min: 1, max: 4 }],
    // n quarter turns
    blocks: (t) => ({ type: 'nxt_turn_deg', fields: { DIR: '-1' }, inputs: { ANGLE: num(90 * t.n), SPEED: num(40) } }),
  },
  right: {
    icon: 'turn_right', cat: 'move', needs: 'turn',
    params: [{ key: 'n', kind: 'count', def: 1, min: 1, max: 4 }],
    blocks: (t) => ({ type: 'nxt_turn_deg', fields: { DIR: '1' }, inputs: { ANGLE: num(90 * t.n), SPEED: num(40) } }),
  },
  stop: {
    icon: 'pan_tool', cat: 'move', needs: 'motors', params: [],
    blocks: () => ({ type: 'nxt_stop' }),
  },
  action: {
    icon: 'bolt', cat: 'move', needs: 'motors', params: [],
    blocks: () => ({ type: 'nxt_action', fields: { LONG: 'false' } }),
  },
  motor: {
    icon: 'settings', cat: 'motor', needs: 'tacho',
    params: [{ key: 'port', kind: 'motorPort', def: 0 }, { key: 'dir', kind: 'dir', def: 1 }, { key: 'n', kind: 'count', def: 1, min: 1, max: 5 }],
    blocks: (t) => ({ type: 'nxt_motor_rotate', fields: { PORT: String(t.port) }, inputs: { DEG: num(360 * t.n * t.dir), POWER: num(75) } }),
  },
  wait: {
    icon: 'hourglass_empty', cat: 'wait', params: [{ key: 'secs', kind: 'count', def: 1, min: 1, max: 5 }],
    blocks: (t) => ({ type: 'nxt_wait', inputs: { SECS: num(t.secs) } }),
  },
  touch: {
    icon: 'touch_app', cat: 'wait', needs: 'sensor:touch', sensor: 0,
    params: [{ key: 'port', kind: 'port', usual: 0 }],
    blocks: (t) => waitUntil(sensor('nxt_touch', t.port)),
  },
  near: {
    icon: 'sensors', cat: 'wait', needs: 'sensor:ultrasonic',
    params: [{ key: 'port', kind: 'port', usual: 3 }],
    blocks: (t) => waitUntil({ type: 'logic_compare', fields: { OP: 'LT' }, inputs: { A: { block: sensor('nxt_distance', t.port) }, B: num(20) } }),
  },
  color: {
    icon: 'palette', cat: 'wait', needs: 'sensor:colorFull',
    params: [{ key: 'color', kind: 'color', def: 5 }, { key: 'port', kind: 'port', usual: 2 }],
    blocks: (t) => waitUntil({ type: 'nxt_color_is', fields: { PORT: String(t.port), COLOR: String(t.color) } }),
  },
  note: {
    icon: 'music_note', cat: 'sound', needs: 'tone',
    params: [{ key: 'note', kind: 'note', def: 'C4' }],
    blocks: (t) => ({ type: 'nxt_note', fields: { NOTE: t.note }, inputs: { MS: num(400) } }),
  },
  sound: {
    icon: 'volume_up', cat: 'sound', needs: 'sounds',
    params: [{ key: 'n', kind: 'sound', def: 1, min: 1, max: 8 }],
    blocks: (t) => ({ type: 'nxt_play_sound', inputs: { N: num(t.n) } }),
  },
  // a sound the child recorded on the phone (kept in the tile as a data: URL), played by the phone
  voice: {
    icon: 'mic', cat: 'sound', needs: 'phone',
    params: [{ key: 'clip', kind: 'clip', def: '' }, { key: 'voice', kind: 'voice', def: null }],
    blocks: (t) => {
      const voice = normVoice(t.voice);
      return { type: 'nxt_play_clip', ...(isClip(t.clip) ? { data: t.clip } : {}), ...(voice ? { extraState: { voice } } : {}) };
    },
  },
  repeat: {
    icon: 'repeat', cat: 'loop', body: true,
    params: [{ key: 'n', kind: 'count', def: 2, min: 2, max: 10 }],
    blocks: (t, ctx) => ({ type: 'controls_repeat_ext', inputs: { TIMES: num(t.n), DO: chain(t.body, ctx) } }),
  },
  forever: {
    icon: 'all_inclusive', cat: 'loop', body: true, params: [],
    blocks: (t, ctx) => ({ type: 'nxt_forever', inputs: { DO: chain(t.body, ctx) } }),
  },
};

/** Tile types the model can run, in palette order. */
export const tilesFor = (canProgram) => Object.keys(TILES).filter((id) => canProgram(TILES[id].needs));

// a tile type from a file or a link: only our own tiles ("constructor" is not one)
const tileDef = (type) => (typeof type === 'string' && Object.hasOwn(TILES, type) ? TILES[type] : null);
const validTiles = (list) =>
  Array.isArray(list) &&
  list.every((t) => t && typeof t === 'object' && tileDef(t.type) && (t.clip === undefined || t.clip === '' || isClip(t.clip)) && (t.voice == null || (typeof t.voice === 'object' && Object.values(t.voice).every(Number.isFinite))) && (t.body === undefined || validTiles(t.body)));

let nextId = 1;
const newId = () => `t${Date.now().toString(36)}${(nextId++).toString(36)}`;

/** A new tile with default settings; port settings default to the model's usual port. */
export function makeTile(type, { usualPort = (p) => p } = {}) {
  const def = TILES[type];
  const tile = { id: newId(), type };
  for (const p of def.params) tile[p.key] = p.kind === 'port' ? usualPort(p.usual) : p.def;
  if (def.body) tile.body = [];
  return tile;
}

export const emptyProgram = () => ({ rows: [[]] });

/** Loop tiles with nothing inside (a child forgets to put tiles into "repeat"), at any depth. */
export function emptyLoops(program) {
  const out = [];
  const walk = (list) =>
    list.forEach((t) => {
      if (!tileDef(t.type)?.body) return;
      if (!t.body?.length) out.push(t);
      else walk(t.body);
    });
  program.rows.forEach(walk);
  return out;
}

/** A row of tiles → { block } chain for a statement input (block ids = tile ids, for highlighting). */
function chain(tiles = [], ctx) {
  let first = null;
  let last = null;
  for (const t of tiles) {
    const def = tileDef(t.type);
    if (!def) continue;
    const b = { ...def.blocks(t, ctx), id: t.id };
    if (last) last.next = { block: b };
    else first = b;
    last = b;
  }
  return first ? { block: first } : undefined;
}

/** Tile program → Blockly JSON (each row becomes a "when started" stack). */
export function tilesToBlockly(program) {
  const blocks = program.rows.map((row, i) => ({
    type: 'nxt_start',
    id: `row${i}`,
    x: 30,
    y: 30 + i * 220,
    inputs: chain(row) ? { DO: chain(row) } : {},
  }));
  return { blocks: { languageVersion: 0, blocks } };
}

// ---- back from blocks (programs made as tiles, or simple enough) ----

const numOf = (input) => Number(input?.shadow?.fields?.NUM ?? input?.block?.fields?.NUM);
const SPEED_OF = (v) => (v <= 40 ? 1 : v <= 80 ? 2 : 3);

function blockToTile(b) {
  const f = b.fields ?? {};
  const i = b.inputs ?? {};
  const t = (type, extra) => ({ id: b.id ?? newId(), type, ...extra });
  switch (b.type) {
    case 'nxt_drive_for':
      return t(f.DIR === '-1' ? 'back' : 'forward', { speed: SPEED_OF(numOf(i.SPEED)), secs: numOf(i.SECS) });
    case 'nxt_drive_rot': {
      const rot = numOf(i.ROT);
      return Number.isInteger(rot) && rot >= 1 && rot <= 5 ? t(f.DIR === '-1' ? 'back' : 'forward', { speed: SPEED_OF(numOf(i.SPEED)), secs: rot }) : null;
    }
    case 'nxt_strafe': {
      const rot = numOf(i.ROT);
      return Number.isInteger(rot) && rot >= 1 && rot <= 5 && numOf(i.SPEED) === SPEEDS[2] ? t('slide', { side: f.DIR === '-1' ? -1 : 1, secs: rot }) : null;
    }
    case 'nxt_turn_deg': {
      const n = numOf(i.ANGLE) / 90;
      return Number.isInteger(n) && n >= 1 && n <= 4 ? t(f.DIR === '-1' ? 'left' : 'right', { n }) : null;
    }
    case 'nxt_turn_for':
      return t(f.DIR === '-1' ? 'left' : 'right', { n: Math.max(1, Math.round(numOf(i.SECS) * 2)) });
    case 'nxt_stop':
      return t('stop');
    case 'nxt_action':
      return t('action');
    case 'nxt_motor_rotate': {
      const deg = numOf(i.DEG);
      return t('motor', { port: Number(f.PORT), dir: Math.sign(deg) || 1, n: Math.max(1, Math.round(Math.abs(deg) / 360)) });
    }
    case 'nxt_wait':
      return t('wait', { secs: numOf(i.SECS) });
    case 'nxt_wait_until': {
      const c = i.COND?.block;
      if (c?.type === 'nxt_touch') return t('touch', { port: Number(c.fields.PORT) });
      if (c?.type === 'nxt_color_is') return t('color', { port: Number(c.fields.PORT), color: Number(c.fields.COLOR) });
      const a = c?.inputs?.A?.block;
      if (c?.type === 'logic_compare' && a?.type === 'nxt_distance') return t('near', { port: Number(a.fields.PORT) });
      return null;
    }
    case 'nxt_note':
      return t('note', { note: f.NOTE });
    case 'nxt_play_sound':
      return t('sound', { n: numOf(i.N) });
    case 'nxt_play_clip':
      return t('voice', { clip: isClip(b.data) ? b.data : '', voice: normVoice(b.extraState?.voice) });
    case 'controls_repeat_ext': {
      const body = rowFrom(i.DO?.block);
      return body && t('repeat', { n: numOf(i.TIMES), body });
    }
    case 'nxt_forever': {
      const body = rowFrom(i.DO?.block);
      return body && t('forever', { body });
    }
    default:
      return null;
  }
}

function rowFrom(block) {
  const row = [];
  for (let b = block; b; b = b.next?.block) {
    const tile = blockToTile(b);
    if (!tile || Object.values(tile).some((v) => typeof v === 'number' && Number.isNaN(v))) return null;
    row.push(tile);
  }
  return row;
}

/**
 * A saved project → tile program: its `tiles` if it has them, otherwise a
 * conversion of its blocks, or null if they don't all have a tile.
 */
export function projectToTiles(json) {
  if (json?.tiles?.rows) return Array.isArray(json.tiles.rows) && json.tiles.rows.every(validTiles) ? json.tiles : null;
  const tops = json?.blocks?.blocks ?? [];
  if (!tops.length) return emptyProgram();
  const rows = [];
  for (const top of tops) {
    if (top.type !== 'nxt_start') return null;
    const row = rowFrom(top.inputs?.DO?.block);
    if (!row) return null;
    rows.push(row);
  }
  return { rows };
}

/** Tile program → what is saved as the project (blocks for every editor + the tiles). */
export const tilesProject = (program) => ({ ...tilesToBlockly(program), tiles: program });
