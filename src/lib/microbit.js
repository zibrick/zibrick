// BBC micro:bit as a controller for any robot: tilt to drive, button A = Action, B = stop.
// Uses the micro:bit Bluetooth profile (lancaster-university.github.io/microbit-docs/ble/profile):
// the program on the micro:bit has to start these services (MakeCode, extension "bluetooth",
// project settings → "No Pairing Required"):
//   bluetooth.startAccelerometerService(); bluetooth.startButtonService(); bluetooth.startLEDService()
const uuid = (s) => `e95d${s}-251d-470a-a062-fa1922dfa9a8`;
export const MB = {
  ACCEL_SERVICE: uuid('0753'),
  ACCEL_DATA: uuid('ca4b'), // x, y, z Int16 LE, milli-g
  ACCEL_PERIOD: uuid('fb24'), // UInt16 ms
  BUTTON_SERVICE: uuid('9882'),
  BUTTON_A: uuid('da90'), // 0 released, 1 pressed, 2 long press
  BUTTON_B: uuid('da91'),
  LED_SERVICE: uuid('d91d'),
  LED_TEXT: uuid('93ee'), // UTF-8, up to 20 bytes: scrolls on the display
};

export const MAKECODE_SNIPPET = `// makecode.microbit.org: Extensions → bluetooth; Project Settings → No Pairing Required
bluetooth.startAccelerometerService()
bluetooth.startButtonService()
bluetooth.startLEDService()
basic.showIcon(IconNames.Yes)`;

/** accelerometer notification → g */
export function parseAccel(dv) {
  return { x: dv.getInt16(0, true) / 1000, y: dv.getInt16(2, true) / 1000, z: dv.getInt16(4, true) / 1000 };
}

export class Microbit {
  constructor() {
    this.device = null;
    this.accel = null;
    this.buttons = { a: 0, b: 0 };
    this.onchange = null;
    this.ondisconnect = null;
    this.battery = null; // the profile has no battery service
  }

  static isSupported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ namePrefix: 'BBC micro:bit' }],
      optionalServices: [MB.ACCEL_SERVICE, MB.BUTTON_SERVICE, MB.LED_SERVICE],
    });
    const gone = () => {
      this.device.removeEventListener('gattserverdisconnected', gone);
      this.ondisconnect?.();
    };
    this.device.addEventListener('gattserverdisconnected', gone);
    try {
      await this._setup(await this.device.gatt.connect());
    } catch (e) {
      // e.g. no accelerometer service (the MakeCode program lacks it): let the micro:bit go
      this.device.removeEventListener('gattserverdisconnected', gone);
      if (this.device.gatt.connected) this.device.gatt.disconnect();
      throw e;
    }
  }

  async _setup(server) {
    const accel = await server.getPrimaryService(MB.ACCEL_SERVICE);
    try {
      await (await accel.getCharacteristic(MB.ACCEL_PERIOD)).writeValue(Uint8Array.of(20, 0));
    } catch {
      /* the default period (20 ms on most versions) is fine */
    }
    const data = await accel.getCharacteristic(MB.ACCEL_DATA);
    data.addEventListener('characteristicvaluechanged', (e) => {
      this.accel = parseAccel(e.target.value);
      this.onchange?.();
    });
    await data.startNotifications();
    try {
      const btn = await server.getPrimaryService(MB.BUTTON_SERVICE);
      for (const [key, id] of [['a', MB.BUTTON_A], ['b', MB.BUTTON_B]]) {
        const c = await btn.getCharacteristic(id);
        c.addEventListener('characteristicvaluechanged', (e) => {
          this.buttons = { ...this.buttons, [key]: e.target.value.getUint8(0) };
          this.onchange?.();
        });
        await c.startNotifications();
      }
    } catch {
      /* no button service: tilt only */
    }
    try {
      this.led = await (await server.getPrimaryService(MB.LED_SERVICE)).getCharacteristic(MB.LED_TEXT);
    } catch {
      this.led = null;
    }
  }

  get name() {
    return this.device?.name ?? 'micro:bit';
  }

  showText(text) {
    return this.led?.writeValue(new TextEncoder().encode(text.slice(0, 20)));
  }

  async disconnect() {
    if (this.device?.gatt.connected) this.device.gatt.disconnect();
  }
}
