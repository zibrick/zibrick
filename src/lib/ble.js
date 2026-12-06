// Web Bluetooth (BLE) link shared by the models that use it: the device chooser, the
// "link gone" event, closing, and the small helpers every protocol needs. A model's transport
// extends BleTransport and says which devices to offer (requestOptions) and what to do once
// connected (setup); a failed setup lets the device go, so the next try starts clean.

/** The bytes of a notification (a copy: the browser reuses its buffer). */
export function notifyBytes(e) {
  const v = e.target.value;
  return new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
}

/** Call fn(bytes) on every notification of a characteristic, and turn notifications on. */
export async function subscribe(char, fn) {
  char.addEventListener('characteristicvaluechanged', (e) => fn(notifyBytes(e)));
  await char.startNotifications();
}

/** Write without waiting for an answer, where the device allows it (driving commands). */
export async function writeFast(char, bytes) {
  if (char.writeValueWithoutResponse) {
    try {
      return await char.writeValueWithoutResponse(bytes);
    } catch (e) {
      if (e.name === 'NetworkError') throw e; // the link is gone
    }
  }
  return char.writeValue(bytes);
}

/** Write and wait until the device confirms it (commands whose order or result matters). */
export function writeAck(char, bytes) {
  return char.writeValueWithResponse ? char.writeValueWithResponse(bytes) : char.writeValue(bytes);
}

export class BleTransport {
  static defaultName = 'Bluetooth';

  constructor() {
    this.ondisconnect = null;
    this.device = null;
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  get label() {
    return 'Bluetooth LE';
  }

  get name() {
    return this.device?.name || this.constructor.defaultName;
  }

  /** Options for navigator.bluetooth.requestDevice: which devices the chooser offers. */
  requestOptions() {
    throw new Error('requestOptions() not implemented');
  }

  /** Find the services and characteristics, start notifications. */
  async setup(_server) {}

  async open() {
    this.device = await navigator.bluetooth.requestDevice(this.requestOptions());
    // the browser hands out the same device object on the next connect: an old listener
    // left on it would report this link's end to the next one
    this._onGone = () => {
      this.device?.removeEventListener('gattserverdisconnected', this._onGone);
      this.ondisconnect?.();
    };
    this.device.addEventListener('gattserverdisconnected', this._onGone);
    try {
      await this.setup(await this.device.gatt.connect());
    } catch (e) {
      await this.close();
      throw e;
    }
  }

  async close() {
    this.device?.removeEventListener('gattserverdisconnected', this._onGone);
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }
}
