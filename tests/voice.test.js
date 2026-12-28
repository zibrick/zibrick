import { describe, it, expect } from 'vitest';
import { applyVoice, normVoice, presetOf, resample, stretch, VOICE_PRESETS } from '../src/lib/voiceFx.js';
import { encodeBrickSound, decodeBrickSound, BRICK_RATE } from '../src/lib/rsound.js';
import { makeTile, tilesProject, projectToTiles } from '../src/features/blocks/tiles.js';
import { Ev3 } from '../src/lib/ev3.js';
import { Ev3SimTransport } from '../src/lib/ev3sim.js';
import { clearField } from '../src/lib/simulator.js';

const RATE = 16000;
const tone = (hz, secs, rate = RATE) => Float32Array.from({ length: Math.round(rate * secs) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / rate));
// rough pitch: zero crossings going up, per second
const pitchOf = (x, rate = RATE) => {
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return (n * rate) / x.length;
};

describe('voices', () => {
  it('cleans up a voice from a file or link', () => {
    expect(normVoice(null)).toBeNull();
    expect(normVoice({ pitch: 0, speed: 1 })).toBeNull();
    expect(normVoice({ pitch: 99, speed: 'x', robot: -1, echo: 0.5, evil: 1 })).toEqual({ pitch: 12, speed: 1, robot: 0, echo: 0.5 });
    const { icon, ...robot } = VOICE_PRESETS.robot;
    expect(presetOf(robot)).toBe('robot');
    expect(presetOf(null)).toBe('plain');
    expect(presetOf({ pitch: 3 })).toBeNull();
  });

  it('pitch goes up an octave, the length stays', () => {
    const x = tone(300, 1);
    const y = applyVoice(x, RATE, { pitch: 12 });
    expect(Math.abs(y.length - x.length)).toBeLessThan(RATE * 0.01);
    expect(pitchOf(y)).toBeGreaterThan(540);
    expect(pitchOf(y)).toBeLessThan(660);
  });

  it('speed changes the length, not the pitch', () => {
    const y = applyVoice(tone(300, 1), RATE, { speed: 2 });
    expect(y.length).toBeCloseTo(RATE / 2, -2);
    expect(Math.abs(pitchOf(y) - 300)).toBeLessThan(30);
    expect(stretch(tone(300, 1), 1, RATE).length).toBe(RATE);
    expect(resample(tone(300, 1), 2).length).toBe(RATE / 2);
  });

  it('echo makes it longer, nothing goes past 1', () => {
    for (const v of [{ echo: 1 }, { robot: 1 }, VOICE_PRESETS.alien, VOICE_PRESETS.monster]) {
      const y = applyVoice(tone(300, 0.5), RATE, v);
      expect(Math.max(...y.map(Math.abs))).toBeLessThanOrEqual(0.991);
    }
    expect(applyVoice(tone(300, 0.5), RATE, { echo: 1 }).length).toBeGreaterThan(RATE * 0.5);
  });
});

describe('brick sound files', () => {
  it('writes .rso / .rsf: header, 8 kHz, 8-bit', () => {
    const bytes = encodeBrickSound(tone(400, 0.5), RATE);
    expect([...bytes.subarray(0, 2)]).toEqual([1, 0]);
    expect((bytes[4] << 8) | bytes[5]).toBe(8000);
    expect(bytes.length).toBe(8 + 4000);
    const back = decodeBrickSound(bytes);
    expect(back.rate).toBe(BRICK_RATE);
    expect(Math.abs(pitchOf(back.samples, BRICK_RATE) - 400)).toBeLessThan(20);
    expect(encodeBrickSound(new Float32Array(100000), 8000).length).toBe(8 + 64000);
  });

  it('the EV3 plays a sound file of the project', async () => {
    clearField();
    const tr = new Ev3SimTransport();
    const ev3 = new Ev3(tr);
    await ev3.connect();
    await ev3.uploadFile('voice1.rsf', encodeBrickSound(tone(400, 0.2), RATE));
    expect((await ev3.listFiles('*.rsf')).map((f) => f.name)).toContain('Zibrick/voice1.rsf');
    await ev3.playSoundFile('Zibrick/voice1.rsf');
    await new Promise((r) => setTimeout(r, 20));
    expect(tr.sim.played).toBe('/home/root/lms2012/prjs/Zibrick/voice1');
  });
});

describe('"my sound" tile keeps its voice', () => {
  const url = 'data:audio/webm;base64,GkXfo59ChoEB';
  it('through blocks and back', () => {
    const tile = { ...makeTile('voice'), clip: url, voice: { pitch: 7, speed: 1.15, robot: 0, echo: 0 } };
    const json = tilesProject({ rows: [[tile]] });
    expect(JSON.stringify(json.blocks)).toContain('"extraState":{"voice":{"pitch":7');
    const back = projectToTiles({ blocks: json.blocks });
    expect(back.rows[0][0].voice).toEqual({ pitch: 7, speed: 1.15, robot: 0, echo: 0 });
    expect(projectToTiles({ tiles: { rows: [[{ ...tile, voice: { pitch: 'x' } }]] } })).toBeNull();
  });
});

import * as Blockly from 'blockly/core';
import { applyBlocklyLocale } from '../src/features/blocks/blocks.js';
import { compileRbf } from '../src/features/blocks/ev3code.js';
import { RbfVm } from '../src/lib/rbf.js';
describe('sound file in an EV3 program', () => {
  it('plays Zibrick/<name>.rsf from the brick', async () => {
    await applyBlocklyLocale('en');
    const ws = new Blockly.Workspace();
    Blockly.serialization.workspaces.load({ blocks: { blocks: [{ type: 'nxt_start', inputs: { DO: { block: { type: 'nxt_sound_file', fields: { FILE: 'voice1.rsf' } } } } }] } }, ws);
    const { bytes, unsupported } = compileRbf(ws);
    expect(unsupported).toEqual([]);
    const calls = [];
    const io = new Proxy({}, {
      get: (_, k) => (k === 'battery' ? () => 7.9 : k === 'outputBusy' || k === 'soundBusy' ? () => false : k === 'readSi' ? () => 0 : (...a) => calls.push([k, ...a])),
    });
    const vm = new RbfVm(bytes, io);
    for (let i = 0; i < 100 && vm.run(50); i++);
    expect(calls).toContainEqual(['playFile', '/home/root/lms2012/prjs/Zibrick/voice1']);
    ws.dispose();
  });
});
