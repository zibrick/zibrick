// @vitest-environment jsdom
// "Backup" on the Files tab: every file on the brick into one .zip, and the .zip back onto the brick.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { useConnectionStore } from '../src/stores/connection.js';
import { useFilesStore } from '../src/stores/files.js';
import { readZip } from '../src/lib/zip.js';

describe('files backup', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('saves all files of the simulated NXT and puts them back', async () => {
    const conn = useConnectionStore();
    await conn.setModel('nxt');
    await conn.connect('sim');
    const files = useFilesStore();
    const n = conn.nxt;
    await n.uploadFile('Hello.rxe', Uint8Array.from([1, 2, 3, 4, 5]));
    await n.uploadFile('Beep.rso', new Uint8Array(300).fill(7));
    await files.refresh();
    const before = files.files.map((f) => `${f.name}:${f.size}`).sort();
    expect(before.length).toBeGreaterThanOrEqual(2);

    let saved = null;
    URL.createObjectURL = vi.fn((b) => { saved = b; return 'blob:x'; });
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { this.dataset.name = this.download; });
    await files.backup();
    click.mockRestore();
    const zipBytes = new Uint8Array(await saved.arrayBuffer());
    const entries = await readZip(zipBytes);
    expect([...entries.keys()].sort()).toEqual(files.files.map((f) => f.name).sort());
    expect(entries.get('Hello.rxe')).toEqual(Uint8Array.from([1, 2, 3, 4, 5]));

    for (const f of files.files.slice()) await files.remove(f.name);
    expect(files.files).toEqual([]);

    await files.restore(new File([zipBytes], 'NXT-files.zip'));
    expect(files.files.map((f) => `${f.name}:${f.size}`).sort()).toEqual(before);
  });
});
