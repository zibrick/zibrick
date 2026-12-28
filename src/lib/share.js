// Share a program as a link (and a QR code of it): the whole program is packed into the
// link itself, compressed — nothing is uploaded anywhere. The receiver's app unpacks it.
//   https://zibrick.app/#/blocks?share=<base64url(deflate-raw(JSON {v, n, p}))>
// Block ids are dropped to keep the link short (Blockly makes new ids); variable ids stay,
// the blocks that use a variable find it by them.
import { inflate } from './zip.js';

export const SHARE_PARAM = 'share';
export const QR_MAX = 2300; // longer links make a QR code too dense to scan from a screen

// a block is an object with a `type`; a variable ({ name, id }) and a variable field ({ id }) aren't
function slim(json) {
  return JSON.parse(JSON.stringify(json), (key, value) => {
    if (value && typeof value === 'object' && typeof value.type === 'string' && typeof value.id === 'string') {
      const { id, ...rest } = value;
      return rest;
    }
    return value;
  });
}
// a program unpacks to some KB; a link that unpacks to more is not a program
const SHARE_MAX = 1024 * 1024;

// plain streams only (no Blob / Response): the same in browsers, Node and test environments
async function pipe(bytes, stream) {
  const input = new ReadableStream({
    start(c) {
      c.enqueue(bytes);
      c.close();
    },
  });
  const reader = input.pipeThrough(stream).getReader();
  const parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const toB64url = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64url = (text) => {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

/** Any JSON in a link: deflate-raw + base64url (a simulator field, lib/fieldMap.js). */
export async function packJson(obj) {
  return toB64url(await pipe(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream('deflate-raw')));
}
export async function unpackJson(code, max = SHARE_MAX) {
  return JSON.parse(new TextDecoder().decode(await inflate(fromB64url(code), max)));
}

export const TASK_MAX = 600;
const MODEL_ID = /^[A-Za-z0-9]{1,40}$/;

/**
 * { name, project } → the code that goes into the link. A task for a class adds
 * { task: text shown above the program, model: brick model id the program is for }.
 */
export async function encodeShare(name, project, { task, model } = {}) {
  // a program of tiles: the tiles are enough, the blocks are made from them again (tilesProject)
  const { task: _old, ...rest } = project;
  const p = rest.tiles?.rows ? { tiles: rest.tiles } : rest;
  const obj = { v: 1, n: name, p: slim(p) };
  if (task?.trim()) obj.t = task.trim().slice(0, TASK_MAX);
  if (model && MODEL_ID.test(model)) obj.m = model;
  const data = new TextEncoder().encode(JSON.stringify(obj));
  return toB64url(await pipe(data, new CompressionStream('deflate-raw')));
}

/** the link's code → { name, project, task, model }; throws on a broken link. A tiles-only project has no `blocks`: build them with tilesProject. */
export async function decodeShare(code) {
  const data = await inflate(fromB64url(code), SHARE_MAX);
  const obj = JSON.parse(new TextDecoder().decode(data));
  if (obj?.v !== 1 || typeof obj.n !== 'string' || !obj.p || typeof obj.p !== 'object' || Array.isArray(obj.p)) throw new Error('not a ZiBrick program');
  // tiles need ids for their rows (TileEditor); give them new ones
  let next = 0;
  for (const row of obj.p.tiles?.rows ?? []) {
    const walk = (tiles) => tiles?.forEach((t) => ((t.id = `s${next++}`), walk(t.body)));
    walk(row);
  }
  const task = typeof obj.t === 'string' && obj.t.trim() ? obj.t.trim().slice(0, TASK_MAX) : null;
  const model = typeof obj.m === 'string' && MODEL_ID.test(obj.m) ? obj.m : null;
  return { name: obj.n.slice(0, 80), project: obj.p, task, model };
}

/** the full link for this app */
export function shareLink(code, base = location.origin + location.pathname) {
  return `${base}#/blocks?${SHARE_PARAM}=${code}`;
}
