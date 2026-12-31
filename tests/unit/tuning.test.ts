import { describe, expect, it } from 'vitest';
import { hzToNote, noteToHz, PitchDetector, PitchFollower } from '@/audio/dsp/tuning';
import { bandOf, fitBand, nearestString, NARROWEST, TUNER_HIGH, TUNER_LOW, TUNER_RANGES } from '@/model/tuning';

/** a tone with the given overtones; the highest ones fall away where a filter would take them */
const tone = (hz: number, rate: number, size: number, parts: number[], noise = 0, level = 0.2): Float32Array => {
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  return Float32Array.from({ length: size }, (_, i) => {
    let v = 0;
    parts.forEach((a, k) => {
      if ((k + 1) * hz < 8000) v += a * Math.sin((2 * Math.PI * hz * (k + 1) * i) / rate + k * 1.3);
    });
    return level * (v + noise * rnd());
  });
};
const cents = (a: number, b: number): number => 1200 * Math.log2(a / b);
const SOUNDS: Record<string, number[]> = {
  pure: [1],
  string: [1, 0.7, 0.5, 0.35, 0.25, 0.18, 0.12],
  // small microphones hardly hear the lowest partial of a bass
  thin: [0.05, 0.9, 0.8, 0.5, 0.4, 0.3],
  reed: [1, 0.05, 0.6, 0.05, 0.4, 0.05, 0.25],
};

describe('pitch detector', () => {
  for (const rate of [44100, 48000])
    for (const [name, parts] of Object.entries(SOUNDS))
      it(`finds every note from A0 to C8 within a cent: ${name} at ${rate}`, () => {
        const d = new PitchDetector(rate, 27);
        for (let n = 21; n <= (name === 'thin' ? 72 : 108); n++) {
          // not only notes that are in tune
          const hz = noteToHz(n + ((n * 37) % 90) / 100 - 0.45);
          const p = d.detect(tone(hz, rate, d.size, parts));
          expect(p, `note ${n}`).not.toBeNull();
          expect(Math.abs(cents(p!.hz, hz)), `note ${n}: ${p!.hz} for ${hz}`).toBeLessThan(1);
        }
      });
  it('stays right in a noisy room, and is quiet when there is no note', () => {
    const d = new PitchDetector(48000, 60);
    for (const n of [40, 45, 50, 55, 59, 64, 76]) {
      const p = d.detect(tone(noteToHz(n), 48000, d.size, SOUNDS.string, 0.25));
      expect(Math.abs(cents(p!.hz, noteToHz(n)))).toBeLessThan(4);
    }
    expect(d.detect(tone(200, 48000, d.size, [0], 1))).toBeNull();
    expect(d.detect(new Float32Array(d.size))).toBeNull();
    expect(d.detect(tone(220, 48000, d.size, [1], 0, 1e-4))).toBeNull();
    // keys pressed side by side are no note
    const [a, b, c] = [220, 246.94, 311.13].map((hz) => tone(hz, 48000, d.size, SOUNDS.string));
    expect(d.detect(a.map((v, i) => v + b[i] + c[i]))).toBeNull();
  });
  it('works out the note and the cents for any tuning pitch', () => {
    expect(hzToNote(440)).toEqual({ note: 69, cents: 0 });
    expect(hzToNote(442, 442)).toEqual({ note: 69, cents: 0 });
    expect(hzToNote(440, 432).cents).toBeCloseTo(31.77, 1);
    expect(hzToNote(82.41).note).toBe(40);
  });
});

describe('what the display follows', () => {
  it('ignores a stray reading, follows a new note and lets go after the end', () => {
    const f = new PitchFollower();
    expect(f.push(220)).toBeNull();
    expect(f.push(220)).toBe(220);
    expect(f.push(440)).toBe(220);
    expect(f.push(220)).toBe(220);
    expect(f.push(220.4)).toBeCloseTo(220.2);
    f.push(330);
    expect(f.push(330)).toBe(330);
    expect([f.push(null), f.push(null), f.push(null)]).toEqual([330, 330, null]);
  });
  it('waits before it believes in a note that two others make together, and still follows a real octave', () => {
    const f = new PitchFollower();
    for (const hz of [293.7, 293.7, 293.7]) f.push(hz);
    // D4 gives way to A3
    expect([73.4, 73.4, 73.4, 220].map((hz) => f.push(hz))).toEqual([293.7, 293.7, 293.7, 293.7]);
    expect(f.push(220)).toBe(220);
    for (let i = 0; i < 4; i++) expect(f.push(110)).toBe(220);
    expect(f.push(110)).toBe(110);
  });
});

describe('ranges', () => {
  it('are possible ones, and hold their own strings', () => {
    for (const r of TUNER_RANGES) {
      expect(fitBand(r)).toEqual({ low: r.low, high: r.high });
      for (const n of r.strings?.notes ?? []) {
        expect(noteToHz(n)).toBeGreaterThan(r.low * 1.05);
        expect(noteToHz(n + 12)).toBeLessThan(r.high * 1.05);
      }
    }
    expect(new Set(TUNER_RANGES.map((r) => r.id)).size).toBe(TUNER_RANGES.length);
  });
  it('of the person are kept apart and inside the limits', () => {
    expect(fitBand({ low: 1, high: 90000 })).toEqual({ low: TUNER_LOW, high: TUNER_HIGH });
    expect(fitBand({ low: 400, high: 300 }, 'low')).toEqual({ low: 400, high: 400 * NARROWEST });
    expect(fitBand({ low: 400, high: 300 }, 'high')).toEqual({ low: 200, high: 300 });
    expect(bandOf('own', { low: 100, high: 500 })).toEqual({ low: 100, high: 500 });
    expect(bandOf('bass', { low: 100, high: 500 }).low).toBe(28);
  });
  it('find the string that is meant', () => {
    const guitar = [40, 45, 50, 55, 59, 64];
    expect(nearestString(80, guitar, 440)).toBe(0);
    expect(nearestString(112, guitar, 440)).toBe(1);
    expect(nearestString(250, guitar, 440)).toBe(4);
    expect(nearestString(700, guitar, 440)).toBeNull();
  });
});
