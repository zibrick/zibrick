import { describe, it, expect } from 'vitest';
import { encodeShare, decodeShare, shareLink } from '../src/lib/share.js';
import { EXAMPLES } from '../src/features/blocks/examples.js';

describe('share link', () => {
  it('packs a program into a short link and back', async () => {
    const project = EXAMPLES.square();
    const code = await encodeShare('Квадрат', project);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    const link = shareLink(code, 'https://zibrick.app/');
    expect(link.length).toBeLessThan(2300); // fits a QR code
    const back = await decodeShare(code);
    expect(back.name).toBe('Квадрат');
    expect(JSON.stringify(back.project)).not.toContain('"id"');
    expect(back.project.blocks.blocks[0].type).toBe(project.blocks.blocks[0].type);
  });
  it('gives tiles new ids', async () => {
    const project = { blocks: { blocks: [] }, tiles: { rows: [[{ id: 'a', type: 'forward' }, { id: 'b', type: 'repeat', body: [{ id: 'c', type: 'left' }] }]] } };
    const back = await decodeShare(await encodeShare('t', project));
    expect(back.project.blocks).toBeUndefined(); // only the tiles travel
    const row = back.project.tiles.rows[0];
    expect(row[0].id).toBeTruthy();
    expect(row[1].body[0].id).toBeTruthy();
  });
  it('refuses a broken link', async () => {
    await expect(decodeShare('AAAA')).rejects.toThrow();
  });
});

describe('task links for a class', () => {
  it('carry the task text and the model; the stored task of a program is not doubled into the program', async () => {
    const code = await encodeShare('Square', { blocks: { blocks: [] }, task: 'old' }, { task: '  Drive a square  ', model: 'ev3' });
    const s = await decodeShare(code);
    expect(s.task).toBe('Drive a square');
    expect(s.model).toBe('ev3');
    expect(s.project.task).toBeUndefined();
    const plain = await decodeShare(await encodeShare('Square', { blocks: { blocks: [] } }));
    expect(plain.task).toBe(null);
    expect(plain.model).toBe(null);
    // a forged model id is dropped
    const bad = await decodeShare(await encodeShare('x', { blocks: {} }, { model: '../x' }));
    expect(bad.model).toBe(null);
  });
});
