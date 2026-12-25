// LEGO hubs with the Pybricks firmware (pybricks.com, MIT), Bluetooth LE.
// Profile: github.com/pybricks/technical-info/blob/master/pybricks-ble-profile.md
//
// The firmware is installed by the user at code.pybricks.com (ZiBrick never flashes;
// the LEGO firmware comes back with the SPIKE app). ZiBrick downloads a small program of its
// own to the hub (lib/pybricksHub.js, compiled by scripts/build-pybricks.mjs) into the selected
// program slot, as Pybricks Code does with yours, starts it and sends it one-line commands over
// stdin. So the hub is driven live, like the NXT: Drive and Motors tabs, the joystick, block
// programs run in the browser. The program stops the motors itself when the app goes quiet.
// Hubs that can't take a program (protocol before 1.2) get the same functions pasted into the
// interactive prompt (REPL) instead.
//
// GATT: service c5f50001, one characteristic c5f50002 for commands (write with
// response, first byte = command) and events (notify, first byte = event), and
// c5f50003 with the hub's capabilities. Protocol version: Device Information,
// Software Revision String. Needs protocol 1.3+ (stdin/stdout on the Pybricks
// characteristic, firmware 3.3+).
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';
import { BleTransport, subscribe, writeAck } from './ble.js';
import { HELPER } from './pybricksHub.js';
import { PROGRAM_B64 } from './pybricksProgram.js';

export { HELPER };

const uuid = (n) => `c5f5${n.toString(16).padStart(4, '0')}-8280-46da-89f4-6d8051e4aeef`;
export const PYBRICKS_SERVICE = uuid(1);
export const PYBRICKS_CHAR = uuid(2);
export const PYBRICKS_CAPS = uuid(3);
const SW_REVISION = 0x2a28; // Device Information: Pybricks protocol version

export const CMD = { STOP: 0, START: 1, START_REPL: 2, WRITE_META: 3, WRITE_RAM: 4, WRITE_STDIN: 6 };
export const EVENT = { STATUS: 0, STDOUT: 1 };
export const STATUS_RUNNING = 1 << 6; // USER_PROGRAM_RUNNING
export const CAP_REPL = 1 << 0;
export const CAP_MULTI_MPY = 1 << 1; // takes programs in the multi-mpy6 format
export const REPL_PROGRAM_ID = 0x80; // protocol 1.4+: START with a built-in program id

const enc = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const KEEPALIVE_MS = 300; // the hub's watchdog stops the motors after a second without a line
let program = null;
/** The compiled program for the hub (lib/pybricksProgram.js), decoded once. */
export function programBytes() {
  program ??= Uint8Array.from(atob(PROGRAM_B64), (c) => c.charCodeAt(0));
  return program;
}
const u32Command = (cmd, n, extra = 0) => {
  const b = new Uint8Array(5 + extra);
  b[0] = cmd;
  new DataView(b.buffer).setUint32(1, n, true);
  return b;
};
const versionAtLeast = (v, [a, b]) => {
  const [x = 0, y = 0] = String(v).split('.').map(Number);
  return x > a || (x === a && y >= b);
};

/** Hub capabilities: <HII[B] little-endian. */
export function parseCapabilities(dv) {
  return {
    maxWrite: dv.getUint16(0, true),
    flags: dv.getUint32(2, true),
    maxProgram: dv.getUint32(6, true),
    slots: dv.byteLength > 10 ? dv.getUint8(10) : 0,
  };
}


/** Web Bluetooth link: commands, stdin and the stdout/status events. */
export class PybricksBleTransport extends BleTransport {
  static defaultName = 'Pybricks Hub';

  constructor() {
    super();
    this.onstdout = null;
    this.onstatus = null;
  }

  requestOptions() {
    return { filters: [{ services: [PYBRICKS_SERVICE] }], optionalServices: ['device_information'] };
  }

  async setup(server) {
    try {
      const dis = await server.getPrimaryService('device_information');
      this.protocol = new TextDecoder().decode(await (await dis.getCharacteristic(SW_REVISION)).readValue());
    } catch {
      this.protocol = null;
    }
    const service = await server.getPrimaryService(PYBRICKS_SERVICE);
    try {
      this.caps = parseCapabilities(await (await service.getCharacteristic(PYBRICKS_CAPS)).readValue());
    } catch {
      this.caps = null; // protocol before 1.2
    }
    this.char = await service.getCharacteristic(PYBRICKS_CHAR);
    await subscribe(this.char, (b) => this._event(b));
  }

  _event(b) {
    if (b[0] === EVENT.STDOUT) this.onstdout?.(b.slice(1));
    // status: flags, then (1.4+) the running program and (1.5+) the selected slot
    else if (b[0] === EVENT.STATUS && b.length >= 5) this.onstatus?.(new DataView(b.buffer, b.byteOffset).getUint32(1, true), b.length > 6 ? b[6] : 0);
  }

  /** One command; rejects when the hub answers with an error. */
  command(bytes) {
    return writeAck(this.char, bytes);
  }
}

// ---------------------------------------------------------------- client

/**
 * A hub with Pybricks (see the client contract in lib/bricks/registry.js).
 * `hubs`: the hub classes this model stands for (type(ThisHub()).__name__).
 */
export class PybricksHub {
  constructor(transport, { hubs = ['PrimeHub', 'InventorHub'] } = {}) {
    this.t = transport;
    this.hubs = hubs;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.traffic = [];
    this.out = ''; // stdout not yet split into lines
    this.seq = 0;
    this.pending = new Map();
    this.waitingFor = null;
    this.speaker = false;
    this.busy = {};
    this.power = {};
    this.position = {};
    this.status = 0;
    this.slot = 0; // the program slot selected on the hub (protocol 1.5+)
    this.mode = null; // 'program': ZiBrick's program runs on the hub; 'repl': the helper in the REPL
    this.onprogress = null; // ({ step: 'upload', done, total } | { step: 'start' }) while connecting
    this.lastSent = 0;
    this.keepAlive = null;
    this.echoes = 0;
    this._echoTail = '';
    this.lastError = null;
    transport.onstdout = (b) => this._stdout(b);
    transport.onstatus = (s, slot) => {
      this.status = s;
      this.slot = slot;
    };
    transport.ondisconnect = () => {
      clearInterval(this.keepAlive);
      this.ondisconnect?.();
    };
    this._decoder = new TextDecoder();
    this._chain = Promise.resolve();
  }

  _log(dir, text) {
    this.traffic.push({ dir, hex: text, at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _stdout(bytes) {
    const text = this._decoder.decode(bytes, { stream: true });
    this._log('rx', JSON.stringify(text));
    this.out += text;
    // paste mode answers every \r with "\r\n=== "
    const seen = this._echoTail + text;
    this.echoes += seen.split('=== ').length - 1;
    this._echoTail = seen.slice(-3);
    if (this.waitingFor && this.out.includes(this.waitingFor.text)) this.waitingFor.done();
    let nl;
    while ((nl = this.out.indexOf('\n')) >= 0) {
      const line = this.out.slice(0, nl).replace(/\r$/, '');
      this.out = this.out.slice(nl + 1);
      this._line(line);
    }
  }

  _line(line) {
    if (line.startsWith('===')) return; // paste mode echo
    // the first error says why (a NameError later only follows from it)
    if (/^\w*(Error|Exception)\b/.test(line) && !this.lastError) this.lastError = line;
    const m = /^@(\d+) (.*)$/.exec(line);
    if (m) {
      const id = Number(m[1]);
      const p = this.pending.get(id);
      this.pending.delete(id);
      if (m[2].startsWith('!')) {
        if (p) p.reject(new Error(`Pybricks: ${m[2].slice(1)}`));
        else this.onunsolicited?.({ error: `Pybricks: ${m[2].slice(1)}` });
      } else p?.resolve(m[2]);
    } else if (/Error|Traceback/.test(line)) this.onunsolicited?.({ error: `Pybricks: ${line}` });
  }

  /** Text to stdin, in pieces that fit one write. */
  _stdin(text) {
    // one byte of each write is the command: 19 bytes of text fit the smallest BLE write (20)
    const max = Math.max(19, (this.t.caps?.maxWrite ?? 20) - 1);
    const bytes = enc.encode(text);
    this.lastSent = Date.now();
    const p = this._chain.then(async () => {
      this._log('tx', JSON.stringify(text));
      for (let i = 0; i < bytes.length; i += max) await this.t.command(Uint8Array.from([CMD.WRITE_STDIN, ...bytes.slice(i, i + max)]));
    });
    this._chain = p.catch(() => {});
    return p;
  }

  _waitText(text, ms) {
    if (this.out.includes(text)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waitingFor = null;
        resolve(false);
      }, ms);
      this.waitingFor = {
        text,
        done: () => {
          clearTimeout(timer);
          this.waitingFor = null;
          resolve(true);
        },
      };
    });
  }

  async _waitEchoes(n, ms) {
    for (const end = Date.now() + ms; this.echoes < n; ) {
      if (Date.now() > end) return false;
      await sleep(5);
    }
    return true;
  }

  /** Run a helper function on the hub; `wait`: resolve with its result. */
  call(fn, args = [], { wait = true, ms = 3000 } = {}) {
    const id = ++this.seq;
    const arg = (a) => (typeof a === 'string' ? a : String(Math.round(a)));
    // the program reads "<id> <F> <args…>"; the REPL runs Python
    const line =
      this.mode === 'program'
        ? `${[id, fn, ...args.map(arg)].join(' ')}\n`
        : `R(${[id, fn, ...args.map((a) => (typeof a === 'string' ? `'${a}'` : arg(a)))].join(',')})\r\n`;
    const sent = this._stdin(line);
    if (!wait) return sent;
    return this._answer(id, ms, sent);
  }

  /** The answer "@id …" to a call (or the program's hello, id 0). */
  _answer(id, ms, sent = Promise.resolve()) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(t('pybricks.noAnswer')));
      }, ms);
      this.pending.set(id, {
        resolve: (v) => (clearTimeout(timer), resolve(v)),
        reject: (e) => (clearTimeout(timer), reject(e)),
      });
      sent.catch((e) => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      });
    });
  }

  async connect() {
    await this.t.open();
    // the hub's own complaint (a Traceback line) says more than ours
    const fail = async (msg) => {
      clearInterval(this.keepAlive);
      await this.t.close();
      throw new Error(this.lastError ? `${msg} (${this.lastError})` : msg);
    };
    const v = this.t.protocol;
    if (v && !versionAtLeast(v, [1, 3])) await fail(t('pybricks.update'));
    // something already running (a program started with the button): stop it
    if (this.status & STATUS_RUNNING) {
      await this.t.command(Uint8Array.of(CMD.STOP)).catch(() => {});
      await sleep(300);
    }
    this.out = '';
    this.lastError = null;
    const caps = this.t.caps;
    const info = caps && caps.flags & CAP_MULTI_MPY && programBytes().length <= caps.maxProgram ? await this._runProgram(fail) : await this._pasteHelper(fail);
    const [hub, ports, speaker] = info.split(' ');
    this.hubName = hub;
    this.portCount = Number(ports);
    this.speaker = speaker === '1';
    if (!this.hubs.includes(hub)) await fail(t('pybricks.wrongHub', { hub }));
    if (this.mode === 'program') {
      // "still here" for the watchdog of the program, when nothing else was sent
      this.keepAlive = setInterval(() => {
        if (Date.now() - this.lastSent >= KEEPALIVE_MS - 50) this._stdin('\n').catch(() => {});
      }, KEEPALIVE_MS);
    }
  }

  /** Download ZiBrick's program into the selected slot and start it; resolves with its hello. */
  async _runProgram(fail) {
    this.mode = 'program';
    const prog = programBytes();
    const total = prog.length;
    const chunk = Math.max(1, (this.t.caps.maxWrite ?? 20) - 5);
    // as the profile says: size 0 first (no half-written program runs), the bytes, the real size
    this.onprogress?.({ step: 'upload', done: 0, total });
    await this.t.command(u32Command(CMD.WRITE_META, 0));
    for (let off = 0; off < total; off += chunk) {
      const part = prog.subarray(off, off + chunk);
      const b = u32Command(CMD.WRITE_RAM, off, part.length);
      b.set(part, 5);
      await this.t.command(b);
      this.onprogress?.({ step: 'upload', done: off + part.length, total });
    }
    await this.t.command(u32Command(CMD.WRITE_META, total));
    this.onprogress?.({ step: 'start' });
    const hello = this._answer(0, 8000);
    // hubs with slots (1.4+) start the slot the program went to: the selected one
    const slots = this.t.caps.slots > 0 && versionAtLeast(this.t.protocol, [1, 4]);
    await this.t.command(slots ? Uint8Array.of(CMD.START, this.slot) : Uint8Array.of(CMD.START));
    return hello.catch(() => fail(t('pybricks.noAnswer')));
  }

  /** Older hubs: the helper pasted into the REPL; resolves with the hub's description. */
  async _pasteHelper(fail) {
    this.mode = 'repl';
    const v = this.t.protocol;
    if (this.t.caps && !(this.t.caps.flags & CAP_REPL)) await fail(t('pybricks.noRepl'));
    // the REPL: a built-in program since protocol 1.4, its own command before
    try {
      if (v && versionAtLeast(v, [1, 4])) await this.t.command(Uint8Array.of(CMD.START, REPL_PROGRAM_ID));
      else throw new Error('old');
    } catch {
      await this.t.command(Uint8Array.of(CMD.START_REPL));
    }
    if (!(await this._waitText('>>> ', 4000))) await fail(t('pybricks.noRepl'));
    // paste mode (Ctrl-E … Ctrl-D): the helper goes in without auto-indent.
    // One line at a time, each after the hub echoed the one before ("=== …"):
    // the hub's stdin buffer is small and it echoes while it reads.
    this.out = '';
    await this._stdin('\x05');
    if (!(await this._waitText('=== ', 3000))) await fail(t('pybricks.noRepl'));
    this.echoes = 0;
    const lines = HELPER.trimEnd().split('\n');
    for (let i = 0; i < lines.length; i++) {
      await this._stdin(`${lines[i]}\r\n`);
      if (!(await this._waitEchoes(i + 1, 3000))) await fail(t('pybricks.noAnswer'));
    }
    this.out = '';
    await this._stdin('\x04');
    if (!(await this._waitText('>>> ', 8000))) await fail(t('pybricks.noRepl'));
    return this.call('I').catch(() => fail(t('pybricks.noAnswer')));
  }

  async disconnect() {
    clearInterval(this.keepAlive);
    try {
      await this.stopAllMotors();
      await this.t.command(Uint8Array.of(CMD.STOP));
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.t.name };
  }

  // ---- motors
  async setMotor(port, power, degrees = 0) {
    power = clamp(power, -100, 100);
    this.power[port] = power;
    if (degrees && power) {
      this.busy[port] = true;
      return this.call('G', [port, power, Math.abs(degrees)], { wait: false });
    }
    this.busy[port] = false;
    return this.call('M', [port, power], { wait: false });
  }

  async getOutputState(port) {
    // busy, angle, stalled, load (mNm; the REPL helper of old hubs answers the same)
    const [busy, angle, stalled = 0, load = 0] = (await this.call('S', [port])).split(' ').map(Number);
    this.busy[port] = !!busy;
    this.position[port] = angle;
    return { power: this.power[port] ?? 0, runState: busy ? 0x20 : 0, rotationCount: angle, tachoCount: angle, stalled: !!stalled, load };
  }

  resetMotorPosition(port) {
    return this.call('Z', [port]);
  }

  async stopAllMotors() {
    this.busy = {};
    this.power = {};
    return this.call('X', [], { wait: false });
  }

  // ---- sensors
  /** w: 'c' color (NXT number), 'r' reflected light %, 'd' distance mm, 't' pressed. */
  async read(port, w) {
    const v = await this.call('V', [port, w], { ms: 6000 });
    return v === 'none' ? null : Number(v);
  }

  async detectSensor(port) {
    const k = await this.call('K', [port], { ms: 10000 }); // finding the device tries each kind in turn
    return { color: ['colorFull', 'lightActive'], cds: ['colorFull', 'lightActive'], distance: ['ultrasonic'], force: ['touch'] }[k] ?? (k === 'none' ? ['none'] : []);
  }

  async getBatteryPct() {
    const mv = Number(await this.call('B'));
    return clamp(((mv - 6000) / 2300) * 100, 0, 100); // 2 Li-ion cells: about 6.0–8.3 V
  }

  // ---- sound: the hub's speaker (SPIKE Prime, Robot Inventor) or the browser
  async playTone(hz, ms) {
    if (!this.speaker) return playBrowserTone(hz, ms);
    await this.call('T', [clamp(hz, 100, 10000), clamp(ms, 1, 10000)], { wait: false });
  }

  stopSound() {
    stopBrowserTone();
    return Promise.resolve();
  }

  /** The 5 × 5 light matrix (SPIKE Prime, Robot Inventor): 25 bits, bit 0 = top left, row by row. */
  async showMatrix(bits) {
    await this.call('D', [bits & 0x1ffffff], { wait: false });
  }
}

// ---------------------------------------------------------------- simulator

/**
 * A pretend Pybricks hub, acting on the shared field (motors on A, B; C distance, D color,
 * E force): it takes ZiBrick's program (any downloaded bytes count as it) and answers its
 * lines, or offers a REPL that understands only the helper's calls.
 */
export class PybricksSim {
  constructor({ hub = 'PrimeHub', ports = { 0: 'motor', 1: 'motor', 2: 'distance', 3: 'color', 4: 'force' }, speaker = true, robot = 1 } = {}) {
    this.hub = hub;
    this.ports = ports;
    this.speaker = speaker;
    this.portCount = { EssentialHub: 2, CityHub: 2, TechnicHub: 4, MoveHub: 4 }[hub] ?? 6;
    this.world = fieldBrick(robot, 6);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.running = false;
    this.paste = null;
    this.helper = false;
    this.input = '';
    this.programSize = 0; // the downloaded program (its meta size)
    this.program = false; // the program runs (not the REPL)
    this.lastLine = 0;
    this.print = () => {};
  }

  command(b) {
    const busy = () => {
      if (this.running) throw Object.assign(new Error('busy'), { name: 'NetworkError' });
    };
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b[0] === CMD.WRITE_META) {
      busy();
      this.programSize = dv.getUint32(1, true);
    } else if (b[0] === CMD.WRITE_RAM) {
      busy();
    } else if (b[0] === CMD.START && b[1] !== REPL_PROGRAM_ID && this.programSize) {
      busy();
      this.running = true;
      this.program = true;
      this.helper = true;
      this.lastLine = Date.now();
      // the program's watchdog: a second without a line stops the motors
      this.watchdog = setInterval(() => {
        if (Date.now() - this.lastLine > 1000) for (const m of this.world.motors) Object.assign(m, { power: 0, run: 0, limit: 0 });
      }, 100);
      setTimeout(() => this.print(`@0 ${this.hub} ${this.portCount} ${this.speaker ? 1 : 0}\r\n`), 5);
    } else if (b[0] === CMD.START || b[0] === CMD.START_REPL) {
      busy();
      this.running = true;
      setTimeout(() => this.print('Pybricks MicroPython (sim)\r\n>>> '), 5);
    } else if (b[0] === CMD.STOP) {
      this.running = false;
      this.program = false;
      clearInterval(this.watchdog);
      for (const m of this.world.motors) Object.assign(m, { power: 0, run: 0, limit: 0 });
    } else if (b[0] === CMD.WRITE_STDIN && this.running) {
      this.input += new TextDecoder().decode(b.slice(1));
      if (this.program) this._lines();
      else this._consume();
    }
  }

  /** The program: "<id> <F> <args…>" lines, an empty one only keeps the watchdog quiet. */
  _lines() {
    let nl;
    while ((nl = this.input.indexOf('\n')) >= 0) {
      const p = this.input.slice(0, nl).trim().split(/\s+/).filter(Boolean);
      this.input = this.input.slice(nl + 1);
      this.lastLine = Date.now();
      if (p.length >= 2) this.print(this._exec(Number(p[0]), p[1], p.slice(2).map((x) => (/^-?\d+$/.test(x) ? Number(x) : x))));
    }
  }

  _consume() {
    for (;;) {
      if (this.paste != null) {
        // like MicroPython: every line is echoed after "=== "
        let nl;
        while ((nl = this.input.indexOf('\r\n')) >= 0 && this.input.indexOf('\x04') < 0) {
          const line = this.input.slice(0, nl);
          this.paste += `${line}\n`;
          this.input = this.input.slice(nl + 2);
          this.print(`${line}\r\n=== `);
        }
        const end = this.input.indexOf('\x04');
        if (end < 0) return;
        this.paste += this.input.slice(0, end);
        this.input = this.input.slice(end + 1);
        this.helper = this.paste.includes('def R(');
        this.paste = null;
        this.print('\r\n>>> ');
        continue;
      }
      if (this.input[0] === '\x05') {
        this.input = this.input.slice(1);
        this.paste = '';
        this.print('\r\npaste mode; Ctrl-C to cancel, Ctrl-D to finish\r\n=== ');
        continue;
      }
      const nl = this.input.indexOf('\r\n');
      if (nl < 0) return;
      const line = this.input.slice(0, nl);
      this.input = this.input.slice(nl + 2);
      this.print(`${line}\r\n${this._run(line)}>>> `);
    }
  }

  _run(line) {
    const m = /^R\((\d+),(\w)(?:,(.*))?\)$/.exec(line);
    if (!m || !this.helper) return "NameError: name 'R' isn't defined\r\n";
    const [, id, fn, rest] = m;
    return this._exec(id, fn, rest ? rest.split(',').map((s) => (/^'/.test(s) ? s.slice(1, -1) : Number(s))) : []);
  }

  /** One helper call, answered as R prints it. */
  _exec(id, fn, a) {
    const w = this.world;
    const kind = (i) => (i < this.portCount ? this.ports[i] ?? 'none' : 'none');
    const mo = (i) => (kind(i) === 'motor' ? w.motors[i] : null);
    let v = 'None';
    switch (fn) {
      case 'I':
        v = `${this.hub} ${this.portCount} ${this.speaker ? 1 : 0}`;
        break;
      case 'K':
        v = kind(a[0]);
        break;
      case 'M':
        if (!mo(a[0])) v = 'none';
        else Object.assign(mo(a[0]), { power: a[1], run: a[1] ? 0x20 : 0, limit: 0, tacho: 0 });
        break;
      case 'G':
        if (!mo(a[0])) v = 'none';
        else Object.assign(mo(a[0]), { power: a[1], run: 0x20, limit: a[2], tacho: 0 });
        break;
      case 'S':
        v = mo(a[0]) ? `${mo(a[0]).run ? 1 : 0} ${Math.round(mo(a[0]).rot)} 0 ${Math.round(Math.abs(mo(a[0]).power) * 2)}` : '0 0 0 0';
        break;
      case 'Z':
        if (mo(a[0])) mo(a[0]).rot = 0;
        break;
      case 'X':
        for (const x of w.motors) Object.assign(x, { power: 0, run: 0, limit: 0 });
        break;
      case 'V': {
        const k = kind(a[0]);
        if (a[1] === 'c' && k === 'color') v = w.onLine() ? 1 : 6;
        else if (a[1] === 'r' && k === 'color') v = w.onLine() ? 8 : 70;
        else if (a[1] === 'd' && k === 'distance') v = Math.min(2000, Math.round(w.wallDistance() * 10));
        else if (a[1] === 't' && k === 'force') v = w.bumped ? 1 : 0;
        else v = 'none';
        break;
      }
      case 'B':
        v = 7900;
        break;
      case 'T':
        if (!this.speaker) v = "!AttributeError('speaker')";
        break;
      case 'D':
        w.matrix = a[0];
        w.onchange?.();
        break;
    }
    return `@${id} ${v}\r\n`;
  }
}

export class PybricksSimTransport {
  static options = {};

  constructor({ robot = 1 } = {}) {
    this.robot = robot; // which robot on the field (stores/fleet.js)
    this.onstdout = null;
    this.onstatus = null;
    this.ondisconnect = null;
    this.protocol = '1.4.0';
    this.caps = { maxWrite: 158, flags: CAP_REPL | CAP_MULTI_MPY, maxProgram: 32768, slots: 5 };
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return 'Pybricks Hub (sim)';
  }

  async open() {
    this.sim = new PybricksSim({ ...this.constructor.options, robot: this.robot });
    this.sim.world.start();
    this.sim.print = (text) => {
      const b = enc.encode(text);
      // like BLE notifications: small pieces
      for (let i = 0; i < b.length; i += 40) {
        const part = b.slice(i, i + 40);
        setTimeout(() => this.onstdout?.(part), 1);
      }
    };
  }

  async command(bytes) {
    await sleep(1);
    this.sim.command(bytes);
  }

  async close() {
    this.sim?.command(Uint8Array.of(CMD.STOP));
    this.sim?.world.stop();
  }
}

export class PybricksEssentialSimTransport extends PybricksSimTransport {
  static options = { hub: 'EssentialHub', ports: { 0: 'motor', 1: 'motor' }, speaker: false };
}
export class PybricksTechnicSimTransport extends PybricksSimTransport {
  static options = { hub: 'TechnicHub', ports: { 0: 'motor', 1: 'motor', 3: 'motor' }, speaker: false };
}
export class PybricksCitySimTransport extends PybricksSimTransport {
  static options = { hub: 'CityHub', ports: { 0: 'dc', 1: 'cds' }, speaker: false };
}
export class PybricksMoveSimTransport extends PybricksSimTransport {
  static options = { hub: 'MoveHub', ports: { 0: 'motor', 1: 'motor', 2: 'cds', 3: 'motor' }, speaker: false };
}
