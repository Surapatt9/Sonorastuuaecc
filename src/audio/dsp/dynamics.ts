/** Dynamics algorithms as plain classes: used inside the AudioWorklet and tested directly. */

export type DynamicsParams = Record<string, number>;

const toDb = (g: number): number => (g > 1e-6 ? 8.685889638 * Math.log(g) : -120);
const toGain = (db: number): number => Math.exp(db * 0.1151292546);
/** one-pole coefficient that covers 63 % of the way in `ms` */
const coef = (ms: number, sr: number): number => Math.exp(-1 / (Math.max(0.01, ms) * 0.001 * sr));

abstract class Unit {
  /** deepest gain change since the last read, in dB (≤ 0) */
  protected reduction = 0;
  constructor(protected readonly sr: number) {}
  abstract set(p: DynamicsParams): void;
  abstract process(l: Float32Array, r: Float32Array, ol: Float32Array, or: Float32Array): void;
  silence(ol: Float32Array, or?: Float32Array): void {
    ol.fill(0);
    or?.fill(0);
  }
  takeReduction(): number {
    const r = this.reduction;
    this.reduction = 0;
    return r;
  }
}

/** feed-forward, stereo-linked, soft knee, with parallel mix */
export class Compressor extends Unit {
  private T = -18;
  private slope = -0.75;
  private W = 6;
  private at = 0;
  private rel = 0;
  private makeup = 1;
  private mix = 1;
  private env = 0;

  set(p: DynamicsParams): void {
    this.T = p.threshold ?? -18;
    this.slope = 1 / Math.max(1, p.ratio ?? 4) - 1;
    this.W = Math.max(0, p.knee ?? 6);
    this.at = coef(p.attack ?? 10, this.sr);
    this.rel = coef(p.release ?? 120, this.sr);
    this.makeup = toGain(p.makeup ?? 0);
    this.mix = (p.mix ?? 100) / 100;
  }

  /** static curve: gain change in dB for an input level in dB */
  curve(x: number): number {
    const over = x - this.T;
    if (2 * over <= -this.W) return 0;
    if (this.W > 0 && 2 * over < this.W) {
      const k = over + this.W / 2;
      return (this.slope * k * k) / (2 * this.W);
    }
    return this.slope * over;
  }

  process(l: Float32Array, r: Float32Array, ol: Float32Array, or: Float32Array): void {
    const { at, rel, makeup, mix } = this;
    let env = this.env;
    let low = 0;
    for (let i = 0; i < l.length; i++) {
      const a = Math.abs(l[i]);
      const b = Math.abs(r[i]);
      const g = this.curve(toDb(a > b ? a : b));
      const k = g < env ? at : rel;
      env = g + (env - g) * k;
      if (env < low) low = env;
      const gain = toGain(env) * makeup * mix + 1 - mix;
      const x = l[i];
      const y = r[i];
      ol[i] = x * gain;
      or[i] = y * gain;
    }
    this.env = Math.abs(env) < 1e-6 ? 0 : env;
    if (low < this.reduction) this.reduction = low;
  }
  override silence(ol: Float32Array, or?: Float32Array): void {
    super.silence(ol, or);
    this.env *= Math.pow(this.rel, ol.length);
  }
}

/** opens above the threshold, closes 4 dB below it, after `hold` */
export class Gate extends Unit {
  private open = 0;
  private close = 0;
  private at = 0;
  private rel = 0;
  private hold = 0;
  private floor = 0;
  private fall = 0;
  private env = 0;
  private gain = 0;
  private held = 0;
  private isOpen = false;

  set(p: DynamicsParams): void {
    const t = p.threshold ?? -45;
    this.open = toGain(t);
    this.close = toGain(t - 4);
    this.at = coef(p.attack ?? 1, this.sr);
    this.rel = coef(p.release ?? 120, this.sr);
    this.hold = ((p.hold ?? 40) / 1000) * this.sr;
    this.floor = toGain(p.range ?? -80);
    this.fall = coef(8, this.sr);
  }

  process(l: Float32Array, r: Float32Array, ol: Float32Array, or: Float32Array): void {
    let { env, gain, held, isOpen } = this;
    for (let i = 0; i < l.length; i++) {
      const p = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      env = p > env ? p : p + (env - p) * this.fall;
      if (env >= this.open) {
        isOpen = true;
        held = this.hold;
      } else if (env < this.close) {
        if (held > 0) held--;
        else isOpen = false;
      }
      const target = isOpen ? 1 : this.floor;
      gain = target + (gain - target) * (target > gain ? this.at : this.rel);
      const x = l[i];
      const y = r[i];
      ol[i] = x * gain;
      or[i] = y * gain;
    }
    this.env = env;
    this.gain = gain;
    this.held = held;
    this.isOpen = isOpen;
    const g = toDb(gain);
    if (g < this.reduction) this.reduction = g;
  }
}

/**
 * Brick-wall limiter. The gain needed by each peak is held for the look-ahead window and then averaged over the same
 * window, so the reduction is always fully in place when the (delayed) peak leaves.
 */
export class Limiter extends Unit {
  static readonly LOOKAHEAD = 0.0025;
  /** samples of delay added to the signal */
  readonly latency: number;
  private readonly N: number;
  private readonly dl: Float32Array;
  private readonly dr: Float32Array;
  private readonly box: Float64Array;
  private readonly qv: Float64Array;
  private readonly qi: Int32Array;
  private head = 0;
  private tail = 0;
  private t = 0;
  private sum: number;
  private input = 1;
  private ceiling = 0.891;
  private rel = 0;
  private env = 1;

  constructor(sr: number) {
    super(sr);
    this.N = Math.max(16, Math.round(sr * Limiter.LOOKAHEAD));
    this.latency = this.N - 1;
    this.dl = new Float32Array(this.N);
    this.dr = new Float32Array(this.N);
    this.box = new Float64Array(this.N).fill(1);
    this.sum = this.N;
    this.qv = new Float64Array(this.N + 1);
    this.qi = new Int32Array(this.N + 1);
  }

  set(p: DynamicsParams): void {
    this.input = toGain(p.gain ?? 0);
    this.ceiling = toGain(p.ceiling ?? -1);
    this.rel = 1 - coef(p.release ?? 80, this.sr);
  }

  process(l: Float32Array, r: Float32Array, ol: Float32Array, or: Float32Array): void {
    const { N, dl, dr, box, qv, qi, input, ceiling, rel } = this;
    const Q = N + 1;
    let { env, sum, t, head, tail } = this;
    let low = 1;
    for (let i = 0; i < l.length; i++) {
      const x = l[i] * input;
      const y = r[i] * input;
      const p = Math.max(Math.abs(x), Math.abs(y));
      const need = p > ceiling ? ceiling / p : 1;
      env = need < env ? need : env + (need - env) * rel;
      // sliding minimum over the last N gains
      while (head !== tail && qv[(tail + Q - 1) % Q] >= env) tail = (tail + Q - 1) % Q;
      qv[tail] = env;
      qi[tail] = t;
      tail = (tail + 1) % Q;
      if (qi[head] <= t - N) head = (head + 1) % Q;
      const pos = t % N;
      sum += qv[head] - box[pos];
      box[pos] = qv[head];
      dl[pos] = x;
      dr[pos] = y;
      const g = Math.min(1, sum / N);
      if (g < low) low = g;
      const o = (pos + 1) % N;
      // the clamp only ever trims rounding error
      ol[i] = Math.max(-ceiling, Math.min(ceiling, dl[o] * g));
      or[i] = Math.max(-ceiling, Math.min(ceiling, dr[o] * g));
      t++;
      if (t > 1 << 29) {
        const base = t - (t % N) - N;
        for (let q = head; q !== tail; q = (q + 1) % Q) qi[q] -= base;
        t -= base;
      }
    }
    // re-sum now and then so rounding cannot accumulate
    let s = 0;
    for (let i = 0; i < N; i++) s += box[i];
    this.env = env;
    this.sum = s;
    this.t = t;
    this.head = head;
    this.tail = tail;
    const g = toDb(low);
    if (g < this.reduction) this.reduction = g;
  }

  /** the tail still in the delay line has to come out */
  override silence(ol: Float32Array, or?: Float32Array): void {
    const zero = new Float32Array(ol.length);
    this.process(zero, zero, ol, or ?? ol);
  }
}
