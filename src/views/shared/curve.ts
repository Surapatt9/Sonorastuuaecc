import { bend, pointBefore } from '@/model/automation';
import { toUnit, type NumberParam } from '@/model/params';
import type { AutoPoint } from '@/model/types';

/** corners of a curve between two beats, `y` running from 0 at the bottom to 1 at the top */
export function trace(points: readonly AutoPoint[], def: NumberParam, from: number, to: number, px: number): [beat: number, u: number][] {
  if (!points.length || to <= from) return [];
  const exact: NumberParam = def.step ? { ...def, step: undefined } : def;
  const u = (p: AutoPoint): number => toUnit(exact, p.value);
  const out: [number, number][] = [];
  const first = Math.max(0, pointBefore(points, from));
  if (points[0].beat > from) out.push([from, u(points[0])]);
  for (let i = first; i < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a.beat > to) break;
    out.push([a.beat, u(a)]);
    if (!b) {
      out.push([Math.max(to, a.beat), u(a)]);
      break;
    }
    if (a.curve === 'hold') out.push([b.beat, u(a)]);
    else if (Math.abs(a.curve) >= 0.01) {
      const n = Math.min(80, Math.max(4, Math.ceil(((b.beat - a.beat) * px) / 5)));
      for (let k = 1; k < n; k++) out.push([a.beat + ((b.beat - a.beat) * k) / n, u(a) + (u(b) - u(a)) * bend(k / n, a.curve)]);
    }
    if (b.beat > to) out.push([b.beat, u(b)]);
  }
  return out;
}
