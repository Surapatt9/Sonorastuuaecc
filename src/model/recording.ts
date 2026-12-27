import { clipEnd, splitClip, trimEnd, trimStart, wrapOffset } from './clips';
import { uid } from './id';
import { barLength, secondsToBeats, snapCeil, snapFloor } from './time';
import type { AudioClip, Clip, Id, MidiClip, Note, Take, TimeSignature } from './types';

const EPS = 1e-6;

/**
 * Lay clips onto a track. Clips never overlap: whatever was underneath is trimmed, split or removed, as in most
 * arrangers. The audio files themselves are untouched, so trimmed parts can be pulled out again.
 */
export function placeClips(existing: Clip[], placed: Clip[], bpm: number): Clip[] {
  const ids = new Set(placed.map((c) => c.id));
  let rest = existing.filter((c) => !ids.has(c.id));
  for (const p of placed) {
    const a = p.start;
    const b = clipEnd(p, bpm);
    rest = rest.flatMap((c): Clip[] => {
      const s = c.start;
      const e = clipEnd(c, bpm);
      if (e <= a + EPS || s >= b - EPS) return [c];
      if (s >= a - EPS && e <= b + EPS) return [];
      if (s < a - EPS && e > b + EPS) {
        const left = splitClip(c, a, bpm);
        if (!left) return [trimStart(c, b, bpm)];
        const right = splitClip(left[1], b, bpm);
        return right ? [left[0], right[1]] : [left[0]];
      }
      return s < a ? [trimEnd(c, a, bpm)] : [trimStart(c, b, bpm)];
    });
  }
  return [...rest, ...placed].sort((x, y) => x.start - y.start);
}

export interface RecordedNote {
  pitch: number;
  velocity: number;
  /** beats in the song */ start: number;
  end: number;
}

/**
 * Add played notes to a track. Notes that fall inside an existing clip are overdubbed into it, everything else goes
 * into new bar-aligned clips in the free space around.
 */
export function addRecordedNotes(clips: Clip[], played: RecordedNote[], ts: TimeSignature, name: string): Clip[] {
  if (!played.length) return clips;
  const bar = barLength(ts);
  const out = clips.map((c) => (c.kind === 'midi' ? { ...c, notes: [...c.notes] } : c));
  const midi = out.filter((c): c is MidiClip => c.kind === 'midi').sort((a, b) => a.start - b.start);
  const fresh: MidiClip[] = [];
  for (const n of [...played].sort((a, b) => a.start - b.start)) {
    const length = Math.max(0.03, n.end - n.start);
    const host = midi.find((c) => n.start >= c.start - EPS && n.start < c.start + c.length - EPS);
    if (host) {
      const at = wrapOffset(host.offset + (n.start - host.start), host.loop);
      host.notes.push({ id: uid(), pitch: n.pitch, velocity: n.velocity, start: at, duration: length });
      continue;
    }
    const prevEnd = Math.max(0, ...midi.filter((c) => c.start + c.length <= n.start + EPS).map((c) => c.start + c.length));
    const next = Math.min(Infinity, ...midi.filter((c) => c.start > n.start - EPS).map((c) => c.start));
    let clip = fresh.find((c) => n.start >= c.start - EPS && c.start >= prevEnd - EPS && c.start < next);
    if (!clip) {
      const start = Math.max(prevEnd, snapFloor(n.start, bar));
      clip = { kind: 'midi', id: uid(), name, start, length: bar, offset: 0, loop: null, notes: [] };
      fresh.push(clip);
    }
    const end = Math.min(next, Math.max(clip.start + clip.length, snapCeil(n.end - 0.02, bar)));
    clip.length = end - clip.start;
    clip.notes.push({
      id: uid(),
      pitch: n.pitch,
      velocity: n.velocity,
      start: n.start - clip.start,
      duration: Math.min(length, end - n.start),
    });
  }
  return [...out, ...fresh].sort((a, b) => a.start - b.start);
}

export interface RecordedPass {
  /** beats */ start: number;
  /** seconds into the file */ offset: number;
  duration: number;
}

/**
 * Turn a finished recording into a clip. Every pass of a loop becomes a take, and so does whatever was on the track
 * before: a new recording never throws an old one away.
 */
export function addRecording(
  clips: Clip[],
  passes: RecordedPass[],
  assetId: Id,
  name: string,
  bpm: number,
  bar = 4,
): { clips: Clip[]; clip: AudioClip } | null {
  const usable = passes.filter((p) => p.duration > 0.05);
  if (!usable.length) return null;
  const longest = Math.max(...usable.map((p) => p.duration));
  // a last pass that was cut short is kept as a take, but the last full one is what you hear
  const active =
    usable.length > 1 && usable[usable.length - 1].duration < longest * 0.6 ? usable[usable.length - 2] : usable[usable.length - 1];
  const start = active.start;
  const end = active.start + secondsToBeats(active.duration, bpm);
  const older: Take[] = [];
  const seen = new Set<string>();
  for (const c of clips) {
    if (c.kind !== 'audio' || clipEnd(c, bpm) <= start + EPS || c.start >= end - EPS) continue;
    const own: Take = { id: uid(), name: c.name, assetId: c.assetId, start: c.start, offset: c.offset, duration: c.duration };
    for (const t of c.takes?.length ? c.takes : [own]) {
      const k = `${t.assetId}|${t.offset.toFixed(3)}`;
      if (!seen.has(k)) {
        seen.add(k);
        older.push(t);
      }
    }
  }
  const fresh = usable.map((p): Take => ({ id: uid(), name: '', assetId, start: p.start, offset: p.offset, duration: p.duration }));
  const takes = [...older, ...fresh].map((t, i) => ({ ...t, name: `เทค ${i + 1}` }));
  const current = takes[older.length + usable.indexOf(active)];
  const clip: AudioClip = {
    kind: 'audio',
    id: uid(),
    name,
    assetId,
    start,
    offset: active.offset,
    duration: active.duration,
    loop: null,
    gain: 0,
    fadeIn: 0,
    fadeOut: 0,
    ...(takes.length > 1 ? { takes, activeTake: current.id } : {}),
  };
  // The same part sung again, but stopped a little sooner: what is left of the older take would sound on its own after
  // the new one. It stays available as a take. A longer rest is a part of the song that was not recorded again.
  const leftover = (c: Clip): boolean =>
    c.kind === 'audio' && Math.abs(c.start - start) < 0.5 && clipEnd(c, bpm) - end < Math.max(bar, (end - start) * 0.15);
  return {
    clips: placeClips(
      clips.filter((c) => !leftover(c)),
      [clip],
      bpm,
    ),
    clip,
  };
}

export function chooseTake(c: AudioClip, takeId: Id): AudioClip {
  const t = c.takes?.find((x) => x.id === takeId);
  if (!t) return c;
  return {
    ...c,
    assetId: t.assetId,
    start: t.start,
    offset: t.offset,
    duration: t.duration,
    loop: null,
    fadeIn: Math.min(c.fadeIn, t.duration / 2),
    fadeOut: Math.min(c.fadeOut, t.duration / 2),
    activeTake: t.id,
  };
}

/** notes a clip needs to show and play after its loop is unrolled into plain content */
export function unrollLoop(c: MidiClip): MidiClip {
  if (!c.loop) return c;
  const notes: Note[] = [];
  let at = 0;
  let from = wrapOffset(c.offset, c.loop);
  const end = c.loop.start + c.loop.length;
  while (at < c.length - EPS) {
    const len = Math.min(end - from, c.length - at);
    for (const n of c.notes)
      if (n.start >= from - EPS && n.start < from + len - EPS)
        notes.push({ ...n, id: uid(), start: at + n.start - from, duration: Math.min(n.duration, c.length - at - (n.start - from)) });
    at += len;
    from = c.loop.start;
  }
  return { ...c, offset: 0, loop: null, notes };
}
