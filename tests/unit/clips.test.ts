import { describe, expect, it } from 'vitest';
import {
  allPlayedNotes,
  audibleTracks,
  clipEnd,
  mergeMidiClips,
  playedNotes,
  quantizeNotes,
  songEnd,
  splitClip,
  toggleClipLoop,
  trimEnd,
  trimStart,
} from '@/model/clips';
import { addRecordedNotes, addRecording, chooseTake, placeClips, unrollLoop } from '@/model/recording';
import { createProject, createTrack } from '@/model/project';
import type { AudioClip, MidiClip, Track } from '@/model/types';

const note = (start: number, duration = 0.5, pitch = 60) => ({ id: `n${start}-${pitch}`, pitch, start, duration, velocity: 100 });
const midi = (o: Partial<MidiClip> = {}): MidiClip => ({
  kind: 'midi',
  id: 'm',
  name: 'm',
  start: 4,
  length: 4,
  offset: 0,
  loop: null,
  notes: [note(0), note(1), note(2), note(3)],
  ...o,
});
const audio = (o: Partial<AudioClip> = {}): AudioClip => ({
  kind: 'audio',
  id: 'a',
  name: 'a',
  assetId: 'x',
  start: 4,
  offset: 0,
  duration: 4,
  loop: null,
  gain: 0,
  fadeIn: 0,
  fadeOut: 0,
  ...o,
});

describe('notes of a clip', () => {
  it('places notes in song time and cuts them at the clip edge', () => {
    const c = midi({ length: 3.25 });
    expect(allPlayedNotes(c).map((n) => [n.start, n.end])).toEqual([
      [4, 4.5],
      [5, 5.5],
      [6, 6.5],
      [7, 7.25],
    ]);
  });
  it('unrolls loops, including a loop that starts part-way', () => {
    const c = midi({ length: 5, offset: 1, loop: { start: 0, length: 2 } });
    expect(allPlayedNotes(c).map((n) => n.start)).toEqual([4, 5, 6, 7, 8]);
  });
  it('gives every note to exactly one of two neighbouring windows', () => {
    const c = midi({ length: 8, loop: { start: 0, length: 4 } });
    const hits: number[] = [];
    for (let t = 0; t < 16; t += 0.37) hits.push(...playedNotes(c, t, t + 0.37).map((n) => n.start));
    expect(hits).toEqual([4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it('finds notes already sounding when playback starts in the middle', () => {
    expect(playedNotes(midi({ notes: [note(0, 3)] }), 5, 6, 'overlap')).toHaveLength(1);
    expect(playedNotes(midi({ notes: [note(0, 1)] }), 5, 6, 'overlap')).toHaveLength(0);
  });
  it('delays every second sixteenth with swing', () => {
    const c = midi({ swing: 100, notes: [note(0), note(0.25), note(0.5), note(0.75)] });
    expect(allPlayedNotes(c).map((n) => n.start)).toEqual([4, 4.375, 4.5, 4.875]);
  });
});

describe('editing clips', () => {
  it('splits MIDI without losing or doubling notes', () => {
    const [l, r] = splitClip(midi(), 6, 120)! as [MidiClip, MidiClip];
    expect([l.start, l.length, r.start, r.length]).toEqual([4, 2, 6, 2]);
    expect(allPlayedNotes(l).length + allPlayedNotes(r).length).toBe(4);
    expect(allPlayedNotes(r)[0].start).toBe(6);
  });
  it('splits audio so that the two halves continue seamlessly', () => {
    const [l, r] = splitClip(audio({ offset: 1 }), 6, 120)! as [AudioClip, AudioClip];
    expect(l.duration).toBeCloseTo(1);
    expect(r.offset).toBeCloseTo(2);
    expect(r.duration).toBeCloseTo(3);
  });
  it('refuses to split outside the clip', () => {
    expect(splitClip(midi(), 4, 120)).toBeNull();
    expect(splitClip(midi(), 9, 120)).toBeNull();
  });
  it('trims and restores the left edge of audio, never before the file begins', () => {
    const t = trimStart(audio(), 6, 120) as AudioClip;
    expect([t.start, t.offset, t.duration]).toEqual([6, 1, 3]);
    const back = trimStart(t, 0, 120) as AudioClip;
    expect([back.start, back.offset, back.duration]).toEqual([4, 0, 4]);
  });
  it('limits the right edge to the length of the file unless looped', () => {
    expect((trimEnd(audio(), 100, 120, 5) as AudioClip).duration).toBe(5);
    expect((trimEnd(audio({ loop: { start: 0, length: 4 } }), 100, 120, 5) as AudioClip).duration).toBe(48);
  });
  it('turns looping on and off again', () => {
    const on = toggleClipLoop(midi()) as MidiClip;
    expect(on.loop).toEqual({ start: 0, length: 4 });
    const long = trimEnd(on, 16, 120) as MidiClip;
    expect(allPlayedNotes(long)).toHaveLength(12);
    expect((toggleClipLoop(long) as MidiClip).length).toBe(4);
    expect(allPlayedNotes(unrollLoop(long)).map((n) => n.start)).toEqual(allPlayedNotes(long).map((n) => n.start));
  });
  it('merges clips into one that sounds the same', () => {
    const a = midi({ id: 'a', length: 4 });
    const b = midi({ id: 'b', start: 10, length: 6, loop: { start: 0, length: 2 } });
    const m = mergeMidiClips([a, b]);
    expect(allPlayedNotes(m).map((n) => n.start)).toEqual([...allPlayedNotes(a), ...allPlayedNotes(b)].map((n) => n.start));
  });
  it('quantises by strength', () => {
    const [n] = quantizeNotes([note(0.3)], null, 0.25, 0.5);
    expect(n.start).toBeCloseTo(0.275);
    const [m] = quantizeNotes([note(0.3, 0.4)], null, 0.25, 1, true);
    expect([m.start, m.duration]).toEqual([0.25, 0.5]);
  });
});

describe('placing clips', () => {
  const spans = (cs: { start: number }[]) => cs.map((c) => [c.start, clipEnd(c as MidiClip, 120)]);
  it('trims, splits and removes what lies underneath', () => {
    expect(spans(placeClips([midi({ id: 'x', start: 0, length: 8 })], [midi({ id: 'n', start: 2, length: 2 })], 120))).toEqual([
      [0, 2],
      [2, 4],
      [4, 8],
    ]);
    expect(
      spans(
        placeClips(
          [midi({ id: 'x', start: 0, length: 4 }), midi({ id: 'y', start: 4, length: 4 })],
          [midi({ id: 'n', start: 2, length: 4 })],
          120,
        ),
      ),
    ).toEqual([
      [0, 2],
      [2, 6],
      [6, 8],
    ]);
    expect(spans(placeClips([midi({ id: 'x', start: 2, length: 2 })], [midi({ id: 'n', start: 0, length: 8 })], 120))).toEqual([[0, 8]]);
  });
  it('leaves clips that only touch alone', () => {
    expect(placeClips([midi({ id: 'x', start: 0, length: 4 })], [midi({ id: 'n', start: 4, length: 4 })], 120)).toHaveLength(2);
  });
});

describe('recording', () => {
  const ts = { beats: 4, unit: 4 };
  it('puts played notes into a bar-aligned clip', () => {
    const [c] = addRecordedNotes(
      [],
      [
        { pitch: 60, velocity: 90, start: 5, end: 5.5 },
        { pitch: 62, velocity: 90, start: 9.5, end: 10 },
      ],
      ts,
      'x',
    ) as MidiClip[];
    expect([c.start, c.length]).toEqual([4, 8]);
    expect(allPlayedNotes(c).map((n) => n.start)).toEqual([5, 9.5]);
  });
  it('overdubs into an existing clip and fills the space around it', () => {
    const out = addRecordedNotes(
      [midi({ start: 4, length: 4, notes: [] })],
      [1, 5, 9].map((s) => ({ pitch: 60, velocity: 90, start: s, end: s + 0.5 })),
      ts,
      'x',
    ) as MidiClip[];
    expect(out.map((c) => [c.start, c.length, c.notes.length])).toEqual([
      [0, 4, 1],
      [4, 4, 1],
      [8, 4, 1],
    ]);
  });
  it('keeps the previous take when recording over it', () => {
    const r = addRecording(
      [audio({ id: 'old', assetId: 'first', name: 'เสียงร้อง 1' })],
      [{ start: 4, offset: 0.2, duration: 4 }],
      'second',
      'เสียงร้อง 2',
      120,
    )!;
    expect(r.clips).toHaveLength(1);
    expect(r.clip.assetId).toBe('second');
    expect(r.clip.takes?.map((t) => t.assetId)).toEqual(['first', 'second']);
    expect(chooseTake(r.clip, r.clip.takes![0].id).assetId).toBe('first');
  });
  it('singing the same part again replaces all of it, a longer part keeps its rest', () => {
    const old = (duration: number): AudioClip => audio({ id: 'old', assetId: 'first', start: 4, duration });
    const again = addRecording([old(4.5)], [{ start: 4, offset: 0, duration: 4 }], 'second', 'x', 120)!;
    expect(again.clips).toHaveLength(1);
    expect(again.clip.takes).toHaveLength(2);
    const verse = addRecording([old(20)], [{ start: 4, offset: 0, duration: 4 }], 'second', 'x', 120)!;
    expect(verse.clips.map((c) => [c.start, (c as AudioClip).assetId])).toEqual([
      [4, 'second'],
      [12, 'first'],
    ]);
    const punch = addRecording([old(4.5)], [{ start: 6, offset: 0, duration: 1 }], 'second', 'x', 120)!;
    expect(punch.clips.map((c) => c.start)).toEqual([4, 6, 8]);
  });
  it('makes one take per pass of a loop and plays the last complete one', () => {
    const r = addRecording(
      [],
      [
        { start: 0, offset: 0, duration: 8 },
        { start: 0, offset: 8, duration: 8 },
        { start: 0, offset: 16, duration: 1 },
      ],
      'a',
      'x',
      120,
    )!;
    expect(r.clip.takes).toHaveLength(3);
    expect(r.clip.offset).toBe(8);
  });
});

describe('mute and solo', () => {
  const t = (id: string, o: Partial<Track> = {}): Track => ({ ...createTrack([], { type: 'instrument' }), id, ...o });
  it('solo wins over the others, mute wins over solo', () => {
    expect([...audibleTracks([t('a'), t('b', { mute: true })])]).toEqual(['a']);
    expect([...audibleTracks([t('a'), t('b', { solo: true })])]).toEqual(['b']);
    expect([...audibleTracks([t('a', { solo: true, mute: true }), t('b')])]).toEqual([]);
  });
  it('keeps the instrument of a soloed MIDI track audible', () => {
    expect(
      [...audibleTracks([t('m', { type: 'midi', solo: true, midiOut: { type: 'track', trackId: 'i' } }), t('i'), t('x')])].sort(),
    ).toEqual(['i', 'm']);
  });
});

it('knows where the song ends', () => {
  const p = createProject({ bpm: 120 });
  expect(songEnd({ ...p, tracks: [{ ...createTrack([], { type: 'audio' }), clips: [audio({ start: 2, duration: 3 })] }] })).toBe(8);
});
