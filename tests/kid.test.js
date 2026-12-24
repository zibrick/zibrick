// @vitest-environment jsdom
// Kids mode keeps tiles only and gives the editor of before back; a link that drops by itself
// is remembered (the big alert and the header show it), a "Disconnect" is not.
import { describe, it, expect, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { useKidStore } from '../src/stores/kid.js';
import { useProgramStore } from '../src/stores/program.js';
import { useConnectionStore } from '../src/stores/connection.js';
import { isProfileKey } from '../src/lib/storage.js';

describe('kids mode', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('switches to tiles and back to the editor of before', () => {
    const kid = useKidStore();
    const program = useProgramStore();
    program.settings.editor = 'icons';
    kid.enter();
    expect(kid.on).toBe(true);
    expect(program.settings.editor).toBe('tiles');
    kid.exit();
    expect(kid.on).toBe(false);
    expect(program.settings.editor).toBe('icons');
  });

  it('is kept per profile', () => {
    expect(isProfileKey('kid')).toBe(true);
  });
});

describe('connection lost', () => {
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
  });

  it('remembers a link that dropped by itself until the next connect', async () => {
    const conn = useConnectionStore();
    await conn.connect('sim');
    conn.nxt.ondisconnect();
    expect(conn.connected).toBe(false);
    expect(conn.lost).toBe('sim');
    await conn.connect('sim');
    expect(conn.lost).toBe(null);
  });

  it('a Disconnect is not "lost"', async () => {
    const conn = useConnectionStore();
    await conn.connect('sim');
    await conn.disconnect();
    expect(conn.lost).toBe(null);
  });
});
