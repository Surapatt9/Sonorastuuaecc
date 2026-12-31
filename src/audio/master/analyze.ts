import { SILENCE_LUFS, type SoundReport } from '@/model/mastering';
import { Fft } from '../dsp/fft';
import { kFilter } from '../dsp/loudness';
import { TruePeak } from './limiter';
import { THIRDS } from './tone';

/**
 * Measures a piece of music in one pass: loudness as in ITU-R BS.1770 and EBU R128, loudness range as in EBU Tech 3342,
 * true peak, dynamic range, stereo image and the level of every third of an octave. Nothing is estimated from the name
 * or the length of a file; every number comes from the samples that were pushed in.
 */

const lufsOf = (e: number): number => (e > 1e-14 ? -0.691 + 10 * Math.log10(e) : -Infinity);
const energyOf = (lufs: number): number => 10 ** ((lufs + 0.691) / 10);
const dB = (g: number): number => (g > 1e-7 ? 20 * Math.log10(g) : -140);
const pdB = (p: number): number => (p > 1e-14 ? 10 * Math.log10(p) : -140);
const round = (v: number, d = 2): number => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : v);

/** Loudness of a stream in steps of a tenth of a second. */
export class LoudnessMeter {
  private readonly c: Float64Array;
  private readonly s = new Float64Array(8);
  private readonly hop: number;
  private filled = 0;
  private acc = 0;
  /** energy of each finished tenth of a second, both channels together */
  readonly hops: number[] = [];

  constructor(sr: number) {
    this.c = kFilter(sr);
    this.hop = Math.round(sr / 10);
  }
  push(l: ArrayLike<number>, r: ArrayLike<number>, from: number, to: number): void {
    let i = from;
    while (i < to) {
      const end = Math.min(to, i + this.hop - this.filled);
      this.acc += this.side(l, i, end, 0) + this.side(r, i, end, 4);
      this.filled += end - i;
      i = end;
      if (this.filled === this.hop) {
        this.hops.push(this.acc / this.hop);
        this.acc = 0;
        this.filled = 0;
      }
    }
  }
  private side(x: ArrayLike<number>, from: number, to: number, o: number): number {
    const [b0, b1, b2, a1, a2, h1, h2] = this.c;
    const { s } = this;
    let p = s[o];
    let q = s[o + 1];
    let u = s[o + 2];
    let v = s[o + 3];
    let sum = 0;
    for (let i = from; i < to; i++) {
      const w = x[i] - a1 * p - a2 * q;
      const y = b0 * w + b1 * p + b2 * q;
      q = p;
      p = w;
      const t = y - h1 * u - h2 * v;
      const z = t - 2 * u + v;
      v = u;
      u = t;
      sum += z * z;
    }
    s[o] = p;
    s[o + 1] = q;
    s[o + 2] = u;
    s[o + 3] = v;
    return sum;
  }
  /** energy of every window of `n` tenths of a second */
  windows(n: number): number[] {
    const { hops } = this;
    const out: number[] = [];
    let sum = 0;
    for (let i = 0; i < hops.length; i++) {
      sum += hops[i];
      if (i >= n) sum -= hops[i - n];
      if (i >= n - 1) out.push(Math.max(0, sum) / n);
    }
    // something shorter than one window is measured as it is
    if (!out.length && hops.length) out.push(sum / hops.length);
    return out;
  }
  integrated(): number {
    const loud = this.windows(4).filter((e) => e > energyOf(-70));
    if (!loud.length) return -Infinity;
    const gate = mean(loud) / 10;
    return lufsOf(mean(loud.filter((e) => e >= gate)));
  }
}
const mean = (a: readonly number[]): number => a.reduce((n, v) => n + v, 0) / Math.max(1, a.length);

/** loudness of a whole buffer */
export function loudnessOf(l: ArrayLike<number>, r: ArrayLike<number>, sr: number): number {
  const m = new LoudnessMeter(sr);
  m.push(l, r, 0, l.length);
  return m.integrated();
}

/** samples in a row at full scale that count as one place where the sound was cut off */
const RUN = 3;
const FULL = 0.99985;

export class Analyzer {
  readonly loudness: LoudnessMeter;
  private readonly peaks = [new TruePeak(), new TruePeak()];
  private frames = 0;
  private ll = 0;
  private rr = 0;
  private lr = 0;
  private readonly runs = [0, 0];
  private clipped = 0;
  /** blocks of three seconds for the dynamic range: mean square and peak of each channel */
  private readonly block: number;
  private inBlock = 0;
  private readonly sq = [0, 0];
  private readonly top = [0, 0];
  private readonly blocks: { sq: number[]; top: number[] } = { sq: [], top: [] };
  /** spectrum */
  private readonly size: number;
  private readonly step: number;
  private readonly fft: Fft;
  private readonly win: Float64Array;
  private readonly bufL: Float64Array;
  private readonly bufR: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private fill = 0;
  private readonly edges: Float64Array;
  /** for each frame its energy, then the level of the middle and of the sides for all bands */
  private readonly frameData: Float32Array[] = [];

  /** `length` in samples, when it is known: short pieces are looked at more closely */
  constructor(
    private readonly sr: number,
    length = 0,
  ) {
    this.loudness = new LoudnessMeter(sr);
    this.block = Math.round(sr * 3);
    this.size = sr > 60000 ? 32768 : 16384;
    this.step = length > sr * 60 ? this.size : this.size / 2;
    this.fft = new Fft(this.size);
    this.win = Float64Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size));
    this.bufL = new Float64Array(this.size);
    this.bufR = new Float64Array(this.size);
    this.re = new Float64Array(this.size);
    this.im = new Float64Array(this.size);
    // edges of the bands in bins
    this.edges = Float64Array.from({ length: THIRDS.length + 1 }, (_, i) => (20 * 2 ** ((i - 0.5) / 3) * this.size) / sr);
  }

  push(l: ArrayLike<number>, r: ArrayLike<number>, from: number, to: number): void {
    this.loudness.push(l, r, from, to);
    this.peaks[0].push(l, from, to);
    this.peaks[1].push(r, from, to);
    this.levels(l, r, from, to);
    const { bufL, bufR, size, step } = this;
    for (let i = from; i < to;) {
      const n = Math.min(to - i, size - this.fill);
      for (let k = 0; k < n; k++) {
        bufL[this.fill + k] = l[i + k];
        bufR[this.fill + k] = r[i + k];
      }
      this.fill += n;
      i += n;
      if (this.fill === size) {
        this.spectrum();
        bufL.copyWithin(0, step);
        bufR.copyWithin(0, step);
        this.fill = size - step;
      }
    }
    this.frames += to - from;
  }

  private levels(l: ArrayLike<number>, r: ArrayLike<number>, from: number, to: number): void {
    const { sq, top, runs } = this;
    for (let i = from; i < to;) {
      const end = Math.min(to, i + this.block - this.inBlock);
      this.inBlock += end - i;
      let ll = 0;
      let rr = 0;
      let lr = 0;
      let [tl, tr] = top;
      let [cl, cr] = runs;
      for (; i < end; i++) {
        const x = l[i];
        const y = r[i];
        ll += x * x;
        rr += y * y;
        lr += x * y;
        const a = x < 0 ? -x : x;
        const b = y < 0 ? -y : y;
        if (a > tl) tl = a;
        if (b > tr) tr = b;
        if (a >= FULL) {
          if (++cl === RUN) this.clipped++;
        } else cl = 0;
        if (b >= FULL) {
          if (++cr === RUN) this.clipped++;
        } else cr = 0;
      }
      runs[0] = cl;
      runs[1] = cr;
      top[0] = tl;
      top[1] = tr;
      sq[0] += ll;
      sq[1] += rr;
      this.ll += ll;
      this.rr += rr;
      this.lr += lr;
      if (this.inBlock === this.block) this.endBlock();
    }
  }
  private endBlock(): void {
    const { sq, top, blocks } = this;
    for (const c of [0, 1]) {
      blocks.sq.push(sq[c] / this.inBlock);
      blocks.top.push(top[c]);
      sq[c] = 0;
      top[c] = 0;
    }
    this.inBlock = 0;
  }

  private spectrum(): void {
    const { size: N, re, im, win, bufL, bufR, edges } = this;
    for (let i = 0; i < N; i++) {
      re[i] = bufL[i] * win[i];
      im[i] = bufR[i] * win[i];
    }
    this.fft.forward(re, im);
    const bands = THIRDS.length;
    const out = new Float32Array(1 + bands * 2);
    // 1/N for the transform, 8/3 for the energy the window takes away, 2 for the mirrored half
    const scale = ((8 / 3) * 2) / (N * N);
    const last = Math.min(N / 2 - 1, Math.floor(edges[bands] + 0.5));
    let band = 0;
    let all = 0;
    for (let k = Math.max(1, Math.floor(edges[0] + 0.5)); k <= last; k++) {
      const a = re[k];
      const b = im[k];
      const c = re[N - k];
      const d = im[N - k];
      // two real signals in one transform: left is the even part, right the odd one
      const lr = (a + c) / 2;
      const li = (b - d) / 2;
      const rr = (b + d) / 2;
      const ri = (c - a) / 2;
      const m = (((lr + rr) ** 2 + (li + ri) ** 2) / 4) * scale;
      const s = (((lr - rr) ** 2 + (li - ri) ** 2) / 4) * scale;
      all += m + s;
      // a bin that reaches into two bands is shared out between them
      const lo = k - 0.5;
      const hi = k + 0.5;
      while (band < bands && edges[band + 1] <= lo) band++;
      for (let q = band; q < bands && edges[q] < hi; q++) {
        const part = Math.min(hi, edges[q + 1]) - Math.max(lo, edges[q]);
        if (part <= 0) continue;
        out[1 + q] += m * part;
        out[1 + bands + q] += s * part;
      }
    }
    out[0] = all;
    this.frameData.push(out);
  }

  /** a share between 0 and 1 of the third-of-an-octave levels that lies below, between and above the two edges */
  report(): SoundReport {
    for (const p of this.peaks) p.finish();
    if (!this.frameData.length && this.fill) {
      this.bufL.fill(0, this.fill);
      this.bufR.fill(0, this.fill);
      this.spectrum();
      // the rest of the window was empty
      const rest = this.size / this.fill;
      const f = this.frameData[0];
      for (let i = 0; i < f.length; i++) f[i] *= rest;
    }
    if (!this.blocks.sq.length && this.inBlock) this.endBlock();
    const lufs = this.loudness.integrated();
    const short = this.loudness.windows(30);
    const { spectrum, sides, energy } = this.average();
    const total = energy.reduce((n, e) => n + e, 0) || 1;
    const share = (a: number, b: number): number =>
      round(pdB(energy.reduce((n, e, i) => n + (THIRDS[i] >= a && THIRDS[i] < b ? e : 0), 0) / total), 1);
    const mid = this.ll + this.rr + 2 * this.lr;
    const side = this.ll + this.rr - 2 * this.lr;
    const both = Math.sqrt(this.ll * this.rr);
    return {
      seconds: round(this.frames / this.sr, 3),
      lufs: round(Math.max(SILENCE_LUFS, lufs)),
      shortMax: round(Math.max(SILENCE_LUFS, lufsOf(Math.max(0, ...pickMax(short))))),
      lra: round(range(short), 1),
      truePeak: round(dB(Math.max(this.peaks[0].true, this.peaks[1].true))),
      peak: round(dB(Math.max(this.peaks[0].sample, this.peaks[1].sample))),
      clipped: this.clipped,
      dr: round(this.dynamicRange(), 1),
      width: round(mid > 1e-9 ? Math.min(400, 100 * Math.sqrt(Math.max(0, side) / mid)) : side > 1e-9 ? 400 : 0, 1),
      correlation: round(both > 1e-9 ? Math.max(-1, Math.min(1, this.lr / both)) : 1),
      spectrum: spectrum.map((v) => round(v, 1)),
      sides: sides.map((v) => round(v, 0)),
      low: share(0, 200),
      mid: share(200, 4000),
      high: share(4000, 1e6),
    };
  }

  /** the average of the parts that are really playing: silence would only make everything look quieter */
  private average(): { spectrum: number[]; sides: number[]; energy: number[] } {
    const bands = THIRDS.length;
    const loud = this.frameData.filter((f) => f[0] > 1e-9);
    const gate = mean(loud.map((f) => f[0])) / 10;
    const used = loud.filter((f) => f[0] >= gate);
    const m = new Float64Array(bands);
    const s = new Float64Array(bands);
    for (const f of used)
      for (let q = 0; q < bands; q++) {
        m[q] += f[1 + q];
        s[q] += f[1 + bands + q];
      }
    const n = Math.max(1, used.length);
    const energy = Array.from({ length: bands }, (_, q) => (m[q] + s[q]) / n);
    return {
      energy,
      spectrum: energy.map(pdB),
      sides: Array.from({ length: bands }, (_, q) => (m[q] > 1e-12 ? Math.min(400, 100 * Math.sqrt(s[q] / m[q])) : 0)),
    };
  }

  /** distance between the loudest fifth of the music and its second highest peak, average of both channels */
  private dynamicRange(): number {
    const { sq, top } = this.blocks;
    const each = [0, 1].map((c) => {
      const e = sq.filter((_, i) => i % 2 === c).sort((a, b) => b - a);
      const p = top.filter((_, i) => i % 2 === c).sort((a, b) => b - a);
      if (!e.length || !(p[0] > 1e-6)) return NaN;
      const n = Math.max(1, Math.round(e.length * 0.2));
      const rms = Math.sqrt(2 * mean(e.slice(0, n)));
      return dB((p[1] ?? p[0]) / rms);
    });
    const ok = each.filter((v) => Number.isFinite(v));
    return ok.length ? Math.max(0, mean(ok)) : 0;
  }
}

/** a list of any length can not be spread into Math.max */
const pickMax = (a: readonly number[]): number[] => [a.reduce((m, v) => (v > m ? v : m), 0)];

/** EBU Tech 3342: from the quiet tenth to the loudest twentieth of the three-second windows */
function range(windows: readonly number[]): number {
  const loud = windows.filter((e) => e >= energyOf(-70));
  if (!loud.length) return 0;
  const gate = mean(loud) / 100;
  const v = loud.filter((e) => e >= gate).sort((a, b) => a - b);
  const at = (p: number): number => lufsOf(v[Math.round((v.length - 1) * p)]);
  return Math.max(0, at(0.95) - at(0.1));
}

/** the whole of a buffer at once */
export function analyze(l: ArrayLike<number>, r: ArrayLike<number>, sr: number): SoundReport {
  const a = new Analyzer(sr, l.length);
  a.push(l, r, 0, l.length);
  return a.report();
}
