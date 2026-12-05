// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { LegoRemote, remoteToStick, REMOTE } from '../src/lib/legoremote.js';
import { RemoteSimTransport, BoostSimTransport, PoweredUpHub } from '../src/lib/lwp3.js';
import { useLegoRemoteStore } from '../src/stores/legoRemote.js';
import { useDriveStore } from '../src/stores/drive.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

describe('LEGO Powered Up remote', () => {
  it('reads both sides, red and green', async () => {
    const tr = new RemoteSimTransport();
    const r = new LegoRemote(tr);
    await r.connect();
    expect(r.buttons).toEqual({ left: 0, right: 0, red: false, green: false });
    tr.push(tr.sim.press(0, REMOTE.PLUS));
    tr.push(tr.sim.press(1, REMOTE.MINUS));
    expect(r.buttons).toMatchObject({ left: 1, right: -1 });
    tr.push(tr.sim.press(1, REMOTE.RED));
    tr.push(tr.sim.green(true));
    expect(r.buttons).toMatchObject({ right: 0, red: true, green: true });
    await r.setLight(6);
    await sleep(10);
    expect(tr.sim.light).toBe(6);
    await r.disconnect();
  });

  it('a hub is not a remote, and the remote is not a hub', async () => {
    await expect(new LegoRemote(new BoostSimTransport()).connect()).rejects.toThrow();
    await expect(new PoweredUpHub(new RemoteSimTransport(), { kind: 'boost' }).connect()).rejects.toThrow();
  });

  it('buttons → stick: tank and car', () => {
    expect(remoteToStick({ left: 1, right: 1 })).toEqual({ x: 0, y: 1 });
    expect(remoteToStick({ left: 1, right: -1 })).toEqual({ x: 1, y: 0 }); // spin right
    expect(remoteToStick({ left: -1, right: 1 }, 'car')).toEqual({ x: 1, y: -1 });
  });

  it('drives through the drive store; red stops', async () => {
    setActivePinia(createPinia());
    const drive = useDriveStore();
    const store = useLegoRemoteStore();
    const tr = new RemoteSimTransport();
    await store.connect(tr);
    expect(store.state.connected).toBe(true);
    expect(store.state.battery).toBe(87);
    tr.push(tr.sim.press(0, REMOTE.PLUS));
    tr.push(tr.sim.press(1, REMOTE.PLUS));
    expect(drive.inputs.legoRemote).toEqual({ x: 0, y: 1 });
    tr.push(tr.sim.press(0, REMOTE.RED));
    expect(drive.inputs.legoRemote.y).toBe(0);
    await store.disconnect();
    expect(store.state.connected).toBe(false);
  });
});
