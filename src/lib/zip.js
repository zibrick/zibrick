// Minimal zip reading and writing, for project files of other apps (LEGO's
// .llsp3 / .llsp / .lms / .lmsp are zip archives, sometimes nested).
// Reading: stored and deflated entries (DecompressionStream, in browsers and Node).
// Writing: stored entries only (no compression), which every zip reader accepts.

const utf8 = new TextDecoder();
const toUtf8 = new TextEncoder();

const CRC_TABLE = (() => {
  const tb = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tb[n] = c >>> 0;
  }
  return tb;
})();

export function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export const isZip = (bytes) => bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

// a LEGO project is a few hundred KB unpacked: a file that unpacks to much more is a zip bomb
export const UNZIP_MAX = 32 * 1024 * 1024;

/** Inflate raw deflate data; throws once the output passes `limit` bytes. */
export async function inflate(data, limit = UNZIP_MAX) {
  // plain streams only (no Blob / Response): the same in browsers, Node and test environments
  const input = new ReadableStream({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  });
  const reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    if (size > limit) {
      reader.cancel().catch(() => {});
      throw new Error('file too big when unpacked');
    }
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Zip bytes → Map(name → Uint8Array). */
export async function readZip(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // end of central directory: the last "PK\5\6" (a comment may follow it)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map();
  let budget = UNZIP_MAX; // for all entries together
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('broken zip directory');
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue; // folder
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = bytes.subarray(start, start + size);
    if (method === 0) files.set(name, raw.slice());
    else if (method === 8) files.set(name, await inflate(raw, budget));
    else throw new Error(`zip: unsupported compression ${method} (${name})`);
    budget -= files.get(name).length;
    if (budget < 0) throw new Error('file too big when unpacked');
  }
  return files;
}

export const zipText = (files, name) => (files.has(name) ? utf8.decode(files.get(name)) : null);
export const zipJson = (files, name) => {
  const s = zipText(files, name);
  return s == null ? null : JSON.parse(s);
};

/** { name: string | Uint8Array } → zip bytes (stored, no compression). */
export function writeZip(entries) {
  const parts = [];
  const dir = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const data = typeof content === 'string' ? toUtf8.encode(content) : content;
    const nameBytes = toUtf8.encode(name);
    const crc = crc32(data);
    const head = new Uint8Array(30 + nameBytes.length);
    const h = new DataView(head.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true); // UTF-8 names
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, nameBytes.length, true);
    head.set(nameBytes, 30);
    const cd = new Uint8Array(46 + nameBytes.length);
    const c = new DataView(cd.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    parts.push(head, data);
    dir.push(cd);
    offset += head.length + data.length;
  }
  const dirSize = dir.reduce((n, d) => n + d.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, dir.length, true);
  e.setUint16(10, dir.length, true);
  e.setUint32(12, dirSize, true);
  e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + dirSize + 22);
  let o = 0;
  for (const part of [...parts, ...dir, end]) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}
