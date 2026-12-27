import { peakRange, type Peaks } from '@/audio/dsp/peaks';
import { wrapOffset } from '@/model/clips';
import type { LoopRegion } from '@/model/types';

export interface WaveSource {
  peaks: Peaks | null;
  buffer: AudioBuffer | null;
}
/** true minimum and maximum of a stretch of the file; close-up views read the samples themselves */
function range(s: WaveSource, ch: number, from: number, to: number): [number, number] {
  const b = s.buffer;
  if (b && to - from < 512) {
    const d = b.getChannelData(Math.min(ch, b.numberOfChannels - 1));
    let lo = 1;
    let hi = -1;
    const a = Math.max(0, Math.floor(from));
    const z = Math.min(d.length, Math.max(a + 1, Math.ceil(to)));
    for (let i = a; i < z; i++) {
      const v = d[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return lo > hi ? [0, 0] : [lo, hi];
  }
  return s.peaks ? peakRange(s.peaks, ch, from, to) : [0, 0];
}

export interface WaveOptions {
  source: WaveSource;
  sampleRate: number;
  channels: number;
  /** seconds into the file at x = 0, and seconds per pixel */
  offset: number;
  secPerPx: number;
  loop?: LoopRegion | null;
  x0: number;
  x1: number;
  top: number;
  height: number;
  color: string;
  gain?: number;
  /** level at a pixel, 0–1, for fades */
  shape?: (x: number) => number;
  /** draw left and right apart */
  split?: boolean;
}
export function drawWave(g: CanvasRenderingContext2D, o: WaveOptions): void {
  const rows = o.split && o.channels > 1 ? 2 : 1;
  const h = o.height / rows;
  const step = 1 / Math.min(2, window.devicePixelRatio || 1);
  g.fillStyle = o.color;
  for (let r = 0; r < rows; r++) {
    const mid = o.top + h * r + h / 2;
    const half = h / 2 - 1;
    let pLo = 0;
    let pHi = 0;
    let first = true;
    g.beginPath();
    for (let x = o.x0; x < o.x1; x += step) {
      const t = o.offset + x * o.secPerPx;
      const a = (o.loop ? wrapOffset(t, o.loop) : t) * o.sampleRate;
      const b = a + Math.max(1, o.secPerPx * step * o.sampleRate);
      let [lo, hi] = range(o.source, r, a, b);
      if (rows === 1 && o.channels > 1) {
        const [l2, h2] = range(o.source, 1, a, b);
        lo = Math.min(lo, l2);
        hi = Math.max(hi, h2);
      }
      const k = (o.gain ?? 1) * (o.shape?.(x) ?? 1);
      lo = Math.max(-1, lo * k);
      hi = Math.min(1, hi * k);
      // connect neighbouring columns, so a close-up looks like a line and not like dots
      const l = first ? lo : Math.min(lo, pHi);
      const u = first ? hi : Math.max(hi, pLo);
      pLo = lo;
      pHi = hi;
      first = false;
      const y0 = mid - u * half;
      const y1 = mid - l * half;
      g.rect(x, y0, step, Math.max(0.75, y1 - y0));
    }
    g.fill();
  }
}
