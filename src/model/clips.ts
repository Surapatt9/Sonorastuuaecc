import { uid } from './id';
import { beatsToSeconds, clamp, secondsToBeats } from './time';
import type { AudioClip, Clip, LoopRegion, MidiClip, Note, Project, Track } from './types';

const EPS = 1e-6;
export const MIN_CLIP_BEATS = 0.0625;

export const clipLength = (c: Clip, bpm: number): number => (c.kind === 'midi' ? c.length : secondsToBeats(c.duration, bpm));
export const clipEnd = (c: Clip, bpm: number): number => c.start + clipLength(c, bpm);

/** last beat that holds any clip */
export function songEnd(p: Pick<Project, 'tracks' | 'bpm'>): number {
  let end = 0;
  for (const t of p.tracks) for (const c of t.clips) end = Math.max(end, clipEnd(c, p.bpm));
  return end;
}

/** keep a content position inside its loop region */
export function wrapOffset(offset: number, loop: LoopRegion | null): number {
  if (!loop || loop.length <= 0) return offset;
  const end = loop.start + loop.length;
  if (offset < end - EPS && offset >= 0) return offset;
  const m = (((offset - loop.start) % loop.length) + loop.length) % loop.length;
  return loop.start + (loop.length - m < EPS ? 0 : m);
}

/** swing moves every second sixteenth later: 66 % is a triplet feel */
export function swingDelay(start: number, swing = 0): number {
  if (!swing) return 0;
  const i = Math.round(start / 0.25);
  return i % 2 !== 0 && Math.abs(start - i * 0.25) < 0.06 ? (swing / 100) * 0.125 : 0;
}

export interface PlayedNote {
  note: Note;
  pitch: number;
  velocity: number;
  start: number;
  end: number;
}

interface Pass {
  at: number;
  from: number;
  to: number;
}

/** the stretches of content a clip plays, in order, as [absolute beat, content from, content to) */
export function* clipPasses(c: MidiClip): Generator<Pass> {
  const E = c.start + c.length;
  if (!c.loop || c.loop.length < MIN_CLIP_BEATS) {
    yield { at: c.start, from: c.offset, to: c.offset + c.length };
    return;
  }
  const loopEnd = c.loop.start + c.loop.length;
  let at = c.start;
  let from = wrapOffset(c.offset, c.loop);
  while (at < E - EPS) {
    const len = Math.min(loopEnd - from, E - at);
    yield { at, from, to: from + len };
    at += len;
    from = c.loop.start;
  }
}

/**
 * Notes of a clip as they sound in the song, with loops unrolled and swing applied.
 * `mode: 'start'` returns notes that begin inside [from, to); `'overlap'` those already sounding at `from`.
 */
export function playedNotes(
  c: MidiClip,
  from: number,
  to: number,
  mode: 'start' | 'overlap' = 'start',
  out: PlayedNote[] = [],
): PlayedNote[] {
  if (c.muted || c.start >= to || c.start + c.length <= from) return out;
  for (const p of clipPasses(c)) {
    const passEnd = p.at + (p.to - p.from);
    if (passEnd <= from + EPS && mode === 'overlap') continue;
    if (passEnd < from - EPS) continue;
    if (p.at >= to) break;
    for (const note of c.notes) {
      if (note.start < p.from - EPS || note.start >= p.to - EPS) continue;
      const start = p.at + (note.start - p.from) + swingDelay(note.start, c.swing);
      const end = Math.min(start + note.duration, passEnd);
      if (end <= start) continue;
      const hit = mode === 'start' ? start >= from - EPS && start < to - EPS : start < from - EPS && end > from + 0.02;
      if (hit) out.push({ note, pitch: note.pitch, velocity: note.velocity, start, end });
    }
  }
  return out;
}

/** everything a clip plays, e.g. for MIDI export and previews */
export const allPlayedNotes = (c: MidiClip): PlayedNote[] => playedNotes(c, c.start - 1, c.start + c.length + 1, 'start');

const cloneNotes = (notes: Note[]): Note[] => notes.map((n) => ({ ...n, id: uid() }));

export function cloneClip<T extends Clip>(c: T, start = c.start): T {
  if (c.kind === 'midi') return { ...c, id: uid(), start, notes: cloneNotes(c.notes) };
  return { ...c, id: uid(), start, takes: c.takes?.map((t) => ({ ...t })) };
}

export function splitClip(c: Clip, beat: number, bpm: number): [Clip, Clip] | null {
  const end = clipEnd(c, bpm);
  if (beat <= c.start + MIN_CLIP_BEATS / 2 || beat >= end - MIN_CLIP_BEATS / 2) return null;
  const left = beat - c.start;
  if (c.kind === 'midi') {
    if (c.loop)
      return [
        { ...c, length: left },
        { ...cloneClip(c, beat), length: end - beat, offset: wrapOffset(c.offset + left, c.loop) },
      ];
    const cut = c.offset + left;
    return [
      {
        ...c,
        length: left,
        notes: c.notes.filter((n) => n.start < cut - EPS).map((n) => (n.start + n.duration > cut ? { ...n, duration: cut - n.start } : n)),
      },
      {
        ...c,
        id: uid(),
        start: beat,
        length: end - beat,
        offset: 0,
        notes: c.notes.filter((n) => n.start >= cut - EPS).map((n) => ({ ...n, id: uid(), start: n.start - cut })),
      },
    ];
  }
  const sec = beatsToSeconds(left, bpm);
  const l: AudioClip = { ...c, duration: sec, fadeIn: Math.min(c.fadeIn, sec), fadeOut: 0 };
  const rest = c.duration - sec;
  const r: AudioClip = {
    ...cloneClip(c, beat),
    offset: wrapOffset(c.offset + sec, c.loop),
    duration: rest,
    fadeIn: 0,
    fadeOut: Math.min(c.fadeOut, rest),
  };
  return [l, r];
}

/** drag the left edge. Audio cannot start before its file does; MIDI simply gains empty space. */
export function trimStart(c: Clip, newStart: number, bpm: number): Clip {
  const end = clipEnd(c, bpm);
  let s = clamp(newStart, 0, end - MIN_CLIP_BEATS);
  if (c.kind === 'midi') {
    const d = s - c.start;
    let offset = c.offset + d;
    if (c.loop) return { ...c, start: s, length: end - s, offset: wrapOffset(offset, c.loop) };
    if (offset >= -EPS) return { ...c, start: s, length: end - s, offset: Math.max(0, offset) };
    const shift = -offset;
    offset = 0;
    return { ...c, start: s, length: end - s, offset, notes: c.notes.map((n) => ({ ...n, start: n.start + shift })) };
  }
  if (!c.loop) s = Math.max(s, c.start - secondsToBeats(c.offset, bpm));
  const d = beatsToSeconds(s - c.start, bpm);
  const duration = c.duration - d;
  return {
    ...c,
    start: s,
    offset: c.loop ? wrapOffset(c.offset + d, c.loop) : Math.max(0, c.offset + d),
    duration,
    fadeIn: Math.min(c.fadeIn, duration),
    fadeOut: Math.min(c.fadeOut, duration),
  };
}

/** drag the right edge. `assetDuration` limits audio that is not looped. */
export function trimEnd(c: Clip, newEnd: number, bpm: number, assetDuration = Infinity): Clip {
  const len = Math.max(MIN_CLIP_BEATS, newEnd - c.start);
  if (c.kind === 'midi') return { ...c, length: len };
  let sec = beatsToSeconds(len, bpm);
  if (!c.loop) sec = Math.min(sec, Math.max(0.01, assetDuration - c.offset));
  return { ...c, duration: sec, fadeIn: Math.min(c.fadeIn, sec), fadeOut: Math.min(c.fadeOut, sec) };
}

/** turn looping on for what is visible now, or off again */
export function toggleClipLoop(c: Clip, assetDuration = Infinity): Clip {
  if (c.kind === 'midi') {
    if (!c.loop) return { ...c, loop: { start: c.offset, length: c.length } };
    return { ...c, loop: null, offset: c.loop.start, length: Math.min(c.length, c.loop.length) };
  }
  if (!c.loop) return { ...c, loop: { start: c.offset, length: c.duration } };
  const offset = c.loop.start;
  return { ...c, loop: null, offset, duration: Math.min(c.duration, c.loop.length, assetDuration - offset) };
}

/** move note starts (and optionally ends) towards the grid. strength 0–1 */
export function quantizeNotes(notes: Note[], ids: Set<string> | null, grid: number, strength = 1, ends = false): Note[] {
  if (grid <= 0) return notes;
  return notes.map((n) => {
    if (ids && !ids.has(n.id)) return n;
    const start = Math.max(0, n.start + (Math.round(n.start / grid) * grid - n.start) * strength);
    let duration = n.duration;
    if (ends) {
      const e = n.start + n.duration;
      duration = Math.max(grid, e + (Math.round(e / grid) * grid - e) * strength - start);
    }
    return { ...n, start, duration };
  });
}

/** glue MIDI clips of one track into a single clip, baking loops */
export function mergeMidiClips(clips: MidiClip[]): MidiClip {
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map((c) => c.start + c.length));
  const notes = clips.flatMap((c) =>
    allPlayedNotes({ ...c, muted: false }).map((p) => ({
      id: uid(),
      pitch: p.pitch,
      velocity: p.velocity,
      start: p.start - start,
      duration: p.end - p.start,
    })),
  );
  return {
    kind: 'midi',
    id: uid(),
    name: clips[0].name,
    start,
    length: end - start,
    offset: 0,
    loop: null,
    notes: notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch),
  };
}

/** which tracks make sound, given mute and solo */
export function audibleTracks(tracks: Track[]): Set<string> {
  const solo = tracks.some((t) => t.solo);
  // a MIDI track that plays through another track needs that track to stay open while it is soloed
  const feeds = new Set(tracks.filter((t) => t.solo && t.midiOut?.type === 'track').map((t) => (t.midiOut as { trackId: string }).trackId));
  return new Set(tracks.filter((t) => !t.mute && (!solo || t.solo || feeds.has(t.id))).map((t) => t.id));
}

export function assetIdsOf(p: Pick<Project, 'tracks'>): Set<string> {
  const ids = new Set<string>();
  for (const t of p.tracks)
    for (const c of t.clips)
      if (c.kind === 'audio') {
        ids.add(c.assetId);
        c.takes?.forEach((k) => ids.add(k.assetId));
      }
  return ids;
}
