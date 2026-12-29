import { expect, it, describe } from 'vitest';
import { readMidi, writeMidi } from '@/model/midiFile';
import { createProject, createTrack, migrate, nextColor } from '@/model/project';
import { diatonicChords, keyName, noteName, transposeInterval, ALL_KEYS, inScale } from '@/model/theory';
import { barPosition, formatTime, snapBeats } from '@/model/time';
import { TapTempo } from '@/studio/actions/project';
import { parseRoute, routeHash } from '@/studio/route';
import { TRACK_COLORS } from '@/model/types';

describe('MIDI files', () => {
  const p = createProject({ name: 'เพลงทดสอบ', bpm: 97.5, key: { tonic: 10, mode: 'major' }, timeSignature: { beats: 6, unit: 8 } });
  const t = createTrack([], { type: 'instrument', presetId: 'violin' });
  const d = createTrack([t], { type: 'drum' });
  t.clips = [
    {
      kind: 'midi',
      id: 'c',
      name: 'c',
      start: 3,
      length: 6,
      offset: 0,
      loop: { start: 0, length: 3 },
      notes: [
        { id: '1', pitch: 70, start: 0, duration: 1, velocity: 80 },
        { id: '2', pitch: 70, start: 1, duration: 1, velocity: 90 },
      ],
    },
  ];
  d.clips = [
    {
      kind: 'midi',
      id: 'e',
      name: 'e',
      start: 0,
      length: 3,
      offset: 0,
      loop: null,
      notes: [{ id: '3', pitch: 36, start: 0, duration: 0.25, velocity: 120 }],
    },
  ];
  p.tracks = [t, d];
  const bytes = writeMidi(p, {
    describe: (x) => (x.type === 'drum' ? { channel: 9, program: 0, drum: true } : { channel: 0, program: 40, drum: false }),
  });
  it('survives a round trip', () => {
    const m = readMidi(bytes.buffer as ArrayBuffer);
    expect(m.bpm).toBeCloseTo(97.5, 1);
    expect(m.timeSignature).toEqual({ beats: 6, unit: 8 });
    expect(m.key).toEqual({ tonic: 10, mode: 'major' });
    expect(m.tracks.map((x) => [x.name, x.drum, x.program, x.notes.length])).toEqual([
      ['Violin', false, 40, 4],
      ['Acoustic Studio Kit', true, 0, 1],
    ]);
    expect(m.tracks[0].notes.map((n) => [n.start, n.duration, n.velocity])).toEqual([
      [3, 1, 80],
      [4, 1, 90],
      [6, 1, 80],
      [7, 1, 90],
    ]);
  });
  it('writes only the chosen range', () => {
    const m = readMidi(writeMidi(p, { from: 6, to: 7.5, describe: () => ({ channel: 0, program: 0, drum: false }) }).buffer as ArrayBuffer);
    expect(m.tracks[0].notes.map((n) => [n.start, n.duration])).toEqual([
      [0, 1],
      [1, 0.5],
    ]);
  });
  it('rejects other files', () => {
    expect(() => readMidi(new ArrayBuffer(40))).toThrow();
  });
});

describe('music theory', () => {
  it('names keys and notes', () => {
    expect(ALL_KEYS).toHaveLength(24);
    expect(keyName({ tonic: 10, mode: 'major' })).toBe('B♭ Major');
    expect(noteName(60)).toBe('C4');
    expect(noteName(70, true)).toBe('B♭4');
  });
  it('builds the chords of a key', () => {
    expect(diatonicChords({ tonic: 9, mode: 'minor' }).map((c) => c.name)).toEqual(['Am', 'Bdim', 'C', 'Dm', 'Em', 'F', 'G']);
    for (const k of ALL_KEYS) for (const c of diatonicChords(k)) expect(c.pitches.every((x) => inScale(x, k))).toBe(true);
  });
  it('takes the short way when transposing', () => {
    expect(transposeInterval({ tonic: 0, mode: 'major' }, { tonic: 7, mode: 'major' })).toBe(-5);
    expect(transposeInterval({ tonic: 0, mode: 'major' }, { tonic: 5, mode: 'major' })).toBe(5);
  });
});

describe('time', () => {
  it('counts bars in every metre', () => {
    expect(barPosition(9.5, { beats: 4, unit: 4 })).toMatchObject({ bar: 3, beat: 2, sixteenth: 3 });
    expect(barPosition(4, { beats: 6, unit: 8 })).toMatchObject({ bar: 2, beat: 3 });
    expect(barPosition(2, { beats: 2, unit: 4 })).toMatchObject({ bar: 2, beat: 1 });
  });
  it('formats time and snaps', () => {
    expect(formatTime(75.25)).toBe('01:15.250');
    expect(snapBeats('bar', { beats: 3, unit: 4 })).toBe(3);
  });
  it('finds the tempo from taps', () => {
    const t = new TapTempo();
    let r: number | null = null;
    for (let i = 0; i < 6; i++) r = t.tap(1000 + i * 500 + (i % 2) * 6);
    expect(r).toBeGreaterThanOrEqual(119);
    expect(r).toBeLessThanOrEqual(121);
    expect(t.tap(20000)).toBeNull();
  });
});

describe('documents', () => {
  it('reads what it wrote and refuses other things', () => {
    const p = createProject();
    expect(migrate(JSON.parse(JSON.stringify(p)))).toEqual(p);
    expect(() => migrate({ hello: 1 })).toThrow();
    expect(() => migrate({ ...p, version: 99 })).toThrow();
  });
  it('uses every colour before repeating one', () => {
    const used: { color: string }[] = [];
    for (let i = 0; i < 12; i++) used.push({ color: nextColor(used) });
    expect(new Set(used.map((x) => x.color)).size).toBe(TRACK_COLORS.length);
  });
  it('gives a track the colour of its family, and another one when that is taken', () => {
    const p = createProject();
    for (const x of [
      { type: 'drum' },
      { type: 'instrument', presetId: 'finger-bass' },
      { type: 'instrument', presetId: 'steel-guitar' },
      { type: 'instrument' },
      { type: 'audio' },
      { type: 'instrument', presetId: 'steel-guitar' },
      { type: 'midi' },
    ] as const)
      p.tracks.push(createTrack(p.tracks, x));
    const colors = p.tracks.map((t) => t.color);
    expect(colors.slice(0, 5)).toEqual(['#e79a55', '#6fc47c', '#d3ac3d', '#62b0ee', '#8f9ff5']);
    expect(new Set(colors).size).toBe(7);
    expect(colors.every((c) => (TRACK_COLORS as readonly string[]).includes(c))).toBe(true);
    expect(createTrack(p.tracks, { type: 'drum', color: '#ffffff' }).color).toBe('#ffffff');
  });
  it('routes', () => {
    for (const r of [{ page: 'projects' }, { page: 'studio', id: 'a-1' }, { page: 'library' }, { page: 'export', id: 'x' }] as const)
      expect(parseRoute(routeHash(r))).toEqual(r);
  });
});
