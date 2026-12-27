import { deleteBeats, insertBeats } from '@/model/automation';
import { clipEnd, cloneClip, mergeMidiClips, splitClip, toggleClipLoop, trimEnd, trimStart } from '@/model/clips';
import { uid } from '@/model/id';
import { addRecordedNotes, chooseTake, placeClips, unrollLoop } from '@/model/recording';
import { barLength } from '@/model/time';
import type { AudioClip, AssetMeta, Clip, Id, MidiClip, Note, Track } from '@/model/types';
import { assetManager } from '@/studio/assets';
import { edit, findClip, getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';

/** can a clip live on this track? Audio and notes do not mix. */
export const accepts = (t: Pick<Track, 'type'>, c: Pick<Clip, 'kind'>): boolean => (t.type === 'audio') === (c.kind === 'audio');
const assetLength = (c: Clip): number =>
  c.kind === 'audio'
    ? (assetManager.buffer(c.assetId)?.duration ?? assetManager.meta(c.assetId)?.duration ?? c.offset + c.duration)
    : Infinity;

export function addClips(trackId: Id, clips: Clip[], label = 'เพิ่มคลิป'): void {
  edit(label, (d) => {
    const t = d.tracks.find((x) => x.id === trackId);
    if (t) t.clips = placeClips(t.clips as Clip[], clips, d.bpm);
  });
  setUi({ clips: clips.map((c) => c.id), track: trackId, ...(clips.length === 1 ? { editing: clips[0].id } : {}) });
}
export const newMidiClip = (start: number, length: number, name: string, notes: Note[] = []): MidiClip => ({
  kind: 'midi',
  id: uid(),
  name,
  start,
  length,
  offset: 0,
  loop: null,
  notes,
});
export const newAudioClip = (start: number, a: Pick<AssetMeta, 'id' | 'name' | 'duration'>): AudioClip => ({
  kind: 'audio',
  id: uid(),
  name: a.name.replace(/\.[a-z0-9]{2,4}$/i, ''),
  assetId: a.id,
  start,
  offset: 0,
  duration: a.duration,
  loop: null,
  gain: 0,
  fadeIn: 0,
  fadeOut: 0,
});

/** change single clips in place; the neighbours make room */
export function updateClips(ids: Id[], f: (c: Clip, bpm: number) => Clip, label: string, merge?: string): void {
  const set = new Set(ids);
  edit(
    label,
    (d) => {
      for (const t of d.tracks) {
        if (!t.clips.some((c) => set.has(c.id))) continue;
        const list = t.clips as Clip[];
        const changed = list.filter((c) => set.has(c.id)).map((c) => f(c, d.bpm));
        t.clips = placeClips(list, changed, d.bpm);
      }
    },
    { merge },
  );
}
export const setClip = (id: Id, patch: Partial<AudioClip> & Partial<MidiClip>, label = 'แก้ไขคลิป', merge?: string): void => {
  edit(
    label,
    (d) => {
      for (const t of d.tracks) {
        const c = t.clips.find((x) => x.id === id);
        if (c) Object.assign(c, patch);
      }
    },
    { merge },
  );
};

export function deleteClips(ids: Id[]): void {
  if (!ids.length) return;
  const set = new Set(ids);
  edit(ids.length > 1 ? `ลบ ${ids.length} คลิป` : 'ลบคลิป', (d) => {
    for (const t of d.tracks) if (t.clips.some((c) => set.has(c.id))) t.clips = t.clips.filter((c) => !set.has(c.id));
  });
  const u = useUi.getState();
  setUi({ clips: u.clips.filter((c) => !set.has(c)), editing: u.editing && set.has(u.editing) ? null : u.editing });
}

export interface ClipMove {
  id: Id;
  start: number;
  trackId: Id;
}
/** drop dragged clips at their new places; with `copy` the originals stay */
export function moveClips(moves: ClipMove[], copy: boolean): void {
  const p = getProject();
  if (!p || !moves.length) return;
  const placed = new Map<Id, Clip[]>();
  const fresh: Id[] = [];
  for (const m of moves) {
    const f = findClip(m.id);
    const dest = p.tracks.find((t) => t.id === m.trackId);
    if (!f || !dest || !accepts(dest, f.clip)) return;
    const c = copy ? cloneClip(f.clip, m.start) : shift(f.clip, m.start);
    fresh.push(c.id);
    placed.set(m.trackId, [...(placed.get(m.trackId) ?? []), c]);
  }
  const moving = new Set(copy ? [] : moves.map((m) => m.id));
  edit(copy ? 'คัดลอกคลิป' : 'ย้ายคลิป', (d) => {
    for (const t of d.tracks) {
      const add = placed.get(t.id);
      const rest = (t.clips as Clip[]).filter((c) => !moving.has(c.id));
      if (add) t.clips = placeClips(rest, add, d.bpm);
      else if (rest.length !== t.clips.length) t.clips = rest;
    }
  });
  setUi({ clips: fresh, ...(fresh.length === 1 ? { editing: fresh[0] } : {}), track: moves[0].trackId });
}
/** moving a clip moves its takes along */
function shift<T extends Clip>(c: T, start: number): T {
  const d = start - c.start;
  return c.kind === 'audio' && c.takes ? { ...c, start, takes: c.takes.map((t) => ({ ...t, start: t.start + d })) } : { ...c, start };
}

export function splitAt(ids: Id[], beat: number): void {
  const p = getProject();
  if (!p) return;
  const fresh: Id[] = [];
  const set = new Set(ids);
  edit('ตัดคลิป', (d) => {
    for (const t of d.tracks)
      t.clips = (t.clips as Clip[]).flatMap((c) => {
        if (!set.has(c.id)) return [c];
        const parts = splitClip(c, beat, d.bpm);
        if (!parts) return [c];
        fresh.push(parts[1].id);
        return parts;
      });
  });
  if (fresh.length) setUi({ clips: fresh, ...(fresh.length === 1 ? { editing: fresh[0] } : {}) });
}
export const trimmed = (c: Clip, edge: 'start' | 'end', beat: number, bpm: number): Clip =>
  edge === 'start' ? trimStart(c, beat, bpm) : trimEnd(c, beat, bpm, assetLength(c));
export const toggleLoop = (ids: Id[]): void => updateClips(ids, (c) => toggleClipLoop(c, assetLength(c)), 'วนซ้ำคลิป');
export const toggleMuteClips = (ids: Id[]): void => {
  const on = ids.some((id) => !findClip(id)?.clip.muted);
  updateClips(ids, (c) => ({ ...c, muted: on }), on ? 'ปิดเสียงคลิป' : 'เปิดเสียงคลิป');
};

/** repeat the selection right after itself */
export function duplicateClips(ids: Id[]): void {
  const p = getProject();
  if (!p) return;
  const found = ids.map(findClip).filter((x): x is NonNullable<typeof x> => !!x);
  if (!found.length) return;
  const a = Math.min(...found.map((f) => f.clip.start));
  const b = Math.max(...found.map((f) => clipEnd(f.clip, p.bpm)));
  const grid = found.some((f) => f.clip.kind === 'audio') ? 1 : 0;
  const span = grid ? Math.ceil((b - a) / grid - 1e-3) * grid : b - a;
  moveClips(
    found.map((f) => ({ id: f.clip.id, start: f.clip.start + span, trackId: f.track.id })),
    true,
  );
}

/** a copy changes nothing on the page, so it says that it was made; a cut can be seen and stays `quiet` */
export function copyClips(ids: Id[], quiet = false): number {
  const p = getProject();
  if (!p) return 0;
  const clipboard = p.tracks.flatMap((t, row) =>
    t.clips.filter((c) => ids.includes(c.id)).map((clip) => ({ clip, trackId: t.id, trackType: t.type, row })),
  );
  if (clipboard.length) {
    setUi({ clipboard });
    if (!quiet) toast('info', `คัดลอก ${clipboard.length} คลิป`, { ms: 1400 });
  }
  return clipboard.length;
}
/** paste at `beat`, onto the selected track when it fits, otherwise onto the tracks the clips came from */
export function pasteClips(beat: number): boolean {
  const p = getProject();
  const { clipboard, track } = useUi.getState();
  if (!p || !clipboard.length) return false;
  const first = Math.min(...clipboard.map((c) => c.clip.start));
  const top = Math.min(...clipboard.map((c) => c.row));
  const base = p.tracks.findIndex((t) => t.id === track);
  const placed = new Map<Id, Clip[]>();
  const fresh: Id[] = [];
  for (const x of clipboard) {
    const wish = p.tracks[(base < 0 ? top : base) + x.row - top];
    const dest =
      wish && accepts(wish, x.clip) ? wish : (p.tracks.find((t) => t.id === x.trackId) ?? p.tracks.find((t) => accepts(t, x.clip)));
    if (!dest) continue;
    const c = cloneClip(x.clip, beat + x.clip.start - first);
    fresh.push(c.id);
    placed.set(dest.id, [...(placed.get(dest.id) ?? []), c]);
  }
  if (!fresh.length) return false;
  edit('วางคลิป', (d) => {
    for (const t of d.tracks) {
      const add = placed.get(t.id);
      if (add) t.clips = placeClips(t.clips as Clip[], add, d.bpm);
    }
  });
  setUi({ clips: fresh, ...(fresh.length === 1 ? { editing: fresh[0] } : {}) });
  return true;
}
export function mergeClips(ids: Id[]): void {
  const made: Id[] = [];
  edit('รวมคลิป', (d) => {
    for (const t of d.tracks) {
      const own = (t.clips as Clip[]).filter((c): c is MidiClip => c.kind === 'midi' && ids.includes(c.id));
      if (own.length < 2) continue;
      const m = mergeMidiClips(own);
      made.push(m.id);
      t.clips = placeClips(
        (t.clips as Clip[]).filter((c) => !ids.includes(c.id)),
        [m],
        d.bpm,
      );
    }
  });
  if (made.length) setUi({ clips: made, editing: made[0] });
}

/* notes */
export function setNotes(clipId: Id, notes: Note[] | ((n: Note[]) => Note[]), label: string, merge?: string): void {
  edit(
    label,
    (d) => {
      for (const t of d.tracks) {
        const c = t.clips.find((x) => x.id === clipId);
        if (c?.kind === 'midi') {
          const next = typeof notes === 'function' ? notes(c.notes) : notes;
          if (next !== c.notes) c.notes = next;
        }
      }
    },
    { merge },
  );
}
export const flattenLoop = (id: Id): void => updateClips([id], (c) => (c.kind === 'midi' ? unrollLoop(c) : c), 'แยกลูปเป็นโน้ต');
export function recordNotes(trackId: Id, played: Parameters<typeof addRecordedNotes>[1], merge?: string): void {
  edit(
    'บันทึกโน้ต',
    (d) => {
      const t = d.tracks.find((x) => x.id === trackId);
      if (t) t.clips = addRecordedNotes(t.clips as Clip[], played, d.timeSignature, t.name);
    },
    { merge, sticky: true },
  );
}

export function selectTake(id: Id, takeId: Id): void {
  updateClips([id], (c) => (c.kind === 'audio' ? chooseTake(c, takeId) : c), 'เลือกเทค');
}
/** turn a finished take into a clip of its own, on a new track below */
export const takeAsClip = (c: AudioClip, takeId: Id): AudioClip | null => {
  const t = c.takes?.find((x) => x.id === takeId);
  return t
    ? {
        ...c,
        id: uid(),
        name: `${c.name} ${t.name}`,
        assetId: t.assetId,
        start: t.start,
        offset: t.offset,
        duration: t.duration,
        takes: undefined,
        activeTake: undefined,
      }
    : null;
};

/** cut a stretch of time out of every track and close the gap, or open one */
export function deleteTime(from: number, to: number): void {
  edit('ลบช่วงเวลา', (d) => {
    const span = to - from;
    for (const t of d.tracks) if (t.automation) t.automation = deleteBeats(t.automation, from, to);
    for (const t of d.tracks)
      t.clips = (t.clips as Clip[]).flatMap((c): Clip[] => {
        const parts = splitClip(c, from, d.bpm)?.flatMap((x) => (x.start >= from - 1e-6 ? (splitClip(x, to, d.bpm) ?? [x]) : [x])) ??
          splitClip(c, to, d.bpm) ?? [c];
        return parts
          .filter((x) => !(x.start >= from - 1e-6 && clipEnd(x, d.bpm) <= to + 1e-6))
          .map((x) => (x.start >= to - 1e-6 ? shift(x, x.start - span) : x));
      });
    // markers stay with their music; the range that was taken out is gone, so it no longer repeats
    d.markers = d.markers
      .filter((m) => m.beat < from - 1e-6 || m.beat >= to - 1e-6)
      .map((m) => (m.beat >= to - 1e-6 ? { ...m, beat: m.beat - span } : m));
    d.loop.enabled = false;
  });
  setUi({ clips: [] });
}
export function insertTime(at: number, bars = 1): void {
  edit('แทรกเวลา', (d) => {
    const span = bars * barLength(d.timeSignature);
    const later = (b: number, edge = 0): number => (b >= at + edge - 1e-6 ? b + span : b);
    d.markers = d.markers.map((m) => ({ ...m, beat: later(m.beat) }));
    d.loop.start = later(d.loop.start);
    d.loop.end = later(d.loop.end, 2e-6);
    for (const t of d.tracks) if (t.automation) t.automation = insertBeats(t.automation, at, span);
    for (const t of d.tracks)
      t.clips = (t.clips as Clip[])
        .flatMap((c) => splitClip(c, at, d.bpm) ?? [c])
        .map((x) => (x.start >= at - 1e-6 ? shift(x, x.start + span) : x));
  });
}
