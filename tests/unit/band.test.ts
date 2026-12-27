import { describe, expect, it } from 'vitest';
import { SONG_TEMPLATES } from '@/library/songTemplates';
import { addPoint, movePoints, valueAt } from '@/model/automation';
import type { NumberParam } from '@/model/params';
import {
  createItem,
  createSection,
  createSetlist,
  createSong,
  lengthText,
  matchesSong,
  moveItem,
  parseLength,
  sectionAt,
  sectionBars,
  sectionsFromMarkers,
  sectionStarts,
  setlistFromTemplate,
  setlistSeconds,
  setlistTemplate,
  setlistText,
  songFromTemplate,
  songSeconds,
  songTemplate,
  transposeChords,
} from '@/model/songs';
import { chordName, diatonicChords, transposeInterval } from '@/model/theory';
import type { AutoPoint, MidiClip } from '@/model/types';
import { patternOf } from '@/studio/patterns';
import { parseRoute, routeHash } from '@/studio/route';
import { trace } from '@/views/shared/curve';

const four = { beats: 4, unit: 4 };

describe('songs', () => {
  const song = createSong({
    title: 'ฝนต้นเดือน',
    artist: 'วงทดสอบ',
    bpm: 120,
    sections: [createSection('intro', 4), createSection('verse', 8), createSection('chorus', 8)],
  });
  it('are as long as their bars, unless a length was entered', () => {
    expect(sectionBars(song)).toBe(20);
    expect(songSeconds(song)).toBe(40);
    expect(songSeconds({ ...song, seconds: 201 })).toBe(201);
    // 6/8 has three quarter notes in a bar
    expect(songSeconds({ ...song, timeSignature: { beats: 6, unit: 8 } })).toBe(30);
  });
  it('know which section a beat belongs to', () => {
    expect(sectionStarts(song)).toEqual([0, 16, 48]);
    expect([0, 15.9, 16, 47.9, 48, 79.9, 80, 400].map((b) => sectionAt(song, b))).toEqual([0, 0, 1, 1, 2, 2, -1, -1]);
    expect(sectionAt({ ...song, sections: [] }, 0)).toBe(-1);
  });
  it('are found by any word of title, artist, album or genre', () => {
    const s = { ...song, album: 'Night Drive', genre: 'Pop' };
    for (const q of ['ฝน', 'วงทดสอบ', 'night', 'POP drive', 'ฝน pop']) expect(matchesSong(s, q), q).toBe(true);
    expect(matchesSong(s, 'pop rock')).toBe(false);
  });
  it('read lengths the way people write them', () => {
    expect(['3:45', '3.45', '225', ' 0:07 ', ''].map(parseLength)).toEqual([225, 225, 225, 7, 0]);
    expect(['สามนาที', '3:4:5', '-3'].map(parseLength)).toEqual([null, null, null]);
    expect([0, 7, 225, 3725].map(lengthText)).toEqual(['0:00', '0:07', '3:45', '1:02:05']);
  });
  it('take their sections from the markers of a project', () => {
    const s = sectionsFromMarkers(
      [
        { beat: 16, name: 'Verse 1' },
        { beat: 0, name: 'Intro' },
        { beat: 48, name: 'Pre-Chorus' },
        { beat: 64, name: 'ท่อนฮุก' },
      ],
      96,
      four,
    );
    expect(s.map((x) => [x.kind, x.name, x.bars])).toEqual([
      ['intro', 'Intro', 4],
      ['verse', 'Verse 1', 8],
      ['prechorus', 'Pre-Chorus', 4],
      ['verse', 'ท่อนฮุก', 8],
    ]);
  });
  it('become templates and songs again without sharing sections', () => {
    const t = songTemplate({ ...song, notes: 'ของเพลงนี้เท่านั้น', files: [{ id: 'f', name: 'a.wav', kind: 'audio', assetId: 'a', bytes: 1 }] });
    const next = songFromTemplate(t, 'เพลงถัดไป');
    expect([next.title, next.bpm, next.notes, next.files.length]).toEqual(['เพลงถัดไป', 120, '', 0]);
    expect(next.sections.map((s) => s.kind)).toEqual(['intro', 'verse', 'chorus']);
    expect(next.sections.some((s) => song.sections.some((x) => x.id === s.id))).toBe(false);
  });
  it('ready-made templates have chords in their own key', () => {
    for (const t of SONG_TEMPLATES) {
      expect(sectionBars(t.data), t.name).toBeGreaterThan(30);
      const home = diatonicChords(t.data.key)[0].name;
      expect(
        t.data.sections.some((s) => s.chords.split(/[\s|]+/).some((c) => c.startsWith(home))),
        t.name,
      ).toBe(true);
    }
  });
});

describe('written chords', () => {
  it('move with the key, whatever is written after the root', () => {
    const by = transposeInterval({ tonic: 0, mode: 'major' }, { tonic: 2, mode: 'major' });
    expect(transposeChords('C G/B Am7 Fmaj7 | Dm7b5 Bb (Csus4) N.C. %', by, false)).toBe('D A/C♯ Bm7 Gmaj7 | Em7b5 C (Dsus4) N.C. %');
  });
  it('are spelled with flats in flat keys', () => {
    expect(transposeChords('C G Am F#dim', -2, true)).toBe('B♭ F Gm Edim');
  });
  it('go back to where they were', () => {
    const text = 'E7 D7 A7 E7 | C#m G#7';
    expect(transposeChords(transposeChords(text, 5, false), -5, false)).toBe(text.replaceAll('#', '♯'));
    expect(transposeChords(text, 0, true)).toBe(text);
  });
  it('leave words alone', () => {
    expect(transposeChords('Break Drop A', 2, false)).toBe('Break Drop B');
  });
});

describe('chord names', () => {
  it('name what is held, in any octave and inversion', () => {
    expect(
      [
        [60, 64, 67],
        [64, 67, 72],
        [57, 60, 64, 67],
        [55, 59, 62, 65],
      ].map((p) => chordName(p)),
    ).toEqual(['C', 'C/E', 'Am7', 'G7']);
    for (const c of diatonicChords({ tonic: 0, mode: 'major' }, true)) expect(chordName(c.pitches), c.name).toBe(c.name);
  });
  it('say nothing about notes that make no chord', () => {
    expect(chordName([60, 61, 62])).toBeNull();
  });
});

describe('setlists', () => {
  const a = createSong({ title: 'หนึ่ง', artist: 'วง ก', bpm: 100, seconds: 180 });
  const b = createSong({ title: 'สอง', bpm: 90, key: { tonic: 9, mode: 'minor' }, seconds: 245 });
  const songs = new Map([a, b].map((s) => [s.id, s]));
  const list = createSetlist({ name: 'ซ้อมวันเสาร์', items: [createItem(a.id, 'เริ่มเบา'), createItem(b.id), createItem('gone')] });
  it('add up their songs and pass over what was deleted', () => {
    expect(setlistSeconds(list, songs)).toBe(425);
  });
  it('are put in order', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 0, 9)).toEqual(['b', 'a']);
  });
  it('can be read as a message', () => {
    const t = setlistText(list, songs);
    expect(t).toContain('1. หนึ่ง – วง ก (C, 100 BPM, 4/4, 3:00)\n   เริ่มเบา');
    expect(t).toContain('2. สอง (Am, 90 BPM, 4/4, 4:05)');
    expect(t).toContain('รวม 3 เพลง 7:05');
  });
  it('become templates and setlists again', () => {
    const next = setlistFromTemplate(setlistTemplate(list), 'รอบหน้า');
    expect(next.items.map((i) => [i.songId, i.note])).toEqual(list.items.map((i) => [i.songId, i.note]));
    expect(next.items.some((i) => list.items.some((x) => x.id === i.id))).toBe(false);
    expect([next.name, next.date]).toEqual(['รอบหน้า', '']);
  });
});

describe('automation by hand', () => {
  const def: NumberParam = { key: 'x', label: 'X', kind: 'number', min: 0, max: 100, default: 50, unit: '%' };
  const p = (beat: number, value: number, curve: AutoPoint['curve'] = 0): AutoPoint => ({ beat, value, curve });
  it('adds a point where it was clicked, in order', () => {
    const r = addPoint([p(0, 0), p(8, 100)], 4, 30);
    expect(r.points.map((x) => [x.beat, x.value])).toEqual([
      [0, 0],
      [4, 30],
      [8, 100],
    ]);
    expect(r.index).toBe(1);
  });
  it('moves chosen points together and never before the song or off the dial', () => {
    const points = [p(1, 90), p(2, 50), p(6, 20)];
    const moved = movePoints(points, new Set([0, 1]), -3, 0.2, def);
    expect(moved.points.map((x) => [x.beat, Math.round(x.value)])).toEqual([
      [0, 100],
      [1, 70],
      [6, 20],
    ]);
    // past a point that was not chosen: they are still the chosen ones
    expect([...movePoints(points, new Set([0]), 3, 0, def).chosen]).toEqual([1]);
  });
  it('draws the line that is heard', () => {
    const points = [p(0, 0), p(4, 100, 0.6), p(8, 20)];
    const line = trace(points, def, 0, 8, 40);
    expect(line.length).toBeGreaterThan(10);
    for (const [beat, u] of line) expect(u, `beat ${beat}`).toBeCloseTo(valueAt(points, beat, def) / 100, 2);
    // a step stands still until the next point, then jumps
    expect(trace([p(0, 20, 'hold'), p(4, 80)], def, 0, 6, 40)).toEqual([
      [0, 0.2],
      [4, 0.2],
      [4, 0.8],
      [6, 0.8],
    ]);
  });
});

describe('patterns', () => {
  it('keep one pass of a looped clip', () => {
    const c = {
      kind: 'midi',
      id: 'c',
      name: 'บีต',
      start: 16,
      offset: 0,
      length: 16,
      loop: { start: 4, length: 4 },
      swing: 30,
      notes: [0, 4, 5.5, 8].map((start, i) => ({ id: String(i), pitch: 36, start, duration: 0.25, velocity: 100 })),
    } as unknown as MidiClip;
    const d = patternOf(c, '1/16');
    expect([d.length, d.swing, d.grid]).toEqual([4, 30, '1/16']);
    expect(d.notes.map((n) => n.start)).toEqual([0, 1.5]);
  });
});

describe('addresses', () => {
  it('lead to every page and back', () => {
    for (const h of [
      '#projects',
      '#library',
      '#keys',
      '#synth',
      '#drums',
      '#metronome',
      '#setlists',
      '#songs',
      '#studio-a1',
      '#export-a1',
      '#setlist-x',
      '#song-x',
      '#stage-x',
    ])
      expect(routeHash(parseRoute(h))).toBe(h);
    expect(parseRoute('#nowhere').page).toBe('projects');
    expect(parseRoute('#stage').page).toBe('projects');
  });
});
