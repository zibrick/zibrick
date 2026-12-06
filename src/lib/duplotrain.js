// LEGO DUPLO train base (10874 Steam Train, 10875 Cargo Train, 10427, 10428): the push-and-go
// train with Bluetooth. Same protocol as the Powered Up hubs (lib/lwp3.js), its own devices
// (as in node-poweredup, MIT): port 0 motor (no rotation sensor), 1 speaker, 0x11 light,
// 0x12 color sensor looking down at the track (the colored action bricks), 0x13 speedometer.
import { PoweredUpHub, IO, REQ } from './lwp3.js';

export const DUPLO_PORT = { MOTOR: 0, SPEAKER: 1, LIGHT: 0x11, COLOR: 0x12, SPEED: 0x13 };
// the speaker's built-in sounds (mode 1): numbered 1..5 in the app
export const DUPLO_SOUNDS = [3, 5, 7, 9, 10]; // brake, departure, water refill, horn, steam
export const DUPLO_HORN = 4;
// The train's motor doesn't start below about this power: a real 10874 stood still and beeped
// at 19–35 % (packet log, 2026-12-06). Any non-zero power is mapped into MIN..100.
export const DUPLO_MIN_POWER = 45;

// The colored action bricks on the track, as the color sensor (mode 0, LEGO color numbers) sees
// them, and what the train does: the same five actions as without the app. The green brick
// reads as 5 on a real 10874 (checked 2026-12-06); 6 is LEGO's green, kept just in case.
export const TRACK_ACTIONS = { 9: 'stop', 5: 'reverse', 6: 'reverse', 7: 'horn', 3: 'refill', 10: 'lights' };

/** App power −100..100 → the motor's power: 0 stays 0, anything else starts at DUPLO_MIN_POWER. */
export const duploPower = (p) =>
  !p ? 0 : Math.sign(p) * Math.round(DUPLO_MIN_POWER + (Math.min(100, Math.abs(p)) * (100 - DUPLO_MIN_POWER)) / 100);

export class DuploTrain extends PoweredUpHub {
  constructor(transport) {
    super(transport, { kind: 'duplotrain', motorPortIds: [DUPLO_PORT.MOTOR], sensorPortIds: [DUPLO_PORT.COLOR] });
    this.soundCount = DUPLO_SOUNDS.length;
  }

  setMotor(port, power, ...rest) {
    return super.setMotor(port, duploPower(power), ...rest);
  }

  /** n = 1..5: brake, departure, water refill, horn, steam */
  async playSound(n) {
    const id = DUPLO_SOUNDS[Math.max(1, Math.min(DUPLO_SOUNDS.length, n)) - 1];
    // the speaker plays a sound in mode 1, after switching to that mode
    await this._subscribe(DUPLO_PORT.SPEAKER, 1);
    return this._write(REQ.direct(DUPLO_PORT.SPEAKER, 1, [id]));
  }

  /** The color under the engine (LEGO color number), from the subscription made on connect. */
  get trackColor() {
    const d = this.devices.get(DUPLO_PORT.COLOR);
    return d?.io === IO.DUPLO_COLOR && d.mode === 0 ? d.value ?? null : null;
  }

  setLedColor(color) {
    return this._write(REQ.ledColor(color, DUPLO_PORT.LIGHT));
  }

  async readSensor(port, mode) {
    const d = this.devices.get(DUPLO_PORT.COLOR);
    if (d?.io !== IO.DUPLO_COLOR) return null;
    if (d.mode !== mode) {
      await this._subscribe(DUPLO_PORT.COLOR, mode);
      await this._until(() => d.value != null, 400);
    }
    return d.value;
  }

  async detectSensor() {
    return this.devices.get(DUPLO_PORT.COLOR)?.io === IO.DUPLO_COLOR ? ['colorFull'] : ['none'];
  }
}
