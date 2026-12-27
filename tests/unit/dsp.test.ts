import { describe, expect, it } from 'vitest';
import { Compressor, Gate, Limiter } from '@/audio/dsp/dynamics';
import { measureLoudness } from '@/audio/dsp/loudness';
import { computePeaks, peakRange } from '@/audio/dsp/peaks';
import { resample } from '@/audio/dsp/resample';
import { encodeWav, readWavInfo } from '@/audio/dsp/wav';
import { encodeAudio } from '@/audio/render/encode';

const SR = 48000;
const sine = (hz: number, sec: number, amp = 0.5, sr = SR): Float32Array =>
  Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));
const rms = (x: Float32Array, a = 0, b = x.length): number => {
  let e = 0;
  for (let i = a; i < b; i++) e += x[i] * x[i];
  return Math.sqrt(e / (b - a));
};
const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const db = (g: number): number => 20 * Math.log10(g);
/** run a dynamics unit in blocks of 128 like the browser does */
function run(u: Compressor | Gate | Limiter, x: Float32Array): Float32Array {
  const out = new Float32Array(x.length);
  const l = new Float32Array(128);
  const o = new Float32Array(128);
  const r = new Float32Array(128);
  for (let p = 0; p + 128 <= x.length; p += 128) {
    l.set(x.subarray(p, p + 128));
    u.process(l, l, o, r);
    out.set(o, p);
  }
  return out;
}

describe('compressor', () => {
  it('reduces a loud tone by the ratio and leaves a quiet one alone', () => {
    const c = new Compressor(SR);
    c.set({ threshold: -20, ratio: 4, knee: 0, attack: 1, release: 50, makeup: 0, mix: 100 });
    expect(c.curve(0)).toBeCloseTo(-15);
    expect(c.curve(-30)).toBe(0);
    const quiet = sine(1000, 0.5, 0.02);
    expect(rms(run(c, quiet), 12000)).toBeCloseTo(rms(quiet, 12000), 4);
  });
});
describe('gate', () => {
  it('closes on noise and opens for signal', () => {
    const g = new Gate(SR);
    g.set({ threshold: -40, attack: 1, hold: 20, release: 40, range: -80 });
    const x = new Float32Array(SR);
    x.set(sine(200, 0.5, 0.002), 0);
    x.set(sine(200, 0.5, 0.3), SR / 2);
    const y = run(g, x);
    expect(db(rms(y, 12000, 22000))).toBeLessThan(-100);
    expect(rms(y, 30000, 47000)).toBeCloseTo(rms(x, 30000, 47000), 2);
  });
});
describe('limiter', () => {
  it('never lets a sample past the ceiling, whatever comes in', () => {
    const l = new Limiter(SR);
    l.set({ gain: 18, ceiling: -1, release: 30 });
    const x = sine(90, 1, 0.8);
    for (let i = 0; i < x.length; i += 997) x[i] = i % 2 ? 1 : -1;
    const y = run(l, x);
    expect(peak(y)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6);
  });
  it('is transparent below the ceiling apart from its delay', () => {
    const l = new Limiter(SR);
    l.set({ gain: 0, ceiling: -1, release: 80 });
    const x = sine(440, 0.3, 0.4);
    const y = run(l, x);
    for (let i = 1000; i < 9000; i += 37) expect(y[i + l.latency]).toBeCloseTo(x[i], 6);
  });
});

describe('sample-rate conversion', () => {
  it.each([
    [48000, 44100],
    [44100, 48000],
    [48000, 96000],
    [48000, 22050],
  ])('keeps a tone clean from %i to %i Hz', (from, to) => {
    const y = resample(sine(997, 0.5, 0.5, from), from, to);
    const ref = sine(997, 0.5, 0.5, to);
    expect(Math.abs(y.length - ref.length)).toBeLessThanOrEqual(1);
    const err = Float32Array.from({ length: ref.length - 4000 }, (_, i) => y[i + 2000] - ref[i + 2000]);
    expect(db(rms(err))).toBeLessThan(-80);
  });
  it('removes what the new rate cannot hold', () => {
    expect(db(rms(resample(sine(15000, 0.5), 48000, 22050), 2000, 8000))).toBeLessThan(-70);
  });
});

describe('WAV', () => {
  it.each([16, 24, 32] as const)('writes a correct %i-bit header and data', (bits) => {
    const x = sine(440, 0.1, 0.9);
    const b = encodeWav([x, x], 44100, bits);
    const i = readWavInfo(b)!;
    expect([i.channels, i.sampleRate, i.bits, i.frames, i.format]).toEqual([2, 44100, bits, x.length, bits === 32 ? 3 : 1]);
    const v = new DataView(b);
    const at = b.byteLength - x.length * 2 * (bits / 8) + 50 * 2 * (bits / 8);
    const got =
      bits === 16
        ? v.getInt16(at, true) / 32767
        : bits === 24
          ? (((v.getUint8(at) | (v.getUint8(at + 1) << 8) | (v.getUint8(at + 2) << 16)) << 8) >> 8) / 8388607
          : v.getFloat32(at, true);
    expect(got).toBeCloseTo(x[50], bits === 16 ? 3 : 5);
  });
});

describe('loudness', () => {
  it('measures the reference tone of BS.1770: 997 Hz at 0 dBFS in one channel is −3.01 LUFS', () => {
    expect(measureLoudness([sine(997, 3, 1), new Float32Array(SR * 3)], SR).integrated).toBeCloseTo(-3.01, 1);
  });
  it('normalises a mix to −14 LUFS without clipping', () => {
    const x = sine(300, 4, 0.02);
    for (let i = 0; i < x.length; i += 12000) x[i] = 0.5;
    const r = encodeAudio({
      channels: [x, x.slice()],
      sampleRate: SR,
      format: 'wav',
      targetRate: SR,
      bitDepth: 24,
      kbps: 0,
      mono: false,
      normalize: 'stream',
    });
    expect(r.after.integrated).toBeGreaterThan(-14.6);
    expect(r.after.integrated).toBeLessThan(-13.6);
    expect(r.after.peakDb).toBeLessThanOrEqual(-0.99);
  });
});

describe('waveform overview', () => {
  it('is taken from the samples', async () => {
    const x = new Float32Array(100_000);
    x[50_000] = 0.75;
    x[70_000] = -0.5;
    const p = await computePeaks([x], SR);
    expect(peakRange(p, 0, 49_900, 50_100)[1]).toBeCloseTo(0.75, 1);
    expect(peakRange(p, 0, 60_000, 80_000)[0]).toBeCloseTo(-0.5, 1);
    expect(peakRange(p, 0, 0, 40_000)).toEqual([0, 0]);
  });
});
