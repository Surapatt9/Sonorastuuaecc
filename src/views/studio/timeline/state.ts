import { create } from 'zustand';
import { songEnd } from '@/model/clips';
import { barLength } from '@/model/time';
import type { Clip, Id, Project } from '@/model/types';
import { setUi, useUi } from '@/store/ui';
import { useSettings } from '@/store/settings';

export const TRACK_H = { compact: 46, normal: 74, large: 118 } as const;
export const RULER_H = 58;
export const TITLE_H = 17;
export const MIN_PX = 0.6;
export const MAX_PX = 640;

/** a clip as it looks while it is being dragged */
export interface Ghost {
  clip: Clip;
  trackId: Id;
}
interface State {
  /** visible part of the lanes in px, in steps so that small scrolls redraw nothing */
  left: number;
  width: number;
  header: number;
  drag: { ghosts: Map<Id, Ghost>; copy: boolean } | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  drop: { trackId: Id | null; beat: number; text: string } | null;
  reorder: { id: Id; from: number; to: number } | null;
}
export const useTl = create<State>(() => ({ left: 0, width: 1200, header: 252, drag: null, marquee: null, drop: null, reorder: null }));
export const setTl = (p: Partial<State>): void => useTl.setState(p);
export const STEP = 512;

export const trackHeight = (): number => TRACK_H[useSettings.getState().trackSize];

/** how much empty song there is to work in */
export const contentBeats = (p: Project, visible: number): number => {
  const bar = barLength(p.timeSignature);
  return Math.max(Math.ceil(songEnd(p) / bar + 12) * bar, 48 * bar, Math.ceil(visible / bar) * bar, Math.ceil(p.loop.end / bar + 4) * bar);
};

/* the element that scrolls; set by the timeline */
export const view: { scroller: HTMLDivElement | null; /** redraw what follows the scroll position */ onScroll: Set<() => void> } = {
  scroller: null,
  onScroll: new Set(),
};
export const scrollLeft = (): number => view.scroller?.scrollLeft ?? 0;
export const beatAtX = (clientX: number): number => {
  const s = view.scroller;
  if (!s) return 0;
  return (clientX - s.getBoundingClientRect().left - useTl.getState().header + s.scrollLeft) / useUi.getState().pxPerBeat;
};
/** px from the top of the track list */
export const rowY = (clientY: number): number => {
  const s = view.scroller;
  return s ? clientY - s.getBoundingClientRect().top + s.scrollTop : 0;
};

let commit: (f: () => void) => void = (f) => f();
export const setCommit = (f: typeof commit): void => {
  commit = f;
};
/** zoom around a point of the screen that stays where it is */
export function zoomAt(factor: number, clientX?: number): void {
  const s = view.scroller;
  if (!s) return;
  const px = useUi.getState().pxPerBeat;
  const next = Math.min(MAX_PX, Math.max(MIN_PX, px * factor));
  if (Math.abs(next - px) < 1e-6) return;
  const { header } = useTl.getState();
  const x = clientX === undefined ? (s.clientWidth - header) / 2 : clientX - s.getBoundingClientRect().left - header;
  const beat = (s.scrollLeft + x) / px;
  commit(() => setUi({ pxPerBeat: next }));
  s.scrollLeft = Math.max(0, beat * next - x);
}
export function zoomTo(from: number, to: number): void {
  const s = view.scroller;
  if (!s || to <= from) return;
  const room = s.clientWidth - useTl.getState().header - 24;
  const next = Math.min(MAX_PX, Math.max(MIN_PX, room / (to - from)));
  commit(() => setUi({ pxPerBeat: next }));
  s.scrollLeft = Math.max(0, from * next - 8);
}
