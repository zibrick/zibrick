// LEGO hubs with the Pybricks firmware (pybricks.com, MIT), Bluetooth LE.
// Profile: github.com/pybricks/technical-info/blob/master/pybricks-ble-profile.md
//
// The firmware is installed by the user at code.pybricks.com (ZiBrick never flashes;
// the LEGO firmware comes back with the SPIKE app). Pybricks runs MicroPython with an
// interactive prompt (REPL): ZiBrick starts it, pastes a small helper (HELPER below)
// and then sends one-line commands over stdin. So the hub is driven live, like the
// NXT: Drive and Motors tabs, the joystick, block programs run in the browser.
//
// GATT: service c5f50001, one characteristic c5f50002 for commands (write with
// response, first byte = command) and events (notify, first byte = event), and
// c5f50003 with the hub's capabilities. Protocol version: Device Information,
// Software Revision String. Needs protocol 1.3+ (stdin/stdout on the Pybricks
// characteristic, firmware 3.3+) and a hub with the REPL.
import { t } from '../i18n/index.js';
import { fieldBrick } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';
import { BleTransport, subscribe, writeAck } from './ble.js';

const uuid = (n) => `c5f5${n.toString(16).padStart(4, '0')}-8280-46da-89f4-6d8051e4aeef`;
export const PYBRICKS_SERVICE = uuid(1);
export const PYBRICKS_CHAR = uuid(2);
export const PYBRICKS_CAPS = uuid(3);
const SW_REVISION = 0x2a28; // Device Information: Pybricks protocol version

export const CMD = { STOP: 0, START: 1, START_REPL: 2, WRITE_STDIN: 6 };
export const EVENT = { STATUS: 0, STDOUT: 1 };
export const STATUS_RUNNING = 1 << 6; // USER_PROGRAM_RUNNING
export const CAP_REPL = 1 << 0;
export const REPL_PROGRAM_ID = 0x80; // protocol 1.4+: START with a built-in program id

const enc = new TextEncoder();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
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

// The helper pasted into the REPL (Pybricks API: docs.pybricks.com). MicroPython on the hub has
// no __name__ on classes: the hub's class name comes from str(type(H)) = "<class 'PrimeHub'>".
// R(id, f, args…) runs f and prints "@id value" (or "@id !error") on its own line.
// Ports by index: 0 = A … The devices are found on first use and remembered.
export const HELPER = `from pybricks.hubs import ThisHub
from pybricks.parameters import Port, Stop, Color
from pybricks.pupdevices import Motor, DCMotor, ColorSensor, UltrasonicSensor, ForceSensor, ColorDistanceSensor
H = ThisHub()
_N = str(type(H))
_N = _N[_N.find("'") + 1:_N.rfind("'")] if "'" in _N else _N
_N = _N.split('.')[-1]
_P = [getattr(Port, n) for n in {'PrimeHub': 'ABCDEF', 'InventorHub': 'ABCDEF', 'TechnicHub': 'ABCD'}.get(_N, 'AB') if hasattr(Port, n)]
_D = {}
_KS = ((Motor, 'motor'), (ColorSensor, 'color'), (UltrasonicSensor, 'distance'), (ForceSensor, 'force'), (ColorDistanceSensor, 'cds'), (DCMotor, 'dc'))
_C = ((Color.BLACK, 1), (Color.BLUE, 2), (Color.GREEN, 3), (Color.YELLOW, 4), (Color.RED, 5), (Color.WHITE, 6))
def _dev(i, fresh=False):
    if not fresh and i in _D:
        return _D[i]
    _D[i] = (None, 'none')
    for c, k in _KS:
        try:
            d = c(_P[i])
            if k == 'color':
                d.detectable_colors([Color.BLACK, Color.BLUE, Color.GREEN, Color.YELLOW, Color.RED, Color.WHITE, Color.NONE])
            _D[i] = (d, k)
            break
        except Exception:
            pass
    return _D[i]
def R(i, f, *a):
    try:
        v = f(*a)
    except Exception as e:
        v = '!' + repr(e)
    print('@' + str(i), v)
def I():
    return '%s %d %d' % (_N, len(_P), 1 if hasattr(H, 'speaker') else 0)
def K(i):
    return _dev(i, True)[1]
def _m(i):
    d, k = _dev(i)
    if k not in ('motor', 'dc'):
        d, k = _dev(i, True)
    return d, k
def M(i, p):
    d, k = _m(i)
    if d is None:
        return 'none'
    if p:
        d.dc(p)
    else:
        d.brake()
def G(i, p, deg):
    d, k = _m(i)
    if k != 'motor':
        return 'none'
    d.run_angle(p * d.control.limits()[0] // 100, deg, Stop.BRAKE, False)
def S(i):
    d, k = _dev(i)
    if k != 'motor':
        return '0 0'
    return '%d %d' % (0 if d.done() else 1, d.angle())
def Z(i):
    d, k = _dev(i)
    if k == 'motor':
        d.reset_angle(0)
def X():
    for d, k in _D.values():
        if k in ('motor', 'dc'):
            d.brake()
def V(i, w):
    d, k = _dev(i)
    if d is None or k in ('motor', 'dc'):
        d, k = _dev(i, True)
    if w == 'c' and k in ('color', 'cds'):
        c = d.color()
        for a, b in _C:
            if c == a:
                return b
        return 0
    if w == 'r' and k in ('color', 'cds'):
        return d.reflection()
    if w == 'd' and k == 'distance':
        return d.distance()
    if w == 't' and k == 'force':
        return 1 if d.pressed() else 0
    return 'none'
def B():
    return H.battery.voltage()
def T(f, ms):
    H.speaker.beep(f, ms)
`;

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
    else if (b[0] === EVENT.STATUS && b.length >= 5) this.onstatus?.(new DataView(b.buffer, b.byteOffset).getUint32(1, true));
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
    this.echoes = 0;
    this._echoTail = '';
    this.lastError = null;
    transport.onstdout = (b) => this._stdout(b);
    transport.onstatus = (s) => (this.status = s);
    transport.ondisconnect = () => this.ondisconnect?.();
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
    const line = `R(${[id, fn, ...args.map((a) => (typeof a === 'string' ? `'${a}'` : String(Math.round(a))))].join(',')})\r\n`;
    const sent = this._stdin(line);
    if (!wait) return sent;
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
      await this.t.close();
      throw new Error(this.lastError ? `${msg} (${this.lastError})` : msg);
    };
    const v = this.t.protocol;
    if (v && !versionAtLeast(v, [1, 3])) await fail(t('pybricks.update'));
    if (this.t.caps && !(this.t.caps.flags & CAP_REPL)) await fail(t('pybricks.noRepl'));
    // something already running (a program started with the button): stop it
    if (this.status & STATUS_RUNNING) {
      await this.t.command(Uint8Array.of(CMD.STOP)).catch(() => {});
      await sleep(300);
    }
    this.out = '';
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
    this.lastError = null;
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
    const [hub, ports, speaker] = (await this.call('I').catch(() => fail(t('pybricks.noAnswer')))).split(' ');
    this.hubName = hub;
    this.portCount = Number(ports);
    this.speaker = speaker === '1';
    if (!this.hubs.includes(hub)) await fail(t('pybricks.wrongHub', { hub }));
  }

  async disconnect() {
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
    const [busy, angle] = (await this.call('S', [port])).split(' ').map(Number);
    this.busy[port] = !!busy;
    this.position[port] = angle;
    return { power: this.power[port] ?? 0, runState: busy ? 0x20 : 0, rotationCount: angle, tachoCount: angle };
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
}

// ---------------------------------------------------------------- simulator

/**
 * A pretend Pybricks hub: a REPL that understands only the helper's calls,
 * acting on the shared field (motors on A, B; C distance, D color, E force).
 */
export class PybricksSim {
  constructor({ hub = 'PrimeHub', ports = { 0: 'motor', 1: 'motor', 2: 'distance', 3: 'color', 4: 'force' }, speaker = true, robot = 1 } = {}) {
    this.hub = hub;
    this.ports = ports;
    this.speaker = speaker;
    this.portCount = hub === 'EssentialHub' ? 2 : 6;
    this.world = fieldBrick(robot, 6);
    this.world.drive = { ...this.world.drive, left: 0, right: 1, dirLeft: 1, dirRight: 1, synced: null };
    this.running = false;
    this.paste = null;
    this.helper = false;
    this.input = '';
    this.print = () => {};
  }

  command(b) {
    if (b[0] === CMD.START || b[0] === CMD.START_REPL) {
      if (this.running) throw Object.assign(new Error('busy'), { name: 'NetworkError' });
      this.running = true;
      setTimeout(() => this.print('Pybricks MicroPython (sim)\r\n>>> '), 5);
    } else if (b[0] === CMD.STOP) {
      this.running = false;
      for (const m of this.world.motors) Object.assign(m, { power: 0, run: 0, limit: 0 });
    } else if (b[0] === CMD.WRITE_STDIN && this.running) {
      this.input += new TextDecoder().decode(b.slice(1));
      this._consume();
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
    const a = rest ? rest.split(',').map((s) => (/^'/.test(s) ? s.slice(1, -1) : Number(s))) : [];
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
        v = mo(a[0]) ? `${mo(a[0]).run ? 1 : 0} ${Math.round(mo(a[0]).rot)}` : '0 0';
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
    this.caps = { maxWrite: 158, flags: CAP_REPL, maxProgram: 0, slots: 0 };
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
