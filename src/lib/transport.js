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

/** Web Serial: Bluetooth RFCOMM in Chrome 117+, or /dev/rfcomm0 / COMx. */
export class SerialTransport {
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
    // No filters → both wired serial ports (e.g. /dev/rfcomm0) and
    // Bluetooth SPP devices show up in the chooser. allowedBluetoothServiceClassIds
    // is what makes paired Bluetooth devices with the SPP profile appear.
    this.port = await navigator.serial.requestPort({
      allowedBluetoothServiceClassIds: [SPP_UUID],
    });
    // Baud rate is ignored for RFCOMM, but the API requires one.
    await this.port.open({ baudRate: 115200 });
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
    try {
      while (this.port?.readable && !this._closing) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            if (value) this._feed(value);
          }
        } finally {
          this.reader.releaseLock();
          this.reader = null;
        }
      }
    } catch (e) {
      console.warn('serial read error', e);
    }
    if (!this._closing) this.ondisconnect?.();
  }

  // Reassemble length-prefixed telegrams from an arbitrary byte stream.
  _feed(chunk) {
    const merged = new Uint8Array(this._buf.length + chunk.length);
    merged.set(this._buf);
    merged.set(chunk, this._buf.length);
    let off = 0;
    while (merged.length - off >= 2) {
      const len = merged[off] | (merged[off + 1] << 8);
      if (merged.length - off - 2 < len) break;
      const msg = merged.slice(off + 2, off + 2 + len);
      off += 2 + len;
      this.onmessage?.(msg);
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
      if (e.device === this.device && !this._closing) this.ondisconnect?.();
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
          this.onmessage?.(new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength));
        }
      }
    } catch (e) {
      if (!this._closing) {
        console.warn('usb read error', e);
        this.ondisconnect?.();
      }
    }
  }

  async close() {
    this._closing = true;
    navigator.usb.removeEventListener('disconnect', this._onUsbDisconnect);
    try { await this.device?.releaseInterface(0); } catch {}
    try { await this.device?.close(); } catch {}
    this.device = null;
  }
}
