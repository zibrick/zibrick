// Robot cars with a BBC micro:bit (Elecfreaks Cutebot, DFRobot Maqueen Lite / Plus V2, Yahboom
// Tiny:bit): the micro:bit runs ZiBrick's own MakeCode program (microbit/main.ts, built into
// public/microbit/zibrick-car.hex; the user copies it to the MICROBIT drive once). It talks over the
// Bluetooth UART service, no pairing, one text command per line — see microbit/main.ts.
//   UART on a micro:bit (codal / microbit-dal): the browser writes to 6e400003 and gets
//   indications on 6e400002 (the other way round from Nordic's own naming).
// The chassis (which motor driver, pins) is chosen in the app: the robot model sends "C <id>".
// Not tried on a real car.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

export const UART_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
export const UART_TO_MICROBIT = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';
export const UART_FROM_MICROBIT = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
export const CAR_HEX = 'microbit/zibrick-car.hex';
/** Chassis numbers of the program. */
export const CHASSIS = { cutebot: 1, maqueen: 2, maqueenPlus: 3, tinybit: 4 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

export class MicrobitCar {
  constructor(transport) {
    this.t = transport;
    this.power = [0, 0];
    this.chassis = 0;
    this.buttons = 0;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this._rx = '';
    this._waiting = new Map(); // reply letter → resolve
    this._keep = null;
    this._send = Promise.resolve();
  }

  _log(dir, text) {
    this.traffic.push({ dir, hex: text, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  /** One command line; writes go one after another (a write is at most 20 bytes). */
  _write(line) {
    this._send = this._send
      .catch(() => {})
      .then(() => {
        this._log('tx', line);
        return this.t.send(new TextEncoder().encode(`${line}\n`.slice(0, 20)));
      });
    return this._send;
  }

  _onBytes(b) {
    this._rx += new TextDecoder().decode(b);
    let i;
    while ((i = this._rx.search(/\r?\n/)) >= 0) {
      const line = this._rx.slice(0, i).trim();
      this._rx = this._rx.slice(i + 1);
      if (!line) continue;
      this._log('rx', line);
      const [k, ...rest] = line.split(' ');
      if (k === 'B') this.buttons = Number(rest[0]) || 0;
      this._waiting.get(k)?.(rest.map(Number));
    }
  }

  async _ask(cmd, ms = 800) {
    const reply = new Promise((r) => this._waiting.set(cmd, r));
    await this._write(cmd);
    const got = await Promise.race([reply, sleep(ms).then(() => null)]);
    this._waiting.delete(cmd);
    return got;
  }

  async connect() {
    this.t.onnotify = (b) => this._onBytes(b);
    this.t.ondisconnect = () => {
      clearInterval(this._keep);
      this.ondisconnect?.();
    };
    await this.t.open();
    const v = await this._ask('V', 1500);
    if (!v) {
      await this.t.close();
      throw new Error(t('microbitCar.noProgram'));
    }
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    clearInterval(this._keep);
    this.t.ondisconnect = null;
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  /** Which car the micro:bit sits in (CHASSIS): the robot model sends it on connecting. */
  async setChassis(id) {
    this.chassis = id;
    await this._write(`C ${id}`);
  }

  async setMotor(port, power) {
    if (port !== 0 && port !== 1) throw new Error(`no port ${port}`);
    this.power[port] = clamp(power, -100, 100);
    await this._drive();
    // the program stops the car 1 s after the last "M": drive again while moving
    if (this.power.some(Boolean)) this._keep ??= setInterval(() => this._drive().catch(() => {}), 400);
    else {
      clearInterval(this._keep);
      this._keep = null;
    }
  }

  _drive() {
    return this._write(`M ${this.power[0]} ${this.power[1]}`);
  }

  async stopAllMotors() {
    this.power = [0, 0];
    clearInterval(this._keep);
    this._keep = null;
    await this._write('S');
    await this._write('S');
  }

  async playTone(hz, ms) {
    await this._write(`T ${clamp(hz, 20, 20000)} ${clamp(ms, 1, 5000)}`);
  }

  async stopSound() {}

  async setLights(r, g, b) {
    await this._write(`L ${r} ${g} ${b}`);
  }

  /** Ultrasonic distance, cm (300 = nothing in front), or null. */
  async readDistance() {
    const r = await this._ask('D');
    return r ? r[0] : null;
  }

  /** Line sensors: [left, right], 1 = sees the dark line, or null. */
  async readLine() {
    return this._ask('N');
  }
}

// ---------------------------------------------------------------- Web Bluetooth

export class MicrobitCarBleTransport extends BleTransport {
  static defaultName = 'micro:bit';

  constructor() {
    super();
    this.onnotify = null;
  }

  requestOptions() {
    return { filters: [{ namePrefix: 'BBC micro:bit' }], optionalServices: [UART_SERVICE] };
  }

  async setup(server) {
    const svc = await server.getPrimaryService(UART_SERVICE);
    this.char = await svc.getCharacteristic(UART_TO_MICROBIT);
    await subscribe(await svc.getCharacteristic(UART_FROM_MICROBIT), (b) => this.onnotify?.(b));
  }

  send(bytes) {
    return writeFast(this.char, bytes);
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated car with the program: motors, ultrasonic (the field's walls), line sensors (the field's line). */
export class MicrobitCarSimTransport {
  constructor({ robot = 1 } = {}) {
    this.robot = robot;
    this.onnotify = null;
    this.ondisconnect = null;
    this.lines = []; // for tests
    this.lights = null;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'micro:bit (sim)';
  }

  async open() {
    this.world = fieldBrick(this.robot, 2);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.world.start();
  }

  _say(line) {
    setTimeout(() => this.onnotify?.(new TextEncoder().encode(`${line}\r\n`)), 5);
  }

  async send(bytes) {
    const line = new TextDecoder().decode(bytes).trim();
    this.lines.push(line);
    const [c, ...p] = line.split(' ');
    const n = p.map(Number);
    const m = this.world.motors;
    const set = (i, v) => Object.assign(m[i], { power: v, run: v ? 0x20 : 0, limit: 0, tacho: 0 });
    if (c === 'M') [0, 1].forEach((i) => set(i, n[i] || 0));
    else if (c === 'S') [0, 1].forEach((i) => set(i, 0));
    else if (c === 'L') this.lights = n;
    else if (c === 'V') this._say('V 1');
    else if (c === 'D') this._say(`D ${Math.min(300, Math.round(this.world.wallDistance()))}`);
    else if (c === 'N') {
      const on = this.world.onLine() ? 1 : 0;
      this._say(`N ${on} ${on}`);
    }
  }

  async close() {
    for (const mo of this.world?.motors ?? []) Object.assign(mo, { power: 0, run: 0, limit: 0 });
    this.world?.stop();
  }
}
