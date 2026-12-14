// @vitest-environment jsdom
// Motors mounted the other way round: flipped on the Drive tab, stored with the wiring.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { useConnectionStore } from '../src/stores/connection.js';
import { useDriveStore } from '../src/stores/drive.js';
import { clearField } from '../src/lib/simulator.js';

const tick = () => new Promise((r) => setTimeout(r));

describe('flipped motors', () => {
  let conn, drive;
  beforeEach(() => {
    localStorage.clear();
    setActivePinia(createPinia());
    conn = useConnectionStore();
    drive = useDriveStore();
  });
  afterEach(async () => {
    await conn.disconnect();
    clearField();
  });

  it('Mi Robot: flipped wheels and swapped sides reach the motors', async () => {
    await conn.setModel('mirobot');
    await tick();
    await conn.connect('sim');
    const sent = [];
    const real = conn.nxt.setMotor.bind(conn.nxt);
    conn.nxt.setMotor = (port, power, ...rest) => (sent.push([port, power]), real(port, power, ...rest));

    drive.settings.wiring = { dirLeft: -1, dirRight: -1 };
    await drive.setTracks(50, 20);
    expect(sent).toEqual([[0, -50], [1, -20]]);

    sent.length = 0;
    drive.settings.wiring = { left: 1, right: 0, dirLeft: -1, dirRight: -1 };
    await drive.setTracks(50, 20);
    expect(sent).toEqual([[1, -50], [0, -20]]);
  });
});
