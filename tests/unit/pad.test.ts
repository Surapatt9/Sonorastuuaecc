import { describe, expect, it } from 'vitest';
import { Accompanist, padPatternsFor, SLOT, writeAccompaniment, type PadOrder, type PadScore } from '@/audio/engine/accompanist';
import type { PlacedNote } from '@/audio/engine/performer';
import { chordOfStep, DEFAULT_PAD, padChordName, PROGRESSIONS, QUALITIES, qualityInKey, stepAt, voiceChord } from '@/model/chords';
import { chordName } from '@/model/theory';
import type { PadPlay } from '@/model/types';

const score = (o: Partial<PadPlay & PadScore> = {}): PadScore => ({ ...DEFAULT_PAD, velocity: 90, transpose: 0, bar: 4, ...o });
const names = (tonic: number, id = 'pop'): string[] =>
  PROGRESSIONS.find((p) => p.id === id)!.steps.map((s) => padChordName(chordOfStep(s, tonic), false));

describe('chords of a pad', () => {
  it('knows the progressions people ask for, in every key', () => {
    expect(names(0)).toEqual(['C', 'G', 'Am', 'F']);
    expect(names(7)).toEqual(['G', 'D', 'Em', 'C']);
    expect(names(2)).toEqual(['D', 'A', 'Bm', 'G']);
  });
  it('voices every chord on every root so that its name can be read off the keys', () => {
    for (const q of QUALITIES)
      for (let root = 0; root < 12; root++)
        for (const voicing of ['smooth', 'root', 'open'] as const) {
          const keys = voiceChord({ root, quality: q.id }, { voicing, bass: true, octave: 0 });
          expect(chordName(keys), `${q.id} ${root} ${voicing} ${keys}`).toBe(padChordName({ root, quality: q.id }, false));
          expect(keys[0]).toBeGreaterThanOrEqual(36);
          expect(keys.at(-1)!).toBeLessThanOrEqual(76);
        }
  });
  it('moves the hands as little as it can from one chord to the next', () => {
    let last: number[] = [];
    for (let round = 0; round < 6; round++)
      for (const s of PROGRESSIONS[0].steps) {
        const now = voiceChord(chordOfStep(s, 0), { voicing: 'smooth', bass: false, octave: 0 }, last);
        if (last.length) for (const p of now) expect(Math.min(...last.map((l) => Math.abs(l - p)))).toBeLessThanOrEqual(4);
        last = now;
      }
  });
  it('finds the triads of a key', () => {
    const c = { tonic: 0, mode: 'major' as const };
    expect([0, 2, 4, 5, 7, 9, 11, 1].map((r) => qualityInKey(r, c))).toEqual(['', 'm', 'm', '', '', 'm', 'dim', '']);
    expect([9, 11, 0, 2, 4, 5, 7].map((r) => qualityInKey(r, { tonic: 9, mode: 'minor' }))).toEqual(['m', 'dim', '', 'm', 'm', '', '']);
  });
  it('goes round a progression whose chords have lengths of their own', () => {
    const list = [
      { root: 0, quality: '', bars: 2 },
      { root: 7, quality: '', bars: 0.5 },
      { root: 5, quality: '', bars: 1 },
    ];
    expect([0, 1.9, 2, 2.5, 3.4, 3.5, 5.5].map((b) => stepAt(list, b)?.index)).toEqual([0, 0, 1, 2, 2, 0, 1]);
    expect(stepAt(list, -1)).toBeNull();
    expect(stepAt(list, 5.6)).toMatchObject({ start: 5.5, end: 6 });
  });
});

describe('a written accompaniment', () => {
  const write = (o: Partial<PadPlay>, bars = 4) => writeAccompaniment({ ...DEFAULT_PAD, ...o }, 0, score(o), bars);
  it('holds common tones over the change and leaves no gap', () => {
    const notes = write({ bass: false });
    // C E G, then G stays under B and D
    const g = notes.filter((n) => n.pitch % 12 === 7 && n.start === 0);
    expect(g[0].duration).toBeGreaterThanOrEqual(8);
    for (let beat = 0.5; beat < 16; beat++) expect(notes.filter((n) => n.start <= beat && n.start + n.duration > beat)).toHaveLength(3);
    expect(Math.max(...notes.map((n) => n.start + n.duration))).toBe(16);
  });
  it('lets the chords overlap when it changes slowly', () => {
    const notes = write({ mode: 'slow' });
    const over = notes.filter((n) => n.start < 4 && n.start + n.duration > 4.5 && n.start + n.duration < 5);
    expect(over.length).toBeGreaterThan(0);
  });
  it('plays a pattern and arpeggios on the grid of the song', () => {
    const pulse = write({ mode: 'rhythm', pattern: 'pulse' }, 1);
    expect([...new Set(pulse.map((n) => n.start))]).toEqual([0, 1, 2, 3]);
    const arp = write({ mode: 'arp', division: '1/8', bass: false }, 1);
    expect(arp.map((n) => n.start)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
    expect(new Set(arp.map((n) => n.pitch % 12))).toEqual(new Set([0, 4, 7]));
    expect(write({ mode: 'arp', division: '1/8T', order: 'down', octaves: 2 }, 1).filter((n) => n.duration < 2)).toHaveLength(12);
  });
  it('has a pattern for every time signature', () => {
    for (const bar of [2, 3, 4, 5, 6, 7]) expect(padPatternsFor(bar).length).toBeGreaterThan(2);
  });
});

describe('the accompanist', () => {
  /** a clock that is moved by hand, and notes that remember when they sounded */
  const band = (order: PadOrder) => {
    let time = 10;
    let zero: number | null = null;
    const log: { pitch: number; from: number; to: number; gone?: boolean }[] = [];
    const shown: string[] = [];
    const clock = {
      now: () => time,
      bpm: () => 120,
      rolling: () => zero !== null,
      beatAt: (t: number) => (t - zero!) * 2,
      begins: () => zero ?? 0,
    };
    const a = new Accompanist(
      order,
      clock,
      (pitch, _v, at, seconds) => {
        const x: (typeof log)[number] = { pitch, from: at, to: seconds === null ? Infinity : at + seconds };
        log.push(x);
        const voice = {
          get startAt() {
            return x.from;
          },
          get endAt() {
            return x.to;
          },
          kill: () => (x.gone = true),
          release: (t: number) => (x.to = Math.min(x.to, t)),
        };
        return { voice, release: voice.release, renew: () => {}, cut: () => {}, undo: () => {} } as unknown as PlacedNote;
      },
      (c, i) => shown.push(c ? `${i}:${padChordName(c, false)}` : '-'),
    );
    const run = (sec: number): void => {
      for (let t = 0; t < sec; t += 0.02) {
        time += 0.02;
        (a as unknown as { tick(): void }).tick();
      }
    };
    return { a, log, shown, run, roll: (at: number | null) => (zero = at === null ? null : time - at / 2), now: () => time };
  };
  const order = (o: Partial<PadOrder> = {}): PadOrder => ({
    score: score({ bass: false }),
    chord: null,
    song: null,
    tonic: 0,
    wait: null,
    ...o,
  });
  const heard = (log: { pitch: number; from: number; to: number; gone?: boolean }[], t: number): number[] =>
    [...new Set(log.filter((n) => !n.gone && n.from <= t && n.to > t).map((n) => n.pitch % 12))].sort((x, y) => x - y);

  it('plays a tapped chord at once and changes it without a gap', () => {
    const first = order({ chord: { root: 0, quality: '' } });
    const b = band(first);
    b.a.start();
    b.run(1);
    expect(heard(b.log, b.now())).toEqual([0, 4, 7]);
    const t = b.now();
    b.a.set({ ...first, chord: { root: 9, quality: 'm' } });
    for (let x = t - 0.1; x < t + 0.2; x += 0.01) expect(heard(b.log, x).length).toBeGreaterThanOrEqual(3);
    expect(heard(b.log, t + 0.05)).toEqual([0, 4, 9]);
    // C and E went on
    expect(b.log).toHaveLength(4);
    b.a.stop();
    expect(heard(b.log, b.now() + 0.01)).toEqual([]);
  });
  it('waits for the bar when the change is meant to be slow', () => {
    const first = order({ chord: { root: 0, quality: '' }, wait: 'bar', score: score({ mode: 'slow', bass: false }) });
    const b = band(first);
    b.roll(0);
    b.a.start();
    b.run(0.6);
    b.a.set({ ...first, chord: { root: 5, quality: '' } });
    b.run(0.6);
    expect(b.shown).toEqual(['-1:C']);
    b.run(0.9);
    expect(b.shown).toEqual(['-1:C', '-1:F']);
    const fresh = b.log.filter((n) => n.from > 11).map((n) => n.from);
    expect(Math.min(...fresh)).toBeCloseTo(12, 2);
    expect(Math.max(...fresh)).toBeLessThan(12.3);
  });
  it('follows the bars of the song, also when it begins in the middle', () => {
    const song = { steps: PROGRESSIONS[0].steps, from: 3 };
    const b = band(order({ song }));
    b.a.start();
    b.run(0.3);
    expect(b.shown).toEqual(['0:C']);
    // bar 4 of the song, the second chord
    b.roll(12.5);
    b.run(0.3);
    expect(b.shown.at(-1)).toBe('1:G');
    b.run(2);
    expect(b.shown.at(-1)).toBe('2:Am');
    b.roll(0);
    b.run(1);
    expect(b.shown.at(-1)).toBe('-');
    expect(heard(b.log, b.now())).toEqual([]);
  });
  it('is silent while a count-in runs and begins with the first bar', () => {
    const b = band(order({ song: { steps: PROGRESSIONS[0].steps, from: 1 } }));
    b.a.start();
    b.run(0.5);
    // the song begins in two seconds
    b.roll(-4);
    b.run(1);
    expect(heard(b.log, b.now())).toEqual([]);
    b.run(1.2);
    expect(heard(b.log, b.now())).toEqual([0, 4, 7]);
  });
  it('keeps to the beat for a long time', () => {
    const b = band(
      order({ song: { steps: PROGRESSIONS[0].steps, from: 1 }, score: score({ mode: 'rhythm', pattern: 'pulse', bass: false }) }),
    );
    b.roll(0);
    const zero = b.now();
    b.a.start();
    b.run(30);
    const hits = [...new Set(b.log.map((n) => ((n.from - zero) * 2).toFixed(3)))].map(Number);
    expect(hits.length).toBeGreaterThan(55);
    for (const h of hits) expect(Math.abs(h - Math.round(h))).toBeLessThan(0.02);
    expect(SLOT * 12).toBe(1);
  });
});
