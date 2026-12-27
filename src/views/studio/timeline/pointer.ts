import { clipEnd, toggleClipLoop } from '@/model/clips';
import { barLength, beatsToSeconds, clamp, snapBeats, snapFloor, snapRound } from '@/model/time';
import type { AudioClip, Clip, Id } from '@/model/types';
import { accepts, addClips, deleteClips, moveClips, newMidiClip, setClip, splitAt, trimmed, updateClips } from '@/studio/actions/clips';
import { assetManager } from '@/studio/assets';
import { findClip, getProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { openPanel, selectClips, setUi, useUi } from '@/store/ui';
import { onFrame } from '@/ui/frame';
import { beatAtX, rowY, setTl, trackHeight, useTl, view, type Ghost } from './state';

type Part = 'start' | 'end' | 'loop' | 'fadeIn' | 'fadeOut' | null;
const grid = (e: { ctrlKey: boolean; metaKey: boolean }): number => {
  const p = getProject();
  return p && !e.ctrlKey && !e.metaKey ? snapBeats(useSettings.getState().snap, p.timeSignature) : 0;
};
export const rowAt = (clientY: number): number => Math.floor(rowY(clientY) / trackHeight());

/** follow the pointer until it is released; near the edges the timeline scrolls along */
function track(e: React.PointerEvent, move: (e: PointerEvent) => void, end: (e: PointerEvent, cancelled: boolean) => void): void {
  const el = e.currentTarget as HTMLElement;
  const id = e.pointerId;
  try {
    el.setPointerCapture(id);
  } catch {
    /* the pointer is already gone */
  }
  let last: PointerEvent = e.nativeEvent;
  let over = false;
  const scroll = onFrame(() => {
    const s = view.scroller;
    if (!s || !useTl.getState().drag) return;
    const b = s.getBoundingClientRect();
    const { header } = useTl.getState();
    const dx = last.clientX < b.left + header + 24 ? -1 : last.clientX > b.right - 34 ? 1 : 0;
    const dy = last.clientY < b.top + 12 ? -1 : last.clientY > b.bottom - 24 ? 1 : 0;
    if (dx || dy) {
      const x = s.scrollLeft;
      const y = s.scrollTop;
      s.scrollLeft += dx * 9;
      s.scrollTop += dy * 6;
      if (s.scrollLeft !== x || s.scrollTop !== y) move(last);
    }
  });
  const onMove = (x: PointerEvent): void => {
    if (x.pointerId === id) {
      last = x;
      move(x);
    }
  };
  const finish =
    (cancelled: boolean) =>
    (x: PointerEvent): void => {
      if (x.pointerId === id) stop(x, cancelled);
    };
  const esc = (k: KeyboardEvent): void => {
    if (k.key === 'Escape') {
      k.stopPropagation();
      k.preventDefault();
      stop(last, true);
    }
  };
  const up = finish(false);
  const cancel = finish(true);
  const stop = (x: PointerEvent, cancelled: boolean): void => {
    if (over) return;
    over = true;
    scroll();
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', esc, true);
    end(x, cancelled);
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', esc, true);
}

export function lanesPointerDown(e: React.PointerEvent): void {
  if (e.button !== 0) return;
  const el = e.target as HTMLElement;
  const hit = el.closest<HTMLElement>('[data-clip]');
  const p = getProject();
  if (!p) return;
  const { tool } = useUi.getState();
  const beat = beatAtX(e.clientX);
  if (!hit) {
    if (e.pointerType !== 'touch') marquee(e);
    return;
  }
  const id = hit.dataset.clip!;
  const found = findClip(id);
  if (!found) return;
  if (tool === 'split') {
    splitAt([id], snapRound(beat, grid(e)));
    return;
  }
  if (tool === 'erase') {
    erase(e, id);
    return;
  }
  const part = (el.closest<HTMLElement>('[data-part]')?.dataset.part ?? null) as Part;
  const { clips } = useUi.getState();
  const chosen = clips.includes(id);
  // on a touch screen the first tap selects and only a selected clip can be dragged, so that swiping still scrolls
  if (e.pointerType === 'touch' && !chosen && !part) return;
  if (e.shiftKey && !part) {
    selectClips(chosen ? clips.filter((c) => c !== id) : [...clips, id], found.track.id);
    if (chosen) return;
  } else if (!chosen) selectClips([id], found.track.id);
  else setUi({ track: found.track.id, editing: id });
  if (part) reshape(e, id, part);
  else move(e, id, !e.shiftKey && clips.length > 1);
}

function move(e: React.PointerEvent, id: Id, soloOnClick: boolean): void {
  const p = getProject()!;
  const ids = useUi.getState().clips;
  const first = findClip(id)!;
  const x0 = e.clientX;
  const row0 = rowAt(e.clientY);
  const beat0 = beatAtX(e.clientX);
  const group = ids
    .map(findClip)
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((f) => ({ clip: f.clip, row: p.tracks.indexOf(f.track) }));
  const least = Math.min(...group.map((c) => c.clip.start));
  let begun = false;
  let rows = 0;
  let copy = false;
  track(
    e,
    (x) => {
      if (!begun && Math.abs(x.clientX - x0) < 4 && rowAt(x.clientY) === row0) return;
      begun = true;
      copy = x.altKey;
      const raw = beatAtX(x.clientX) - beat0;
      const g = grid(x);
      const d = Math.max(-least, g ? snapRound(first.clip.start + raw, g) - first.clip.start : raw);
      const wish = rowAt(x.clientY) - row0;
      if (
        group.every((c) => {
          const t = p.tracks[c.row + wish];
          return t && accepts(t, c.clip);
        })
      )
        rows = wish;
      const ghosts = new Map<Id, Ghost>();
      for (const c of group) ghosts.set(c.clip.id, { clip: { ...c.clip, start: c.clip.start + d }, trackId: p.tracks[c.row + rows].id });
      setTl({ drag: { ghosts, copy } });
    },
    (_, cancelled) => {
      const { drag } = useTl.getState();
      setTl({ drag: null });
      if (!begun) {
        if (soloOnClick) selectClips([id]);
        return;
      }
      if (cancelled || !drag) return;
      const moves = [...drag.ghosts].map(([k, g]) => ({ id: k, start: g.clip.start, trackId: g.trackId }));
      if (copy || moves.some((m, i) => Math.abs(m.start - group[i].clip.start) > 1e-6 || m.trackId !== p.tracks[group[i].row].id))
        moveClips(moves, copy);
    },
  );
}

function reshape(e: React.PointerEvent, id: Id, part: Exclude<Part, null>): void {
  const p = getProject()!;
  const { clip, track: owner } = findClip(id)!;
  const { bpm } = p;
  const from = beatAtX(e.clientX);
  const edge = part === 'start' ? clip.start : clipEnd(clip, bpm);
  let next: Clip = clip;
  track(
    e,
    (x) => {
      const g = grid(x);
      const d = beatAtX(x.clientX) - from;
      if (part === 'fadeIn' || part === 'fadeOut') {
        const c = clip as AudioClip;
        const sec = beatsToSeconds(d, bpm);
        const v = clamp(part === 'fadeIn' ? c.fadeIn + sec : c.fadeOut - sec, 0, c.duration - (part === 'fadeIn' ? c.fadeOut : c.fadeIn));
        next = { ...c, [part]: v < 0.01 ? 0 : v };
      } else {
        const base =
          part === 'loop' && !clip.loop
            ? toggleClipLoop(clip, clip.kind === 'audio' ? (assetManager.buffer(clip.assetId)?.duration ?? Infinity) : Infinity)
            : clip;
        next = trimmed(base, part === 'start' ? 'start' : 'end', g ? snapRound(edge + d, g) : edge + d, bpm);
      }
      setTl({ drag: { ghosts: new Map([[id, { clip: next, trackId: owner.id }]]), copy: false } });
    },
    (_, cancelled) => {
      setTl({ drag: null });
      if (cancelled || next === clip) return;
      const label = part === 'fadeIn' || part === 'fadeOut' ? 'ปรับ Fade' : part === 'loop' ? 'วนซ้ำคลิป' : 'ย่อขยายคลิป';
      updateClips([id], () => next, label);
    },
  );
}

function erase(e: React.PointerEvent, id: Id): void {
  const gone = new Set<Id>([id]);
  const paint = (): void => {
    document.querySelectorAll<HTMLElement>('[data-clip]').forEach((n) => {
      n.style.opacity = gone.has(n.dataset.clip!) ? '0.25' : '';
    });
  };
  paint();
  track(
    e,
    (x) => {
      const k = document.elementFromPoint(x.clientX, x.clientY)?.closest<HTMLElement>('[data-clip]')?.dataset.clip;
      if (k && !gone.has(k)) {
        gone.add(k);
        paint();
      }
    },
    (_, cancelled) => {
      document.querySelectorAll<HTMLElement>('[data-clip]').forEach((n) => {
        n.style.opacity = '';
      });
      if (!cancelled) deleteClips([...gone]);
    },
  );
}

function marquee(e: React.PointerEvent): void {
  const p = getProject()!;
  const x0 = beatAtX(e.clientX);
  const y0 = rowY(e.clientY);
  const keep = e.shiftKey ? useUi.getState().clips : [];
  const start = { x: e.clientX, y: e.clientY };
  let on = false;
  const h = trackHeight();
  const t = p.tracks[rowAt(e.clientY)];
  if (t) setUi({ track: t.id, effectsOf: useUi.getState().effectsOf === 'master' ? 'master' : t.id });
  track(
    e,
    (x) => {
      if (!on && Math.hypot(x.clientX - start.x, x.clientY - start.y) < 5) return;
      on = true;
      const x1 = Math.max(0, beatAtX(x.clientX));
      const y1 = rowY(x.clientY);
      const [a, b] = x0 < x1 ? [x0, x1] : [x1, x0];
      const [c, d] = y0 < y1 ? [y0, y1] : [y1, y0];
      setTl({ marquee: { x0: a, x1: b, y0: c, y1: d } });
      const ids = p.tracks.flatMap((q, i) =>
        (i + 1) * h > c && i * h < d ? q.clips.filter((k) => k.start < b && clipEnd(k, p.bpm) > a).map((k) => k.id) : [],
      );
      setUi({ clips: [...new Set([...keep, ...ids])] });
    },
    () => {
      setTl({ marquee: null });
      if (!on && !e.shiftKey) setUi({ clips: [] });
      else {
        const { clips } = useUi.getState();
        if (clips.length === 1) setUi({ editing: clips[0] });
      }
    },
  );
}

/** tapping on a touch screen */
export function lanesClick(e: React.MouseEvent): void {
  if ((e.nativeEvent as PointerEvent).pointerType !== 'touch') return;
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-clip]')?.dataset.clip;
  const f = findClip(id);
  if (id && f) {
    if (!useUi.getState().clips.includes(id)) selectClips([id], f.track.id);
  } else {
    const t = getProject()?.tracks[rowAt(e.clientY)];
    setUi({ clips: [], ...(t ? { track: t.id } : {}) });
  }
}
export function lanesDoubleClick(e: React.MouseEvent): void {
  const p = getProject();
  if (!p || useUi.getState().tool !== 'select') return;
  const id = (e.target as HTMLElement).closest<HTMLElement>('[data-clip]')?.dataset.clip;
  if (id) {
    setUi({ clips: [id], editing: id });
    openPanel('editor');
    return;
  }
  const t = p.tracks[rowAt(e.clientY)];
  if (!t || t.type === 'audio') return;
  // an empty bar to write into, as long as the gap allows
  const bar = barLength(p.timeSignature);
  const at = snapFloor(beatAtX(e.clientX), bar);
  const next = Math.min(Infinity, ...t.clips.filter((c) => c.start > at + 1e-6).map((c) => c.start));
  const prev = Math.max(0, ...t.clips.map((c) => clipEnd(c, p.bpm)).filter((x) => x <= beatAtX(e.clientX) + 1e-6));
  const start = Math.max(at, prev);
  addClips(t.id, [newMidiClip(start, Math.min(bar * (t.type === 'drum' ? 1 : 2), next - start), t.name)]);
  openPanel('editor');
}
export const renameClip = (id: Id, name: string): void => setClip(id, { name }, 'เปลี่ยนชื่อคลิป');
