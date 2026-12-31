import { n, s } from '@/model/params';
import type { Params } from '@/model/types';
import { Crossover, Filter, tiny, type FilterKind } from './filters';
import { Half } from './oversample';

/**
 * The processors of the mastering chain between the filters and the limiter. They work in place on blocks of at most
 * BLOCK samples and allocate nothing while they run, so the same code serves the audio thread and the file renderer.
 */

export const BLOCK = 128;
/** levels are measured and gains set once per so many samples, with a straight line in between */
const CTRL = 16;

const DB = 8.685889638;
export const toDb = (g: number): number => (g > 1e-7 ? DB * Math.log(g) : -140);
export const toGain = (db: number): number => Math.exp(db / DB);
const powerDb = (p: number): number => (p > 1e-14 ? (DB / 2) * Math.log(p) : -140);
/** share of the way that is covered in `steps` samples when 63 % take `ms` */
const cover = (ms: number, sr: number, steps = CTRL): number => 1 - Math.exp(-steps / (Math.max(0.01, ms) * 0.001 * sr));

/** gain change in dB of a compressor with a soft knee for a level in dB */
export function compress(level: number, threshold: number, ratio: number, knee = 8): number {
  const over = level - threshold;
  if (2 * over <= -knee) return 0;
  const slope = 1 / Math.max(1, ratio) - 1;
  if (2 * over < knee) {
    const k = over + knee / 2;
    return (slope * k * k) / (2 * knee);
  }
  return slope * over;
}

/** a processor that fades in and out when it is switched */
abstract class Unit {
  private level = 1;
  private goal = 1;
  private used = true;
  private readonly fade: number;
  private readonly dl = new Float64Array(BLOCK);
  private readonly dr = new Float64Array(BLOCK);
  constructor(protected readonly sr: number) {
    this.fade = 1 / (0.015 * sr);
  }
  switch(on: boolean, jump = false): void {
    this.goal = on ? 1 : 0;
    if (jump) this.level = this.goal;
  }
  protected abstract work(l: Float64Array, r: Float64Array, count: number): void;
  /** forgets the sound it has heard, so that nothing old comes out when it is switched on again */
  protected abstract clear(): void;
  run(l: Float64Array, r: Float64Array, count: number): void {
    if (this.level === this.goal) {
      if (this.level) this.work(l, r, count);
      else if (this.used) {
        this.clear();
        this.used = false;
      }
      return;
    }
    this.used = true;
    const { dl, dr, fade, goal } = this;
    for (let i = 0; i < count; i++) {
      dl[i] = l[i];
      dr[i] = r[i];
    }
    this.work(l, r, count);
    let v = this.level;
    for (let i = 0; i < count; i++) {
      v = goal ? Math.min(1, v + fade) : Math.max(0, v - fade);
      l[i] = dl[i] + (l[i] - dl[i]) * v;
      r[i] = dr[i] + (r[i] - dr[i]) * v;
    }
    this.level = v;
  }
}

/** A single filter as a unit of its own, so that it comes and goes without a click. */
export class Cut extends Unit {
  private readonly f: Filter;
  constructor(kind: 'highpass' | 'lowpass', sr: number) {
    super(sr);
    this.f = new Filter(kind, sr);
  }
  set(freq: number, jump = false): void {
    this.f.set(freq, 0, Math.SQRT1_2, jump);
  }
  protected work(l: Float64Array, r: Float64Array, count: number): void {
    this.f.run(l, r, count);
  }
  protected clear(): void {
    this.f.clear();
  }
}

/** The filters that carry the tone of the preset and of the reference, followed by the bands that were set by hand. */
export class Equalizer extends Unit {
  private readonly filters: Filter[];
  constructor(kinds: FilterKind[], sr: number) {
    super(sr);
    this.filters = kinds.map((k) => new Filter(k, sr));
  }
  set(i: number, freq: number, gain: number, q: number, jump = false): void {
    this.filters[i]?.set(freq, gain, q, jump);
  }
  protected work(l: Float64Array, r: Float64Array, count: number): void {
    for (const f of this.filters) f.run(l, r, count);
  }
  protected clear(): void {
    for (const f of this.filters) f.clear();
  }
}

/** Four bands, each with a compressor of its own that both channels share. */
export class Multiband extends Unit {
  private readonly x1: Crossover;
  private readonly x2: Crossover;
  private readonly x3: Crossover;
  /** turn the phase of one half the way the splitting of the other half turns it, so that the bands add up evenly */
  private readonly low: Filter;
  private readonly high: Filter;
  private readonly b = Array.from({ length: 8 }, () => new Float64Array(BLOCK));
  private readonly power = new Float64Array(4);
  private readonly gr = new Float64Array(4);
  private readonly gain = new Float64Array(4).fill(1);
  private readonly threshold = new Float64Array(4);
  private readonly ratio = new Float64Array(4).fill(1);
  private readonly boost = new Float64Array(4);
  private readonly rms = new Float64Array(4);
  private readonly at = new Float64Array(4);
  private readonly rel = new Float64Array(4);
  /** deepest reduction of each band since the last look, dB */
  readonly reduction = new Float64Array(4);

  constructor(sr: number) {
    super(sr);
    this.x1 = new Crossover(sr);
    this.x2 = new Crossover(sr);
    this.x3 = new Crossover(sr);
    this.low = new Filter('allpass', sr);
    this.high = new Filter('allpass', sr);
    [16, 9, 5, 3].forEach((ms, i) => (this.rms[i] = cover(ms, sr)));
  }
  set(p: Params, jump = false): void {
    this.x1.set(n(p, 'x1', 120), jump);
    this.x2.set(n(p, 'x2', 900), jump);
    this.x3.set(n(p, 'x3', 5500), jump);
    this.low.set(n(p, 'x3', 5500), 0, Math.SQRT1_2, jump);
    this.high.set(n(p, 'x1', 120), 0, Math.SQRT1_2, jump);
    const at = n(p, 'attack', 20);
    const rel = n(p, 'release', 160);
    // low notes are slow, cymbals are fast
    const A = [2, 1.2, 0.7, 0.4];
    const R = [1.6, 1.1, 0.8, 0.6];
    for (let i = 0; i < 4; i++) {
      this.threshold[i] = n(p, `t${i + 1}`, -24);
      this.ratio[i] = n(p, `r${i + 1}`, 2);
      this.boost[i] = n(p, `g${i + 1}`, 0);
      this.at[i] = cover(at * A[i], this.sr);
      this.rel[i] = cover(rel * R[i], this.sr);
    }
    if (jump) for (let i = 0; i < 4; i++) this.gain[i] = toGain(this.boost[i]);
  }
  protected clear(): void {
    for (const x of [this.x1, this.x2, this.x3, this.low, this.high]) x.clear();
    this.power.fill(0);
    this.gr.fill(0);
    for (let i = 0; i < 4; i++) this.gain[i] = toGain(this.boost[i]);
  }
  protected work(l: Float64Array, r: Float64Array, count: number): void {
    const b = this.b;
    // [0..3] left, [4..7] right; the halves are split again in place
    this.x2.run(l, r, b[1], b[5], b[2], b[6], count);
    this.low.run(b[1], b[5], count);
    this.high.run(b[2], b[6], count);
    this.x1.run(b[1], b[5], b[0], b[4], b[1], b[5], count);
    this.x3.run(b[2], b[6], b[2], b[6], b[3], b[7], count);
    for (let i = 0; i < count; i++) {
      l[i] = 0;
      r[i] = 0;
    }
    for (let k = 0; k < 4; k++) {
      const x = b[k];
      const y = b[k + 4];
      let power = this.power[k];
      let gr = this.gr[k];
      let gain = this.gain[k];
      let low = this.reduction[k];
      for (let o = 0; o < count; o += CTRL) {
        const end = Math.min(count, o + CTRL);
        let e = 0;
        for (let i = o; i < end; i++) e += x[i] * x[i] + y[i] * y[i];
        power += (e / (2 * (end - o)) - power) * this.rms[k];
        const want = compress(powerDb(power), this.threshold[k], this.ratio[k]);
        gr += (want - gr) * (want < gr ? this.at[k] : this.rel[k]);
        if (gr < low) low = gr;
        const to = toGain(gr + this.boost[k]);
        const d = (to - gain) / (end - o);
        for (let i = o; i < end; i++) {
          gain += d;
          l[i] += x[i] * gain;
          r[i] += y[i] * gain;
        }
        gain = to;
      }
      this.power[k] = tiny(power);
      this.gr[k] = gr;
      this.gain[k] = gain;
      this.reduction[k] = low;
    }
  }
}

/** Sharpens or softens the attack of every sound, then holds the whole mix together like a bus compressor. */
export class Dynamics extends Unit {
  private threshold = -18;
  private ratio = 2;
  private at = 0;
  private rel = 0;
  private slow = 0;
  private makeup = 0;
  private mix = 1;
  private transient = 0;
  private power = 0;
  private gr = 0;
  private held = 0;
  private gain = 1;
  private pl = 0;
  private pr = 0;
  private fastEnv = 0;
  private slowEnv = 0;
  private readonly rms: number;
  private readonly hp: number;
  private readonly fall: number;
  private readonly rise: number;
  reduction = 0;

  constructor(sr: number) {
    super(sr);
    this.rms = cover(8, sr);
    // the bass drum should not make the whole song duck
    this.hp = 1 - Math.exp((-2 * Math.PI * 100) / sr);
    this.fall = cover(45, sr);
    this.rise = cover(20, sr);
  }
  set(p: Params): void {
    this.threshold = n(p, 'threshold', -18);
    this.ratio = n(p, 'ratio', 2);
    this.at = cover(n(p, 'attack', 20), this.sr);
    this.rel = cover(n(p, 'release', 160), this.sr);
    this.slow = cover(n(p, 'release', 160) * 5, this.sr);
    this.makeup = n(p, 'makeup');
    this.mix = n(p, 'mix', 100) / 100;
    this.transient = n(p, 'transient') / 100;
  }
  protected clear(): void {
    this.power = this.gr = this.held = this.pl = this.pr = this.fastEnv = this.slowEnv = 0;
    this.gain = 1;
  }
  protected work(l: Float64Array, r: Float64Array, count: number): void {
    const { hp, transient, mix } = this;
    let { pl, pr, power, gr, held, gain, fastEnv, slowEnv } = this;
    let low = this.reduction;
    for (let o = 0; o < count; o += CTRL) {
      const end = Math.min(count, o + CTRL);
      let e = 0;
      let peak = 0;
      for (let i = o; i < end; i++) {
        const x = l[i];
        const y = r[i];
        pl += (x - pl) * hp;
        pr += (y - pr) * hp;
        const a = x - pl;
        const b = y - pr;
        e += a * a + b * b;
        const m = Math.abs(x) > Math.abs(y) ? Math.abs(x) : Math.abs(y);
        if (m > peak) peak = m;
      }
      power += (e / (2 * (end - o)) - power) * this.rms;
      const want = compress(powerDb(power), this.threshold, this.ratio);
      gr += (want - gr) * (want < gr ? this.at : this.rel);
      // what is held down for long comes back slowly, so that the level does not flutter
      held += (gr - held) * (gr < held ? this.rel : this.slow);
      const cut = Math.min(gr, held * 0.6);
      if (cut < low) low = cut;
      let to = toGain(cut + this.makeup) * mix + 1 - mix;
      if (transient) {
        fastEnv = peak > fastEnv ? peak : fastEnv + (peak - fastEnv) * this.fall;
        slowEnv += (peak - slowEnv) * (peak > slowEnv ? this.rise : this.fall);
        const edge = Math.min(16, Math.max(0, toDb((fastEnv + 1e-5) / (slowEnv + 1e-5))));
        to *= toGain(Math.max(-7, Math.min(6, edge * transient * 0.5)));
      }
      const d = (to - gain) / (end - o);
      for (let i = o; i < end; i++) {
        gain += d;
        l[i] *= gain;
        r[i] *= gain;
      }
      gain = to;
    }
    this.pl = tiny(pl);
    this.pr = tiny(pr);
    this.power = tiny(power);
    this.gr = gr;
    this.held = held;
    this.gain = gain;
    this.fastEnv = tiny(fastEnv);
    this.slowEnv = tiny(slowEnv);
    this.reduction = low;
  }
}

const TYPES = ['clean', 'tape', 'tube'] as const;
/** Soft saturation at four times the sample rate, so that the new harmonics do not fold back as noise. */
export class Saturation {
  /** samples of delay; the same whether it is switched on or not */
  static readonly LATENCY = 52;
  private readonly side: { a: Half; b: Half; d: Half; e: Half; late: number; dcx: number; dcy: number }[];
  private readonly two = new Float64Array(BLOCK * 2);
  private readonly four = new Float64Array(BLOCK * 4);
  private readonly wl = new Float64Array(BLOCK);
  private readonly wr = new Float64Array(BLOCK);
  private readonly dry = [new Float64Array(64), new Float64Array(64)];
  private at = 0;
  private readonly pre: Filter;
  private readonly post: Filter;
  private readonly dc: number;
  private type: (typeof TYPES)[number] = 'clean';
  private drive = 1;
  private goalDrive = 1;
  private wet = 0;
  private goalWet = 0;

  constructor(private readonly sr: number) {
    this.side = [0, 1].map(() => ({
      a: new Half(24, 8),
      b: new Half(5, 7),
      d: new Half(5, 7),
      e: new Half(24, 8),
      late: 0,
      dcx: 0,
      dcy: 0,
    }));
    this.pre = new Filter('highshelf', sr);
    this.post = new Filter('highshelf', sr);
    this.dc = 1 - (2 * Math.PI * 4) / sr;
  }
  set(p: Params, on: boolean, jump = false): void {
    const t = s(p, 'type', 'clean');
    this.type = TYPES.find((x) => x === t) ?? 'clean';
    this.goalDrive = toGain(n(p, 'drive', 3));
    this.goalWet = on ? n(p, 'mix', 100) / 100 : 0;
    // tape gives way to loud highs first: they are raised in front of it and lowered again behind it
    const lift = this.type === 'tape' ? 5 : 0;
    this.pre.set(3500, lift, Math.SQRT1_2, jump);
    this.post.set(3500, -lift, Math.SQRT1_2, jump);
    if (jump) {
      this.drive = this.goalDrive;
      this.wet = this.goalWet;
    }
  }
  run(l: Float64Array, r: Float64Array, count: number): void {
    const step = 1 - Math.exp(-count / (0.015 * this.sr));
    const wet0 = this.wet;
    this.wet += (this.goalWet - this.wet) * step;
    if (Math.abs(this.goalWet - this.wet) < 1e-4) this.wet = this.goalWet;
    const drive0 = this.drive;
    this.drive += (this.goalDrive - this.drive) * step;
    if (Math.abs(this.goalDrive - this.drive) < 1e-5) this.drive = this.goalDrive;
    const active = wet0 > 0 || this.wet > 0;
    const { wl, wr } = this;
    if (active) {
      for (let i = 0; i < count; i++) {
        wl[i] = l[i];
        wr[i] = r[i];
      }
      this.pre.run(wl, wr, count);
      this.color(wl, this.side[0], count, drive0, this.drive);
      this.color(wr, this.side[1], count, drive0, this.drive);
      this.post.run(wl, wr, count);
    }
    const d = (this.wet - wet0) / count;
    const L = Saturation.LATENCY;
    const [dl, dr] = this.dry;
    let at = this.at;
    let w = wet0;
    for (let i = 0; i < count; i++) {
      dl[at] = l[i];
      dr[at] = r[i];
      const o = (at - L) & 63;
      w += d;
      const x = dl[o];
      const y = dr[o];
      l[i] = active ? x + (wl[i] - x) * w : x;
      r[i] = active ? y + (wr[i] - y) * w : y;
      at = (at + 1) & 63;
    }
    this.at = at;
  }
  private color(x: Float64Array, c: (typeof this.side)[number], count: number, from: number, to: number): void {
    const { two, four, type } = this;
    c.a.up(x, count, two);
    c.b.up(two, count * 2, four);
    const m = count * 4;
    const d = (to - from) / m;
    let k = from;
    if (type === 'clean') {
      for (let i = 0; i < m; i++) {
        k += d;
        const u = four[i] * k;
        const q = u * u;
        four[i] = u / (Math.sqrt(Math.sqrt(1 + q * q)) * k);
      }
    } else {
      // a little off centre: even harmonics next to the odd ones
      const b = type === 'tape' ? 0.12 : 0.38;
      const f0 = b / Math.sqrt(1 + b * b);
      const slope = Math.pow(1 + b * b, 1.5);
      for (let i = 0; i < m; i++) {
        k += d;
        const u = four[i] * k + b;
        four[i] = ((u / Math.sqrt(1 + u * u) - f0) * slope) / k;
      }
    }
    c.d.down(four, count * 2, two);
    // one more sample at the double rate makes the whole delay a round number
    let late = c.late;
    for (let i = 0; i < count * 2; i++) {
      const v = two[i];
      two[i] = late;
      late = v;
    }
    c.late = late;
    c.e.down(two, count, x);
    if (type !== 'clean') {
      let { dcx, dcy } = c;
      for (let i = 0; i < count; i++) {
        const v = x[i];
        dcy = v - dcx + this.dc * dcy;
        dcx = v;
        x[i] = dcy;
      }
      c.dcx = dcx;
      c.dcy = tiny(dcy);
    }
  }
}

/** a delay whose sound comes out scattered in time but not coloured */
class Scatter {
  private readonly buf: Float64Array;
  private i = 0;
  constructor(
    length: number,
    private readonly g: number,
  ) {
    this.buf = new Float64Array(length);
  }
  clear(): void {
    this.buf.fill(0);
  }
  run(x: number): number {
    const b = this.buf;
    const d = b[this.i];
    const v = x + d * this.g;
    b[this.i] = v;
    if (++this.i === b.length) this.i = 0;
    return d - v * this.g;
  }
}
const LINES = [23.1, 27.7, 31.3, 37.9, 41.1, 47.3, 53.9, 61.7];
/** A small, even room without low notes: eight delays that feed each other. */
class Space {
  private readonly lines: Float64Array[];
  private readonly at = new Int32Array(8);
  private readonly fb = new Float64Array(8);
  private readonly damp = new Float64Array(8);
  private readonly out = new Float64Array(8);
  private readonly inL: Scatter[];
  private readonly inR: Scatter[];
  private readonly pre: Float64Array;
  private readonly pre2: Float64Array;
  private p = 0;
  private hl = 0;
  private hr = 0;
  private readonly hp: number;
  private readonly soft: number;
  constructor(private readonly sr: number) {
    const len = (ms: number): number => Math.max(1, Math.round((ms / 1000) * sr));
    this.lines = LINES.map((ms) => new Float64Array(len(ms)));
    this.inL = [4.7, 3.6, 1.7].map((ms) => new Scatter(len(ms), 0.6));
    this.inR = [5.1, 3.1, 2.1].map((ms) => new Scatter(len(ms), 0.6));
    this.pre = new Float64Array(len(14));
    this.pre2 = new Float64Array(len(14));
    this.hp = 1 - Math.exp((-2 * Math.PI * 320) / sr);
    this.soft = Math.exp((-2 * Math.PI * 6500) / sr);
  }
  set(decay: number): void {
    this.lines.forEach((x, i) => (this.fb[i] = Math.pow(10, (-3 * x.length) / (Math.max(0.1, decay) * this.sr))));
  }
  clear(): void {
    for (const x of [...this.lines, this.pre, this.pre2, this.damp]) x.fill(0);
    for (const x of [...this.inL, ...this.inR]) x.clear();
    this.hl = this.hr = 0;
  }
  /** adds the room to the sound */
  run(l: Float64Array, r: Float64Array, count: number, from: number, to: number): void {
    const { lines, at, fb, damp, out, inL, inR, pre, pre2, hp, soft } = this;
    const d = (to - from) / count;
    let g = from;
    for (let i = 0; i < count; i++) {
      const x = l[i];
      const y = r[i];
      this.hl += (x - this.hl) * hp;
      this.hr += (y - this.hr) * hp;
      let a = pre[this.p];
      let b = pre2[this.p];
      pre[this.p] = x - this.hl;
      pre2[this.p] = y - this.hr;
      if (++this.p === pre.length) this.p = 0;
      for (let k = 0; k < 3; k++) {
        a = inL[k].run(a);
        b = inR[k].run(b);
      }
      let sum = 0;
      for (let k = 0; k < 8; k++) {
        const v = lines[k][at[k]] * fb[k];
        damp[k] = v + (damp[k] - v) * soft;
        out[k] = damp[k];
        sum += damp[k];
      }
      sum *= 0.25;
      for (let k = 0; k < 8; k++) {
        lines[k][at[k]] = out[k] - sum + (k & 1 ? b : a) * 0.5;
        if (++at[k] === lines[k].length) at[k] = 0;
      }
      g += d;
      l[i] = x + (out[0] - out[2] + out[4] - out[6]) * g;
      r[i] = y + (out[1] - out[3] + out[5] - out[7]) * g;
    }
    this.hl = tiny(this.hl);
    this.hr = tiny(this.hr);
    for (let k = 0; k < 8; k++) damp[k] = tiny(damp[k]);
  }
}

/** How wide the music stands: bass in the middle, highs further out, some of the middle spread, and a hint of a room. */
export class Imager extends Unit {
  private readonly m = new Float64Array(BLOCK);
  private readonly d = new Float64Array(BLOCK);
  private readonly t = new Float64Array(BLOCK);
  private readonly mono: Filter;
  private readonly air: Filter;
  private readonly body: Filter;
  private readonly scatter: Scatter[];
  private readonly space: Space;
  private monoOn = false;
  private width = 1;
  private goalWidth = 1;
  private spread = 0;
  private goalSpread = 0;
  private wet = 0;
  private goalWet = 0;
  private pm = 0;
  private ps = 0;
  private po = 0;
  private hold = 1;
  private readonly slow: number;

  constructor(sr: number) {
    super(sr);
    this.mono = new Filter('highpass', sr);
    this.air = new Filter('highshelf', sr);
    this.body = new Filter('highpass', sr);
    this.body.set(350, 0, Math.SQRT1_2, true);
    this.scatter = [7.9, 5.3, 3.1, 1.9].map((ms) => new Scatter(Math.round((ms / 1000) * sr), 0.55));
    this.space = new Space(sr);
    this.slow = 1 - Math.exp(-BLOCK / (0.4 * sr));
  }
  set(p: Params, jump = false): void {
    this.goalWidth = n(p, 'width', 100) / 100;
    const high = Math.max(0.25, n(p, 'high', 100) / 100);
    this.air.set(4000, 20 * Math.log10(high), 0.6, jump);
    const mono = n(p, 'mono', 20);
    this.monoOn = mono > 20.5;
    this.mono.set(this.monoOn ? mono : 5, 0, Math.SQRT1_2, jump);
    this.goalSpread = (n(p, 'spread') / 100) * 0.7;
    // 100 % would be as loud as the music itself
    this.goalWet = Math.pow(n(p, 'space') / 100, 1.2) * 0.75;
    this.space.set(n(p, 'decay', 1.2));
    if (jump) {
      this.width = this.goalWidth;
      this.spread = this.goalSpread;
      this.wet = this.goalWet;
    }
  }
  protected clear(): void {
    for (const x of [this.mono, this.air, this.body, this.space, ...this.scatter]) x.clear();
    this.pm = this.ps = this.po = 0;
    this.hold = 1;
  }
  protected work(l: Float64Array, r: Float64Array, count: number): void {
    const { m, d, t } = this;
    const step = 1 - Math.exp(-count / (0.02 * this.sr));
    let em = 0;
    let es = 0;
    for (let i = 0; i < count; i++) {
      m[i] = (l[i] + r[i]) * 0.5;
      d[i] = (l[i] - r[i]) * 0.5;
      em += m[i] * m[i];
      es += d[i] * d[i];
    }
    this.mono.run1(d, count);
    this.air.run1(d, count);
    const w0 = this.width;
    this.width += (this.goalWidth - w0) * step;
    const s0 = this.spread;
    this.spread += (this.goalSpread - s0) * step;
    if (Math.abs(this.spread - this.goalSpread) < 1e-4) this.spread = this.goalSpread;
    const dw = (this.width - w0) / count;
    let w = w0;
    for (let i = 0; i < count; i++) {
      w += dw;
      d[i] *= w;
    }
    if (s0 > 0 || this.spread > 0) {
      for (let i = 0; i < count; i++) t[i] = m[i];
      this.body.run1(t, count);
      const [a, b, c, e] = this.scatter;
      const ds = (this.spread - s0) / count;
      let k = s0;
      for (let i = 0; i < count; i++) {
        k += ds;
        d[i] += e.run(c.run(b.run(a.run(t[i])))) * k;
      }
    }
    // sides that outweigh the middle vanish on a single speaker: never let widening get there
    let eo = 0;
    for (let i = 0; i < count; i++) eo += d[i] * d[i];
    this.pm += (em / count - this.pm) * this.slow;
    this.ps += (es / count - this.ps) * this.slow;
    this.po += (eo / count - this.po) * this.slow;
    const most = Math.max(this.pm * 0.8, this.ps);
    const h0 = this.hold;
    const h = this.po > most && this.po > 1e-12 ? Math.sqrt(most / this.po) : 1;
    this.hold += (h - h0) * this.slow;
    const dh = (this.hold - h0) / count;
    let q = h0;
    for (let i = 0; i < count; i++) {
      q += dh;
      const x = d[i] * q;
      l[i] = m[i] + x;
      r[i] = m[i] - x;
    }
    const wet0 = this.wet;
    this.wet += (this.goalWet - wet0) * step;
    if (Math.abs(this.wet - this.goalWet) < 1e-5) this.wet = this.goalWet;
    if (wet0 > 0 || this.wet > 0) this.space.run(l, r, count, wet0, this.wet);
    this.pm = tiny(this.pm);
    this.ps = tiny(this.ps);
    this.po = tiny(this.po);
  }
}

/** Adds harmonics made from the highs that are there already, as loud as those highs are at that moment. */
export class Exciter {
  /** samples of delay; the same whether it is switched on or not */
  static readonly LATENCY = 15;
  private readonly pick: Filter;
  private readonly clean: Filter;
  private readonly up: Half[];
  private readonly down: Half[];
  private readonly hl = new Float64Array(BLOCK);
  private readonly hr = new Float64Array(BLOCK);
  private readonly two = new Float64Array(BLOCK * 2);
  private readonly env = new Float64Array(2);
  /** second and fourth moment of the shaped sound: how much of itself the cube of it still holds */
  private readonly m2 = new Float64Array(2).fill(0.1);
  private readonly m4 = new Float64Array(2).fill(0.03);
  private readonly dry = [new Float64Array(16), new Float64Array(16)];
  private at = 0;
  private amount = 0;
  private goal = 0;
  private readonly rise: number;
  private readonly fall: number;
  private readonly even: number;

  constructor(private readonly sr: number) {
    this.pick = new Filter('highpass', sr);
    this.clean = new Filter('highpass', sr);
    this.up = [new Half(8, 6), new Half(8, 6)];
    this.down = [new Half(8, 6), new Half(8, 6)];
    this.rise = cover(0.8, sr);
    this.fall = cover(25, sr);
    this.even = 1 - Math.exp(-BLOCK / (0.03 * sr));
  }
  set(p: Params, on: boolean, jump = false): void {
    const f = n(p, 'freq', 5000);
    this.pick.set(f, 0, Math.SQRT1_2, jump);
    this.clean.set(f * 1.15, 0, Math.SQRT1_2, jump);
    // gentle at first, and clearly heard at the end of the knob
    const a = n(p, 'amount') / 100;
    this.goal = on ? a * (0.9 + 2.1 * a * a) : 0;
    if (jump) this.amount = this.goal;
  }
  run(l: Float64Array, r: Float64Array, count: number): void {
    const from = this.amount;
    this.amount += (this.goal - from) * (1 - Math.exp(-count / (0.02 * this.sr)));
    if (Math.abs(this.amount - this.goal) < 1e-4) this.amount = this.goal;
    const active = from > 0 || this.amount > 0;
    const { hl, hr } = this;
    if (active) {
      for (let i = 0; i < count; i++) {
        hl[i] = l[i];
        hr[i] = r[i];
      }
      this.pick.run(hl, hr, count);
      this.shape(hl, 0, count);
      this.shape(hr, 1, count);
      this.clean.run(hl, hr, count);
    }
    const [dl, dr] = this.dry;
    const d = (this.amount - from) / count;
    let a = from;
    let at = this.at;
    for (let i = 0; i < count; i++) {
      dl[at] = l[i];
      dr[at] = r[i];
      at = (at + 1) & 15;
      a += d;
      // the slot that is written next holds the sample from 15 steps ago
      l[i] = active ? dl[at] + hl[i] * a : dl[at];
      r[i] = active ? dr[at] + hr[i] * a : dr[at];
    }
    this.at = at;
  }
  private shape(x: Float64Array, c: number, count: number): void {
    const { two, m2, m4 } = this;
    this.up[c].up(x, count, two);
    let env = this.env[c];
    const own = m4[c] / m2[c];
    let s2 = 0;
    let s4 = 0;
    for (let o = 0; o < count * 2; o += CTRL * 2) {
      const end = Math.min(count * 2, o + CTRL * 2);
      let peak = 0;
      for (let i = o; i < end; i++) {
        const a = Math.abs(two[i]);
        if (a > peak) peak = a;
      }
      const to = env + (peak - env) * (peak > env ? this.rise : this.fall);
      const d = (to - env) / (end - o);
      for (let i = o; i < end; i++) {
        env += d;
        const e = env + 1e-7;
        const u = two[i] / e;
        const v = u > 1.5 ? 1.5 : u < -1.5 ? -1.5 : u;
        const q = v * v;
        s2 += q;
        s4 += q * q;
        // second and third harmonic only, so nothing lands beyond the doubled rate, and nothing of the sound itself,
        // which would come late and take something away from it
        two[i] = e * (0.55 * q + 0.8 * v * (q - own));
      }
      env = to;
    }
    this.env[c] = tiny(env);
    m2[c] += (s2 / (count * 2) + 1e-6 - m2[c]) * this.even;
    m4[c] += (s4 / (count * 2) + 1e-6 - m4[c]) * this.even;
    this.down[c].down(two, count, x);
  }
}
