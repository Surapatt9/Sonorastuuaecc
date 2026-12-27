import { barLength, beatAccent, beatLength } from './time';
import type { TimeSignature } from './types';

/** −1 silent, 0 normal, 1 medium, 2 strong */
export type ClickAccent = -1 | 0 | 1 | 2;
/** what the click does between the beats */
export interface ClickPattern {
  /** clicks per counted beat: 1–4 */
  subdivision: number;
  /** %: how far every second subdivision is pushed back, up to the feel of a triplet */
  swing: number;
  /** one entry per beat of the bar; any other length means the usual accents of the time signature */
  accents: readonly ClickAccent[];
}
export interface Click {
  /** quarter notes */
  beat: number;
  level: ClickAccent;
  /** 'bar' is the first beat, 'sub' lies between two beats */
  kind: 'bar' | 'beat' | 'sub';
}
export const accentsFor = (p: ClickPattern, ts: TimeSignature): ClickAccent[] =>
  p.accents.length === ts.beats ? [...p.accents] : Array.from({ length: ts.beats }, (_, i) => beatAccent(i, ts));

/** swing only means something when a beat is cut in two or four */
export const canSwing = (subdivision: number): boolean => subdivision === 2 || subdivision === 4;

/** every click in [from, to) */
export function clicksBetween(from: number, to: number, ts: TimeSignature, p: ClickPattern): Click[] {
  const len = beatLength(ts);
  const accents = accentsFor(p, ts);
  const n = Math.max(1, Math.min(4, Math.round(p.subdivision)));
  const push = canSwing(n) ? ((p.swing / 100) * (len / n)) / 3 : 0;
  const out: Click[] = [];
  for (let i = Math.max(0, Math.floor(from / len) - 1); i * len < to; i++)
    for (let k = 0; k < n; k++) {
      const beat = i * len + (k * len) / n + (k % 2 ? push : 0);
      if (beat < from - 1e-6 || beat >= to - 1e-6) continue;
      const own = accents[i % ts.beats];
      if (own < 0) continue;
      out.push({ beat, level: k ? 0 : own, kind: k ? 'sub' : i % ts.beats === 0 ? 'bar' : 'beat' });
    }
  return out;
}
/** counted beat of the bar and how far it has got, for the display */
export function countAt(beat: number, ts: TimeSignature): { bar: number; index: number; phase: number } {
  const bar = barLength(ts);
  const len = beatLength(ts);
  const b = Math.max(0, beat) + 1e-7;
  const inBar = b % bar;
  return { bar: Math.floor(b / bar), index: Math.min(ts.beats - 1, Math.floor(inBar / len)), phase: (inBar % len) / len };
}
