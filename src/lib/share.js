// Share a program as a link (and a QR code of it): the whole program is packed into the
// link itself, compressed — nothing is uploaded anywhere. The receiver's app unpacks it.
//   https://zibrick.app/#/blocks?share=<base64url(deflate-raw(JSON {v, n, p}))>
// Block ids and positions are dropped to keep the link short (Blockly makes new ids).

export const SHARE_PARAM = 'share';
export const QR_MAX = 2300; // longer links make a QR code too dense to scan from a screen

function slim(json) {
  return JSON.parse(JSON.stringify(json), (key, value) => (key === 'id' && typeof value === 'string' ? undefined : value));
}

async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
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

/** { name, project } → the code that goes into the link */
export async function encodeShare(name, project) {
  // a program of tiles: the tiles are enough, the blocks are made from them again (tilesProject)
  const p = project.tiles?.rows ? { tiles: project.tiles } : project;
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, n: name, p: slim(p) }));
  return toB64url(await pipe(data, new CompressionStream('deflate-raw')));
}

/** the link's code → { name, project }; throws on a broken link. A tiles-only project has no `blocks`: build them with tilesProject. */
export async function decodeShare(code) {
  const data = await pipe(fromB64url(code), new DecompressionStream('deflate-raw'));
  const obj = JSON.parse(new TextDecoder().decode(data));
  if (obj?.v !== 1 || typeof obj.n !== 'string' || !obj.p || typeof obj.p !== 'object') throw new Error('not a Zibrick program');
  // tiles need ids for their rows (TileEditor); give them new ones
  let next = 0;
  for (const row of obj.p.tiles?.rows ?? []) {
    const walk = (tiles) => tiles?.forEach((t) => ((t.id = `s${next++}`), walk(t.body)));
    walk(row);
  }
  return { name: obj.n.slice(0, 80), project: obj.p };
}

/** the full link for this app */
export function shareLink(code, base = location.origin + location.pathname) {
  return `${base}#/blocks?${SHARE_PARAM}=${code}`;
}
