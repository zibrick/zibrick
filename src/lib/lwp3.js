// LEGO Wireless Protocol 3.0 ("Powered Up"): BOOST Move Hub (88006), Technic Hub
// (88012), City Hub (88009) with LEGO's own firmware — no firmware change needed.
// Source: LEGO's documentation https://lego.github.io/lego-ble-wireless-protocol-docs/
// (device modes of the Color & Distance sensor as in node-poweredup, MIT).
//
// One GATT characteristic for both directions (write + notify). Every message:
//   [length][hub id 0x00][message type][payload…]   (length 1 byte below 128)
// The hub reports what is plugged in (Hub Attached I/O) and sends values of the
// ports we subscribe to (Port Input Format Setup → Port Value). Motors are driven
// live with Port Output Commands, so these hubs work like the NXT in ZiBrick:
// programs run in the browser.
//
// The hubs have no speaker (the LEGO apps played sounds on the tablet): tones are
// played by the browser instead.

import { t } from '../i18n/index.js';
import { SimBrick, SimTransport } from './simulator.js';
import { playBrowserTone, stopBrowserTone } from './webaudio.js';
import { BleTransport, subscribe, writeFast } from './ble.js';

export const LWP3_SERVICE = '00001623-1212-efde-1623-785feabcd123';
export const LWP3_CHAR = '00001624-1212-efde-1623-785feabcd123';

export const MSG = {
  HUB_PROPERTY: 0x01,
  HUB_ACTION: 0x02,
  HUB_ATTACHED_IO: 0x04,
  ERROR: 0x05,
  PORT_INPUT_FORMAT_SETUP: 0x41,
  PORT_VALUE: 0x45,
  PORT_INPUT_FORMAT: 0x47,
  PORT_OUTPUT: 0x81,
  PORT_OUTPUT_FEEDBACK: 0x82,
};
export const PROP = { NAME: 0x01, BUTTON: 0x02, BATTERY: 0x06, SYSTEM_TYPE: 0x0b };
export const PROP_OP = { SET: 0x01, ENABLE: 0x02, DISABLE: 0x03, REQUEST: 0x05, UPDATE: 0x06 };
export const SYSTEM_TYPE = { 0x20: 'duplotrain', 0x40: 'boost', 0x41: 'cityhub', 0x42: 'remote', 0x43: 'mario', 0x44: 'mario', 0x45: 'mario', 0x80: 'technichub', 0x83: 'essential', 0x84: 'technicmove' };
export const END_STATE = { FLOAT: 0, HOLD: 126, BRAKE: 127 };
export const NAME_MAX = 14;

/** IO type ids (the hub tells which device is on a port). */
export const IO = {
  MOTOR: 0x01,
  TRAIN_MOTOR: 0x02,
  LIGHT: 0x08,
  RGB_LIGHT: 0x17,
  COLOR_DISTANCE: 0x25,
  BOOST_MOTOR: 0x26,
  MOVE_HUB_MOTOR: 0x27,
  TILT: 0x28,
  TECHNIC_L: 0x2e,
  TECHNIC_XL: 0x2f,
  SPIKE_M: 0x30,
  SPIKE_L: 0x31,
  SPIKE_S: 0x41,
  TECHNIC_M_GREY: 0x4b,
  TECHNIC_L_GREY: 0x4c,
  // SPIKE sensors (Technic Hub, SPIKE Essential hub): as in node-poweredup (MIT)
  SPIKE_COLOR: 0x3d, // modes 0 color (LEGO color number, 255 none), 1 reflected %, 2 ambient %
  SPIKE_DISTANCE: 0x3e, // mode 0 distance in mm (UInt16; 40–2500, beyond: no echo)
  SPIKE_FORCE: 0x3f, // mode 0 force (0.1 N), 1 touched (0/1)
  REMOTE_BUTTON: 0x37, // Powered Up remote (88010): the + / red / − buttons of one side
  // DUPLO train base (10874, 10875, 10427, 10428): ports 0 motor, 1 speaker, 0x11 light,
  // 0x12 color sensor (under the train), 0x13 speedometer — as in node-poweredup (MIT)
  DUPLO_MOTOR: 0x29,
  DUPLO_SPEAKER: 0x2a,
  DUPLO_COLOR: 0x2b,
  DUPLO_SPEEDOMETER: 0x2c,
  // Technic Hub's own sensors: 0x63 tilt (mode 0: yaw, pitch, roll in degrees, 3 × Int16)
  TECHNIC_HUB_TILT: 0x3b,
  // LEGO Mario / Luigi / Peach: 0 accelerometer, 1 color & barcode scanner, 2 pants
  MARIO_ACCEL: 0x47,
  MARIO_BARCODE: 0x49,
  MARIO_PANTS: 0x4a,
};
const MOTORS = new Set([IO.MOTOR, IO.TRAIN_MOTOR, IO.DUPLO_MOTOR, IO.BOOST_MOTOR, IO.MOVE_HUB_MOTOR, IO.TECHNIC_L, IO.TECHNIC_XL, IO.SPIKE_M, IO.SPIKE_L, IO.SPIKE_S, IO.TECHNIC_M_GREY, IO.TECHNIC_L_GREY]);
const TACHO_MOTORS = new Set([IO.BOOST_MOTOR, IO.MOVE_HUB_MOTOR, IO.TECHNIC_L, IO.TECHNIC_XL, IO.SPIKE_M, IO.SPIKE_L, IO.SPIKE_S, IO.TECHNIC_M_GREY, IO.TECHNIC_L_GREY]);
export const isMotor = (io) => MOTORS.has(io);
export const hasTacho = (io) => TACHO_MOTORS.has(io);

/** Color & Distance sensor modes. */
export const CD_MODE = { COLOR: 0, DISTANCE: 1, REFLECT: 3 };

const u16 = (r) => (r.length >= 2 ? r[0] | (r[1] << 8) : null);
const spikeCm = (r) => {
  const mm = u16(r);
  return mm == null || mm === 0xffff || mm === 0 ? 255 : Math.round(mm / 10);
};
/**
 * Which mode of which device gives a sensor kind, and how its value reads: [mode, (raw bytes) → value].
 * Values are the same for every device: colorFull — a LEGO color number (255 = none),
 * ultrasonic — cm (255 = nothing), lightActive / lightAmbient — %, touch — 0/1.
 */
export const SENSOR_MODES = {
  [IO.COLOR_DISTANCE]: {
    colorFull: [CD_MODE.COLOR, (r) => r[0]],
    ultrasonic: [CD_MODE.DISTANCE, (r) => cdDistanceCm(r[0])],
    lightActive: [CD_MODE.REFLECT, (r) => r[0]],
  },
  [IO.SPIKE_COLOR]: {
    colorFull: [0, (r) => (r[0] > 10 ? 255 : r[0])],
    lightActive: [1, (r) => r[0]],
    lightAmbient: [2, (r) => r[0]],
  },
  [IO.SPIKE_DISTANCE]: { ultrasonic: [0, spikeCm] },
  [IO.SPIKE_FORCE]: { touch: [1, (r) => (r[0] ? 1 : 0)] },
};
/** Tacho motor: mode 2 = position in degrees (Int32). */
export const MOTOR_POS_MODE = 2;
// Color & Distance sensor colors (0–10, 255 = none) → NXT color numbers of the blocks
export const CD_TO_NXT_COLOR = { 0: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4, 9: 5, 10: 6 };
export const CD_COLORS = ['black', 'magenta', 'purple', 'blue', 'azure', 'turquoise', 'green', 'yellow', 'orange', 'red', 'white'];
/** Distance 0..10 → cm (as node-poweredup: inches, minus the sensor's own 2 cm); 10 = nothing near. */
export const cdDistanceCm = (raw) => (raw >= 10 ? 255 : Math.max(0, Math.floor(raw * 25.4) - 20) / 10);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');

/** A message with the common header. */
export function message(type, payload = []) {
  const n = payload.length + 3;
  if (n > 127) throw new Error('LWP3: long messages are not used');
  return Uint8Array.from([n, 0x00, type, ...payload]);
}
const int32 = (v) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, v, true);
  return [...b];
};

export const REQ = {
  property: (prop, op, data = []) => message(MSG.HUB_PROPERTY, [prop, op, ...data]),
  setName: (name) => message(MSG.HUB_PROPERTY, [PROP.NAME, PROP_OP.SET, ...new TextEncoder().encode(name).slice(0, NAME_MAX)]),
  subscribe: (port, mode, delta = 1) => message(MSG.PORT_INPUT_FORMAT_SETUP, [port, mode, ...int32(delta), 1]),
  // Port Output Command: execute immediately (0x10) + command feedback (0x01)
  power: (port, power) => message(MSG.PORT_OUTPUT, [port, 0x11, 0x51, 0x00, power & 0xff]),
  speedForDegrees: (port, degrees, speed, end = END_STATE.BRAKE) =>
    message(MSG.PORT_OUTPUT, [port, 0x11, 0x0b, ...int32(Math.abs(degrees)), clamp(speed, -100, 100) & 0xff, 100, end, 0]),
  presetEncoder: (port, position = 0) => message(MSG.PORT_OUTPUT, [port, 0x11, 0x51, MOTOR_POS_MODE, ...int32(position)]),
  // hub light: port 0x32 on hubs, 0x34 on the remote; mode 0 = LEGO color number
  // Write Direct Mode Data: a device's output mode (the DUPLO speaker)
  direct: (port, mode, data) => message(MSG.PORT_OUTPUT, [port, 0x11, 0x51, mode, ...data]),
  ledColor: (color, port = 0x32) => message(MSG.PORT_OUTPUT, [port, 0x11, 0x51, 0x00, color]),
  switchOff: () => message(MSG.HUB_ACTION, [0x01]),
};

/** Split a notification into messages (one notification may hold several). */
export function parseMessages(bytes) {
  const out = [];
  let i = 0;
  while (i + 3 <= bytes.length) {
    let len = bytes[i];
    let head = 1;
    if (len & 0x80) {
      len = (len & 0x7f) | (bytes[i + 1] << 7);
      head = 2;
    }
    if (len < head + 2 || i + len > bytes.length) break;
    out.push({ type: bytes[i + head + 1], payload: bytes.slice(i + head + 2, i + len) });
    i += len;
  }
  return out;
}

/** Web Bluetooth link to any LWP3 hub. */
export class Lwp3BleTransport extends BleTransport {
  static defaultName = 'LEGO Hub';

  constructor() {
    super();
    this.onmessage = null;
    this.char = null;
  }

  requestOptions() {
    return { filters: [{ services: [LWP3_SERVICE] }] };
  }

  async setup(server) {
    const service = await server.getPrimaryService(LWP3_SERVICE);
    this.char = await service.getCharacteristic(LWP3_CHAR);
    await subscribe(this.char, (b) => this.onmessage?.(b));
  }

  send(bytes) {
    return writeFast(this.char, bytes);
  }
}

// ---------------------------------------------------------------- client

/**
 * A Powered Up hub (see the client contract in lib/bricks/registry.js).
 * `motorPortIds` / `sensorPortIds`: ZiBrick port number → hub port id.
 */
export class PoweredUpHub {
  constructor(transport, { kind = 'boost', motorPortIds = [0, 1, 2, 3], sensorPortIds = [2, 3] } = {}) {
    this.t = transport;
    this.kind = kind;
    this.motorPortIds = motorPortIds;
    this.sensorPortIds = sensorPortIds;
    this.ondisconnect = null;
    this.onunsolicited = null;
    this.onchange = null; // after every notification (the remote uses it for its buttons)
    this.button = 0; // the hub's own (green) button: 1 = pressed
    this.traffic = [];
    this.devices = new Map(); // hub port id → { io, mode, value, busy, position }
    this.power = {};
    this.battery = null;
    this.name = null;
    this.systemType = null;
    this._chain = Promise.resolve();
    this._waiters = [];
    transport.onmessage = (bytes) => this._receive(bytes);
    transport.ondisconnect = () => this.ondisconnect?.();
  }

  _log(dir, bytes) {
    this.traffic.push({ dir, hex: toHex(bytes), at: Date.now() });
    if (this.traffic.length > 200) this.traffic.splice(0, this.traffic.length - 200);
  }

  _write(bytes) {
    const p = this._chain.then(() => {
      this._log('tx', bytes);
      return this.t.send(bytes);
    });
    this._chain = p.catch(() => {});
    return p;
  }

  _receive(bytes) {
    this._log('rx', bytes);
    for (const m of parseMessages(bytes)) this._handle(m);
    for (const w of [...this._waiters]) if (w.test()) w.done();
    this.onchange?.();
  }

  _handle({ type, payload: p }) {
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
    switch (type) {
      case MSG.HUB_ATTACHED_IO: {
        const port = p[0];
        if (p[1] === 0x00) this.devices.delete(port);
        else if (p[1] === 0x01 && p.length >= 4) {
          this.devices.set(port, { io: dv.getUint16(2, true), mode: null, value: null, busy: false, position: 0 });
          // a motor reported after connect() (late, or plugged in later) needs its positions too,
          // or stuck detection and steering calibration see a motor that never turns
          if (this._ready && this._tacho(port)) this._subscribe(port, MOTOR_POS_MODE).catch(() => {});
        }
        break;
      }
      case MSG.HUB_PROPERTY:
        if (p[1] !== PROP_OP.UPDATE) break;
        if (p[0] === PROP.BATTERY) this.battery = p[2];
        else if (p[0] === PROP.NAME) this.name = new TextDecoder().decode(p.slice(2));
        else if (p[0] === PROP.SYSTEM_TYPE) this.systemType = p[2];
        else if (p[0] === PROP.BUTTON) this.button = p[2];
        break;
      case MSG.PORT_VALUE: {
        const d = this.devices.get(p[0]);
        if (!d) break;
        if (this._tacho(p[0]) && d.mode === MOTOR_POS_MODE && p.length >= 5) d.position = dv.getInt32(1, true);
        else if (d.io === IO.TECHNIC_HUB_TILT && p.length >= 7) d.tilt = { yaw: -dv.getInt16(1, true), pitch: dv.getInt16(3, true), roll: dv.getInt16(5, true) };
        else d.value = p[1];
        d.raw = p.slice(1); // the whole value, for devices with several numbers (Mario)
        break;
      }
      case MSG.PORT_INPUT_FORMAT: {
        const d = this.devices.get(p[0]);
        if (d) d.mode = p[1];
        break;
      }
      case MSG.PORT_OUTPUT_FEEDBACK:
        // pairs of [port][flags]: 0x01 in progress, 0x02 completed, 0x04 discarded, 0x08 idle
        for (let i = 0; i + 1 < p.length; i += 2) {
          const d = this.devices.get(p[i]);
          if (!d) continue;
          const f = p[i + 1];
          if (f & 0x01) {
            d.busy = true;
            d.started = true;
          } else if (f & (0x02 | 0x04 | 0x08)) {
            // "idle" for an earlier command can arrive after a new turn by degrees was sent:
            // wait for the new one to start (unless it never says so)
            if (d.started || Date.now() - (d.sentAt ?? 0) > 400) d.busy = false;
          }
        }
        break;
      case MSG.ERROR:
        this.onunsolicited?.({ error: `LWP3 error 0x${toHex([p[1] ?? 0])} (command 0x${toHex([p[0] ?? 0])})` });
        break;
    }
  }

  _until(test, ms) {
    if (test()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const w = {
        test,
        done: () => {
          clearTimeout(timer);
          this._waiters.splice(this._waiters.indexOf(w), 1);
          resolve(true);
        },
      };
      const timer = setTimeout(() => {
        this._waiters.splice(this._waiters.indexOf(w), 1);
        resolve(false);
      }, ms);
      this._waiters.push(w);
    });
  }

  async connect() {
    await this.t.open();
    await this._write(REQ.property(PROP.SYSTEM_TYPE, PROP_OP.REQUEST));
    await this._write(REQ.property(PROP.BATTERY, PROP_OP.ENABLE));
    await this._write(REQ.property(PROP.NAME, PROP_OP.REQUEST));
    // the hub reports its devices right after connecting
    await this._until(() => this.systemType != null && this.devices.size > 0, 1500);
    await sleep(150);
    const actual = SYSTEM_TYPE[this.systemType];
    if (actual && actual !== this.kind) {
      await this.t.close();
      if (this.kind === 'remote') throw new Error(t('lwp3.notRemote'));
      if (actual === 'remote') throw new Error(t('lwp3.isRemote'));
      throw new Error(t('lwp3.wrongHub', { hub: t(`lwp3.hubs.${actual}`) }));
    }
    // positions of the motors with rotation sensors
    for (const port of this.devices.keys()) if (this._tacho(port)) await this._subscribe(port, MOTOR_POS_MODE);
    // the Technic Hub's tilt sensor: heading and rollover (stores/drive.js gyro assist)
    for (const [port, d] of this.devices) if (d.io === IO.TECHNIC_HUB_TILT) await this._subscribe(port, 0);
    this._ready = true;
  }

  /** A train's color sensor (any color sensor on the hub, LEGO color numbers); undefined without one. */
  get trackColor() {
    for (const [port, d] of this.devices) {
      const how = SENSOR_MODES[d.io]?.colorFull;
      if (!how) continue;
      if (d.mode !== how[0]) {
        this._subscribe(port, how[0]).catch(() => {});
        return null;
      }
      return d.raw ? how[1](d.raw) : null;
    }
    return undefined;
  }

  /** The hub's own tilt sensor: { yaw, pitch, roll } in degrees, or null (Technic Hub, SPIKE Essential). */
  get tilt() {
    for (const d of this.devices.values()) if (d.io === IO.TECHNIC_HUB_TILT) return d.tilt ?? null;
    return null;
  }

  async _subscribe(port, mode) {
    const d = this.devices.get(port);
    if (!d || d.mode === mode) return;
    d.mode = mode;
    d.value = null;
    d.raw = null;
    try {
      await this._write(REQ.subscribe(port, mode));
    } catch (e) {
      d.mode = null; // not subscribed: the next read tries again
      throw e;
    }
  }

  async disconnect() {
    try {
      await this.stopAllMotors();
    } catch {}
    await this.t.close();
  }

  async getDeviceInfo() {
    return { name: this.name || this.t.name };
  }

  // ---- motors
  /** Is there a motor (with a rotation sensor) on hub port `id`? A hub with built-in motors overrides these. */
  _motor(id) {
    return isMotor(this.devices.get(id)?.io);
  }

  _tacho(id) {
    return hasTacho(this.devices.get(id)?.io);
  }

  _motorPort(port) {
    const id = this.motorPortIds[port];
    return id != null && this._motor(id) ? id : null;
  }

  /**
   * power −100..100; `degrees`: turn that far, then brake (motors with rotation sensors);
   * `hold`: keep the position afterwards (steering, which the wheels push back).
   */
  async setMotor(port, power, degrees = 0, { hold = false } = {}) {
    const id = this._motorPort(port);
    if (id == null) return;
    power = clamp(power, -100, 100);
    this.power[port] = power;
    const d = this.devices.get(id);
    if (degrees && power && this._tacho(id)) {
      Object.assign(d, { busy: true, started: false, sentAt: Date.now() });
      return this._write(REQ.speedForDegrees(id, degrees, power, hold ? END_STATE.HOLD : END_STATE.BRAKE));
    }
    d.busy = false;
    return this._write(REQ.power(id, power || 127)); // 127 = brake
  }

  /** A motor's position in degrees, pushed by the hub (no request); null without a rotation sensor. */
  positionOf(port) {
    const d = this.devices.get(this.motorPortIds[port]);
    // no position until the hub sends them (unknown is not "standing still")
    return d && this._tacho(this.motorPortIds[port]) && d.mode === MOTOR_POS_MODE ? d.position ?? 0 : null;
  }

  async getOutputState(port) {
    const d = this.devices.get(this.motorPortIds[port]);
    // a turn by degrees the hub never reported as started (finished at once, or lost)
    if (d?.busy && !d.started && Date.now() - (d.sentAt ?? 0) > 400) d.busy = false;
    return { power: this.power[port] ?? 0, runState: d?.busy ? 0x20 : 0, rotationCount: d?.position ?? 0, tachoCount: d?.position ?? 0 };
  }

  async resetMotorPosition(port) {
    const id = this._motorPort(port);
    if (id == null || !this._tacho(id)) return;
    this.devices.get(id).position = 0;
    return this._write(REQ.presetEncoder(id, 0));
  }

  async stopAllMotors() {
    for (const [port, d] of this.devices) {
      if (!this._motor(port)) continue;
      d.busy = false;
      await this._write(REQ.power(port, 127));
    }
    this.power = {};
  }

  // ---- sensors (Color & Distance sensor on the sensor ports)
  sensorDevice(port) {
    return this.devices.get(this.sensorPortIds[port]) ?? null;
  }

  /** A sensor kind (colorFull, ultrasonic, lightActive, lightAmbient, touch) from whatever device is on the port. */
  async readSensor(port, kind) {
    const id = this.sensorPortIds[port];
    const d = this.devices.get(id);
    const how = d && SENSOR_MODES[d.io]?.[kind];
    if (!how) return null;
    const [mode, read] = how;
    if (d.mode !== mode) {
      await this._subscribe(id, mode);
      await this._until(() => d.raw != null, 400);
    }
    return d.raw ? read(d.raw) : null;
  }

  async detectSensor(port) {
    const d = this.sensorDevice(port);
    if (!d) return ['none'];
    return Object.keys(SENSOR_MODES[d.io] ?? {});
  }

  // ---- hub
  async getBatteryPct() {
    if (this.battery == null) {
      await this._write(REQ.property(PROP.BATTERY, PROP_OP.REQUEST));
      await this._until(() => this.battery != null, 800);
    }
    return this.battery;
  }

  async setBrickName(name) {
    this.name = name.slice(0, NAME_MAX);
    await this._write(REQ.setName(this.name));
  }

  setLedColor(color) {
    return this._write(REQ.ledColor(color));
  }

  // no speaker on these hubs: the browser plays the tone
  playTone(hz, ms) {
    return playBrowserTone(hz, ms);
  }

  stopSound() {
    stopBrowserTone();
    return Promise.resolve();
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated hub on the shared field (motors on the first two ports drive the robot). */
export class Lwp3Sim {
  constructor({ systemType = 0x40, devices, name = 'LEGO Hub (sim)' }) {
    this.systemType = systemType;
    this.deviceList = devices; // [[port, io]]
    this.name = name;
    this.subs = new Map(); // port → mode
    this.busy = new Set();
    this.send = () => {};
    this.world = null;
    if (systemType === 0x42) return; // the remote has no motors: leave the field alone
    if (!SimTransport.brick || SimTransport.brick.motors.length < 4) {
      const old = SimTransport.brick;
      SimTransport.brick = new SimBrick({ motors: 6 });
      if (old) Object.assign(SimTransport.brick.robot, old.robot);
    }
    this.world = SimTransport.brick;
    const right = systemType === 0x20 ? 0 : 1; // the DUPLO train has one motor
    this.world.drive = { ...this.world.drive, left: 0, right, dirLeft: 1, dirRight: 1, synced: null };
  }

  /** Remote: a button event on a side (0 left, 1 right), as the real one sends it. */
  press(port, value) {
    return this.subs.get(port) === 0 ? [message(MSG.PORT_VALUE, [port, value & 0xff])] : [];
  }

  /** The green button (hub button property). */
  green(pressed) {
    return [message(MSG.HUB_PROPERTY, [PROP.BUTTON, PROP_OP.UPDATE, pressed ? 1 : 0])];
  }

  io(port) {
    return this.deviceList.find(([p]) => p === port)?.[1];
  }

  attachedMessages() {
    return this.deviceList.map(([port, io]) => message(MSG.HUB_ATTACHED_IO, [port, 0x01, io & 0xff, io >> 8, ...int32(0), ...int32(0)]));
  }

  handle(m) {
    const [{ type, payload: p } = {}] = parseMessages(m);
    const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
    const out = [];
    switch (type) {
      case MSG.HUB_PROPERTY: {
        const update = (prop, data) => out.push(message(MSG.HUB_PROPERTY, [prop, PROP_OP.UPDATE, ...data]));
        if (p[1] === PROP_OP.SET && p[0] === PROP.NAME) this.name = new TextDecoder().decode(p.slice(2));
        else if (p[0] === PROP.SYSTEM_TYPE) update(PROP.SYSTEM_TYPE, [this.systemType]);
        else if (p[0] === PROP.BATTERY) update(PROP.BATTERY, [87]);
        else if (p[0] === PROP.NAME) update(PROP.NAME, [...new TextEncoder().encode(this.name)]);
        else if (p[0] === PROP.BUTTON) update(PROP.BUTTON, [0]);
        break;
      }
      case MSG.PORT_INPUT_FORMAT_SETUP:
        this.subs.set(p[0], p[1]);
        out.push(message(MSG.PORT_INPUT_FORMAT, [p[0], p[1], ...p.slice(2, 6), p[6]]));
        break;
      case MSG.PORT_OUTPUT: {
        const port = p[0];
        if (this.io(port) === IO.DUPLO_SPEAKER) {
          this.sound = p[4];
          out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
          break;
        }
        if (this.io(port) === IO.RGB_LIGHT) {
          this.light = p[4];
          out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
          break;
        }
        const mo = this.world?.motors[port];
        if (!mo || !isMotor(this.io(port))) {
          out.push(message(MSG.ERROR, [MSG.PORT_OUTPUT, 0x06]));
          break;
        }
        if (p[2] === 0x51 && p[3] === 0x00) {
          const power = dv.getInt8(4);
          const brake = power === 127 || power === 0;
          Object.assign(mo, { power: brake ? 0 : power, run: brake ? 0 : 0x20, limit: 0, tacho: 0 });
          this.busy.delete(port);
          out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
        } else if (p[2] === 0x51 && p[3] === MOTOR_POS_MODE) {
          mo.rot = dv.getInt32(4, true);
          out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
        } else if (p[2] === 0x0b) {
          const deg = dv.getInt32(3, true);
          const speed = dv.getInt8(7);
          Object.assign(mo, { power: speed, run: 0x20, limit: deg, tacho: 0 });
          this.busy.add(port);
          out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x01]));
        }
        break;
      }
    }
    return out;
  }

  /** Port values of the subscribed ports, and feedback for finished motor commands. */
  tick() {
    const out = [];
    for (const port of [...this.busy]) {
      if (!this.world.motors[port].run) {
        this.busy.delete(port);
        out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
      }
    }
    for (const [port, mode] of this.subs) {
      const io = this.io(port);
      if (hasTacho(io) && mode === MOTOR_POS_MODE) out.push(message(MSG.PORT_VALUE, [port, ...int32(Math.round(this.world.motors[port].rot))]));
      else if (io === IO.TECHNIC_HUB_TILT) {
        const yaw = Math.round((this.world.robot.heading * 180) / Math.PI);
        const b = new Uint8Array(6);
        new DataView(b.buffer).setInt16(0, -yaw, true); // the driver turns the sign back
        out.push(message(MSG.PORT_VALUE, [port, ...b]));
      } else if (io === IO.DUPLO_COLOR) out.push(message(MSG.PORT_VALUE, [port, this.world.onLine() ? 9 : 255])); // the line = a red brick, elsewhere no color
      else if (io === IO.SPIKE_COLOR) {
        const on = this.world.onLine();
        out.push(message(MSG.PORT_VALUE, [port, mode === 0 ? (on ? 0 : 10) : on ? 8 : 70]));
      } else if (io === IO.SPIKE_DISTANCE) {
        const mm = Math.min(2500, Math.round(this.world.wallDistance() * 10));
        out.push(message(MSG.PORT_VALUE, [port, mm & 0xff, mm >> 8]));
      } else if (io === IO.COLOR_DISTANCE) {
        const w = this.world;
        let v = 0;
        if (mode === CD_MODE.COLOR) v = w.onLine() ? 0 : 10;
        else if (mode === CD_MODE.DISTANCE) v = Math.min(10, Math.round((w.wallDistance() * 10 + 20) / 25.4));
        else if (mode === CD_MODE.REFLECT) v = w.onLine() ? 8 : 70;
        out.push(message(MSG.PORT_VALUE, [port, v]));
      }
    }
    return out;
  }
}

/** Simulated hubs: what is plugged in, as on the LEGO models. */
const SIM_HUBS = {
  boost: { systemType: 0x40, name: 'Move Hub (sim)', devices: [[0, IO.MOVE_HUB_MOTOR], [1, IO.MOVE_HUB_MOTOR], [2, IO.COLOR_DISTANCE], [3, IO.BOOST_MOTOR], [0x32, IO.RGB_LIGHT], [0x3a, IO.TILT]] },
  technichub: { systemType: 0x80, name: 'Technic Hub (sim)', devices: [[0, IO.TECHNIC_L], [1, IO.TECHNIC_L], [2, IO.COLOR_DISTANCE], [3, IO.TECHNIC_L], [0x32, IO.RGB_LIGHT], [0x63, IO.TECHNIC_HUB_TILT]] },
  remote: { systemType: 0x42, name: 'Handset (sim)', devices: [[0, IO.REMOTE_BUTTON], [1, IO.REMOTE_BUTTON], [0x34, IO.RGB_LIGHT]] },
  duplotrain: { systemType: 0x20, name: 'DUPLO Train (sim)', devices: [[0, IO.DUPLO_MOTOR], [1, IO.DUPLO_SPEAKER], [0x11, IO.RGB_LIGHT], [0x12, IO.DUPLO_COLOR], [0x13, IO.DUPLO_SPEEDOMETER]] },
  // SPIKE Essential: two small motors drive, the hub's light and tilt sensor
  essential: { systemType: 0x83, name: 'SPIKE Essential (sim)', devices: [[0, IO.SPIKE_S], [1, IO.SPIKE_S], [0x31, IO.RGB_LIGHT], [0x63, IO.TECHNIC_HUB_TILT]] },
  cityhub: { systemType: 0x41, name: 'City Hub (sim)', devices: [[0, IO.TRAIN_MOTOR], [1, IO.TRAIN_MOTOR], [0x32, IO.RGB_LIGHT]] },
};

/** Transport around Lwp3Sim; subclasses pick the hub. */
export class Lwp3SimTransport {
  static hub = 'boost';

  constructor() {
    this.onmessage = null;
    this.ondisconnect = null;
  }

  static isSupported() {
    return true;
  }

  get label() {
    return t('connect.sim');
  }

  get name() {
    return this.sim?.name ?? 'LEGO Hub (sim)';
  }

  async open() {
    this.sim = new Lwp3Sim(SIM_HUBS[this.constructor.hub]);
    this.sim.world?.start();
    this._deliver(this.sim.attachedMessages());
    this._timer = setInterval(() => this._deliver(this.sim.tick()), 50);
  }

  /** A little latency, but in order, as Bluetooth notifications come (one queue: timers may reorder). */
  _deliver(msgs) {
    (this._queue ??= []).push(...msgs);
    this._flush ??= setTimeout(() => {
      this._flush = null;
      for (const m of this._queue.splice(0)) this.onmessage?.(m);
    }, 2 + Math.random() * 4);
  }

  async send(bytes) {
    this._deliver(this.sim.handle(bytes));
  }

  async close() {
    clearInterval(this._timer);
    for (const m of this.sim?.world?.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.sim?.world?.stop();
  }
}
export class BoostSimTransport extends Lwp3SimTransport {
  static hub = 'boost';
}
export class TechnicSimTransport extends Lwp3SimTransport {
  static hub = 'technichub';
}
export class EssentialSimTransport extends Lwp3SimTransport {
  static hub = 'essential';
}
export class CitySimTransport extends Lwp3SimTransport {
  static hub = 'cityhub';
}
export class DuploSimTransport extends Lwp3SimTransport {
  static hub = 'duplotrain';
}
export class RemoteSimTransport extends Lwp3SimTransport {
  static hub = 'remote';

  /** Deliver what the simulated remote sends for a button (tests). */
  push(msgs) {
    msgs.forEach((m) => this.onmessage?.(m));
  }
}
