import { describe, it, expect, vi, afterEach } from 'vitest';
import { BleTransport, writeFast } from '../src/lib/ble.js';
import { Lwp3BleTransport } from '../src/lib/lwp3.js';

// a fake Web Bluetooth device with one service and one characteristic
function fakeDevice({ failService = false } = {}) {
  const listeners = {};
  const char = {
    written: [],
    addEventListener: (t, fn) => (char.on = fn),
    startNotifications: vi.fn(async () => {}),
    writeValueWithoutResponse: vi.fn(async (b) => char.written.push(b)),
    notify: (bytes) => char.on({ target: { value: new DataView(Uint8Array.from(bytes).buffer) } }),
  };
  const device = {
    name: 'Technic Hub',
    gatt: {
      connected: false,
      connect: async () => ((device.gatt.connected = true), { getPrimaryService: async () => (failService ? Promise.reject(new Error('no service')) : { getCharacteristic: async () => char }) }),
      disconnect: vi.fn(() => (device.gatt.connected = false)),
    },
    addEventListener: (t, fn) => (listeners[t] = fn),
    removeEventListener: (t, fn) => listeners[t] === fn && delete listeners[t],
    listeners,
  };
  return { device, char };
}

afterEach(() => vi.unstubAllGlobals());

describe('shared BLE link', () => {
  it('connects, passes notifications on and writes', async () => {
    const { device, char } = fakeDevice();
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => device } });
    const t = new Lwp3BleTransport();
    const got = [];
    t.onmessage = (b) => got.push([...b]);
    await t.open();
    expect(t.name).toBe('Technic Hub');
    char.notify([5, 0, 1]);
    expect(got).toEqual([[5, 0, 1]]);
    await t.send(Uint8Array.of(1, 2));
    expect(char.written).toHaveLength(1);
    // the hub switching off reaches the app once, then the listener is gone
    const gone = vi.fn();
    t.ondisconnect = gone;
    device.listeners.gattserverdisconnected();
    expect(gone).toHaveBeenCalledOnce();
    expect(device.listeners.gattserverdisconnected).toBeUndefined();
  });

  it('lets the device go when setting up fails', async () => {
    const { device } = fakeDevice({ failService: true });
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => device } });
    await expect(new Lwp3BleTransport().open()).rejects.toThrow('no service');
    expect(device.gatt.disconnect).toHaveBeenCalled();
    expect(device.listeners.gattserverdisconnected).toBeUndefined();
  });

  it('a write without response falls back, unless the link is gone', async () => {
    const c = { writeValueWithoutResponse: async () => Promise.reject(new DOMException('x', 'NotSupportedError')), writeValue: vi.fn(async () => {}) };
    await writeFast(c, Uint8Array.of(1));
    expect(c.writeValue).toHaveBeenCalled();
    c.writeValueWithoutResponse = async () => Promise.reject(new DOMException('gone', 'NetworkError'));
    await expect(writeFast(c, Uint8Array.of(1))).rejects.toThrow('gone');
    expect(BleTransport.isSupported()).toBe(typeof navigator !== 'undefined' && 'bluetooth' in navigator);
  });
});
