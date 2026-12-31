import { toDb, toGain } from './units';

/**
 * The signal between two samples, at a quarter, a half and three quarters of the way. Speakers and lossy formats
 * reproduce these places too, and they can be louder than every sample around them (ITU-R BS.1770, annex 2).
 */
const SIDE = 8;
const TAPS = SIDE * 2;
const PHASES = [0.25, 0.5, 0.75].map((at) => {
  const h = new Float64Array(TAPS);
  let sum = 0;
  for (let i = 0; i < TAPS; i++) {
    // sample i stands at i − (SIDE − 1), the wanted point at `at`
    const x = i - (SIDE - 1) - at;
    const a = Math.PI * x;
    const w = Math.cos((Math.PI * x) / (2 * SIDE)) ** 2;
    h[i] = (Math.sin(a) / a) * w;
    sum += h[i];
  }
  for (let i = 0; i < TAPS; i++) h[i] /= sum;
  return h;
});
const [P1, P2, P3] = PHASES;
/** no point in between can be higher than this times the highest sample near it */
const REACH = Math.max(...PHASES.map((h) => h.reduce((n, v) => n + Math.abs(v), 0)));

/** highest value on the way from sample `i + SIDE − 1` of `h` to the next one */
function between(h: Float64Array, i: number): number {
  let a = 0;
  let b = 0;
  let c = 0;
  for (let j = 0; j < TAPS; j++) {
    const v = h[i + j];
    a += v * P1[j];
    b += v * P2[j];
    c += v * P3[j];
  }
  a = a < 0 ? -a : a;
  b = b < 0 ? -b : b;
  c = c < 0 ? -c : c;
  return a > b ? (a > c ? a : c) : b > c ? b : c;
}

/** True peak of a stream, handed over in blocks of any size. */
export class TruePeak {
  private readonly h = new Float64Array(TAPS + 512);
  /** highest sample and highest point in between so far */
  sample = 0;
  true = 0;
  push(x: ArrayLike<number>, from: number, to: number): void {
    const { h } = this;
    const past = TAPS - 1;
    for (let o = from; o < to; o += 512) {
      const n = Math.min(512, to - o);
      let top = this.sample;
      for (let i = 0; i < n; i++) {
        const v = x[o + i];
        h[past + i] = v;
        const a = v < 0 ? -v : v;
        if (a > top) top = a;
      }
      this.sample = top;
      if (top > this.true) this.true = top;
      // only where something is loud enough to reach beyond the highest point so far
      const need = this.true / REACH;
      let last = -1;
      for (let i = 0; i < past; i++) if (h[i] > need || h[i] < -need) last = i;
      for (let i = 0; i < n; i++) {
        const v = h[past + i];
        if (v > need || v < -need) last = past + i;
        if (last >= i) {
          const b = between(h, i);
          if (b > this.true) this.true = b;
        }
      }
      h.copyWithin(0, n, n + past);
    }
  }
  /** the last samples have no successor: silence follows them */
  finish(): void {
    this.push(new Float64Array(TAPS), 0, TAPS);
  }
}

export interface LimiterSettings {
  /** limiter on: `drive` pushes the sound against the ceiling */
  limit: boolean;
  drive: number;
  release: number;
  /** also look at the peaks between the samples */
  protect: boolean;
  ceiling: number;
}

const QUEUE = 1024;
/**
 * Look-ahead limiter with true-peak detection. The gain a peak needs is held for the time the sound is delayed and
 * averaged over it, so it is in place, without a corner, when the peak leaves. It comes back quickly after a single peak
 * and slowly when the music keeps pushing against the ceiling.
 */
export class MasterLimiter {
  static readonly LOOKAHEAD = 0.004;
  readonly latency: number;
  private readonly N: number;
  private readonly A: number;
  private readonly B: number;
  private readonly dl = new Float64Array(QUEUE);
  private readonly dr = new Float64Array(QUEUE);
  private readonly hl = new Float64Array(TAPS + 128);
  private readonly hr = new Float64Array(TAPS + 128);
  private readonly qv = new Float64Array(QUEUE);
  private readonly qi = new Int32Array(QUEUE);
  private readonly boxA: Float64Array;
  private readonly boxB: Float64Array;
  private sumA: number;
  private sumB: number;
  private head = 0;
  private tail = 0;
  private t = 0;
  private quick = 1;
  private slow = 1;
  private drive = 1;
  private goalDrive = 1;
  private ceiling = 0.891;
  private goalCeiling = 0.891;
  private limit = true;
  private protect = true;
  private rel = 0;
  private readonly sag: number;
  private readonly heal: number;
  private loudL = -1;
  private loudR = -1;
  /** deepest reduction since the last look, dB, and the part of it that only the points in between asked for */
  reduction = 0;
  extra = 0;

  constructor(private readonly sr: number) {
    this.N = Math.max(32, Math.round(sr * MasterLimiter.LOOKAHEAD));
    this.B = Math.max(8, Math.round(this.N / 3));
    this.A = this.N - this.B + 1;
    this.latency = this.N - 1 + SIDE;
    this.boxA = new Float64Array(this.A).fill(1);
    this.boxB = new Float64Array(this.B).fill(1);
    this.sumA = this.A;
    this.sumB = this.B;
    this.sag = 1 - Math.exp(-1 / (0.12 * sr));
    this.heal = 1 - Math.exp(-1 / (0.7 * sr));
  }

  set(p: LimiterSettings, jump = false): void {
    this.limit = p.limit;
    this.protect = p.protect;
    this.goalDrive = p.limit ? toGain(p.drive) : 1;
    // a hair below the ceiling: the gain moves while a peak passes, which can lift a point in between a little
    this.goalCeiling = toGain(p.ceiling - (p.protect ? 0.06 : 0));
    this.rel = 1 - Math.exp(-1 / (Math.max(1, p.release) * 0.001 * this.sr));
    if (jump) {
      this.drive = this.goalDrive;
      this.ceiling = this.goalCeiling;
    }
  }

  run(l: Float64Array, r: Float64Array, n: number): void {
    const { N, A, B, dl, dr, hl, hr, qv, qi, boxA, boxB, rel, sag, heal, protect } = this;
    const active = this.limit || protect;
    const M = QUEUE - 1;
    const past = TAPS - 1;
    const step = 1 - Math.exp(-n / (0.03 * this.sr));
    const near = (now: number, goal: number): number => (Math.abs(goal - now) < 1e-6 ? goal : now + (goal - now) * step);
    let drive = this.drive;
    this.drive = near(drive, this.goalDrive);
    const dd = (this.drive - drive) / n;
    const ceiling = Math.min(this.ceiling, this.goalCeiling);
    this.ceiling = near(this.ceiling, this.goalCeiling);
    for (let i = 0; i < n; i++) {
      drive += dd;
      hl[past + i] = l[i] * drive;
      hr[past + i] = r[i] * drive;
    }
    const need = ceiling / REACH;
    let { head, tail, t, quick, slow, sumA, sumB, loudL, loudR } = this;
    let low = 1;
    let plain = 1;
    const lag = N - 1;
    for (let i = 0; i < n; i++) {
      const x = hl[past + i];
      const y = hr[past + i];
      if (x > need || x < -need) loudL = past + i;
      if (y > need || y < -need) loudR = past + i;
      // the sample that is judged now, and everything up to the next one
      const cl = hl[i + SIDE - 1];
      const cr = hr[i + SIDE - 1];
      const a = cl < 0 ? -cl : cl;
      const b = cr < 0 ? -cr : cr;
      let p = a > b ? a : b;
      const flat = p;
      if (protect) {
        if (loudL >= i) {
          const v = between(hl, i);
          if (v > p) p = v;
        }
        if (loudR >= i) {
          const v = between(hr, i);
          if (v > p) p = v;
        }
      }
      const want = active && p > ceiling ? ceiling / p : 1;
      if (active && flat > ceiling && ceiling / flat < plain) plain = ceiling / flat;
      quick = want < quick ? want : quick + (want - quick) * rel;
      slow += (quick - slow) * (quick < slow ? sag : heal);
      const g = quick < slow ? quick : slow + (quick - slow) * 0.35;
      // smallest gain of the last A samples; the two averages behind it reach over N samples together
      while (head !== tail && qv[(tail - 1) & M] >= g) tail = (tail - 1) & M;
      qv[tail] = g;
      qi[tail] = t;
      tail = (tail + 1) & M;
      if (qi[head] <= t - N) head = (head + 1) & M;
      const held = qv[head];
      const ia = t % A;
      sumA += held - boxA[ia];
      boxA[ia] = held;
      const mean = sumA / A;
      const ib = t % B;
      sumB += mean - boxB[ib];
      boxB[ib] = mean;
      let gain = sumB / B;
      if (gain > 1) gain = 1;
      if (gain < low) low = gain;
      dl[t & M] = cl;
      dr[t & M] = cr;
      const o = (t - lag) & M;
      let u = dl[o] * gain;
      let v = dr[o] * gain;
      if (active) {
        // only ever trims rounding errors
        u = u > ceiling ? ceiling : u < -ceiling ? -ceiling : u;
        v = v > ceiling ? ceiling : v < -ceiling ? -ceiling : v;
      }
      l[i] = u;
      r[i] = v;
      t++;
    }
    hl.copyWithin(0, n, n + past);
    hr.copyWithin(0, n, n + past);
    this.loudL = Math.max(-1, loudL - n);
    this.loudR = Math.max(-1, loudR - n);
    // summed anew once per block, so that rounding cannot pile up
    let s = 0;
    for (let i = 0; i < A; i++) s += boxA[i];
    this.sumA = s;
    s = 0;
    for (let i = 0; i < B; i++) s += boxB[i];
    this.sumB = s;
    if (t > 1 << 28) {
      // the counters start over at a multiple of everything they are divided by
      const base = Math.floor((t - 2 * N) / (A * B * QUEUE)) * (A * B * QUEUE);
      for (let q = head; q !== tail; q = (q + 1) & M) qi[q] -= base;
      t -= base;
    }
    this.head = head;
    this.tail = tail;
    this.t = t;
    this.quick = quick;
    this.slow = slow;
    const g = toDb(low);
    if (g < this.reduction) this.reduction = g;
    const e = g - toDb(plain);
    if (e < this.extra) this.extra = e;
  }
}
