import { create } from 'zustand';
import { uid } from '@/model/id';
import { quantizeNotes, wrapOffset } from '@/model/clips';
import { barLength, snapBeats, type SnapId } from '@/model/time';
import type { Id, MidiClip, Note, Project } from '@/model/types';
import { updateClips } from '@/studio/actions/clips';
import { engineNow } from '@/studio/engine';
import { useRecording } from '@/studio/recording';
import { position } from '@/studio/transport';
import { findClip, getProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';

export type Stamp = 'note' | 'triad' | 'seventh';
interface Roll {
  /** px per beat and per semitone */
  px: number;
  row: number;
  tool: 'draw' | 'select';
  grid: SnapId;
  stamp: Stamp;
  /** keep new and moved notes inside the key of the song */
  lock: boolean;
  /** what the next note will be like: taken from the last one touched */
  length: number;
  velocity: number;
  strength: number;
  ends: boolean;
  selected: ReadonlySet<Id>;
}
export const useRoll = create<Roll>(() => ({
  px: 72,
  row: 16,
  tool: 'draw',
  grid: '1/16',
  stamp: 'note',
  lock: false,
  length: 0.5,
  velocity: 100,
  strength: 100,
  ends: false,
  selected: new Set(),
}));
export const setRoll = (p: Partial<Roll>): void => useRoll.setState(p);
export const select = (ids: Iterable<Id>): void => setRoll({ selected: new Set(ids) });
export const ROW_MIN = 8;
export const ROW_MAX = 30;

/** the stretch of content that is heard */
export const regionOf = (c: MidiClip): { from: number; to: number } =>
  c.loop ? { from: c.loop.start, to: c.loop.start + c.loop.length } : { from: c.offset, to: c.offset + c.length };
/** song beat minus content beat, for the first pass */
export const shiftOf = (c: MidiClip): number => c.start - regionOf(c).from;
export const gridBeats = (p: Project, off = false): number => (off ? 0 : snapBeats(useRoll.getState().grid, p.timeSignature));

/** content position of the playhead, or null when it is outside the clip */
export function contentAt(c: MidiClip, beat = position()): number | null {
  return beat < c.start - 1e-6 || beat >= c.start + c.length
    ? null
    : c.loop
      ? wrapOffset(c.offset + beat - c.start, c.loop)
      : c.offset + beat - c.start;
}

/** a clip grows by whole bars when something is written just behind its end, as far as the next clip allows */
export function grown(c: MidiClip, notes: Note[]): MidiClip {
  const p = getProject();
  const f = findClip(c.id);
  const { from, to } = regionOf(c);
  const last = notes.reduce((m, n) => Math.max(m, n.start), 0);
  const next = { ...c, notes };
  if (!p || !f || last < to - 1e-6) return next;
  const bar = barLength(p.timeSignature);
  const shift = shiftOf(c);
  const end = (Math.floor((last + shift) / bar + 1e-6) + 1) * bar - shift;
  if (c.loop) {
    const length = end - from;
    return { ...next, loop: { start: from, length }, length: Math.max(c.length, length) };
  }
  const room = Math.min(
    Infinity,
    ...f.track.clips.filter((x) => x.id !== c.id && x.start >= c.start + c.length - 1e-6).map((x) => x.start - c.start),
  );
  if (end - from > room + 1e-6) {
    toast('info', 'โน้ตที่อยู่หลังจุดจบคลิปจะไม่มีเสียง เพราะมีคลิปอื่นต่ออยู่');
    return next;
  }
  return { ...next, length: end - from };
}
const tidy = (n: Note[]): Note[] => [...n].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
export function commit(id: Id, notes: Note[], label: string): void {
  updateClips([id], (c) => (c.kind === 'midi' ? grown(c, tidy(notes)) : c), label);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let sounding: number[] = [];
export function hush(): void {
  clearTimeout(timer);
  const f = engineNow()?.performer;
  for (const p of sounding) f?.noteOff(p, 'roll');
  sounding = [];
}
/** let a note be heard while it is written */
export function hear(pitches: number[], velocity: number, ms = 260): void {
  const e = engineNow();
  if (!e || !useSettings.getState().previewNotes || useRecording.getState().status !== 'idle') return;
  hush();
  void e.resume();
  sounding = [...new Set(pitches)].slice(0, 6);
  for (const p of sounding) e.performer.noteOn(p, velocity, 'roll');
  timer = setTimeout(hush, ms);
}

const clipNow = (id: Id): MidiClip | null => {
  const c = findClip(id)?.clip;
  return c?.kind === 'midi' ? c : null;
};
const chosen = (c: MidiClip): Note[] => {
  const { selected } = useRoll.getState();
  return c.notes.filter((n) => selected.has(n.id));
};

export function removeNotes(id: Id, ids = useRoll.getState().selected): void {
  const c = clipNow(id);
  if (!c || !ids.size) return;
  commit(
    id,
    c.notes.filter((n) => !ids.has(n.id)),
    ids.size > 1 ? `ลบ ${ids.size} โน้ต` : 'ลบโน้ต',
  );
  select([]);
}
export function copyNotes(id: Id, quiet = false): number {
  const c = clipNow(id);
  const list = c ? chosen(c) : [];
  if (!list.length) return 0;
  const at = Math.min(...list.map((n) => n.start));
  setUi({ notesClipboard: list.map((n) => ({ pitch: n.pitch, start: n.start - at, duration: n.duration, velocity: n.velocity })) });
  if (!quiet) toast('info', `คัดลอก ${list.length} โน้ต`, { ms: 1400 });
  return list.length;
}
export function pasteNotes(id: Id): boolean {
  const c = clipNow(id);
  const p = getProject();
  const { notesClipboard } = useUi.getState();
  if (!c || !p || !notesClipboard.length) return false;
  const g = gridBeats(p) || 0.25;
  const at = Math.round((contentAt(c) ?? regionOf(c).from) / g) * g;
  const add = notesClipboard.map((n) => ({ ...n, id: uid(), start: n.start + at }));
  commit(id, [...c.notes, ...add], 'วางโน้ต');
  select(add.map((n) => n.id));
  return true;
}
/** repeat the chosen notes right behind themselves */
export function repeatNotes(id: Id): void {
  const c = clipNow(id);
  const p = getProject();
  const list = c ? chosen(c) : [];
  if (!c || !p || !list.length) return;
  const from = Math.min(...list.map((n) => n.start));
  const to = Math.max(...list.map((n) => n.start + n.duration));
  const g = Math.max(gridBeats(p), 0.25);
  const beat = to - from > 1 ? 1 : g;
  const d = Math.max(beat, Math.ceil((to - from) / beat - 1e-6) * beat);
  const add = list.map((n) => ({ ...n, id: uid(), start: n.start + d }));
  commit(id, [...c.notes, ...add], 'ทำซ้ำโน้ต');
  select(add.map((n) => n.id));
}
export function nudgeNotes(id: Id, beats: number, semitones: number): void {
  const c = clipNow(id);
  const list = c ? chosen(c) : [];
  if (!c || !list.length) return;
  const { selected } = useRoll.getState();
  const d = Math.max(beats, -Math.min(...list.map((n) => n.start)));
  if (list.some((n) => n.pitch + semitones < 0 || n.pitch + semitones > 127)) return;
  const next = c.notes.map((n) => (selected.has(n.id) ? { ...n, start: n.start + d, pitch: n.pitch + semitones } : n));
  commit(id, next, 'ขยับโน้ต');
  if (semitones)
    hear(
      list.map((n) => n.pitch + semitones),
      list[0].velocity,
    );
}
export function stretchNotes(id: Id, beats: number): void {
  const c = clipNow(id);
  const { selected } = useRoll.getState();
  if (c && selected.size)
    commit(
      id,
      c.notes.map((n) => (selected.has(n.id) ? { ...n, duration: Math.max(0.0625, n.duration + beats) } : n)),
      'ปรับความยาวโน้ต',
    );
}
export function setVelocity(id: Id, v: number): void {
  const c = clipNow(id);
  const { selected } = useRoll.getState();
  if (c && selected.size)
    updateClips(
      [id],
      (x) => (x.kind === 'midi' ? { ...x, notes: x.notes.map((n) => (selected.has(n.id) ? { ...n, velocity: v } : n)) } : x),
      'ปรับ Velocity',
      `velocity.${id}`,
    );
}
export function quantize(id: Id): void {
  const c = clipNow(id);
  const p = getProject();
  if (!c || !p) return;
  const { selected, strength, ends } = useRoll.getState();
  const g = gridBeats(p);
  if (!g) {
    toast('info', 'เลือกช่องกริดก่อน แล้วกด Quantize');
    return;
  }
  // the grid belongs to the song, so clips that start off the beat are lined up with it too
  const shift = shiftOf(c);
  const moved = quantizeNotes(
    c.notes.map((n) => ({ ...n, start: n.start + shift })),
    selected.size ? new Set(selected) : null,
    g,
    strength / 100,
    ends,
  ).map((n) => ({ ...n, start: Math.max(0, n.start - shift) }));
  commit(id, moved, 'Quantize');
  toast('success', `Quantize ${selected.size || c.notes.length} โน้ตเข้ากริด ${useRoll.getState().grid} แล้ว`, { ms: 1800 });
}
/** hold every note until the next one begins */
export function legato(id: Id): void {
  const c = clipNow(id);
  if (!c) return;
  const { selected } = useRoll.getState();
  const { to } = regionOf(c);
  const starts = [...new Set(c.notes.map((n) => n.start))].sort((a, b) => a - b);
  commit(
    id,
    c.notes.map((n) => {
      if (selected.size && !selected.has(n.id)) return n;
      const next = starts.find((s) => s > n.start + 0.03) ?? to;
      return { ...n, duration: Math.max(0.0625, next - n.start) };
    }),
    'Legato',
  );
}

/** make the pattern `bars` long; a clip that is not looped stops at its neighbour */
export function setBars(id: Id, bars: number): void {
  const p = getProject();
  const f = findClip(id);
  if (!p || f?.clip.kind !== 'midi') return;
  const c = f.clip;
  const want = bars * barLength(p.timeSignature);
  if (c.loop) {
    updateClips(
      [id],
      (x) => (x.kind === 'midi' && x.loop ? { ...x, loop: { ...x.loop, length: want }, length: Math.max(x.length, want) } : x),
      'เปลี่ยนความยาวแพตเทิร์น',
    );
    return;
  }
  const room = Math.min(Infinity, ...f.track.clips.filter((x) => x.id !== id && x.start > c.start).map((x) => x.start - c.start));
  if (want > room + 1e-6) toast('info', 'มีคลิปอื่นต่ออยู่ แพตเทิร์นจึงยาวได้ถึงคลิปนั้น');
  updateClips([id], (x) => (x.kind === 'midi' ? { ...x, length: Math.min(want, room) } : x), 'เปลี่ยนความยาวแพตเทิร์น');
}
