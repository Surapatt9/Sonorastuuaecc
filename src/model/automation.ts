import { fromUnit, toUnit, type NumberParam } from './params';
import type { AutoLane, AutoPoint } from './types';

/** Curves drawn along the song. Values are kept in the unit of the control; between points they move along its scale. */
export function bend(t: number, curve: number): number {
  if (Math.abs(curve) < 0.01) return t;
  const k = curve * 6;
  return (Math.exp(k * t) - 1) / (Math.exp(k) - 1);
}
/** index of the last point at or before `beat`, −1 in front of the first */
export function pointBefore(points: readonly AutoPoint[], beat: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (points[m].beat <= beat) lo = m + 1;
    else hi = m;
  }
  return lo - 1;
}
export function valueAt(points: readonly AutoPoint[], beat: number, def: NumberParam): number {
  if (!points.length) return def.default;
  const i = pointBefore(points, beat);
  if (i < 0) return points[0].value;
  const a = points[i];
  const b = points[i + 1];
  if (!b || a.curve === 'hold' || a.value === b.value || b.beat <= a.beat) return a.value;
  const t = bend((beat - a.beat) / (b.beat - a.beat), a.curve);
  const exact: NumberParam = def.step ? { ...def, step: undefined } : def;
  const u = toUnit(exact, a.value);
  return fromUnit(exact, u + (toUnit(exact, b.value) - u) * t);
}
export const sortPoints = (p: AutoPoint[]): AutoPoint[] => [...p].sort((a, b) => a.beat - b.beat);

/** a control was moved while the song ran: hold the old value until just before, then go to the new one */
export function addMove(points: AutoPoint[], beat: number, value: number, before: number): void {
  const last = points[points.length - 1];
  if (last && beat <= last.beat) {
    last.value = value;
    return;
  }
  if (!last && beat > 0.01) points.push({ beat: beat - 0.01, value: before, curve: 0 });
  else if (last && beat - last.beat > 0.08) points.push({ beat: beat - 0.01, value: last.value, curve: 0 });
  points.push({ beat, value, curve: 0 });
}
/** put a recorded stretch into a lane: what was there between its ends is replaced, the rest keeps its shape */
export function splice(points: readonly AutoPoint[], take: AutoPoint[], def: NumberParam): AutoPoint[] {
  if (!take.length) return [...points];
  const from = take[0].beat;
  const to = take[take.length - 1].beat;
  const out = points.filter((p) => p.beat < from);
  if (points.length && from > 0) out.push({ beat: Math.max(0, from - 1e-4), value: valueAt(points, from, def), curve: 0 });
  out.push(...take);
  if (points.length) out.push({ beat: to + 1e-4, value: valueAt(points, to, def), curve: endCurve(points, to) });
  out.push(...points.filter((p) => p.beat > to + 1e-4));
  return out;
}
const endCurve = (points: readonly AutoPoint[], beat: number): AutoPoint['curve'] => {
  const i = pointBefore(points, beat);
  return i >= 0 && points[i].curve === 'hold' ? 'hold' : 0;
};

/** drop recorded points that lie on the line between their neighbours (Douglas–Peucker, distance measured in value) */
export function simplify(points: AutoPoint[], def: NumberParam, tolerance = 0.006): AutoPoint[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const u = points.map((p) => toUnit(def, p.value));
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const span = points[b].beat - points[a].beat;
      const t = span > 0 ? (points[i].beat - points[a].beat) / span : 0;
      const d = Math.abs(u[i] - (u[a] + (u[b] - u[a]) * t));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at > 0) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** time was added to or taken from the song */
export const insertBeats = (lanes: AutoLane[] | undefined, at: number, length: number): AutoLane[] | undefined =>
  lanes?.map((l) => ({ ...l, points: l.points.map((p) => (p.beat >= at - 1e-6 ? { ...p, beat: p.beat + length } : p)) }));
export const deleteBeats = (lanes: AutoLane[] | undefined, from: number, to: number): AutoLane[] | undefined =>
  lanes?.map((l) => ({
    ...l,
    points: l.points
      .filter((p) => p.beat < from - 1e-6 || p.beat >= to - 1e-6)
      .map((p) => (p.beat >= to - 1e-6 ? { ...p, beat: p.beat - (to - from) } : p)),
  }));

const GRID = 1 / 64;
/**
 * Values a curve passes through in [from, to), fine enough to sound continuous. `jump` marks a value that is to be set
 * at once instead of being approached.
 */
export function* steps(
  points: readonly AutoPoint[],
  from: number,
  to: number,
  def: NumberParam,
): IterableIterator<{ beat: number; value: number; jump: boolean }> {
  let i = pointBefore(points, from) + 1;
  let g = Math.ceil(from / GRID - 1e-6);
  while (true) {
    const p = points[i];
    const beat = g * GRID;
    if (p && p.beat <= beat + 1e-9 && p.beat < to) {
      if (points[i - 1]?.curve === 'hold') yield { beat: p.beat, value: points[i - 1].value, jump: false };
      yield { beat: p.beat, value: p.value, jump: points[i - 1]?.curve === 'hold' };
      i++;
      if (p.beat >= beat - 1e-9) g++;
      continue;
    }
    if (beat >= to) return;
    yield { beat, value: valueAt(points, beat, def), jump: false };
    g++;
  }
}

/** the same points after some of them were moved together; tells which ones those are now */
export function movePoints(
  points: readonly AutoPoint[],
  chosen: ReadonlySet<number>,
  beats: number,
  units: number,
  def: NumberParam,
): { points: AutoPoint[]; chosen: Set<number> } {
  const own = points.filter((_, i) => chosen.has(i));
  const by = Math.max(beats, -Math.min(...own.map((p) => p.beat)));
  const next = points.map((p, i) => ({
    p: chosen.has(i)
      ? { ...p, beat: p.beat + by, value: units ? fromUnit(def, Math.min(1, Math.max(0, toUnit(def, p.value) + units))) : p.value }
      : p,
    on: chosen.has(i),
  }));
  next.sort((a, b) => a.p.beat - b.p.beat);
  return { points: next.map((x) => x.p), chosen: new Set(next.flatMap((x, i) => (x.on ? [i] : []))) };
}
/** one more point; tells where it ended up. A point on the same beat is replaced. */
export function addPoint(points: readonly AutoPoint[], beat: number, value: number): { points: AutoPoint[]; index: number } {
  const i = pointBefore(points, beat);
  const near = [i, i + 1].find((k) => points[k] && Math.abs(points[k].beat - beat) < 1e-4);
  if (near !== undefined) return { points: points.map((p, k) => (k === near ? { ...p, value } : p)), index: near };
  const point: AutoPoint = { beat, value, curve: points[i]?.curve === 'hold' ? 'hold' : 0 };
  return { points: [...points.slice(0, i + 1), point, ...points.slice(i + 1)], index: i + 1 };
}
