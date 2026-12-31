import { create } from 'zustand';

/** Tools that can stand anywhere: as a page, floating over the studio, at its right edge, or in a window of their own. */
export type ToolId = 'keys' | 'glass' | 'pad' | 'synth' | 'drums' | 'bass' | 'guitar' | 'metronome' | 'tuner' | 'setlist';
export type Place = 'float' | 'side' | 'popup';
export interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const LIMITS: Record<ToolId, { min: [number, number]; size: [number, number] }> = {
  keys: { min: [420, 270], size: [1040, 640] },
  glass: { min: [420, 270], size: [960, 600] },
  pad: { min: [420, 420], size: [1080, 720] },
  bass: { min: [420, 270], size: [920, 520] },
  guitar: { min: [420, 270], size: [920, 540] },
  synth: { min: [480, 340], size: [1080, 660] },
  drums: { min: [420, 360], size: [900, 640] },
  metronome: { min: [300, 330], size: [380, 660] },
  tuner: { min: [300, 330], size: [400, 700] },
  setlist: { min: [310, 320], size: [420, 620] },
};
interface State {
  open: Partial<Record<ToolId, Place>>;
  /** which floating window was touched last */
  order: ToolId[];
  frames: Partial<Record<ToolId, Frame>>;
  sideWidth: number;
}
const KEY = 'sonora.windows';
const EMPTY: State = { open: {}, order: [], frames: {}, sideWidth: 380 };
function read(): State {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>;
    // the browser does not reopen a separate window by itself
    const open = Object.fromEntries(Object.entries(raw.open ?? {}).filter(([id, p]) => id in LIMITS && (p === 'float' || p === 'side')));
    return { ...EMPTY, ...raw, open };
  } catch {
    return EMPTY;
  }
}
export const useWindows = create<State>(() => (typeof window === 'undefined' ? EMPTY : read()));
function set(patch: Partial<State>): void {
  useWindows.setState(patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(useWindows.getState()));
  } catch {
    /* private window */
  }
}

/** keep a window reachable, also after the browser became smaller */
export function fitFrame(id: ToolId, f: Frame, W = window.innerWidth, H = window.innerHeight): Frame {
  const [mw, mh] = LIMITS[id].min;
  const w = Math.min(Math.max(mw, f.w), Math.max(mw, W - 16));
  const h = Math.min(Math.max(mh, f.h), Math.max(mh, H - 16));
  return {
    w: Math.round(w),
    h: Math.round(h),
    x: Math.round(Math.min(Math.max(8 - w + 120, f.x), W - 120)),
    y: Math.round(Math.min(Math.max(4, f.y), H - 44)),
  };
}
export function frameOf(id: ToolId): Frame {
  const old = useWindows.getState().frames[id];
  if (old) return fitFrame(id, old);
  const [w, h] = LIMITS[id].size;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const n = Object.values(useWindows.getState().open).filter((p) => p === 'float').length;
  const f = fitFrame(id, { x: 0, y: 0, w: Math.min(w, W - 32), h: Math.min(h, H - 120) });
  return fitFrame(id, { ...f, x: Math.max(16, (W - f.w) / 2 + (n % 4) * 28), y: Math.max(60, (H - f.h) / 2 + (n % 4) * 24) });
}
export const setFrame = (id: ToolId, f: Frame): void => set({ frames: { ...useWindows.getState().frames, [id]: fitFrame(id, f) } });
export const raise = (id: ToolId): void => {
  const { order } = useWindows.getState();
  if (order[order.length - 1] !== id) set({ order: [...order.filter((x) => x !== id), id] });
};
export function place(id: ToolId, where: Place): void {
  const { open } = useWindows.getState();
  // one tool at a time at the edge; the one that stood there floats on
  const next = Object.fromEntries(Object.entries(open).map(([k, p]) => [k, where === 'side' && p === 'side' ? 'float' : p]));
  set({ open: { ...next, [id]: where } });
  raise(id);
}
export function closeWindow(id: ToolId): void {
  const open = { ...useWindows.getState().open };
  delete open[id];
  set({ open });
}
export const setSideWidth = (w: number): void =>
  set({ sideWidth: Math.round(Math.min(Math.max(300, w), Math.max(320, window.innerWidth * 0.6))) });
