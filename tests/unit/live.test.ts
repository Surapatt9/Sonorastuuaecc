import { describe, expect, it } from 'vitest';
import { arpSequence } from '@/audio/engine/arpeggiator';
import { KITS } from '@/audio/instruments/kits';
import { DRUM_SETS, getPreset } from '@/audio/instruments/presets';
import { addMove, deleteBeats, insertBeats, simplify, splice, steps, valueAt } from '@/model/automation';
import { accentsFor, clicksBetween, countAt } from '@/model/click';
import { readMidi, writeMidi } from '@/model/midiFile';
import { num, toUnit } from '@/model/params';
import { createProject, createTrack } from '@/model/project';
import {
  createItem,
  createSection,
  createSetlist,
  createSong,
  matchesSong,
  moveItem,
  sectionStarts,
  setlistFromTemplate,
  setlistSeconds,
  setlistTemplate,
  songFromTemplate,
  songSeconds,
  songTemplate,
} from '@/model/songs';
import type { AutoPoint } from '@/model/types';
import { PIECES, padId, padKeyMap, piecesOf, noteOf } from '@/studio/padKeys';
import { targetOf } from '@/audio/automation/targets';

const C4 = { beats: 4, unit: 4 };
const plain = { subdivision: 1, swing: 0, accents: [] };

describe('click', () => {
  it('counts every time signature on its own beat', () => {
    for (const [beats, unit, len] of [
      [2, 4, 2],
      [3, 4, 3],
      [4, 4, 4],
      [5, 4, 5],
      [6, 8, 3],
      [7, 8, 3.5],
      [12, 8, 6],
    ]) {
      const c = clicksBetween(0, len * 2, { beats, unit }, plain);
      expect(c).toHaveLength(beats * 2);
      expect(c.filter((x) => x.kind === 'bar').map((x) => x.beat)).toEqual([0, len]);
      expect(c[1].beat).toBeCloseTo(4 / unit);
    }
  });
  it('gives the same clicks however the song is cut into pieces', () => {
    const p = { subdivision: 4, swing: 60, accents: [2, 0, 1, 0] as (0 | 1 | 2)[] };
    const whole = clicksBetween(0, 16, C4, p);
    const parts: typeof whole = [];
    for (let b = 0; b < 16; b += 0.37) parts.push(...clicksBetween(b, Math.min(16, b + 0.37), C4, p));
    expect(parts.map((x) => x.beat.toFixed(6))).toEqual(whole.map((x) => x.beat.toFixed(6)));
    expect(whole).toHaveLength(64);
  });
  it('swings the off-beats to a triplet at 100 %, leaves triplets alone', () => {
    expect(clicksBetween(0, 1, C4, { ...plain, subdivision: 2, swing: 100 }).map((x) => x.beat)).toEqual([0, expect.closeTo(2 / 3)]);
    expect(clicksBetween(0, 1, C4, { ...plain, subdivision: 3, swing: 100 }).map((x) => x.beat)).toEqual([
      0,
      expect.closeTo(1 / 3),
      expect.closeTo(2 / 3),
    ]);
  });
  it('leaves out silent beats and falls back to the usual accents in another metre', () => {
    expect(clicksBetween(0, 4, C4, { ...plain, accents: [2, -1, 1, -1] }).map((x) => x.beat)).toEqual([0, 2]);
    expect(accentsFor({ ...plain, accents: [2, -1, 1, -1] }, { beats: 3, unit: 4 })).toHaveLength(3);
  });
  it('knows bar and beat', () => {
    expect(countAt(9.5, C4)).toEqual({ bar: 2, index: 1, phase: expect.closeTo(0.5, 4) });
    expect(countAt(3.25, { beats: 6, unit: 8 })).toMatchObject({ bar: 1, index: 0 });
  });
});

describe('arpeggiator', () => {
  const held = [64, 60, 67].map((pitch) => ({ pitch, velocity: 100 }));
  const run = (...a: [Parameters<typeof arpSequence>[1], number]): number[] => arpSequence(held, ...a).map((x) => x.pitch);
  it('orders the chord', () => {
    expect(run('up', 1)).toEqual([60, 64, 67]);
    expect(run('down', 2)).toEqual([79, 76, 72, 67, 64, 60]);
    expect(run('updown', 1)).toEqual([60, 64, 67, 64]);
    expect(run('played', 1)).toEqual([64, 60, 67]);
    expect(new Set(run('random', 2))).toEqual(new Set([60, 64, 67, 72, 76, 79]));
  });
});

describe('automation', () => {
  const def = num('cutoff', 'Cutoff', 20, 20000, 1000, { curve: 'log' });
  const lin = num('x', 'x', 0, 100, 50);
  const line: AutoPoint[] = [
    { beat: 0, value: 0, curve: 0 },
    { beat: 4, value: 100, curve: 'hold' },
    { beat: 8, value: 20, curve: 0 },
  ];
  it('moves along the scale of the control', () => {
    expect(valueAt(line, 2, lin)).toBe(50);
    expect(valueAt(line, 7.9, lin)).toBe(100);
    expect(valueAt(line, 99, lin)).toBe(20);
    expect(
      valueAt(
        [
          { beat: 0, value: 200, curve: 0 },
          { beat: 2, value: 20000, curve: 0 },
        ],
        1,
        def,
      ),
    ).toBeCloseTo(2000, 0);
  });
  it('plays the same in one piece and in many', () => {
    const all = [...steps(line, 0, 10, lin)].map((s) => [s.beat, s.value]);
    const cut: number[][] = [];
    for (let b = 0; b < 10; b += 0.31) cut.push(...[...steps(line, b, Math.min(10, b + 0.31), lin)].map((s) => [s.beat, s.value]));
    const key = (x: number[][]): string[] => [...new Set(x.map(([b, v]) => `${b.toFixed(4)}:${v.toFixed(3)}`))];
    expect(key(cut)).toEqual(key(all));
  });
  it('records a movement into an old curve and keeps the rest of it', () => {
    const take: AutoPoint[] = [];
    addMove(take, 5, 60, 100);
    addMove(take, 5.02, 40, 60);
    addMove(take, 6, 30, 40);
    const out = splice(line, simplify(take, lin), lin);
    expect(valueAt(out, 2, lin)).toBeCloseTo(50);
    expect(valueAt(out, 4.9, lin)).toBeCloseTo(100);
    expect(valueAt(out, 5.5, lin)).toBeCloseTo(40);
    expect(valueAt(out, 7, lin)).toBeCloseTo(100);
    expect(valueAt(out, 8.5, lin)).toBe(20);
    expect(out.map((p) => p.beat)).toEqual([...out.map((p) => p.beat)].sort((a, b) => a - b));
  });
  it('follows time that is added to or cut from the song', () => {
    const lanes = [{ id: 'a', target: 'pan', enabled: true, points: line }];
    expect(insertBeats(lanes, 4, 4)![0].points.map((p) => p.beat)).toEqual([0, 8, 12]);
    expect(deleteBeats(lanes, 2, 6)![0].points.map((p) => p.beat)).toEqual([0, 4]);
  });
});

describe('controllers in MIDI files', () => {
  it('keeps bends, modulation and filter moves', () => {
    const p = createProject({ name: 'x' });
    const t = createTrack([], { type: 'instrument', presetId: 'pro-saw-lead' });
    t.clips = [
      {
        kind: 'midi',
        id: 'c',
        name: 'c',
        start: 0,
        length: 8,
        offset: 0,
        loop: null,
        notes: [{ id: 'n', pitch: 60, start: 0, duration: 8, velocity: 100 }],
      },
    ];
    const lane = (target: string, ...pts: [number, number][]) => ({
      id: target,
      target,
      enabled: true,
      points: pts.map(([beat, value]) => ({ beat, value, curve: 0 })),
    });
    t.automation = [
      lane('pitch', [0, 0], [2, 7], [4, 0]),
      lane('mod', [0, 0], [4, 100]),
      lane('inst:cutoff', [0, 200], [4, 8000]),
      lane('volume', [0, 0], [4, -12]),
    ];
    p.tracks = [t];
    const m = readMidi(
      writeMidi(p, { describe: () => ({ channel: 0, program: 81, drum: false }), curve: (x, id) => targetOf(x, id)?.def })
        .buffer as ArrayBuffer,
    );
    const { curves } = m.tracks[0];
    const pitch = num('p', '', -12, 12, 0);
    const unit = num('u', '', 0, 1, 0);
    expect(valueAt(curves.pitch!, 2, pitch)).toBeCloseTo(7, 1);
    expect(valueAt(curves.pitch!, 1, pitch)).toBeCloseTo(3.5, 1);
    expect(valueAt(curves.mod!, 2, unit)).toBeCloseTo(0.5, 1);
    expect(valueAt(curves.cutoff!, 2, unit)).toBeCloseTo(toUnit(targetOf(t, 'inst:cutoff')!.def as never, Math.sqrt(200 * 8000)), 1);
    expect(valueAt(curves.volume!, 4, unit)).toBeLessThan(valueAt(curves.volume!, 0, unit) * 0.6);
    expect(curves.pitch!.length).toBeLessThan(12);
  });
});

describe('drum keys', () => {
  it('finds all nine pieces in every set but the percussion one', () => {
    for (const id of DRUM_SETS) {
      const kit = KITS[getPreset(id).source!];
      if (id === 'kit-perc') continue;
      const notes = PIECES.map((x) => piecesOf(kit)[x.id]);
      expect(
        notes.every((n) => typeof n === 'number'),
        id,
      ).toBe(true);
      expect(new Set(notes).size, id).toBe(9);
    }
  });
  it('puts a chosen key on the same piece of every kit and never uses a key twice', () => {
    for (const id of DRUM_SETS) {
      const kit = KITS[getPreset(id).source!];
      const usual = padKeyMap(kit, {});
      expect(usual.get(kit.pads[0].note)).toBe('KeyA');
      const m = padKeyMap(kit, { kick: 'Digit1', snare: 'KeyA' });
      expect(new Set(m.values()).size).toBe(m.size);
      expect(m.get(noteOf(kit, 'kick') ?? -1)).toBe(noteOf(kit, 'kick') === null ? undefined : 'Digit1');
      for (const p of kit.pads) expect(noteOf(kit, padId(kit, p.note))).toBe(p.note);
    }
  });
});

describe('songs and setlists', () => {
  const song = createSong({
    title: 'คืนนี้',
    artist: 'วงทดสอบ',
    bpm: 120,
    sections: [createSection('intro', 4), createSection('verse', 8), createSection('chorus', 8)],
  });
  it('works out length and section places from the bars', () => {
    expect(songSeconds(song)).toBe(40);
    expect(songSeconds({ ...song, seconds: 200 })).toBe(200);
    expect(sectionStarts(song)).toEqual([0, 16, 48]);
    expect(sectionStarts({ ...song, timeSignature: { beats: 6, unit: 8 } })).toEqual([0, 12, 36]);
  });
  it('searches, adds up and reorders', () => {
    expect(matchesSong(song, 'ทดสอบ คืน')).toBe(true);
    expect(matchesSong(song, 'คืน อื่น')).toBe(false);
    const l = createSetlist({ items: [createItem(song.id), createItem(song.id), createItem('gone')] });
    expect(setlistSeconds(l, new Map([[song.id, song]]))).toBe(80);
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });
  it('makes independent copies from templates', () => {
    const a = songFromTemplate(songTemplate(song), 'ใหม่');
    expect(a.id).not.toBe(song.id);
    expect(a.sections.map((x) => x.bars)).toEqual([4, 8, 8]);
    expect(a.sections[0].id).not.toBe(song.sections[0].id);
    const l = setlistFromTemplate(
      setlistTemplate(createSetlist({ occasion: 'Concert', items: [createItem(song.id, 'เปิดงาน')] })),
      'คืนที่สอง',
    );
    expect(l).toMatchObject({ name: 'คืนที่สอง', occasion: 'Concert' });
    expect(l.items[0].note).toBe('เปิดงาน');
  });
});
