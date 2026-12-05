// Simulated SPIKE Prime hub for the simulator transport. It speaks the same
// protocol as the real hub (lib/spike.js), so the tests also check the encoding,
// and drives the robot on the shared simulator field (lib/simulator.js):
//   Prime:     A left wheel, B right wheel (motors), C distance sensor, D color sensor, E force sensor
//   Essential: A left wheel, B right wheel (its two ports)
//
// The simulated hub cannot run MicroPython. It accepts the upload (checking the
// CRCs like the real hub) and then lets the block program run in the browser,
// against the field robot (Spike.extend → setMotor & co.).

import { t } from '../i18n/index.js';
import { SimBrick, SimTransport } from './simulator.js';
import { MSG, DEVICE, FrameReader, pack, crc32 } from './spike.js';

const PRIME_PORTS = { 0: 'motor', 1: 'motor', 2: 'distance', 3: 'color', 4: 'force' };
const ESSENTIAL_PORTS = { 0: 'motor', 1: 'motor' };

export class SpikeSim {
  constructor({ ports = PRIME_PORTS, name = 'SPIKE (sim)' } = {}) {
    this.ports = ports;
    // one physics world per page: reuse the field robot, give it six motors
    if (!SimTransport.brick || SimTransport.brick.motors.length < 6) {
      const old = SimTransport.brick;
      SimTransport.brick = new SimBrick({ motors: 6 });
      if (old) Object.assign(SimTransport.brick.robot, old.robot);
    }
    this.world = SimTransport.brick;
    this.world.drive = { left: 0, right: 1, dirLeft: 1, dirRight: 1 };
    this.name = name;
    this.slots = new Map();
    this.upload = null;
    this.running = null;
    this.interval = 0;
    this.send = () => {};
  }

  /** Handle one request message, return the response message (or null). */
  handle(m) {
    const dv = new DataView(m.buffer, m.byteOffset, m.byteLength);
    const status = (id, ok = true) => Uint8Array.of(id, ok ? 0 : 1);
    switch (m[0]) {
      case MSG.INFO_REQ: {
        const r = new Uint8Array(17);
        const rv = new DataView(r.buffer);
        r.set([MSG.INFO_RES, 1, 0], 0);
        rv.setUint16(3, 0, true);
        r.set([1, 0], 5);
        rv.setUint16(7, 7, true);
        rv.setUint16(9, 20, true); // max packet: like a small BLE MTU, so tests cover splitting
        rv.setUint16(11, 512, true);
        rv.setUint16(13, 100, true); // max chunk: not a multiple of 4 on purpose
        rv.setUint16(15, 0, true);
        return r;
      }
      case MSG.GET_NAME_REQ:
        return Uint8Array.from([MSG.GET_NAME_RES, ...new TextEncoder().encode(this.name), 0]);
      case MSG.SET_NAME_REQ: {
        let end = 1;
        while (m[end]) end++;
        this.name = new TextDecoder().decode(m.slice(1, end));
        return status(MSG.SET_NAME_RES);
      }
      case MSG.DEVICE_NOTE_REQ:
        this.interval = dv.getUint16(1, true);
        return status(MSG.DEVICE_NOTE_RES);
      case MSG.CLEAR_SLOT_REQ:
        return status(MSG.CLEAR_SLOT_RES, this.slots.delete(m[1]));
      case MSG.START_FILE_UPLOAD_REQ: {
        let end = 1;
        while (m[end]) end++;
        const name = new TextDecoder().decode(m.slice(1, end));
        this.upload = { name, slot: m[end + 1], crc: dv.getUint32(end + 2, true), data: [], running: 0 };
        return status(MSG.START_FILE_UPLOAD_RES);
      }
      case MSG.TRANSFER_CHUNK_REQ: {
        const u = this.upload;
        if (!u) return status(MSG.TRANSFER_CHUNK_RES, false);
        const size = dv.getUint16(5, true);
        const chunk = m.slice(7, 7 + size);
        u.running = crc32(chunk, u.running);
        if (u.running !== dv.getUint32(1, true)) return status(MSG.TRANSFER_CHUNK_RES, false);
        u.data.push(...chunk);
        if (u.data.length && crc32(Uint8Array.from(u.data)) === u.crc) {
          this.slots.set(u.slot, { name: u.name, code: new TextDecoder().decode(Uint8Array.from(u.data)) });
        }
        return status(MSG.TRANSFER_CHUNK_RES);
      }
      case MSG.PROGRAM_FLOW_REQ: {
        const stop = !!m[1];
        if (!stop && !this.slots.has(m[2])) return status(MSG.PROGRAM_FLOW_RES, false);
        this.running = stop ? null : m[2];
        if (stop) for (const mo of this.world.motors) Object.assign(mo, { power: 0, run: 0, limit: 0 });
        setTimeout(() => {
          this.send(Uint8Array.of(MSG.PROGRAM_FLOW_NOTE, stop ? 1 : 0));
          if (!stop) this.send(Uint8Array.from([MSG.CONSOLE_NOTE, ...new TextEncoder().encode(t('spike.simRuns')), 0]));
        }, 5);
        return status(MSG.PROGRAM_FLOW_RES);
      }
      default:
        return null;
    }
  }

  /** The DeviceNotification the hub sends every `interval` ms. */
  deviceNotification() {
    const w = this.world;
    const parts = [[DEVICE.BATTERY, Math.round(Math.max(0, Math.min(100, (w.battery - 6000) / 22)))]];
    const imu = new DataView(new ArrayBuffer(21));
    imu.setUint8(0, DEVICE.IMU);
    imu.setInt16(3, Math.round(((((w.robot.heading * 180) / Math.PI) % 360) + 540) % 360 - 180), true);
    imu.setInt16(13, -1000, true); // gravity on Z (milli-g)
    parts.push([...new Uint8Array(imu.buffer)]);
    for (const [p, kind] of Object.entries(this.ports)) {
      const port = Number(p);
      if (kind === 'motor') {
        const mo = w.motors[port];
        const b = new DataView(new ArrayBuffer(12));
        b.setUint8(0, DEVICE.MOTOR);
        b.setUint8(1, port);
        b.setUint8(2, 0x30); // medium motor
        b.setInt16(3, ((Math.round(mo.rot) % 360) + 540) % 360 - 180, true);
        b.setInt16(5, mo.run ? mo.power * 100 : 0, true);
        b.setInt8(7, mo.run ? mo.power : 0);
        b.setInt32(8, Math.round(mo.rot), true);
        parts.push([...new Uint8Array(b.buffer)]);
      } else if (kind === 'distance') {
        const cm = w.wallDistance();
        const mm = cm >= 200 ? -1 : cm * 10;
        parts.push([DEVICE.DISTANCE, port, mm & 0xff, (mm >> 8) & 0xff]);
      } else if (kind === 'color') {
        const line = w.onLine();
        const v = line ? 60 : 900;
        parts.push([DEVICE.COLOR, port, line ? 0 : 10, v & 0xff, v >> 8, v & 0xff, v >> 8, v & 0xff, v >> 8]);
      } else if (kind === 'force') {
        parts.push([DEVICE.FORCE, port, w.bumped ? 100 : 0, w.bumped ? 1 : 0]);
      }
    }
    const payload = parts.flat();
    return Uint8Array.from([MSG.DEVICE_NOTE, payload.length & 0xff, payload.length >> 8, ...payload]);
  }
}

/** Transport wrapper around SpikeSim, same interface as SpikeBleTransport. */
export class SpikeSimTransport {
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
    return this.sim?.name ?? 'SPIKE (sim)';
  }

  /** What the simulated hub has on its ports. */
  static options = { ports: PRIME_PORTS, name: 'SPIKE (sim)' };

  async open() {
    this.sim = new SpikeSim(this.constructor.options);
    this.sim.world.start();
    this.sim.send = (msg) => this.onmessage?.(pack(msg));
    this.reader = new FrameReader((m) => {
      const reply = this.sim.handle(m);
      if (reply) setTimeout(() => this.onmessage?.(pack(reply)), 2 + Math.random() * 4);
    });
    let last = 0;
    this._timer = setInterval(() => {
      const now = performance.now();
      if (this.sim.interval && now - last >= this.sim.interval) {
        last = now;
        this.onmessage?.(pack(this.sim.deviceNotification()));
      }
    }, 20);
  }

  async send(bytes) {
    this.reader.push(Uint8Array.from(bytes));
  }

  async close() {
    clearInterval(this._timer);
    for (const m of this.sim?.world.motors ?? []) Object.assign(m, { power: 0, run: 0, limit: 0 });
    this.sim?.world.stop();
  }

  /**
   * Give the client direct control of the field robot, so block programs can run
   * in the browser (a real hub runs the uploaded MicroPython instead).
   */
  extend(client) {
    const w = this.sim.world;
    const motor = (port) => w.motors[port];
    Object.assign(client, {
      runsBlocksLocally: true,
      async setMotor(port, power, degrees = 0) {
        const mo = motor(port);
        if (!mo) return;
        Object.assign(mo, { power: Math.round(power), run: power ? 0x20 : 0, limit: Math.abs(degrees) || 0, tacho: 0 });
      },
      async getOutputState(port) {
        const mo = motor(port);
        return { power: mo.power, runState: mo.run, rotationCount: Math.round(mo.rot) };
      },
      async resetMotorPosition(port, relative) {
        if (relative) motor(port).block = 0;
        else motor(port).rot = 0;
      },
      async playTone(hz, ms) {
        w.tones.push({ hz, ms, at: performance.now() });
        if (w.tones.length > 50) w.tones.shift();
      },
      async stopSound() {},
    });
    const stopAll = client.stopAllMotors.bind(client);
    client.stopAllMotors = async () => {
      for (const mo of w.motors) Object.assign(mo, { power: 0, run: 0, limit: 0 });
      await stopAll();
    };
  }
}

/** Simulated SPIKE Essential hub: two ports, the wheels. */
export class SpikeEssentialSimTransport extends SpikeSimTransport {
  static options = { ports: ESSENTIAL_PORTS, name: 'SPIKE Essential (sim)' };
}
