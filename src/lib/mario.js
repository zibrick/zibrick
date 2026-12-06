// LEGO Mario (71360), Luigi (71387), Peach (71403) as a controller for any robot. They speak
// the Powered Up protocol (lib/lwp3.js, System Type 0x43–0x45). Ports, as worked out by the
// community (github.com/bricklife/LEGO-Mario-Reveng, node-poweredup, MIT):
//   0  accelerometer, mode 0: x, y, z as Int8 (about 32 = 1 g?)
//   1  scanner, mode 0: barcode UInt16 (0xFFFF = none), color UInt16 (0xFFFF = none)
//   2  pants, mode 0: one byte
// Not checked on a real figure: the accelerometer scale and axes are taken relative to the
// position at connect (calibration), and the scanner colors by those notes.
import { PoweredUpHub } from './lwp3.js';

export const MARIO_COLOR = { 0x13: 'white', 0x15: 'red', 0x17: 'blue', 0x18: 'yellow', 0x1a: 'black', 0x25: 'green', 0x6a: 'brown', 0x0c: 'purple', 0x42: 'cyan' };
const G = 32;

export class LegoMario extends PoweredUpHub {
  constructor(transport) {
    super(transport, { kind: 'mario', motorPortIds: [], sensorPortIds: [] });
  }

  async connect() {
    await super.connect();
    await this._subscribe(0, 0);
    await this._subscribe(1, 0);
  }

  /** acceleration in g: { x, y, z }, or null before the first value */
  get accel() {
    const r = this.devices.get(0)?.raw;
    if (!r || r.length < 3) return null;
    const i8 = (b) => (b > 127 ? b - 256 : b);
    return { x: i8(r[0]) / G, y: i8(r[1]) / G, z: i8(r[2]) / G };
  }

  /** the color under the figure's feet ('red', 'green'…) or null; a barcode tile gives null */
  get color() {
    const r = this.devices.get(1)?.raw;
    if (!r || r.length < 4) return null;
    const barcode = r[0] | (r[1] << 8);
    const color = r[2] | (r[3] << 8);
    if (barcode !== 0xffff || color === 0xffff) return null;
    return MARIO_COLOR[color] ?? null;
  }
}
