// LEGO Technic Move Hub (42176 Porsche GT4 e-Performance, 42214, 42239): a Powered Up hub
// (LWP3, System Type 0x84) with the motors built in: 0x32 drive A, 0x33 drive B, 0x34 steering C,
// 0x35 six lights, 0x36 a virtual port ("PLAYVM") that drives the whole car, 0x3F the status light.
// LEGO hasn't documented it; bytes as Pybricks (MIT, pb_type_iodevices_lwp3device.c, TechnicMoveHub)
// and BrickController2 (MIT, TechnicMoveDevice.cs) send them:
//   PLAYVM drive:  0D 00 81 36 11 51 00 03 00 <speed s8> <steering s8> <lights> 00
//                  steering = % of the calibrated range; lights 0x00 on, 0x04 off (+0x01 brake lights)
//   calibration:   the same frame with lights 0x10, then 0x08 (speed and steering 0), then
//                  feedback "completed" (0x02) on port 0x36
// The device type ids of the built-in motors are not known, so the motors are found by port.
import { PoweredUpHub, Lwp3Sim, Lwp3SimTransport, MSG, IO, REQ, MOTOR_POS_MODE, message, parseMessages } from './lwp3.js';
import { SimTransport, SimBrick, STEER_STOP } from './simulator.js';

export const MOVE_PORTS = [0x32, 0x33, 0x34]; // A, B, C
export const PLAYVM = 0x36;
const LIGHTS_PORT = 0x35;
const STATUS_LED = 0x3f;
export const MOVE_LIGHTS = { ON: 0x00, OFF: 0x04, CAL_1: 0x10, CAL_2: 0x08 };
const STEER_MAX = 90; // Pybricks stops at 97, others at 88: the steering motor stalls at the very end

const s8 = (v) => Math.max(-100, Math.min(100, Math.round(Number(v) || 0))) & 0xff;

export const MOVE_REQ = {
  drive: (speed, steer, lights = MOVE_LIGHTS.ON) => message(MSG.PORT_OUTPUT, [PLAYVM, 0x11, 0x51, 0x00, 0x03, 0x00, s8(speed), s8(steer), lights, 0x00]),
  lights: (mask, brightness) => message(MSG.PORT_OUTPUT, [LIGHTS_PORT, 0x11, 0x51, 0x00, mask & 0x3f, Math.max(0, Math.min(100, brightness))]),
};

export class TechnicMoveHub extends PoweredUpHub {
  constructor(transport) {
    super(transport, { kind: 'technicmove', motorPortIds: MOVE_PORTS, sensorPortIds: [] });
    this.calibrated = false;
    this.lights = MOVE_LIGHTS.ON;
    this._car = { speed: null, steer: null, at: 0 };
  }

  _motor(id) {
    return MOVE_PORTS.includes(id) && this.devices.has(id);
  }

  _tacho(id) {
    return this._motor(id);
  }

  setLedColor(color) {
    return this._write(REQ.ledColor(color, STATUS_LED));
  }

  /**
   * The hub finds the steering's end stops itself and centres the wheels. Resolves when it
   * says it's done (or after 4 s, as BrickController2 waits).
   */
  async calibrateCar() {
    const vm = this.devices.get(PLAYVM);
    if (!vm) return false;
    Object.assign(vm, { busy: true, started: false, sentAt: Date.now() });
    await this._write(MOVE_REQ.drive(0, 0, MOVE_LIGHTS.CAL_1));
    await this._write(MOVE_REQ.drive(0, 0, MOVE_LIGHTS.CAL_2));
    const done = await this._until(() => !vm.busy, 4000);
    vm.busy = false;
    this.calibrated = true;
    this._car = { speed: null, steer: null, at: 0 };
    return done;
  }

  /** Drive the car: speed and steering −100..100 (steering > 0 = right). */
  carDrive(speed, steer) {
    if (!this.devices.has(PLAYVM)) return;
    speed = Math.round(speed);
    steer = Math.max(-STEER_MAX, Math.min(STEER_MAX, Math.round(steer)));
    // the same frame again only now and then (it keeps the hub from timing out)
    const c = this._car;
    if (speed === c.speed && steer === c.steer && Date.now() - c.at < 250) return;
    this._car = { speed, steer, at: Date.now() };
    return this._write(MOVE_REQ.drive(speed, steer, this.lights));
  }

  setLights(on) {
    this.lights = on ? MOVE_LIGHTS.ON : MOVE_LIGHTS.OFF;
    this._car.at = 0;
    return this.carDrive(this._car.speed ?? 0, this._car.steer ?? 0);
  }

  async stopAllMotors() {
    if (this.devices.has(PLAYVM)) {
      this._car.at = 0;
      await this.carDrive(0, this._car.steer ?? 0);
    }
    return super.stopAllMotors();
  }
}

// ---------------------------------------------------------------- simulator

/** A simulated Move Hub: hub ports 0x32–0x34 are the field's motors 0–2; PLAYVM drives them. */
class MoveSim extends Lwp3Sim {
  constructor() {
    super({ systemType: 0x84, name: 'Technic Move (sim)', devices: [[0x32, 0x00], [0x33, 0x00], [0x34, 0x00], [LIGHTS_PORT, 0x00], [PLAYVM, 0x00], [STATUS_LED, IO.RGB_LIGHT]] });
    if (!SimTransport.brick) SimTransport.brick = new SimBrick({ motors: 6 });
    this.world = SimTransport.brick;
    this.car = null; // { speed, steer } from PLAYVM
    this.motorAt = (port) => this.world.motors[MOVE_PORTS.indexOf(port)];
  }

  handle(m) {
    const [{ type, payload: p } = {}] = parseMessages(m);
    if (type === MSG.PORT_OUTPUT && p[0] === PLAYVM) {
      const lights = p[8];
      const out = [message(MSG.PORT_OUTPUT_FEEDBACK, [PLAYVM, 0x01])];
      if (lights === MOVE_LIGHTS.CAL_2) {
        this.calibrated = true;
        setTimeout(() => this.later?.([message(MSG.PORT_OUTPUT_FEEDBACK, [PLAYVM, 0x0a])]), 300);
        return out;
      }
      if (lights === MOVE_LIGHTS.CAL_1) return out;
      const dv = new DataView(p.buffer, p.byteOffset, p.byteLength);
      this.car = { speed: dv.getInt8(6), steer: dv.getInt8(7), lights };
      // the car's own wiring: A turns the other way round
      const [a, b] = [this.world.motors[0], this.world.motors[1]];
      const run = this.car.speed ? 0x20 : 0;
      Object.assign(a, { power: -this.car.speed, run, limit: 0, tacho: 0 });
      Object.assign(b, { power: this.car.speed, run, limit: 0, tacho: 0 });
      return [message(MSG.PORT_OUTPUT_FEEDBACK, [PLAYVM, 0x0a])];
    }
    if (type === MSG.PORT_OUTPUT && p[0] === LIGHTS_PORT) return [message(MSG.PORT_OUTPUT_FEEDBACK, [LIGHTS_PORT, 0x0a])];
    if (type === MSG.PORT_OUTPUT && MOVE_PORTS.includes(p[0])) {
      // a direct motor command: the base simulator works with field motor numbers
      const i = MOVE_PORTS.indexOf(p[0]);
      if (i < 2) this.car = null;
      const copy = Uint8Array.from(m);
      copy[3] = i;
      const saved = this.deviceList;
      this.deviceList = [[i, IO.TECHNIC_L]];
      const res = super.handle(copy).map((r) => (r[2] === MSG.PORT_OUTPUT_FEEDBACK ? message(MSG.PORT_OUTPUT_FEEDBACK, [p[0], r[4]]) : r));
      this.deviceList = saved;
      if (i < 2) this.busy = new Set([...this.busy].map((x) => (x === i ? p[0] : x)));
      return res;
    }
    return super.handle(m);
  }

  tick() {
    const out = [];
    // PLAYVM steering: the steering motor goes to the angle by itself
    if (this.car) {
      const m = this.world.motors[2];
      const target = (this.car.steer / 100) * STEER_STOP * 0.9;
      const d = target - (m.angle ?? 0);
      Object.assign(m, Math.abs(d) < 3 ? { power: 0, run: 0 } : { power: Math.sign(d) * Math.min(80, 20 + Math.abs(d)), run: 0x20, limit: 0, tacho: 0 });
    }
    for (const port of [...this.busy]) {
      const mo = this.motorAt(port);
      if (mo && !mo.run) {
        this.busy.delete(port);
        out.push(message(MSG.PORT_OUTPUT_FEEDBACK, [port, 0x0a]));
      }
    }
    for (const [port, mode] of this.subs) {
      const mo = this.motorAt(port);
      if (mo && mode === MOTOR_POS_MODE) {
        const b = new Uint8Array(4);
        new DataView(b.buffer).setInt32(0, Math.round(mo.rot), true);
        out.push(message(MSG.PORT_VALUE, [port, ...b]));
      }
    }
    return out;
  }
}

export class MoveSimTransport extends Lwp3SimTransport {
  async open() {
    this.sim = new MoveSim();
    this.sim.later = (msgs) => this._deliver(msgs);
    this.sim.world.start();
    this._deliver(this.sim.attachedMessages());
    this._timer = setInterval(() => this._deliver(this.sim.tick()), 50);
  }
}
