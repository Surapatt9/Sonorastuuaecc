import { describe, expect, it } from 'vitest';
import type { ArpClock, ArpNote } from '@/audio/engine/arpeggiator';
import { patternsFor, STRUM_PATTERNS, strokes, Strummer, type StrumState } from '@/audio/engine/strummer';
import { fretPitches, guitarFrets, QUALITIES, splitChord, TUNING } from '@/model/fretting';
import { ALL_KEYS, diatonicChords, inScale } from '@/model/theory';
import { KEY_LAYOUTS, NOTE_KEYS, noteKeyMap, notesOfKeys } from '@/studio/noteKeys';
import { canAssign, PAD_KEYS } from '@/studio/padKeys';

describe('chords under the hand', () => {
  it('every chord sounds its own notes, and with the root in the bass and within the reach of a hand', () => {
    for (let root = 0; root < 12; root++)
      for (const q of QUALITIES) {
        const frets = guitarFrets(root, q.id);
        const name = `${root}${q.id}: ${frets.map((f) => f ?? 'x').join(' ')}`;
        const sounding = fretPitches(frets).filter((p): p is number => p !== null);
        const pcs = new Set(sounding.map((p) => (p - root + 120) % 12));
        expect(
          [...pcs].filter((i) => !q.intervals.includes(i)),
          name,
        ).toEqual([]);
        // a hand leaves out the fifth before anything else
        expect(
          q.intervals.filter((i) => !pcs.has(i) && i !== 7),
          name,
        ).toEqual([]);
        expect((sounding[0] - root) % 12, name).toBe(0);
        const down = frets.filter((f): f is number => !!f);
        expect(Math.max(...down) - Math.min(...down), name).toBeLessThanOrEqual(4);
        expect(frets).toHaveLength(TUNING.guitar.length);
      }
  });
  it('knows the open shapes, and finds the chords of a key', () => {
    expect(guitarFrets(0, '')).toEqual([null, 3, 2, 0, 1, 0]);
    expect(guitarFrets(7, '')).toEqual([3, 2, 0, 0, 0, 3]);
    expect(guitarFrets(4, 'm')).toEqual([0, 2, 2, 0, 0, 0]);
    expect(guitarFrets(5, '')).toEqual([1, 3, 3, 2, 1, 1]);
    expect(guitarFrets(11, '7')).toEqual([null, 2, 1, 2, 0, 2]);
    for (const seventh of [false, true])
      for (let tonic = 0; tonic < 12; tonic++)
        for (const mode of ['major', 'minor'] as const)
          for (const c of diatonicChords({ tonic, mode }, seventh)) {
            const { root, quality } = splitChord(c);
            expect(
              QUALITIES.some((q) => q.id === quality),
              c.name,
            ).toBe(true);
            const want = new Set(c.pitches.map((p) => p % 12));
            const got = new Set(fretPitches(guitarFrets(root, quality)).flatMap((p) => (p === null ? [] : [p % 12])));
            expect(
              [...got].every((p) => want.has(p)),
              c.name,
            ).toBe(true);
            expect(got.size, c.name).toBeGreaterThanOrEqual(3);
          }
  });
});

const C = fretPitches(guitarFrets(0, ''));
describe('strumming', () => {
  it('goes down from the thick strings and up from the thin ones, damped hits are short', () => {
    expect(strokes('D', C, 100).map((s) => s.pitch)).toEqual([48, 52, 55, 60, 64]);
    expect(strokes('U', C, 100).map((s) => s.pitch)).toEqual([64, 60, 55, 52, 48]);
    expect(strokes('D', C, 100).map((s) => s.late)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(strokes('x', C, 100).every((s) => s.damped)).toBe(true);
    expect(strokes('B', C, 100).map((s) => s.string)).toEqual([1]);
    expect(strokes('1', C, 100).map((s) => s.string)).toEqual([5]);
    expect(strokes('·', C, 100)).toEqual([]);
    expect(strokes('d', C, 100)[0].velocity).toBeLessThan(strokes('D', C, 100)[0].velocity);
  });
  it('offers patterns that fit the bar', () => {
    expect(patternsFor(4).map((p) => p.id)).toContain('pop');
    expect(patternsFor(3).map((p) => p.id)).toEqual(expect.arrayContaining(['waltz', 'six-eight', 'quarters']));
    expect(patternsFor(3).map((p) => p.id)).not.toContain('pop');
    for (const p of STRUM_PATTERNS) expect(p.steps, p.name).toMatch(/^[DUduxBP1234·]+$/);
  });
  it('stays on the grid of the song and takes back what has not sounded when it stops', () => {
    let now = 10.1;
    const played: { pitch: number; at: number; seconds: number; dropped: boolean }[] = [];
    // the song began at 10 s, 120 BPM
    const clock: ArpClock = { now: () => now, bpm: () => 120, rolling: () => true, beatAt: (t) => (t - 10) * 2 };
    const state: StrumState = { pattern: STRUM_PATTERNS.find((p) => p.id === 'pop')!, shape: C, velocity: 100, spread: 40 };
    const s = new Strummer(state, clock, (pitch, _v, at, seconds): ArpNote => {
      const n = { pitch, at, seconds, dropped: false };
      played.push(n);
      return {
        voice: { pitch, startAt: at, endAt: at + seconds, release: () => {}, kill: () => {} },
        undo: () => {
          n.dropped = true;
        },
      };
    });
    const tick = (): void => (s as unknown as { tick(): void }).tick();
    s.start();
    for (; now < 14; now += 0.02) tick();
    s.stop();
    // D·DU·UDU: beats 0, 1, 1.5, 2.5, 3, 3.5 of every bar; the first one was missed
    const beats = [...new Set(played.filter((n) => n.pitch === 48 && !n.dropped).map((n) => Math.round((n.at - 10) * 8) / 4))];
    expect(beats.slice(0, 5)).toEqual([1, 1.5, 2.5, 3, 3.5]);
    expect(beats).toContain(5);
    const down = played.filter((n) => Math.abs(n.at - 12) < 0.05);
    expect(down.map((n) => n.pitch)).toEqual([48, 52, 55, 60, 64]);
    expect(down[4].at - down[0].at).toBeCloseTo(0.04);
    // a string rings until it is hit again
    expect(down[0].at + down[0].seconds).toBeCloseTo(12.5, 2);
    expect(played.filter((n) => n.at > now).every((n) => n.dropped)).toBe(true);
  });
});

describe('computer keys for notes', () => {
  it('gives every key one note and every note one key, whatever was chosen', () => {
    expect(noteKeyMap({}).get(0)).toBe('KeyA');
    const m = noteKeyMap({ '0': 'KeyQ', '4': 'KeyA', '20': 'Digit9' });
    expect(m.get(0)).toBe('KeyQ');
    expect(m.get(4)).toBe('KeyA');
    expect(m.get(20)).toBe('Digit9');
    expect(new Set(m.values()).size).toBe(m.size);
    expect(m.get(2)).toBe('KeyS');
  });
  it('has layouts where every key plays once, a scale that stays in the key and chords of it', () => {
    for (const { id } of KEY_LAYOUTS)
      for (const key of ALL_KEYS) {
        const all = notesOfKeys({}, id, key);
        expect(new Set(all.map((x) => x.code)).size, id).toBe(all.length);
        if (id === 'scale' || id === 'chords')
          for (const x of all) for (const o of x.offsets) expect(inScale(60 + o, key), `${id} ${x.code}`).toBe(true);
      }
    const piano = new Set(notesOfKeys({}, 'piano').map((x) => x.offsets[0]));
    expect([...piano].sort((a, b) => a - b)).toEqual(Array.from({ length: 32 }, (_, i) => i - 12));
    const chords = notesOfKeys({}, 'chords').filter((x) => x.chord);
    expect(chords.map((x) => x.chord).slice(0, 7)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
    expect(chords[0]).toMatchObject({ code: 'KeyZ', offsets: [-12, -8, -5] });
    expect(chords[7]).toMatchObject({ code: 'Digit1', chord: 'Cmaj7' });
  });
  it('keeps the keys that were chosen in one layout out of the others', () => {
    const own = { '0': 'KeyQ', 'piano:0': 'KeyA' };
    expect(noteKeyMap(own).get(0)).toBe('KeyQ');
    expect(noteKeyMap(own, 'piano').get(0)).toBe('KeyA');
    expect(noteKeyMap(own, 'scale').get(0)).toBe('KeyA');
    expect(noteKeyMap(own, 'scale').get(12)).toBe('KeyK');
  });
  it('leaves play, record, octave and velocity alone', () => {
    for (const k of ['Space', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'KeyR', 'KeyZ', 'KeyX', 'KeyC', 'KeyV', 'F5', 'Delete'])
      expect(canAssign(k), k).toBe(false);
    expect([...PAD_KEYS, ...NOTE_KEYS].every((k) => canAssign(k))).toBe(true);
  });
});
