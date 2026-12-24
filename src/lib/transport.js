// Transports for talking LCP (LEGO Communication Protocol) to an NXT brick.
//
// Bluetooth (SPP / RFCOMM) frames every LCP telegram with a 2-byte
// little-endian length prefix (NXT Bluetooth Developer Kit).
// USB sends the bare telegram over bulk endpoints, no length prefix.
//
// Both transports expose the same interface:
//   await t.open()            – ask the user for a device and connect
//   await t.send(Uint8Array)  – send one LCP telegram (without length prefix)
//   t.onmessage = (Uint8Array) => {}   – one complete LCP telegram received
//   t.ondisconnect = () => {}
//   await t.close()

export const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb';

const isAndroid = () => typeof navigator !== 'undefined' && (navigator.userAgentData?.platform === 'Android' || /Android/i.test(navigator.userAgent ?? ''));

/**
 * Options for navigator.serial.requestPort(). On Android Chrome lists only paired Bluetooth
 * devices, and asks for the "Nearby devices" permission (without it the list is always empty)
 * only when the request is filtered to Bluetooth services (serial_chooser_controller.cc,
 * IsWirelessSerialPortOnly). Elsewhere no filter: /dev/rfcomm0, COM ports and USB serial show too.
 */
export function serialRequestOptions() {
  const opts = { allowedBluetoothServiceClassIds: [SPP_UUID] };
  if (isAndroid()) opts.filters = [{ bluetoothServiceClassId: SPP_UUID }];
  return opts;
}

// longest telegram we accept over Bluetooth (an EV3 file chunk is ~1 KB; LCP replies are 64 bytes at most)
const MAX_TELEGRAM = 4096;

/** Web Serial: Bluetooth RFCOMM in Chrome 117+, or /dev/rfcomm0 / COMx. */
export class SerialTransport {
  // ignored over RFCOMM, but the API requires one; a cable to a serial device needs the right one
  static baudRate = 115200;

  constructor() {
    this.port = null;
    this.reader = null;
    this.writer = null;
    this.onmessage = null;
    this.ondisconnect = null;
    this._buf = new Uint8Array(0);
    this._closing = false;
  }

  static isSupported() {
    return 'serial' in navigator;
  }

  get label() {
    const info = this.port?.getInfo?.() ?? {};
    if (info.bluetoothServiceClassId) return 'Bluetooth (Web Serial)';
    return 'Serial port';
  }

  async open() {
    // paired Bluetooth bricks with the Serial Port Profile, plus wired ports where there are any
    this.port = await navigator.serial.requestPort(serialRequestOptions());
    await this.port.open({ baudRate: this.constructor.baudRate });
    this.writer = this.port.writable.getWriter();
    this._readLoop();
  }

  async send(telegram) {
    const framed = new Uint8Array(telegram.length + 2);
    framed[0] = telegram.length & 0xff;
    framed[1] = (telegram.length >> 8) & 0xff;
    framed.set(telegram, 2);
    await this.writer.write(framed);
  }

  async _readLoop() {
    // a non-fatal error (framing, parity, overrun) gives a new port.readable: go on reading;
    // a lost link leaves port.readable null
    while (this.port?.readable && !this._closing) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          if (value) this._feed(value);
        }
      } catch (e) {
        console.warn('serial read error', e);
      } finally {
        this.reader.releaseLock();
        this.reader = null;
      }
    }
    if (this._closing) return;
    // the port must be closed, or the next "Connect" to the same brick fails with "already open"
    await this.close();
    this.ondisconnect?.();
  }

  // Reassemble length-prefixed telegrams from an arbitrary byte stream.
  _feed(chunk) {
    const merged = new Uint8Array(this._buf.length + chunk.length);
    merged.set(this._buf);
    merged.set(chunk, this._buf.length);
    let off = 0;
    while (merged.length - off >= 2) {
      const len = merged[off] | (merged[off + 1] << 8);
      // no reply of the NXT or the EV3 is this long: a garbled length, start again with the next chunk
      if (len > MAX_TELEGRAM) {
        this._buf = new Uint8Array(0);
        return;
      }
      if (merged.length - off - 2 < len) break;
      const msg = merged.slice(off + 2, off + 2 + len);
      off += 2 + len;
      // a reply the driver can't parse is its problem, not a lost connection
      try {
        this.onmessage?.(msg);
      } catch (e) {
        console.warn('bad reply', e);
      }
    }
    this._buf = merged.slice(off);
  }

  async close() {
    this._closing = true;
    try { await this.reader?.cancel(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await this.port?.close(); } catch {}
    this.port = null;
  }
}

/** Web Serial without the LCP length prefix: raw bytes both ways (onbytes), for protocols with packets of their own. */
export class RawSerialTransport extends SerialTransport {
  constructor() {
    super();
    this.onbytes = null;
  }

  send(bytes) {
    return this.writer.write(bytes);
  }

  _feed(chunk) {
    try {
      this.onbytes?.(chunk);
    } catch (e) {
      console.warn('bad reply', e);
    }
  }
}

/** WebUSB: NXT over its USB cable (vendor 0x0694, product 0x0002). */
export class UsbTransport {
  static VENDOR_ID = 0x0694;
  static PRODUCT_ID = 0x0002;

  constructor() {
    this.device = null;
    this.onmessage = null;
    this.ondisconnect = null;
    this._closing = false;
    this._epOut = 1;
    this._epIn = 2;
    this._onUsbDisconnect = (e) => {
      if (e.device === this.device) this._lost();
    };
  }

  static isSupported() {
    return 'usb' in navigator;
  }

  get label() {
    return 'USB (WebUSB)';
  }

  async open() {
    this.device = await navigator.usb.requestDevice({
      filters: [{ vendorId: UsbTransport.VENDOR_ID, productId: UsbTransport.PRODUCT_ID }],
    });
    await this.device.open();
    if (this.device.configuration === null) await this.device.selectConfiguration(1);
    await this.device.claimInterface(0);

    // Discover bulk endpoints instead of hard-coding them.
    const alt = this.device.configuration.interfaces[0].alternate;
    for (const ep of alt.endpoints) {
      if (ep.type !== 'bulk') continue;
      if (ep.direction === 'out') this._epOut = ep.endpointNumber;
      else this._epIn = ep.endpointNumber;
    }
    navigator.usb.addEventListener('disconnect', this._onUsbDisconnect);
    this._readLoop();
  }

  async send(telegram) {
    await this.device.transferOut(this._epOut, telegram);
  }

  async _readLoop() {
    try {
      while (this.device && !this._closing) {
        const res = await this.device.transferIn(this._epIn, 64);
        if (res.status === 'ok' && res.data && res.data.byteLength > 0) {
          try {
            this.onmessage?.(new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength));
          } catch (e) {
            console.warn('bad reply', e); // the driver's problem, not a lost cable
          }
        }
      }
    } catch (e) {
      if (!this._closing) console.warn('usb read error', e);
      this._lost();
    }
  }

  // unplugged: both the read and the browser's "disconnect" event say so, report it once
  _lost() {
    if (this._closing) return;
    this.close();
    this.ondisconnect?.();
  }

  async close() {
    this._closing = true;
    navigator.usb.removeEventListener('disconnect', this._onUsbDisconnect);
    try { await this.device?.releaseInterface(0); } catch {}
    try { await this.device?.close(); } catch {}
    this.device = null;
  }
}
