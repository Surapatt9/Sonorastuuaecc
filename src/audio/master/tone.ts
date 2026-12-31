import { newCoefs, responseDb, setCoefs, type FilterKind } from './filters';

/**
 * The tone of a preset or of a reference is a curve over the whole range of hearing. Ten wide filters at fixed places
 * draw it; how much each of them has to give is worked out here.
 */
export interface ToneFilter {
  kind: FilterKind;
  freq: number;
  q: number;
}
export const TONE: ToneFilter[] = [
  ...[32, 63, 125, 250, 500, 1000, 2000, 4000, 8000].map((freq): ToneFilter => ({ kind: 'bell', freq, q: 1.3 })),
  { kind: 'highshelf', freq: 13500, q: 0.7 },
];

/** the middle of each third of an octave from 20 Hz to 20 kHz */
export const THIRDS: number[] = Array.from({ length: 31 }, (_, k) => 20 * 2 ** (k / 3));

const RATE = 48000;
const unit = newCoefs();
/** what each filter does to each third of an octave at 1 dB */
const SHAPE = TONE.map((t) => THIRDS.map((f) => responseDb(setCoefs(unit, t.kind, RATE, t.freq, 1, t.q), RATE, f)));

/** the curve that a set of gains draws, dB */
export const toneCurve = (gains: readonly number[], freqs: readonly number[] = THIRDS): number[] =>
  freqs.map((f) =>
    TONE.reduce((sum, t, i) => sum + (gains[i] ? responseDb(setCoefs(unit, t.kind, RATE, t.freq, gains[i], t.q), RATE, f) : 0), 0),
  );

/** Gains that come closest to a curve; `limit` keeps every single one of them within reason. */
export const fitTone = (curve: readonly number[], limit = 6): number[] => fit(SHAPE, curve, 0.35, limit);

/** The same for any set of filters: `shapes` holds what each of them does to every third of an octave at 1 dB. */
export function fit(shapes: readonly (readonly number[])[], curve: readonly number[], calm: number, limit: number): number[] {
  const n = shapes.length;
  // least squares, with a light pull towards small gains so that neighbours do not fight each other
  const A = shapes.map((a, i) => shapes.map((b, j) => (i === j ? calm : 0) + dot(a, b)));
  const x = solve(
    A,
    shapes.map((row) => dot(row, curve)),
  );
  return Array.from({ length: n }, (_, i) => Math.round(Math.max(-limit, Math.min(limit, x[i])) * 100) / 100);
}

/** what a filter does to every third of an octave, dB */
export const shapeOf = (kind: FilterKind, freq: number, gain: number, q: number, freqs: readonly number[] = THIRDS): number[] => {
  setCoefs(unit, kind, RATE, freq, gain, q);
  return freqs.map((f) => responseDb(unit, RATE, f));
};

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((sum, v, i) => sum + v * b[i], 0);

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(m[k][i]) > Math.abs(m[p][i])) p = k;
    [m[i], m[p]] = [m[p], m[i]];
    for (let k = i + 1; k < n; k++) {
      const f = m[k][i] / m[i][i];
      for (let j = i; j <= n; j++) m[k][j] -= f * m[i][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) x[i] = (m[i][n] - dot(m[i].slice(i + 1, n), x.slice(i + 1))) / m[i][i];
  return x;
}
