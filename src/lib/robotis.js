// ROBOTIS DREAM II controllers CM-150 / CM-151: Dynamixel Protocol 2.0 to the controller itself
// (ID 200), 57600 baud, over the USB cable (LN-101) or a paired BT-210 (classic Bluetooth, a
// serial port). The robot needs no program of its own: we write its control table, as ROBOTIS's
// partner Entry does (entry-hw robotis_Dream.js, MIT). Control table: emanual.robotis.com, CM-150.
//   packet: FF FF FD 00 ID LEN_L LEN_H INST PARAMS… CRC_L CRC_H   (LEN = params + 3)
//           "FF FF FD" inside gets an extra FD; CRC-16 poly 0x8005 over everything before it
//   WRITE 0x03 [addr u16, data…]   READ 0x02 [addr u16, length u16]   STATUS 0x55 [error, data…]
//   addresses: 0 model (380 CM-150, 460 CM-151), 21 mode, 152 / 154 geared motor on port 1 / 2
//              (0..1023 one way, +1024 the other), 204 / 205 touch, 244 / 245 ultrasonic on port 3 / 4
// No battery reading, no rotation sensors. Tones: the browser plays them.
import { t } from '../i18n/index.js';
import { SerialTransport, serialRequestOptions } from './transport.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';

export const CONTROLLER_ID = 200;
export const INST = { PING: 0x01, READ: 0x02, WRITE: 0x03, STATUS: 0x55 };
export const ADDR = { MODEL: 0, MODE: 21, MOTOR: [152, 154], TOUCH: [204, 205], ULTRASONIC: [244, 245] };
export const MODELS = { 380: 'CM-150', 460: 'CM-151' };
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];

/** CRC-16 of Dynamixel Protocol 2.0 (polynomial 0x8005, start 0, most significant bit first). */
export function crc16(bytes) {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** One instruction packet. */
export function packet(id, inst, params = []) {
  // byte stuffing: FF FF FD inside the packet would look like a new header
  const body = [];
  const raw = [inst, ...params];
  for (let i = 0; i < raw.length; i++) {
    body.push(raw[i]);
    const n = body.length;
    if (n >= 3 && body[n - 3] === 0xff && body[n - 2] === 0xff && body[n - 1] === 0xfd) body.push(0xfd);
  }
  const head = [0xff, 0xff, 0xfd, 0x00, id, ...u16(body.length + 2)];
  const all = [...head, ...body];
  return Uint8Array.from([...all, ...u16(crc16(all))]);
}

/** Collects bytes → packets { id, inst, params } with a correct CRC. */
export class PacketReader {
  constructor(onpacket) {
    this.onpacket = onpacket;
    this.buf = [];
  }

  push(bytes) {
    this.buf.push(...bytes);
    for (;;) {
      let s = -1;
      for (let i = 0; i + 3 < this.buf.length; i++) {
        if (this.buf[i] === 0xff && this.buf[i + 1] === 0xff && this.buf[i + 2] === 0xfd && this.buf[i + 3] === 0x00) {
          s = i;
          break;
        }
      }
      if (s < 0) {
        this.buf = this.buf.slice(-3);
        return;
      }
      if (s) this.buf.splice(0, s);
      if (this.buf.length < 7) return;
      const len = this.buf[5] | (this.buf[6] << 8);
      if (len < 3 || len > 1024) {
        this.buf.splice(0, 4);
        continue;
      }
      if (this.buf.length < 7 + len) return;
      const p = this.buf.splice(0, 7 + len);
      const crc = p[p.length - 2] | (p[p.length - 1] << 8);
      if (crc16(p.slice(0, -2)) !== crc) continue;
      // undo the stuffing
      const body = [];
      for (let i = 7; i < p.length - 2; i++) {
        body.push(p[i]);
        const n = body.length;
        if (n >= 4 && body[n - 4] === 0xff && body[n - 3] === 0xff && body[n - 2] === 0xfd && body[n - 1] === 0xfd) body.pop();
      }
      this.onpacket({ id: p[4], inst: body[0], params: body.slice(1) });
    }
  }
}

/** −100..100 % → the speed value of a geared motor. */
export function motorValue(p) {
  p = Math.max(-100, Math.min(100, Math.round(Number(p) || 0)));
  const v = Math.round((Math.abs(p) * 1023) / 100);
  return p < 0 ? v + 1024 : v;
}

/** Web Serial at 57600 baud, raw bytes (the USB cable or a paired BT-210). */
export class RobotisSerialTransport extends SerialTransport {
  constructor() {
    super();
    this.onbytes = null;
  }

  get label() {
    const info = this.port?.getInfo?.() ?? {};
    return info.bluetoothServiceClassId ? 'Bluetooth (Web Serial)' : 'USB (Web Serial)';
  }

  get name() {
    return 'ROBOTIS';
  }

  async open() {
    this.port = await navigator.serial.requestPort(serialRequestOptions());
    await this.port.open({ baudRate: 57600 });
    this.writer = this.port.writable.getWriter();
    this._readLoop();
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

/** A DREAM II controller (client contract: lib/bricks/registry.js). Motor ports 0, 1 = ports 1, 2. */
export class RobotisCM {
  constructor(transport) {
    this.t = transport;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.model = null;
    this._chain = Promise.resolve();
    this._wait = null;
    this.reader = new PacketReader((p) => p.inst === INST.STATUS && p.id === CONTROLLER_ID && this._wait?.(p));
    transport.onbytes = (b) => {
      this._log('rx', b);
      this.reader.push(b);
    };
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /** One instruction, one status reply (one at a time: the replies carry no number). */
  _call(inst, params, ms = 400) {
    const run = async () => {
      const bytes = packet(CONTROLLER_ID, inst, params);
      const reply = new Promise((resolve) => {
        const timer = setTimeout(() => ((this._wait = null), resolve(null)), ms);
        this._wait = (p) => (clearTimeout(timer), (this._wait = null), resolve(p));
      });
      this._log('tx', bytes);
      await this.t.send(bytes);
      return reply;
    };
    const p = this._chain.then(run);
    this._chain = p.catch(() => {});
    return p;
  }

  write(addr, data) {
    return this._call(INST.WRITE, [...u16(addr), ...data]);
  }

  async read(addr, length) {
    const p = await this._call(INST.READ, [...u16(addr), ...u16(length)]);
    // params: [error, data…]
    return p && !p.params[0] ? p.params.slice(1, 1 + length) : null;
  }

  async connect() {
    await this.t.open();
    const m = await this.read(ADDR.MODEL, 2);
    if (!m) {
      await this.t.close();
      throw new Error(t('robotis.noReply'));
    }
    this.model = m[0] | (m[1] << 8);
    await this.write(ADDR.MODE, [8]); // as Entry does on connect
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: MODELS[this.model] ?? `ROBOTIS ${this.model ?? ''}`.trim() };
  }

  // ---- geared motors on ports 1 and 2 (no rotation sensors)
  async setMotor(port, power) {
    const addr = ADDR.MOTOR[port];
    if (addr == null) return;
    await this.write(addr, u16(motorValue(power)));
  }

  async stopAllMotors() {
    await this.write(ADDR.MOTOR[0], [0, 0, 0, 0]); // both ports: 152..155
  }

  // ---- sensors on ports 3 and 4 (sensor port 0, 1)
  async readByte(kind, port) {
    const addr = ADDR[kind]?.[port];
    if (addr == null) return null;
    const b = await this.read(addr, 1);
    return b ? b[0] : null;
  }

  // ---- sound: the browser plays it
  playTone(hz, ms) {
    return playBrowserTone(hz, ms);
  }

  stopSound() {
    stopBrowserTone();
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated CM-150 on the shared field: geared motors on ports 1 (left) and 2 (right). */
export class RobotisSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onbytes = null;
    this.ondisconnect = null;
    this.table = new Uint8Array(300);
    this.table.set(u16(380), ADDR.MODEL);
    this.reader = new PacketReader((p) => this._packet(p));
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'CM-150 (sim)';
  }

  async open() {
    this.world = fieldBrick(this.robot, 3);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
  }

  async send(bytes) {
    this.reader.push(bytes);
  }

  _packet({ id, inst, params }) {
    if (id !== CONTROLLER_ID) return;
    let data = [];
    const addr = params[0] | (params[1] << 8);
    if (inst === INST.WRITE) {
      this.table.set(params.slice(2), addr);
      ADDR.MOTOR.forEach((a, i) => {
        const v = this.table[a] | (this.table[a + 1] << 8);
        const power = (v >= 1024 ? -1 : 1) * Math.round(((v % 1024) * 100) / 1023);
        Object.assign(this.world.motors[i], { power, run: power ? 0x20 : 0, limit: 0, tacho: 0 });
      });
    } else if (inst === INST.READ) {
      if (addr === ADDR.ULTRASONIC[0] || addr === ADDR.ULTRASONIC[1]) this.table[addr] = Math.min(255, Math.round(this.world.wallDistance()));
      data = [...this.table.slice(addr, addr + (params[2] | (params[3] << 8)))];
    }
    const reply = packet(CONTROLLER_ID, INST.STATUS, [0, ...data]);
    setTimeout(() => this.onbytes?.(reply), 2);
  }

  async close() {
    for (const m of this.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
