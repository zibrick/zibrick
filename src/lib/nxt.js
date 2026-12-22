// LCP (LEGO Communication Protocol) client for the NXT brick.
// Command bytes and message layouts follow the LEGO MINDSTORMS NXT Bluetooth
// Developer Kit and Hardware Developer Kit (direct and system commands).
// The leJOS extensions talk to the leJOS "MINDdroid" program on the brick.

export const DIRECT_REPLY = 0x00;
export const SYSTEM_REPLY = 0x01;
export const REPLY = 0x02;
export const DIRECT_NOREPLY = 0x80;
export const SYSTEM_NOREPLY = 0x81;

export const CMD = {
  START_PROGRAM: 0x00,
  STOP_PROGRAM: 0x01,
  PLAY_SOUND_FILE: 0x02,
  PLAY_TONE: 0x03,
  SET_OUTPUT_STATE: 0x04,
  SET_INPUT_MODE: 0x05,
  GET_OUTPUT_STATE: 0x06,
  GET_INPUT_VALUES: 0x07,
  RESET_MOTOR_POSITION: 0x0a,
  GET_BATTERY_LEVEL: 0x0b,
  STOP_SOUND_PLAYBACK: 0x0c,
  KEEP_ALIVE: 0x0d,
  LS_GET_STATUS: 0x0e,
  LS_WRITE: 0x0f,
  LS_READ: 0x10,
  MESSAGE_WRITE: 0x09,
  GET_CURRENT_PROGRAM_NAME: 0x11,
  MESSAGE_READ: 0x13,
  // leJOS MINDdroid connector extension
  SAY_TEXT: 0x30,
  VIBRATE_PHONE: 0x31,
  ACTION_BUTTON: 0x32,
  // system commands
  OPEN_READ: 0x80,
  OPEN_WRITE: 0x81,
  READ: 0x82,
  WRITE: 0x83,
  CLOSE: 0x84,
  DELETE: 0x85,
  SET_BRICK_NAME: 0x98,
  FIND_FIRST: 0x86,
  FIND_NEXT: 0x87,
  GET_FIRMWARE_VERSION: 0x88,
  GET_DEVICE_INFO: 0x9b,
  BOOT: 0x97, // USB only: reboot into the SAM-BA boot monitor (firmware update)
};

export const MOTOR = { A: 0, B: 1, C: 2, ALL: 0xff };

export const SENSOR_TYPE = {
  NONE: 0x00,
  SWITCH: 0x01,
  TEMPERATURE: 0x02,
  REFLECTION: 0x03,
  ANGLE: 0x04,
  LIGHT_ACTIVE: 0x05,
  LIGHT_INACTIVE: 0x06,
  SOUND_DB: 0x07,
  SOUND_DBA: 0x08,
  CUSTOM: 0x09,
  LOWSPEED: 0x0a,
  LOWSPEED_9V: 0x0b,
  COLOR_FULL: 0x0d,
  COLOR_RED: 0x0e,
  COLOR_GREEN: 0x0f,
  COLOR_BLUE: 0x10,
  COLOR_NONE: 0x11,
};

export const SENSOR_MODE = {
  RAW: 0x00,
  BOOLEAN: 0x20,
  TRANSITION_COUNT: 0x40,
  PERIOD_COUNTER: 0x60,
  PCT_FULL_SCALE: 0x80,
  CELSIUS: 0xa0,
  FAHRENHEIT: 0xc0,
  ANGLE_STEPS: 0xe0,
};

// Mode bits / regulation / run state for SET_OUTPUT_STATE
const MODE_MOTORON = 0x01;
const MODE_BRAKE = 0x02;
// MODE_REGULATED (0x04) is left off on purpose: REG_SPEED then has no effect and the motor runs
// unregulated, as in MINDdroid; turning it on changes how the robot drives (try on a real NXT first)
const REG_SPEED = 0x01;
const RUNSTATE_RUNNING = 0x20;

const STATUS_TEXT = {
  0x20: 'Pending communication transaction in progress',
  0x40: 'Mailbox queue empty',
  0x81: 'No more handles',
  0x83: 'No more files',
  0x87: 'File not found',
  0xbd: 'Request failed (e.g. file not found)',
  0xbe: 'Unknown command opcode',
  0xc0: 'Data contains out-of-range values',
  0xdd: 'Communication bus error',
  0xec: 'No active program',
  0xff: 'Bad arguments',
};

const LEJOS_MINDDROID_FW = [0x6c, 0x4d, 0x49, 0x64]; // "lMId"

export class LcpError extends Error {
  constructor(cmd, status) {
    super(`LCP 0x${cmd.toString(16)}: ${STATUS_TEXT[status] ?? 'status 0x' + status.toString(16)}`);
    this.status = status;
  }
}

function asciiz(str, size) {
  const out = new Uint8Array(size);
  // byte for byte as the brick reported it (readString), so listed names open again; other characters → '?'
  for (let i = 0; i < Math.min(str.length, size - 1); i++) {
    const c = str.charCodeAt(i);
    out[i] = c < 256 ? c : 0x3f;
  }
  return out;
}

function readString(bytes, off, size) {
  let s = '';
  for (let i = off; i < off + size && bytes[i]; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

// Max payload per WRITE/READ: LCP telegrams are limited to 64 bytes over USB.
const CHUNK = 58;

const clamp =(v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Nxt {
  constructor(transport) {
    this.t = transport;
    this.pending = []; // FIFO of {cmd, resolve, reject, timer}
    this.onlog = null;
    this.ondisconnect = null;
    this.onunsolicited = null; // messages from leJOS MINDdroid (SAY_TEXT etc.)
    this._sendChain = Promise.resolve();
    this._keepAliveTimer = null;

    this.t.onmessage = (m) => this._onMessage(m);
    this.t.ondisconnect = () => this._handleDisconnect();
  }

  async connect() {
    await this.t.open();
    // Keep the brick from going to sleep while we're connected.
    this._keepAliveTimer = setInterval(() => {
      this.send([DIRECT_NOREPLY, CMD.KEEP_ALIVE]).catch(() => {});
    }, 60_000);
  }

  async disconnect() {
    try { await this.stopAllMotors(); } catch {}
    this._cleanup();
    await this.t.close();
  }

  _cleanup() {
    clearInterval(this._keepAliveTimer);
    this._keepAliveTimer = null;
    for (const p of this.pending.splice(0)) {
      clearTimeout(p.timer);
      p.reject(new Error('Disconnected'));
    }
  }

  _handleDisconnect() {
    this._cleanup();
    this.ondisconnect?.();
  }

  /** Send a telegram. Writes are serialized so frames never interleave. */
  send(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    const p = this._sendChain.then(() => this.t.send(data));
    this._sendChain = p.catch(() => {});
    return p;
  }

  /**
   * Send a telegram that expects a reply; resolves with the reply bytes.
   * match(reply) can narrow which reply belongs to this request (e.g. by port).
   */
  request(bytes, timeoutMs = 2000, match = null) {
    const cmd = bytes[1];
    return new Promise((resolve, reject) => {
      const entry = { cmd, match, resolve, reject, timer: null };
      entry.timer = setTimeout(() => {
        const i = this.pending.indexOf(entry);
        if (i >= 0) this.pending.splice(i, 1);
        reject(new Error(`Timeout waiting for reply to 0x${cmd.toString(16)}`));
      }, timeoutMs);
      this.pending.push(entry);
      this.send(bytes).catch((e) => {
        clearTimeout(entry.timer);
        const i = this.pending.indexOf(entry);
        if (i >= 0) this.pending.splice(i, 1);
        reject(e);
      });
    });
  }

  _onMessage(msg) {
    if (msg.length < 2) return;
    if (msg[0] === REPLY) {
      if (msg.length < 3) return; // no status byte
      // a late reply for another port must not answer this request (e.g. motor A's tacho for B)
      const i = this.pending.findIndex((p) => p.cmd === msg[1] && (!p.match || p.match(msg)));
      if (i >= 0) {
        const [p] = this.pending.splice(i, 1);
        clearTimeout(p.timer);
        if (msg[2] !== 0) p.reject(new LcpError(msg[1], msg[2]));
        else p.resolve(msg);
        return;
      }
    }
    // leJOS MINDdroid programs send DIRECT_NOREPLY telegrams back to the host.
    this.onunsolicited?.(msg);
  }

  // ---- direct commands -------------------------------------------------

  /** power: -100..100. Mirrors LCPMessage.getMotorMessage. tachoLimit 0 = forever. */
  setMotor(port, power, tachoLimit = 0) {
    power = Math.round(clamp(power, -100, 100));
    const m = new Uint8Array(12);
    m[0] = DIRECT_NOREPLY;
    m[1] = CMD.SET_OUTPUT_STATE;
    m[2] = port;
    if (power !== 0) {
      m[3] = power & 0xff;
      m[4] = MODE_MOTORON | MODE_BRAKE;
      m[5] = REG_SPEED;
      m[6] = 0; // turn ratio
      m[7] = RUNSTATE_RUNNING;
    }
    new DataView(m.buffer).setUint32(8, tachoLimit >>> 0, true);
    return this.send(m);
  }

  /** Coast all motors (power 0, mode idle). */
  stopAllMotors() {
    return Promise.all([this.setMotor(MOTOR.A, 0), this.setMotor(MOTOR.B, 0), this.setMotor(MOTOR.C, 0)]);
  }

  resetMotorPosition(port, relative = false) {
    return this.send([DIRECT_NOREPLY, CMD.RESET_MOTOR_POSITION, port, relative ? 1 : 0]);
  }

  playTone(freq, durationMs) {
    return this.send([DIRECT_NOREPLY, CMD.PLAY_TONE, freq & 0xff, freq >> 8, durationMs & 0xff, durationMs >> 8]);
  }

  /** leJOS MINDdroid connector: report an action-button press (0 = short, 1 = long). */
  sendAction(nr) {
    return this.send([DIRECT_NOREPLY, CMD.ACTION_BUTTON, nr]);
  }

  async getBatteryMv() {
    const r = await this.request([DIRECT_REPLY, CMD.GET_BATTERY_LEVEL]);
    return r[3] | (r[4] << 8);
  }

  async getOutputState(port) {
    const r = await this.request([DIRECT_REPLY, CMD.GET_OUTPUT_STATE, port], 2000, (m) => m[3] === port);
    const dv = new DataView(r.buffer, r.byteOffset, r.byteLength);
    return {
      port: r[3],
      power: dv.getInt8(4),
      mode: r[5],
      regulation: r[6],
      turnRatio: dv.getInt8(7),
      runState: r[8],
      tachoLimit: dv.getUint32(9, true),
      tachoCount: dv.getInt32(13, true),
      blockTachoCount: dv.getInt32(17, true),
      rotationCount: dv.getInt32(21, true),
    };
  }

  startProgram(name) {
    const m = new Uint8Array(22);
    m[0] = DIRECT_NOREPLY;
    m[1] = CMD.START_PROGRAM;
    m.set(asciiz(name, 20), 2);
    return this.send(m);
  }

  stopProgram() {
    return this.send([DIRECT_NOREPLY, CMD.STOP_PROGRAM]);
  }

  /** Name of the running program, or null if none. */
  async getCurrentProgramName() {
    try {
      const r = await this.request([DIRECT_REPLY, CMD.GET_CURRENT_PROGRAM_NAME]);
      return readString(r, 3, 20);
    } catch (e) {
      if (e instanceof LcpError && e.status === 0xec) return null;
      throw e;
    }
  }

  // ---- sensors ---------------------------------------------------------

  /** port 0..3, type/mode from SENSOR_TYPE / SENSOR_MODE. */
  setInputMode(port, type, mode) {
    return this.request([DIRECT_REPLY, CMD.SET_INPUT_MODE, port, type, mode]);
  }

  async getInputValues(port) {
    const r = await this.request([DIRECT_REPLY, CMD.GET_INPUT_VALUES, port], 2000, (m) => m[3] === port);
    const dv = new DataView(r.buffer, r.byteOffset, r.byteLength);
    return {
      valid: !!r[4],
      type: r[6],
      mode: r[7],
      raw: dv.getUint16(8, true),
      normalized: dv.getUint16(10, true),
      scaled: dv.getInt16(12, true),
    };
  }

  /** Low-speed (I2C) transaction: write tx bytes, read rxLen bytes back. */
  async lsTransaction(port, tx, rxLen) {
    await this.request([DIRECT_REPLY, CMD.LS_WRITE, port, tx.length, rxLen, ...tx]);
    if (rxLen === 0) return new Uint8Array(0);
    for (let i = 0; i < 20; i++) {
      try {
        const st = await this.request([DIRECT_REPLY, CMD.LS_GET_STATUS, port]);
        if (st[3] >= rxLen) break;
      } catch (e) {
        if (!(e instanceof LcpError && e.status === 0x20)) throw e; // 0x20 = still pending
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    const r = await this.request([DIRECT_REPLY, CMD.LS_READ, port]);
    return r.slice(4, 4 + r[3]);
  }

  /** LEGO ultrasonic sensor distance in cm (255 = nothing in range). Port must be LOWSPEED_9V. */
  async readUltrasonic(port) {
    const d = await this.lsTransaction(port, [0x02, 0x42], 1);
    return d[0];
  }

  /**
   * Is a LEGO I2C sensor (the ultrasonic one) plugged into this port?
   * Switches the port to LOWSPEED_9V and asks for the vendor id ("LEGO").
   */
  async detectI2c(port) {
    await this.setInputMode(port, SENSOR_TYPE.LOWSPEED_9V, SENSOR_MODE.RAW);
    await new Promise((r) => setTimeout(r, 150));
    try {
      const id = await this.lsTransaction(port, [0x02, 0x08], 8);
      return String.fromCharCode(...id).replace(/\0.*$/, '') === 'LEGO';
    } catch {
      return false;
    }
  }

  // ---- system commands -------------------------------------------------

  async getFirmwareVersion() {
    const r = await this.request([SYSTEM_REPLY, CMD.GET_FIRMWARE_VERSION]);
    return {
      protocol: `${r[4]}.${r[3]}`,
      firmware: `${r[6]}.${String(r[5]).padStart(2, '0')}`,
      // the leJOS MINDdroid program reports this magic firmware version
      isLejosMindDroid: LEJOS_MINDDROID_FW.every((b, i) => r[3 + i] === b),
    };
  }

  async getDeviceInfo() {
    const r = await this.request([SYSTEM_REPLY, CMD.GET_DEVICE_INFO]);
    const dv = new DataView(r.buffer, r.byteOffset, r.byteLength);
    const addr = Array.from(r.slice(18, 24), (b) => b.toString(16).padStart(2, '0')).join(':');
    return {
      name: readString(r, 3, 15),
      btAddress: addr,
      freeFlash: dv.getUint32(29, true),
    };
  }

  playSoundFile(name, loop = false) {
    const m = new Uint8Array(23);
    m[0] = DIRECT_NOREPLY;
    m[1] = CMD.PLAY_SOUND_FILE;
    m[2] = loop ? 1 : 0;
    m.set(asciiz(name, 20), 3);
    return this.send(m);
  }

  stopSound() {
    return this.send([DIRECT_NOREPLY, CMD.STOP_SOUND_PLAYBACK]);
  }

  /** Write a text message into one of the brick's inboxes (0..9). */
  messageWrite(inbox, text) {
    const data = asciiz(text, Math.min(text.length + 1, 59));
    return this.send([DIRECT_NOREPLY, CMD.MESSAGE_WRITE, inbox, data.length, ...data]);
  }

  /** Read (and remove) a message the program put in outbox 10..19 (remoteInbox). null if empty. */
  async messageRead(remoteInbox, localInbox = 0, remove = true) {
    try {
      const r = await this.request([DIRECT_REPLY, CMD.MESSAGE_READ, remoteInbox, localInbox, remove ? 1 : 0]);
      const size = r[4];
      const bytes = r.slice(5, 5 + size);
      return { text: readString(bytes, 0, size), bytes };
    } catch (e) {
      if (e instanceof LcpError && e.status === 0x40) return null; // mailbox empty
      throw e;
    }
  }

  /**
   * Reboot into firmware update mode (SAM-BA, lib/samba.js). Works over USB only;
   * the brick drops the connection right away, so the reply is not awaited.
   */
  async bootSamba() {
    const m = new Uint8Array(21);
    m[0] = SYSTEM_REPLY;
    m[1] = CMD.BOOT;
    m.set(asciiz("Let's dance: SAMBA", 19), 2);
    this.request(m, 1500).catch(() => {});
  }

  async setBrickName(name) {
    const m = new Uint8Array(18);
    m[0] = SYSTEM_REPLY;
    m[1] = CMD.SET_BRICK_NAME;
    m.set(asciiz(name, 16), 2);
    await this.request(m);
  }

  async deleteFile(name) {
    const m = new Uint8Array(22);
    m[0] = SYSTEM_REPLY;
    m[1] = CMD.DELETE;
    m.set(asciiz(name, 20), 2);
    await this.request(m);
  }

  /** Upload bytes as a file. onProgress(sent, total). */
  async uploadFile(name, data, onProgress) {
    const open = new Uint8Array(26);
    open[0] = SYSTEM_REPLY;
    open[1] = CMD.OPEN_WRITE;
    open.set(asciiz(name, 20), 2);
    new DataView(open.buffer).setUint32(22, data.length, true);
    const r = await this.request(open);
    const handle = r[3];
    try {
      for (let off = 0; off < data.length; off += CHUNK) {
        const part = data.subarray(off, off + CHUNK);
        const m = new Uint8Array(3 + part.length);
        m[0] = SYSTEM_REPLY;
        m[1] = CMD.WRITE;
        m[2] = handle;
        m.set(part, 3);
        await this.request(m, 5000);
        onProgress?.(Math.min(off + CHUNK, data.length), data.length);
      }
    } finally {
      await this.request([SYSTEM_REPLY, CMD.CLOSE, handle]).catch(() => {});
    }
  }

  /** Download a file from the brick. Returns Uint8Array. */
  async downloadFile(name, onProgress) {
    const open = new Uint8Array(22);
    open[0] = SYSTEM_REPLY;
    open[1] = CMD.OPEN_READ;
    open.set(asciiz(name, 20), 2);
    const r = await this.request(open);
    const handle = r[3];
    const size = new DataView(r.buffer, r.byteOffset, r.byteLength).getUint32(4, true);
    const out = new Uint8Array(size);
    try {
      let off = 0;
      while (off < size) {
        const want = Math.min(CHUNK, size - off);
        const rr = await this.request([SYSTEM_REPLY, CMD.READ, handle, want & 0xff, want >> 8], 5000);
        const got = rr[4] | (rr[5] << 8);
        if (got === 0) break;
        out.set(rr.slice(6, 6 + got), off);
        off += got;
        onProgress?.(off, size);
      }
    } finally {
      await this.request([SYSTEM_REPLY, CMD.CLOSE, handle]).catch(() => {});
    }
    return out;
  }

  /** List files matching a wildcard, e.g. "*.rxe". */
  async listFiles(pattern = '*.*') {
    const files = [];
    const first = new Uint8Array(22);
    first[0] = SYSTEM_REPLY;
    first[1] = CMD.FIND_FIRST;
    first.set(asciiz(pattern, 20), 2);
    let r;
    try {
      r = await this.request(first);
    } catch (e) {
      if (e instanceof LcpError) return files; // no files
      throw e;
    }
    const handle = r[3];
    const push = (msg) => {
      const dv = new DataView(msg.buffer, msg.byteOffset, msg.byteLength);
      files.push({ name: readString(msg, 4, 20), size: dv.getUint32(24, true) });
    };
    push(r);
    for (let i = 0; i < 256; i++) {
      try {
        r = await this.request([SYSTEM_REPLY, CMD.FIND_NEXT, handle]);
      } catch (e) {
        if (e instanceof LcpError) break;
        throw e;
      }
      push(r);
    }
    await this.request([SYSTEM_REPLY, CMD.CLOSE, handle]).catch(() => {});
    return files;
  }
}
