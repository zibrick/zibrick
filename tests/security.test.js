// @vitest-environment jsdom
// Programs come from links, QR codes and files: nothing in them may become code of its own,
// blow up in memory or hang the tab.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { Blockly, compile, applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { compilePython } from '../src/features/blocks/python.js';
import { projectToTiles } from '../src/features/blocks/tiles.js';
import { encodeShare, decodeShare } from '../src/lib/share.js';
import { readZip, inflate } from '../src/lib/zip.js';
import { scratchToBlockly } from '../src/lib/legoimport.js';
import { safeName } from '../src/lib/names.js';

beforeAll(() => applyBlocklyLocale('en'));
afterEach(() => delete globalThis.PWNED);

const load = (json) => {
  const ws = new Blockly.Workspace();
  Blockly.serialization.workspaces.load(json, ws);
  return ws;
};
const program = (block) => ({ blocks: { languageVersion: 0, blocks: [{ type: 'nxt_start', id: 'h', inputs: { DO: { block } } }] } });
async function run(js) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const hats = [];
  await new AsyncFunction('api', js)({ hat: (f) => hats.push(f), step() {}, stop() {}, tick() {}, print() {} });
  await Promise.all(hats.map((h) => h()));
}

describe('generated code', () => {
  it('a block id stays a string', async () => {
    const js = compile(load(program({ type: 'nxt_stop', id: "x');globalThis.PWNED=1;('" })));
    await run(js);
    expect(globalThis.PWNED).toBeUndefined();
  });

  it('a comment with \\r or U+2028 stays a comment (JS and MicroPython)', async () => {
    for (const end of ['\r', ' ', ' ']) {
      const json = program({ type: 'nxt_stop', icons: { comment: { text: `hi${end}globalThis.PWNED=1;//` } } });
      await run(compile(load(json)));
      expect(globalThis.PWNED).toBeUndefined();
    }
    const py = compilePython(load(program({ type: 'nxt_stop', icons: { comment: { text: 'hi\r  print("INJECTED")' } } }))).code;
    expect(py.split(/\r\n?|\n/).some((l) => /^\s*print\("INJECTED"\)/.test(l))).toBe(false);
  });

  it('a text with \\r still compiles', async () => {
    const json = program({ type: 'nxt_print', inputs: { TEXT: { block: { type: 'text', fields: { TEXT: 'a\rb c' } } } } });
    await expect(run(compile(load(json)))).resolves.toBeUndefined();
    expect(compilePython(load(json)).code).not.toMatch(/\r/);
  });
});

describe('share links', () => {
  it('keep variables (only block ids are dropped)', async () => {
    const json = {
      blocks: { languageVersion: 0, blocks: [{ type: 'nxt_start', id: 'h', inputs: { DO: { block: {
        type: 'variables_set', id: 'b1', fields: { VAR: { id: 'v1' } }, inputs: { VALUE: { block: { type: 'math_number', id: 'b2', fields: { NUM: 5 } } } },
        next: { block: { type: 'variables_set', id: 'b3', fields: { VAR: { id: 'v2' } }, inputs: { VALUE: { block: { type: 'variables_get', id: 'b4', fields: { VAR: { id: 'v1' } } } } } } },
      } } } }] },
      variables: [{ name: 'count', id: 'v1' }, { name: 'speed', id: 'v2' }],
    };
    const { project } = await decodeShare(await encodeShare('vars', json));
    expect(JSON.stringify(project)).not.toMatch(/"b\d"/);
    expect(compile(load(project))).toMatch(/speed = count;/);
  });

  it('a link that unpacks to a huge text is refused', async () => {
    const code = Buffer.from(deflateRawSync(Buffer.alloc(5e6, 32))).toString('base64url');
    await expect(decodeShare(code)).rejects.toThrow();
  });
});

describe('files', () => {
  it('a zip bomb is refused', async () => {
    const big = deflateRawSync(Buffer.alloc(64e6), { level: 9 });
    await expect(inflate(new Uint8Array(big))).rejects.toThrow(/too big/);
    const name = Buffer.from('a');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(big.length, 18);
    lh.writeUInt16LE(1, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(big.length, 20);
    cd.writeUInt16LE(1, 28);
    const local = Buffer.concat([lh, name, big]);
    const dir = Buffer.concat([cd, name]);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(dir.length, 12);
    end.writeUInt32LE(local.length, 16);
    await expect(readZip(new Uint8Array(Buffer.concat([local, dir, end])))).rejects.toThrow(/too big/);
  }, 30000);

  it('a LEGO program whose blocks go round in a circle ends', () => {
    const project = { targets: [{ isStage: false, blocks: {
      h: { opcode: 'flipperevents_whenProgramStarts', topLevel: true, next: 'a' },
      a: { opcode: 'flippermove_stopMove', next: 'b' },
      b: { opcode: 'flippermove_stopMove', next: 'a' },
    } }] };
    expect(scratchToBlockly(project).total).toBeLessThanOrEqual(3); // the hat and the two blocks, once each
  });

  it('a LEGO reporter inside itself, or shared many times over, ends', () => {
    const wait = (input) => ({ h: { opcode: 'flipperevents_whenProgramStarts', topLevel: true, next: 'w' }, w: { opcode: 'control_wait', inputs: { DURATION: [3, input, [4, '1']] } } });
    const self = { targets: [{ isStage: false, blocks: { ...wait('r'), r: { opcode: 'operator_add', inputs: { NUM1: [3, 'r', [4, '1']], NUM2: [1, [4, '2']] } } } }] };
    expect(scratchToBlockly(self).total).toBe(3);
    // r0 = r1 + r1, r1 = r2 + r2 … : 2^40 conversions without a cap
    const blocks = wait('r0');
    for (let i = 0; i < 40; i++) blocks[`r${i}`] = { opcode: 'operator_add', inputs: { NUM1: [3, `r${i + 1}`, [4, '1']], NUM2: [3, `r${i + 1}`, [4, '1']] } };
    expect(() => scratchToBlockly({ targets: [{ isStage: false, blocks }] })).toThrow(/too many/);
  });

  it('tiles of unknown types are not tiles', () => {
    expect(projectToTiles({ tiles: { rows: [[{ type: 'constructor', id: 'x' }]] } })).toBe(null);
    expect(projectToTiles({ tiles: { rows: 'no' } })).toBe(null);
  });

  it('names never replace an object\'s prototype', () => {
    expect(safeName('__proto__')).toBe('__proto___');
    expect(safeName('  Robot  ')).toBe('Robot');
    const store = {};
    store[safeName('__proto__')] = 1;
    expect(Object.getPrototypeOf(store)).toBe(Object.prototype);
  });
});

describe('brick names', async () => {
  const { brickName } = await import('../src/lib/names.js');
  it('writes Russian and Lithuanian names in Latin letters, within the length', () => {
    expect(brickName('Робот Щука', 15)).toBe('Robot Schuka');
    expect(brickName('Žąsis', 15)).toBe('Zasis');
    expect(brickName('  my  NXT 🚀 ', 15)).toBe('my NXT');
    expect(brickName('Электричка', 6)).toBe('Elektr');
    expect(brickName('Юла', 15)).toBe('Yula');
  });
});
