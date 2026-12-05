// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { track } from '../src/lib/analytics.js';
import { useConnectionStore } from '../src/stores/connection.js';

describe('analytics', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    window.dataLayer = [];
  });

  it('does nothing without a data layer', () => {
    delete window.dataLayer;
    expect(() => track('x')).not.toThrow();
  });

  it('reports the connected model, its family and the way of connecting', async () => {
    const conn = useConnectionStore();
    conn.setModel('nxt');
    await conn.connect('sim');
    const ev = window.dataLayer.find((e) => e.event === 'brick_connect');
    expect(ev).toEqual({ event: 'brick_connect', brick_model: 'nxt', brick_family: 'mindstorms', connection: 'sim' });
    await conn.disconnect();
  });
});
