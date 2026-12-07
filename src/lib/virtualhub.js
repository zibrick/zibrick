// A hub that exists only on the screen: motors whose position follows the power sent to them.
// Lets "My remote" be tried without hardware (and is what its tests drive).
const DEG_PER_SEC = 6; // degrees per second per 1 % of power (≈ 600°/s at full power)

export class VirtualHub {
  constructor({ ports = 4, now = () => performance.now() } = {}) {
    this.now = now;
    this.motors = Array.from({ length: ports }, () => ({ power: 0, pos: 0, goal: null, at: now() }));
    this.ondisconnect = null;
    this.onunsolicited = null;
  }

  _update(m) {
    const t = this.now();
    const dt = (t - m.at) / 1000;
    m.at = t;
    if (!m.power) return;
    let next = m.pos + m.power * DEG_PER_SEC * dt;
    if (m.goal != null && (m.power > 0 ? next >= m.goal : next <= m.goal)) {
      next = m.goal;
      m.goal = null;
      m.power = 0;
    }
    m.pos = next;
  }

  async connect() {}
  async disconnect() {}
  async getDeviceInfo() {
    return { name: 'Virtual hub' };
  }

  async setMotor(port, power, degrees = 0) {
    const m = this.motors[port];
    if (!m) throw new Error(`no port ${port}`);
    this._update(m);
    m.power = power;
    m.goal = degrees && power ? m.pos + Math.sign(power) * degrees : null;
  }

  async getOutputState(port) {
    const m = this.motors[port];
    this._update(m);
    return { power: m.power, runState: m.power ? 1 : 0, rotationCount: Math.round(m.pos) };
  }

  async resetMotorPosition(port) {
    const m = this.motors[port];
    this._update(m);
    m.pos = 0;
  }

  async stopAllMotors() {
    for (const m of this.motors) {
      this._update(m);
      m.power = 0;
      m.goal = null;
    }
  }
}
