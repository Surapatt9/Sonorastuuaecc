import type { ChainSettings, SoundReport } from '@/model/mastering';
import { n } from '@/model/params';
import { Analyzer, LoudnessMeter } from './analyze';
import { limiterOf, MasterChain } from './chain';
import { MasterLimiter } from './limiter';
import { BLOCK } from './units';

/**
 * Mastering of whole pieces, faster than they play. Everything here is a generator that hands back how far it is, so a
 * background worker can report progress and listen for new orders in between, whatever the length of the song.
 */

export interface Stereo {
  l: Float32Array;
  r: Float32Array;
}
type Steps<T> = Generator<number, T, void>;

/** samples between two reports of progress */
const SLICE = 1 << 16;

/**
 * Sends a piece through `work` and hands the result to `take` without the delay of the processing: sample i of the
 * result belongs to sample i of the piece.
 */
function* through(
  s: Stereo,
  latency: number,
  work: (l: Float64Array, r: Float64Array, count: number) => void,
  take: (l: Float64Array, r: Float64Array, at: number, count: number) => void,
): Steps<void> {
  const total = s.l.length;
  const l = new Float64Array(BLOCK);
  const r = new Float64Array(BLOCK);
  const tl = new Float64Array(BLOCK);
  const tr = new Float64Array(BLOCK);
  for (let p = 0; p < total + latency; p += BLOCK) {
    const count = Math.min(BLOCK, total + latency - p);
    for (let i = 0; i < count; i++) {
      const at = p + i;
      l[i] = at < total ? s.l[at] : 0;
      r[i] = at < total ? s.r[at] : 0;
    }
    work(l, r, count);
    // the first samples that come out are from before the beginning
    const skip = Math.max(0, latency - p);
    if (skip >= count) continue;
    if (skip) {
      for (let i = skip; i < count; i++) {
        tl[i - skip] = l[i];
        tr[i - skip] = r[i];
      }
      take(tl, tr, 0, count - skip);
    } else take(l, r, p - latency, count);
    if (p % SLICE === 0) yield p / total;
  }
}
const into =
  (s: Stereo) =>
  (l: Float64Array, r: Float64Array, at: number, count: number): void => {
    for (let i = 0; i < count; i++) {
      s.l[at + i] = l[i];
      s.r[at + i] = r[i];
    }
  };

export function* measure(s: Stereo, sr: number): Steps<{ report: SoundReport; hops: number[] }> {
  const a = new Analyzer(sr, s.l.length);
  for (let p = 0; p < s.l.length; p += SLICE) {
    a.push(s.l, s.r, p, Math.min(s.l.length, p + SLICE));
    yield Math.min(1, (p + SLICE) / s.l.length);
  }
  return { report: a.report(), hops: a.loudness.hops };
}

/** everything in front of the limiter, in place */
export function* prepare(s: Stereo, sr: number, chain: ChainSettings): Steps<void> {
  const c = new MasterChain(sr);
  c.set(chain);
  const latency = c.latency - new MasterLimiter(sr).latency;
  // the result is written where the samples were read before, so one copy of the song is enough
  yield* through(s, latency, (l, r, count) => c.front(l, r, count), into(s));
}

interface Trial {
  drive: number;
  /** loudness behind the limiter, LUFS */
  lufs: number;
  /** what the limiter takes away in its busiest moments, dB */
  strain: number;
}
/** what a limiter would do to a prepared piece, without changing it */
function* attempt(s: Stereo, sr: number, chain: ChainSettings, drive: number): Steps<Trial> {
  const x = new MasterLimiter(sr);
  x.set(limiterOf(chain, drive), true);
  const meter = new LoudnessMeter(sr);
  const cuts: number[] = [];
  yield* through(
    s,
    x.latency,
    (l, r, count) => {
      x.run(l, r, count);
      cuts.push(-x.reduction);
      x.reduction = 0;
    },
    (l, r, _, count) => meter.push(l, r, 0, count),
  );
  cuts.sort((a, b) => a - b);
  return { drive, lufs: meter.integrated(), strain: cuts[Math.floor((cuts.length - 1) * 0.97)] ?? 0 };
}

export interface Goal {
  /** LUFS */
  aim: number;
  /** most that the limiter may take away, dB */
  most: number;
  /** close enough, LU */
  near: number;
  tries: number;
}
/** the drive that brings a prepared piece to its loudness, or as far as the limiter can go without squashing it */
export function* findDrive(s: Stereo, sr: number, chain: ChainSettings, goal: Goal): Steps<Trial> {
  const { aim, most, near, tries } = goal;
  let now = yield* attempt(s, sr, chain, n(chain.values.limiter, 'drive'));
  if (!Number.isFinite(now.lufs)) return now;
  let low: Trial | null = null;
  let high: Trial | null = null;
  for (let i = 1; i < tries; i++) {
    const tooMuch = now.strain > most;
    if (!tooMuch && Math.abs(now.lufs - aim) <= near) break;
    if (tooMuch || now.lufs > aim) high = now;
    else low = now;
    // as far as is missing; behind a limiter the loudness grows more slowly than the drive
    let next = now.drive + (aim - now.lufs) * (now.lufs < aim ? 1.15 : 1);
    if (tooMuch) next = Math.min(next, now.drive - (now.strain - most) * 1.05);
    if (low && high) {
      const slope = (high.lufs - low.lufs) / Math.max(0.01, high.drive - low.drive);
      next = Math.min(next, low.drive + (aim - low.lufs) / Math.max(0.2, slope));
      if (next <= low.drive || next >= high.drive) next = (low.drive + high.drive) / 2;
      if (high.drive - low.drive < 0.08) {
        now = low;
        break;
      }
    }
    next = Math.max(-12, Math.min(24, next));
    if (Math.abs(next - now.drive) < 0.03) break;
    now = yield* attempt(s, sr, chain, next);
  }
  // never end on a try that pushed too hard while a gentler one is known
  if (now.strain > most + 0.3 && low) now = low;
  return now;
}

/** limiter, true-peak protection and output gain on a prepared piece, in place */
export function* finish(s: Stereo, sr: number, chain: ChainSettings): Steps<void> {
  const x = new MasterLimiter(sr);
  x.set(limiterOf(chain), true);
  const gain = chain.on.output ? 10 ** (n(chain.values.output, 'gain') / 20) : 1;
  const write = into(s);
  yield* through(
    s,
    x.latency,
    (l, r, count) => x.run(l, r, count),
    (l, r, at, count) => {
      if (gain !== 1)
        for (let i = 0; i < count; i++) {
          l[i] *= gain;
          r[i] *= gain;
        }
      write(l, r, at, count);
    },
  );
}

export const withDrive = (chain: ChainSettings, drive: number): ChainSettings => ({
  ...chain,
  values: { ...chain.values, limiter: { ...chain.values.limiter, drive: Math.round(drive * 100) / 100 } },
});

/** the whole job, in place: every stage, the loudness, and a last look at what came out */
export function* master(
  s: Stereo,
  sr: number,
  chain: ChainSettings,
  goal: Pick<Goal, 'aim' | 'most'> | null,
): Steps<{ chain: ChainSettings; report: SoundReport }> {
  const part = function* <T>(g: Steps<T>, from: number, to: number): Steps<T> {
    for (;;) {
      const step = g.next();
      if (step.done) return step.value;
      yield from + (to - from) * Math.min(1, step.value);
    }
  };
  yield* part(prepare(s, sr, chain), 0, 0.62);
  let used = chain;
  if (goal) used = withDrive(chain, (yield* part(findDrive(s, sr, chain, { ...goal, near: 0.15, tries: 4 }), 0.62, 0.84)).drive);
  yield* part(finish(s, sr, used), 0.84, 0.93);
  const { report } = yield* part(measure(s, sr), 0.93, 1);
  return { chain: used, report };
}

/** runs a job to its end in one go */
export function complete<T>(g: Steps<T>): T {
  for (;;) {
    const step = g.next();
    if (step.done) return step.value;
  }
}

const PIECE = 5;
/**
 * Three pieces that stand for the whole song: the loudest, a middling and a rather loud one, joined without clicks. What
 * a setting does to them tells within a moment what it will do to everything.
 */
export function excerpt(s: Stereo, sr: number, hops: readonly number[]): Stereo {
  const total = s.l.length;
  const size = PIECE * sr;
  if (total <= size * 3.5) return { l: s.l.slice(), r: s.r.slice() };
  const len = PIECE * 10;
  const windows: { at: number; e: number }[] = [];
  let sum = 0;
  hops.forEach((e, i) => {
    sum += e;
    if (i >= len) sum -= hops[i - len];
    if (i >= len - 1 && (i - len + 1) % 5 === 0) windows.push({ at: i - len + 1, e: sum / len });
  });
  windows.sort((a, b) => b.e - a.e);
  const loud = windows.filter((w) => w.e > windows[0].e / 10);
  const chosen = [windows[0]];
  for (const q of [0.3, 0.6]) {
    const free = loud.filter((w) => chosen.every((c) => Math.abs(c.at - w.at) >= len));
    const pick = free[Math.min(free.length - 1, Math.floor(free.length * q))];
    if (pick) chosen.push(pick);
  }
  chosen.sort((a, b) => a.at - b.at);
  const hop = Math.round(sr / 10);
  const fade = Math.round(sr * 0.03);
  const out: Stereo = {
    l: new Float32Array(chosen.length * (size - fade) + fade),
    r: new Float32Array(chosen.length * (size - fade) + fade),
  };
  chosen.forEach((c, k) => {
    const from = Math.min(total - size, c.at * hop);
    const to = k * (size - fade);
    for (let i = 0; i < size; i++) {
      const g = Math.min(1, (i + 1) / fade, (size - i) / fade);
      out.l[to + i] += s.l[from + i] * g;
      out.r[to + i] += s.r[from + i] * g;
    }
  });
  return out;
}

export interface Estimate {
  /** drive of the limiter that reaches the goal */
  drive: number;
  /** loudness the whole song will have, LUFS */
  lufs: number;
  strain: number;
  /** what happened to each third of an octave, dB; only when it was asked for */
  change?: number[];
}
/**
 * What a chain will do to a song, found out on its excerpt; `inside` and `whole` are the loudness of both before, and
 * `spectrum` is that of the excerpt, when the change of the tone is wanted as well.
 */
export function* estimate(
  piece: Stereo,
  sr: number,
  chain: ChainSettings,
  goal: Pick<Goal, 'aim' | 'most'> | null,
  inside: number,
  whole: number,
  spectrum?: readonly number[],
): Steps<Estimate> {
  const s: Stereo = { l: piece.l.slice(), r: piece.r.slice() };
  const shift = whole - inside;
  yield* prepare(s, sr, chain);
  const t = goal
    ? yield* findDrive(s, sr, chain, { aim: goal.aim - shift, most: goal.most, near: 0.2, tries: 4 })
    : yield* attempt(s, sr, chain, n(chain.values.limiter, 'drive'));
  const out = chain.on.output ? n(chain.values.output, 'gain') : 0;
  const found: Estimate = { drive: t.drive, lufs: t.lufs + shift + out, strain: t.strain };
  if (!spectrum) return found;
  yield* finish(s, sr, withDrive(chain, t.drive));
  const { report } = yield* measure(s, sr);
  return { ...found, change: report.spectrum.map((v, i) => v - spectrum[i]) };
}
