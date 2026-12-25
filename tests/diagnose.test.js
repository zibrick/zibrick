import { describe, it, expect } from 'vitest';
import { diagnose } from '../src/lib/diagnose.js';

describe('check the connection', () => {
  it('a browser without the API, nothing connected', async () => {
    const r = await diagnose({ support: { serial: false, usb: false, sim: true }, connected: false, platform: 'Windows' });
    expect(r.find((c) => c.id === 'kinds')).toMatchObject({ state: 'fail', key: 'diag.noApi' });
    expect(r.at(-1)).toMatchObject({ id: 'brick', state: 'warn' });
  });
  it('measures the answers of a connected brick, counts lost ones', async () => {
    let i = 0;
    const ping = async () => {
      if (i++ === 2) throw new Error('lost');
    };
    const r = await diagnose({ support: { sim: true }, connected: true, ping, platform: 'Windows' });
    expect(r.find((c) => c.id === 'kinds').key).toBe('diag.simOnly');
    expect(r.at(-1)).toMatchObject({ id: 'brick', state: 'warn', key: 'diag.lossy', params: { lost: 1, n: 5 } });
  });
  it('a brick that never answers', async () => {
    const r = await diagnose({ support: { sim: true }, connected: true, ping: () => Promise.reject(new Error('x')), platform: 'Windows' });
    expect(r.at(-1)).toMatchObject({ state: 'fail', key: 'diag.noAnswer' });
  });
});
