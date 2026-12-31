/** Filters of the mastering chain: state-variable filters, which stay clean and stable while their settings move. */

export type FilterKind = 'highpass' | 'lowpass' | 'bell' | 'lowshelf' | 'highshelf' | 'allpass';

export interface Coefs {
  /** warped frequency and damping */
  g: number;
  k: number;
  /** how much of the input, the band and the low output is heard */
  m0: number;
  m1: number;
  m2: number;
}
export const newCoefs = (): Coefs => ({ g: 0.1, k: 1.4142135624, m0: 1, m1: 0, m2: 0 });

export function setCoefs(c: Coefs, kind: FilterKind, sr: number, freq: number, gain: number, q: number): Coefs {
  const w = Math.tan(Math.PI * Math.min(0.49, Math.max(1, freq) / sr));
  const Q = Math.max(0.05, q);
  c.g = w;
  c.k = 1 / Q;
  switch (kind) {
    case 'highpass':
      c.m0 = 1;
      c.m1 = -c.k;
      c.m2 = -1;
      break;
    case 'lowpass':
      c.m0 = 0;
      c.m1 = 0;
      c.m2 = 1;
      break;
    case 'allpass':
      c.m0 = 1;
      c.m1 = -2 * c.k;
      c.m2 = 0;
      break;
    case 'bell': {
      const A = Math.pow(10, gain / 40);
      c.k = 1 / (Q * A);
      c.m0 = 1;
      c.m1 = c.k * (A * A - 1);
      c.m2 = 0;
      break;
    }
    case 'lowshelf': {
      const A = Math.pow(10, gain / 40);
      c.g = w / Math.sqrt(A);
      c.m0 = 1;
      c.m1 = c.k * (A - 1);
      c.m2 = A * A - 1;
      break;
    }
    case 'highshelf': {
      const A = Math.pow(10, gain / 40);
      c.g = w * Math.sqrt(A);
      c.m0 = A * A;
      c.m1 = c.k * (1 - A) * A;
      c.m2 = 1 - A * A;
      break;
    }
  }
  return c;
}

/** the true response of a filter in dB; the equaliser draws its curve with it */
export function responseDb(c: Coefs, sr: number, freq: number): number {
  const w = Math.tan(Math.PI * Math.min(0.4999, freq / sr)) / c.g;
  const re = 1 - w * w;
  const nr = c.m0 * re + c.m2;
  const ni = w * (c.m0 * c.k + c.m1);
  const di = c.k * w;
  return 10 * Math.log10(Math.max(1e-12, (nr * nr + ni * ni) / (re * re + di * di)));
}

const STEP = 32;

/** One filter for two channels. New settings are reached within a few hundredths of a second, without a click. */
export class Filter {
  private readonly c = newCoefs();
  private l1 = 0;
  private l2 = 0;
  private r1 = 0;
  private r2 = 0;
  private freq = 0;
  private gain = 0;
  private q = 1;
  private goalFreq = 0;
  private goalGain = 0;
  private goalQ = 1;
  private moving = false;
  private readonly glide: number;

  constructor(
    private readonly kind: FilterKind,
    private readonly sr: number,
  ) {
    this.glide = 1 - Math.exp(-STEP / (0.014 * sr));
  }

  /** a bell or shelf at 0 dB changes nothing and costs nothing */
  get idle(): boolean {
    return !this.moving && this.gain === 0 && (this.kind === 'bell' || this.kind === 'lowshelf' || this.kind === 'highshelf');
  }

  set(freq: number, gain = 0, q = Math.SQRT1_2, jump = false): void {
    this.goalFreq = Math.log(Math.min(this.sr * 0.49, Math.max(1, freq)));
    this.goalGain = gain;
    this.goalQ = q;
    if (jump || this.freq === 0) {
      this.freq = this.goalFreq;
      this.gain = gain;
      this.q = q;
      this.moving = false;
      setCoefs(this.c, this.kind, this.sr, Math.exp(this.freq), gain, q);
    } else this.moving = this.freq !== this.goalFreq || this.gain !== gain || this.q !== q;
  }

  /** forgets the sound it has heard */
  clear(): void {
    this.l1 = this.l2 = this.r1 = this.r2 = 0;
  }

  private step(): void {
    const a = this.glide;
    this.freq += (this.goalFreq - this.freq) * a;
    this.gain += (this.goalGain - this.gain) * a;
    this.q += (this.goalQ - this.q) * a;
    if (Math.abs(this.goalFreq - this.freq) < 1e-4 && Math.abs(this.goalGain - this.gain) < 1e-3 && Math.abs(this.goalQ - this.q) < 1e-3) {
      this.freq = this.goalFreq;
      this.gain = this.goalGain;
      this.q = this.goalQ;
      this.moving = false;
    }
    setCoefs(this.c, this.kind, this.sr, Math.exp(this.freq), this.gain, this.q);
  }

  run(l: Float64Array, r: Float64Array, n: number): void {
    if (this.idle) {
      this.l1 = this.l2 = this.r1 = this.r2 = 0;
      return;
    }
    let { l1, l2, r1, r2 } = this;
    let i = 0;
    while (i < n) {
      if (this.moving) this.step();
      const end = this.moving ? Math.min(n, i + STEP) : n;
      const { g, k, m0, m1, m2 } = this.c;
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      for (; i < end; i++) {
        const x = l[i];
        const p = x - l2;
        const u = a1 * l1 + a2 * p;
        const v = l2 + a2 * l1 + a3 * p;
        l1 = 2 * u - l1;
        l2 = 2 * v - l2;
        l[i] = m0 * x + m1 * u + m2 * v;
        const y = r[i];
        const s = y - r2;
        const a = a1 * r1 + a2 * s;
        const b = r2 + a2 * r1 + a3 * s;
        r1 = 2 * a - r1;
        r2 = 2 * b - r2;
        r[i] = m0 * y + m1 * a + m2 * b;
      }
    }
    this.l1 = tiny(l1);
    this.l2 = tiny(l2);
    this.r1 = tiny(r1);
    this.r2 = tiny(r2);
  }

  /** the same for a single channel */
  run1(x: Float64Array, n: number): void {
    if (this.idle) {
      this.l1 = this.l2 = 0;
      return;
    }
    let { l1, l2 } = this;
    let i = 0;
    while (i < n) {
      if (this.moving) this.step();
      const end = this.moving ? Math.min(n, i + STEP) : n;
      const { g, k, m0, m1, m2 } = this.c;
      const a1 = 1 / (1 + g * (g + k));
      const a2 = g * a1;
      const a3 = g * a2;
      for (; i < end; i++) {
        const v0 = x[i];
        const p = v0 - l2;
        const u = a1 * l1 + a2 * p;
        const v = l2 + a2 * l1 + a3 * p;
        l1 = 2 * u - l1;
        l2 = 2 * v - l2;
        x[i] = m0 * v0 + m1 * u + m2 * v;
      }
    }
    this.l1 = tiny(l1);
    this.l2 = tiny(l2);
  }
}

/** numbers too small to hear make a processor slow */
export const tiny = (v: number): number => (v < 1e-18 && v > -1e-18 ? 0 : v);

/** Two steep filters that together let everything through at an even level (Linkwitz-Riley, 24 dB per octave). */
export class Crossover {
  private g = 0.1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private goal = 0;
  private now = 0;
  private readonly glide: number;
  /** two states for each of three filters and two channels */
  private readonly s = new Float64Array(12);

  constructor(private readonly sr: number) {
    this.glide = 1 - Math.exp(-128 / (0.03 * sr));
  }
  set(freq: number, jump = false): void {
    this.goal = Math.log(Math.min(this.sr * 0.45, Math.max(10, freq)));
    if (jump || !this.now) {
      this.now = this.goal;
      this.tune();
    }
  }
  clear(): void {
    this.s.fill(0);
  }
  private tune(): void {
    this.g = Math.tan((Math.PI * Math.exp(this.now)) / this.sr);
    this.a1 = 1 / (1 + this.g * (this.g + Math.SQRT2));
    this.a2 = this.g * this.a1;
    this.a3 = this.g * this.a2;
  }
  /** splits `x` into `low` and `high`; `low` may be `x` itself */
  run(xl: Float64Array, xr: Float64Array, ll: Float64Array, lr: Float64Array, hl: Float64Array, hr: Float64Array, n: number): void {
    if (this.now !== this.goal) {
      this.now += (this.goal - this.now) * this.glide;
      if (Math.abs(this.goal - this.now) < 1e-4) this.now = this.goal;
      this.tune();
    }
    this.side(xl, ll, hl, n, 0);
    this.side(xr, lr, hr, n, 6);
  }
  private side(x: Float64Array, lo: Float64Array, hi: Float64Array, n: number, o: number): void {
    const { a1, a2, a3, s } = this;
    const k = Math.SQRT2;
    let s0 = s[o];
    let s1 = s[o + 1];
    let s2 = s[o + 2];
    let s3 = s[o + 3];
    let s4 = s[o + 4];
    let s5 = s[o + 5];
    for (let i = 0; i < n; i++) {
      const v0 = x[i];
      let p = v0 - s1;
      let u = a1 * s0 + a2 * p;
      let v = s1 + a2 * s0 + a3 * p;
      s0 = 2 * u - s0;
      s1 = 2 * v - s1;
      const h = v0 - k * u - v;
      p = v - s3;
      u = a1 * s2 + a2 * p;
      v = s3 + a2 * s2 + a3 * p;
      s2 = 2 * u - s2;
      s3 = 2 * v - s3;
      lo[i] = v;
      p = h - s5;
      u = a1 * s4 + a2 * p;
      v = s5 + a2 * s4 + a3 * p;
      s4 = 2 * u - s4;
      s5 = 2 * v - s5;
      hi[i] = h - k * u - v;
    }
    s[o] = tiny(s0);
    s[o + 1] = tiny(s1);
    s[o + 2] = tiny(s2);
    s[o + 3] = tiny(s3);
    s[o + 4] = tiny(s4);
    s[o + 5] = tiny(s5);
  }
}
