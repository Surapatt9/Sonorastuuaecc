import { describe, expect, it } from 'vitest';
import { EV, PolySynth, type SynthEvent } from '@/audio/dsp/polysynth';
import { proDefs, proVector, proSlot, proValue } from '@/audio/instruments/proParams';
import { defaults } from '@/model/params';
import type { Params } from '@/model/types';

const SR = 48000;
const base: Params = {
  ...defaults(proDefs),
  attack: 2,
  decay: 50,
  sustain: 100,
  release: 40,
  keytrack: 0,
  cutoff: 20000,
  resonance: 0,
  dynamics: 0,
};
const note = (at: number, pitch: number, sec: number, id = 1, vel = 100): SynthEvent => [at * SR, EV.note, id, pitch, vel, sec * SR];

function run(p: Params, events: SynthEvent[], sec: number, bpm = 120): [Float32Array, Float32Array] {
  const s = new PolySynth(SR);
  s.set(proVector({ ...base, ...p }, bpm));
  s.load(events);
  const n = Math.round((sec * SR) / 128) * 128;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i += 128) s.render(l.subarray(i, i + 128), r.subarray(i, i + 128), i, 128);
  return [l, r];
}
/** strength of one frequency, Hann-windowed so that neighbours do not leak in */
function tone(x: Float32Array, hz: number, a = 0, b = x.length): number {
  let re = 0;
  let im = 0;
  let w = 0;
  for (let i = a; i < b; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
    re += x[i] * h * Math.cos((2 * Math.PI * hz * i) / SR);
    im += x[i] * h * Math.sin((2 * Math.PI * hz * i) / SR);
    w += h;
  }
  return (2 * Math.hypot(re, im)) / w;
}
const rms = (x: Float32Array, a = 0, b = x.length): number => {
  let e = 0;
  for (let i = Math.round(a); i < Math.round(b); i++) e += x[i] * x[i];
  return Math.sqrt(e / (b - a));
};
const db = (g: number): number => 20 * Math.log10(Math.max(1e-9, g));
const crossings = (x: Float32Array, a: number, b: number): number => {
  let c = 0;
  for (let i = Math.round(a) + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) c++;
  return c / ((b - a) / SR);
};
const maxStep = (x: Float32Array, a = 1, b = x.length): number => {
  let m = 0;
  for (let i = Math.max(1, Math.round(a)); i < b; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
  return m;
};
const A4 = 69;

describe('pro synth oscillators', () => {
  it('plays every waveform at the right pitch with its own overtones', () => {
    const level = (wave: string, k: number): number => {
      const [l] = run({ osc1Wave: wave }, [note(0, A4, 1)], 0.9);
      return db(tone(l, 440 * k, 9600) / tone(l, 440, 9600));
    };
    expect(level('sine', 2)).toBeLessThan(-80);
    expect(level('sine', 3)).toBeLessThan(-80);
    expect(level('sawtooth', 2)).toBeCloseTo(db(1 / 2), 0);
    expect(level('sawtooth', 3)).toBeCloseTo(db(1 / 3), 0);
    expect(level('square', 2)).toBeLessThan(-60);
    expect(level('square', 3)).toBeCloseTo(db(1 / 3), 0);
    expect(level('triangle', 3)).toBeCloseTo(db(1 / 9), 0);
    expect(level('triangle', 2)).toBeLessThan(-60);
  });
  it('has noise without a pitch', () => {
    const [l] = run({ osc1Wave: 'noise' }, [note(0, A4, 1)], 0.9);
    expect(rms(l, 9600)).toBeGreaterThan(0.02);
    expect(db(tone(l, 440, 9600) / rms(l, 9600))).toBeLessThan(-20);
  });
  it('keeps a high sawtooth free of false tones', () => {
    // C8: the naive wave would fold back all over the spectrum
    const [l] = run({ osc1Wave: 'sawtooth' }, [note(0, 108, 1)], 0.9);
    const f = 440 * 2 ** ((108 - 69) / 12);
    const own = tone(l, f, 9600);
    for (const h of [6, 7, 8, 9]) {
      const folded = Math.abs(((h * f + SR / 2) % SR) - SR / 2);
      expect(db(tone(l, folded, 9600) / own)).toBeLessThan(-55);
    }
  });
  it('applies octave, semitone and fine tuning to each oscillator', () => {
    const [l] = run({ osc1Wave: 'sine', osc1Octave: 1, osc1Semi: 7, osc1Fine: 50 }, [note(0, 57, 2)], 2);
    expect(crossings(l, 0.5 * SR, 1.9 * SR)).toBeCloseTo(440 * 2 ** (7.5 / 12), -1);
    const [m] = run(
      { osc1Wave: 'sine', osc2On: true, osc2Wave: 'sine', osc2Octave: 1, osc3On: true, osc3Wave: 'sine', osc3Octave: 2 },
      [note(0, 57, 1)],
      0.9,
    );
    for (const f of [220, 440, 880]) expect(tone(m, f, 9600)).toBeGreaterThan(0.05);
  });
  it('switches oscillators off', () => {
    const [l] = run({ osc1On: false }, [note(0, 57, 1)], 0.9);
    expect(rms(l)).toBe(0);
  });
  it('starts the wave at the chosen phase', () => {
    const first = (phase: number): number => run({ osc1Wave: 'sine', osc1Phase: phase, attack: 1 }, [note(0, 45, 1)], 0.05)[0][200];
    expect(Math.sign(first(0))).toBe(-Math.sign(first(180)));
  });
  it('spreads unison voices in pitch and across the stereo field', () => {
    const p = { osc1Wave: 'sine', osc1Unison: 3, osc1Detune: 40, width: 100 };
    const [l, r] = run(p, [note(0, A4, 3)], 3);
    const up = 440 * 2 ** (40 / 1200);
    const down = 440 * 2 ** (-40 / 1200);
    expect(tone(r, up, 9600) / tone(l, up, 9600)).toBeGreaterThan(5);
    expect(tone(l, down, 9600) / tone(r, down, 9600)).toBeGreaterThan(5);
    const [a, b] = run({ ...p, width: 0 }, [note(0, A4, 1)], 1);
    expect(maxDiff(a, b)).toBeLessThan(1e-6);
  });
  it('bends oscillator 1 with oscillator 2 as FM', () => {
    const p = { osc1Wave: 'sine', osc2On: true, osc2Wave: 'sine', osc2Octave: 1, osc2Level: 0 };
    const side = (fm: number): number => {
      const [l] = run({ ...p, fm }, [note(0, 57, 1)], 0.9);
      return db(tone(l, 660, 9600) / tone(l, 220, 9600));
    };
    expect(side(0)).toBeLessThan(-80);
    expect(side(30)).toBeGreaterThan(-20);
  });
});
const maxDiff = (a: Float32Array, b: Float32Array): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

describe('pro synth filter and envelopes', () => {
  const noise = { osc1Wave: 'noise', cutoff: 1000 };
  const band = (p: Params, hz: number): number => {
    const [l] = run({ ...noise, ...p }, [note(0, 60, 4)], 4);
    let e = 0;
    for (let k = -6; k <= 6; k++) e += tone(l, hz * (1 + k * 0.012), 9600) ** 2;
    return db(Math.sqrt(e));
  };
  it('cuts what lies outside the pass band, twice as steeply at 24 dB', () => {
    const two = band({ slope: '12' }, 250) - band({ slope: '12' }, 8000);
    const four = band({ slope: '24' }, 250) - band({ slope: '24' }, 8000);
    expect(two).toBeGreaterThan(28);
    expect(four).toBeGreaterThan(two + 22);
    expect(band({ filterType: 'highpass' }, 8000) - band({ filterType: 'highpass' }, 125)).toBeGreaterThan(28);
    const bp = { filterType: 'bandpass', resonance: 40 };
    expect(band(bp, 1000) - band(bp, 125)).toBeGreaterThan(14);
    expect(band(bp, 1000) - band(bp, 8000)).toBeGreaterThan(14);
  });
  it('rings at the cutoff when resonance goes up', () => {
    const lift = (resonance: number): number => band({ resonance }, 1000) - band({ resonance }, 250);
    expect(lift(90)).toBeGreaterThan(lift(0) + 12);
  });
  it('stays finite with everything turned up', () => {
    const [l, r] = run(
      {
        resonance: 100,
        slope: '24',
        drive: 100,
        envAmount: 100,
        fm: 100,
        osc2On: true,
        osc3On: true,
        lfo1To: 'filter',
        lfo1Depth: 100,
        lfo1Rate: 20,
      },
      Array.from({ length: 16 }, (_, i) => note(i * 0.01, 36 + i * 5, 1, i, 127)),
      2,
    );
    for (const x of [l, r]) {
      expect(x.every(Number.isFinite)).toBe(true);
      expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(12);
    }
  });
  it('follows attack, decay, sustain and release', () => {
    const [l] = run({ osc1Wave: 'sine', attack: 200, decay: 200, sustain: 40, release: 300 }, [note(0, 81, 1)], 2);
    const at = (t: number): number => rms(l, (t - 0.01) * SR, (t + 0.01) * SR);
    expect(at(0.1) / at(0.2)).toBeCloseTo(0.5, 1);
    expect(at(0.95) / at(0.2)).toBeCloseTo(0.4, 1);
    expect(at(1.35) / at(0.95)).toBeLessThan(0.01);
    expect(rms(l, 1.9 * SR)).toBe(0);
  });
  it('opens the filter with its envelope', () => {
    const [l] = run({ cutoff: 200, envAmount: 80, fAttack: 1, fDecay: 150, fSustain: 0, slope: '24' }, [note(0, 45, 1)], 1);
    const bright = (a: number): number => tone(l, 1760, a * SR, (a + 0.05) * SR) / tone(l, 110, a * SR, (a + 0.05) * SR);
    expect(bright(0.01)).toBeGreaterThan(bright(0.7) * 10);
  });
});

describe('pro synth modulation and playing', () => {
  it('moves volume, pitch and filter with an LFO', () => {
    const [v] = run({ osc1Wave: 'sine', lfo1To: 'volume', lfo1Shape: 'square', lfo1Rate: 2, lfo1Depth: 100 }, [note(0, 81, 2)], 1);
    expect(rms(v, 0.05 * SR, 0.2 * SR)).toBeGreaterThan(rms(v, 0.3 * SR, 0.45 * SR) * 50);
    const [p] = run({ osc1Wave: 'sine', lfo1To: 'pitch', lfo1Shape: 'square', lfo1Rate: 1, lfo1Depth: 100 }, [note(0, 69, 2)], 1);
    expect(crossings(p, 0.05 * SR, 0.45 * SR)).toBeCloseTo(880, -1);
    expect(crossings(p, 0.55 * SR, 0.95 * SR)).toBeCloseTo(220, -1);
  });
  it('locks LFO speed to the tempo', () => {
    const p = { lfo1Sync: true, lfo1Div: '1/4', lfo1Rate: 7 };
    expect(proValue('lfo1Hz', p, 120)).toBeCloseTo(2);
    expect(proValue('lfo1Hz', p, 90)).toBeCloseTo(1.5);
    expect(proValue('lfo1Hz', { ...p, lfo1Sync: false }, 90)).toBe(7);
  });
  it('bends the pitch and adds vibrato from the wheel', () => {
    const [l] = run({ osc1Wave: 'sine' }, [note(0, 69, 2), [0.5 * SR, EV.bend, 2, 0, 0, 0]], 1.5);
    expect(crossings(l, 0.1 * SR, 0.45 * SR)).toBeCloseTo(440, -1);
    expect(crossings(l, 0.7 * SR, 1.4 * SR)).toBeCloseTo(440 * 2 ** (2 / 12), -1);
    const [w] = run({ osc1Wave: 'sine' }, [[0, EV.wheel, 1, 0, 0, 0], note(0, 69, 2)], 1.5);
    expect(tone(w, 440, 9600)).toBeLessThan(tone(run({ osc1Wave: 'sine' }, [note(0, 69, 2)], 1.5)[0], 440, 9600) * 0.9);
  });
  it('plays chords in poly and one note at a time in mono', () => {
    const chord = [60, 64, 67].map((p, i) => note(0, p, 1, i));
    const f = [60, 64, 67].map((p) => 440 * 2 ** ((p - 69) / 12));
    const [poly] = run({ osc1Wave: 'sine' }, chord, 1);
    for (const x of f) expect(tone(poly, x, 9600)).toBeGreaterThan(0.1);
    const [mono] = run({ osc1Wave: 'sine', mode: 'mono' }, chord, 1);
    expect(tone(mono, f[2], 9600)).toBeGreaterThan(0.1);
    expect(tone(mono, f[0], 9600)).toBeLessThan(0.005);
  });
  it('slides between notes and goes back to a key that is still held', () => {
    const p = { osc1Wave: 'sine', mode: 'mono', glide: 200 };
    const [l] = run(p, [note(0, 57, 2, 1), note(0.5, 69, 0.6, 2)], 2);
    const f = (t: number): number => crossings(l, (t - 0.02) * SR, (t + 0.02) * SR);
    expect(f(0.4)).toBeCloseTo(220, -1.5);
    expect(f(0.6)).toBeGreaterThan(260);
    expect(f(0.6)).toBeLessThan(380);
    expect(Math.abs(f(0.9) - 440)).toBeLessThan(30);
    expect(Math.abs(f(1.6) - 220)).toBeLessThan(30);
    expect(rms(l, 1.6 * SR, 1.9 * SR)).toBeGreaterThan(0.05);
  });
  it('never leaves a note hanging, however the keys are pressed', () => {
    for (const mode of ['poly', 'mono', 'legato']) {
      const ev: SynthEvent[] = [];
      let x = 12345;
      const rnd = (): number => (x = (x * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 200; i++) ev.push(note(rnd() * 2, 40 + Math.floor(rnd() * 40), 0.02 + rnd() * 0.5, i));
      const [l] = run({ mode, glide: 60, release: 80, voices: 6 }, ev, 4);
      expect(rms(l, 0.5 * SR, 1.5 * SR)).toBeGreaterThan(0.01);
      expect(rms(l, 3.6 * SR)).toBe(0);
    }
  });
  it('steals voices without clicks and respects the limit', () => {
    const s = new PolySynth(SR);
    s.set(proVector({ ...base, osc1Wave: 'sine', voices: 4 }, 120));
    s.load(Array.from({ length: 12 }, (_, i) => note(i * 0.05, 45 + i, 5, i)));
    const l = new Float32Array(SR);
    for (let i = 0; i + 128 <= SR; i += 128) s.render(l.subarray(i, i + 128), new Float32Array(128), i, 128);
    expect(s.active).toBe(4);
    expect(maxStep(l)).toBeLessThan(0.12);
  });
  it('turns knobs without clicks and applies automation at the right moment', () => {
    const at = PolySynth.index(proSlot('level'));
    const [l] = run({ osc1Wave: 'sine' }, [note(0, 45, 2), [0.5 * SR, EV.param, at, 0.1, 0, 0]], 1);
    expect(rms(l, 0.7 * SR, 0.9 * SR) / rms(l, 0.2 * SR, 0.4 * SR)).toBeCloseTo(0.1, 1);
    expect(maxStep(l)).toBeLessThan(0.02);
  });
  it('forgets scheduled notes on request but lets sounding ones finish', () => {
    const s = new PolySynth(SR);
    s.set(proVector({ ...base, osc1Wave: 'sine' }, 120));
    s.load([note(0, 60, 0.3, 1), note(0.5, 60, 1, 2)]);
    const l = new Float32Array(SR);
    for (let i = 0; i + 128 <= SR; i += 128) {
      if (i === 128 * 40) s.cancelNotes(0.12 * SR);
      s.render(l.subarray(i, i + 128), new Float32Array(128), i, 128);
    }
    expect(rms(l, 0.15 * SR, 0.28 * SR)).toBeGreaterThan(0.05);
    expect(rms(l, 0.5 * SR)).toBe(0);
  });
  it('gives the same result twice', () => {
    const ev = [note(0, 50, 1, 1), note(0.2, 57, 1, 2)];
    const p = { osc1Wave: 'noise', osc2On: true, lfo1To: 'pitch', lfo1Shape: 'random', lfo1Rate: 9 };
    expect(maxDiff(run(p, ev, 1)[0], run(p, ev, 1)[0])).toBe(0);
  });
});
