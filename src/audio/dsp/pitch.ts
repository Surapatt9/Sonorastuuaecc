import { Fft } from './fft';

/** What one voice of the shifter does to the sound. */
export interface Shift {
  /** 2 = an octave up */
  ratio: number;
  /** size of the throat or body: above 1 brighter and smaller, below 1 darker and bigger */
  formant: number;
  /** keep the character of the voice where it is while the pitch moves */
  preserve: boolean;
}

const TAU = Math.PI * 2;
const TAPS = 8;
const PHASES = 512;
/** points of the coarse spectrum the character of a sound is read from */
const COARSE = 512;
export const MAX_SHIFT = 36;

let sinc: Float64Array | null = null;
/** windowed sinc for reading between samples */
function sincTable(): Float64Array {
  if (sinc) return sinc;
  sinc = new Float64Array((PHASES + 1) * TAPS);
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0;
    for (let i = 0; i < TAPS; i++) {
      const x = i - (TAPS / 2 - 1) - p / PHASES;
      const w = Math.abs(x) < TAPS / 2 ? 0.5 + 0.5 * Math.cos((TAU * x) / TAPS) : 0;
      const v = (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w;
      sinc[p * TAPS + i] = v;
      sum += v;
    }
    for (let i = 0; i < TAPS; i++) sinc[p * TAPS + i] /= sum;
  }
  return sinc;
}

class ShiftVoice {
  /** what every bin was turned by in the last frame, so that partials run on without a seam */
  readonly turn: Float64Array;
  readonly out: Float64Array[];
  readonly norm: Float64Array;
  constructor(size: number) {
    this.turn = new Float64Array(size / 2 + 1);
    this.out = [new Float64Array(size), new Float64Array(size)];
    this.norm = new Float64Array(size);
  }
}

/**
 * Moves pitch without changing speed: a phase vocoder whose frames are read faster or slower. Partials are followed
 * from frame to frame and everything around a partial turns with it, which keeps voices and chords free of the usual
 * phasiness. One analysis serves any number of voices. Works on whole chords; `size` trades bass detail for delay.
 */
export class SpectralShifter {
  /** samples the sound is late */
  readonly latency: number;
  private readonly fft: Fft;
  private readonly coarse = new Fft(COARSE * 2);
  private readonly win: Float64Array;
  private readonly input: Float64Array[];
  private readonly voices: ShiftVoice[];
  /** position in the rings */
  private pos = 0;
  private wait = 0;
  private quiet = 0;
  private lastHop = 0;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  /** left and right spectrum of this frame and the last one: re L, im L, re R, im R */
  private now: Float64Array[];
  private before: Float64Array[];
  private energy: Float64Array;
  private lastEnergy: Float64Array;
  private readonly yr: Float64Array;
  private readonly yi: Float64Array;
  private readonly peaks: Int32Array;
  private readonly edges: Int32Array;
  private readonly envelope = new Float64Array(COARSE + 1);
  private readonly cr = new Float64Array(COARSE * 2);
  private readonly ci = new Float64Array(COARSE * 2);
  /** what the outline does to every bin of the voice at hand */
  private readonly gains: Float64Array;
  private readonly logs = new Float64Array(COARSE + 1);
  private readonly table = sincTable();
  private readonly gaps = new Float64Array(24);
  /** usual distance between two partials, in bins */
  private gap = 8;
  /** bins of the partials that count */
  private readonly strong: Int32Array;
  private strongs = 0;

  constructor(
    readonly size: number,
    voices: number,
  ) {
    this.latency = size;
    this.fft = new Fft(size);
    this.win = new Float64Array(size + 1);
    for (let i = 0; i <= size; i++) this.win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / size);
    this.input = [new Float64Array(size), new Float64Array(size)];
    this.voices = Array.from({ length: voices }, () => new ShiftVoice(size));
    const half = size / 2 + 1;
    const spectra = (): Float64Array[] => Array.from({ length: 4 }, () => new Float64Array(half));
    this.now = spectra();
    this.before = spectra();
    this.energy = new Float64Array(half);
    this.lastEnergy = new Float64Array(half);
    this.re = new Float64Array(size);
    this.im = new Float64Array(size);
    this.yr = new Float64Array(size);
    this.yi = new Float64Array(size);
    this.peaks = new Int32Array(half);
    this.edges = new Int32Array(half + 1);
    this.strong = new Int32Array(half);
    this.gains = new Float64Array(half);
    this.quiet = size * 2;
  }

  /** `outs[v]` receives the left and right side of voice v; a voice without a shift is left alone */
  process(l: Float32Array | null, r: Float32Array | null, n: number, shifts: readonly (Shift | null)[], outs: Float32Array[][]): void {
    const { size, input } = this;
    const right = r ?? l;
    let done = 0;
    while (done < n) {
      if (this.wait <= 0) this.wait = this.frame(shifts);
      const m = Math.min(n - done, this.wait, size - this.pos);
      for (let i = 0; i < m; i++) {
        const p = this.pos + i;
        const a = l ? l[done + i] : 0;
        const b = right ? right[done + i] : 0;
        input[0][p] = a;
        input[1][p] = b;
        if (Math.abs(a) > 1e-7 || Math.abs(b) > 1e-7) this.quiet = 0;
        else this.quiet++;
      }
      for (let v = 0; v < this.voices.length; v++) {
        const { out, norm } = this.voices[v];
        const to = outs[v];
        for (let i = 0; i < m; i++) {
          const p = this.pos + i;
          const k = 1 / Math.max(0.2, norm[p]);
          to[0][done + i] = out[0][p] * k;
          to[1][done + i] = out[1][p] * k;
          out[0][p] = 0;
          out[1][p] = 0;
          norm[p] = 0;
        }
      }
      this.pos = (this.pos + m) % size;
      this.wait -= m;
      done += m;
    }
  }

  /** analyse the newest `size` samples and lay the shifted grains into the rings; returns the way to the next frame */
  private frame(shifts: readonly (Shift | null)[]): number {
    const { size, re, im, win, input, pos } = this;
    let top = 1;
    for (const s of shifts) if (s) top = Math.max(top, s.ratio);
    const hop = Math.max(32, Math.round(size / (4 * Math.min(4, top))));
    const ha = this.lastHop || hop;
    this.lastHop = hop;
    if (this.quiet > size) {
      // nothing has come in for a whole frame: start the next sound with a clean slate
      for (const v of this.voices) v.turn.fill(0);
      this.lastEnergy.fill(0);
      return hop;
    }
    for (let i = 0; i < size; i++) {
      const p = pos + i < size ? pos + i : pos + i - size;
      re[i] = input[0][p] * win[i];
      im[i] = input[1][p] * win[i];
    }
    this.fft.forward(re, im);
    const half = size / 2;
    const [lr, li, rr, ri] = this.now;
    const { energy, lastEnergy } = this;
    for (let k = 0; k <= half; k++) {
      const j = k ? size - k : 0;
      // both sides travel through one transform: the left as real, the right as imaginary part
      lr[k] = 0.5 * (re[k] + re[j]);
      li[k] = 0.5 * (im[k] - im[j]);
      rr[k] = 0.5 * (im[k] + im[j]);
      ri[k] = 0.5 * (re[j] - re[k]);
      energy[k] = lr[k] * lr[k] + li[k] * li[k] + rr[k] * rr[k] + ri[k] * ri[k];
    }
    const count = this.findPeaks();
    let shaped = false;
    for (const s of shifts) if (s && this.shapes(s)) shaped = true;
    if (shaped) {
      this.measureGap(count);
      this.readEnvelope();
    }
    for (let v = 0; v < this.voices.length; v++) {
      const s = shifts[v];
      if (s) this.voice(this.voices[v], s, count, ha);
    }
    [this.now, this.before] = [this.before, this.now];
    this.energy = lastEnergy;
    this.lastEnergy = energy;
    return hop;
  }

  private shapes(s: Shift): boolean {
    return Math.abs(s.formant - 1) > 1e-3 || (s.preserve && Math.abs(s.ratio - 1) > 1e-3);
  }

  private findPeaks(): number {
    const { energy: e, peaks, edges } = this;
    const last = this.size / 2;
    let count = 0;
    for (let k = 1; k < last; k++)
      if (e[k] > 1e-13 && e[k] > e[k - 1] && e[k] >= e[k + 1] && (k < 2 || e[k] > e[k - 2]) && (k > last - 2 || e[k] >= e[k + 2]))
        peaks[count++] = k;
    edges[0] = 0;
    for (let i = 1; i < count; i++) {
      // neighbours part at the quietest place between them
      let low = peaks[i - 1];
      for (let k = peaks[i - 1]; k <= peaks[i]; k++) if (e[k] < e[low]) low = k;
      edges[i] = low;
    }
    edges[count] = last + 1;
    return count;
  }

  /** how far apart the partials are: the outline may not be finer than that, or it would follow the partials themselves */
  private measureGap(count: number): void {
    const { peaks, energy, gaps, strong } = this;
    let loud = 0;
    for (let i = 0; i < count; i++) loud = Math.max(loud, energy[peaks[i]]);
    let n = 0;
    let last = 0;
    this.strongs = 0;
    for (let i = 0; i < count; i++) {
      const e = energy[peaks[i]];
      // the ripples a loud partial leaves on both sides are no partials
      if (e < loud * 1e-4 || e < (energy[peaks[i] - 3] ?? 0) || e < (energy[peaks[i] + 3] ?? 0)) continue;
      strong[this.strongs++] = peaks[i];
      const d = peaks[i] - last;
      last = peaks[i];
      if (n === gaps.length) continue;
      let j = n++;
      for (; j > 0 && gaps[j - 1] > d; j--) gaps[j] = gaps[j - 1];
      gaps[j] = d;
    }
    if (n) this.gap += 0.3 * (Math.min(this.size / 24, Math.max(3, gaps[n >> 1])) - this.gap);
  }

  /** the outline of the spectrum without its partials ("true envelope"), as natural logarithms on a coarse scale */
  private readEnvelope(): void {
    const { energy, logs, cr, ci, envelope, coarse } = this;
    const step = this.size / 2 / COARSE;
    let top = -99;
    for (let i = 0; i <= COARSE; i++) {
      let m = 1e-14;
      const a = Math.max(0, Math.round((i - 0.5) * step));
      const b = Math.min(this.size / 2, Math.round((i + 0.5) * step));
      for (let k = a; k <= b; k++) if (energy[k] > m) m = energy[k];
      logs[i] = 0.5 * Math.log(m);
      top = Math.max(top, logs[i]);
    }
    // the outline runs from partial to partial, not through the valleys between them; below the lowest one its level is
    // carried on, or deep harmonies would come out thin
    const { strong, strongs } = this;
    for (let j = 0; j < strongs; j++) {
      const b = Math.round(strong[j] / step);
      const lb = 0.5 * Math.log(energy[strong[j]]);
      const a = j ? Math.round(strong[j - 1] / step) : 0;
      const la = j ? 0.5 * Math.log(energy[strong[j - 1]]) : lb;
      for (let i = a; i <= b && i <= COARSE; i++) logs[i] = Math.max(logs[i], b > a ? la + ((lb - la) * (i - a)) / (b - a) : lb);
    }
    // cliffs of more than 55 dB would make the smooth outline swing past its edges
    for (let i = 0; i <= COARSE; i++) logs[i] = Math.max(logs[i], top - 6.3);
    envelope.fill(-1e9);
    const n = COARSE * 2;
    const cut = Math.min(COARSE * 0.8, this.size / (2 * this.gap));
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i <= COARSE; i++) {
        const v = Math.max(logs[i], envelope[i]);
        cr[i] = v;
        if (i && i < COARSE) cr[n - i] = v;
      }
      ci.fill(0);
      coarse.forward(cr, ci);
      for (let i = 0; i < n; i++) {
        const q = Math.min(i, n - i);
        const w = q >= cut ? 0 : q < cut * 0.6 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (q - cut * 0.6)) / (cut * 0.4));
        cr[i] *= w / n;
        ci[i] = 0;
      }
      coarse.inverse(cr, ci);
      for (let i = 0; i <= COARSE; i++) envelope[i] = cr[i];
    }
  }
  private outline(bin: number): number {
    const x = Math.min(COARSE - 1e-6, Math.max(0, (bin * COARSE) / (this.size / 2)));
    const i = x | 0;
    return this.envelope[i] + (this.envelope[i + 1] - this.envelope[i]) * (x - i);
  }

  private voice(v: ShiftVoice, s: Shift, count: number, ha: number): void {
    const { size, now, before, energy, lastEnergy, peaks, edges, yr, yi } = this;
    const { turn } = v;
    const half = size / 2;
    const { ratio } = s;
    const [lr, li, rr, ri] = now;
    const limit = Math.min(half, Math.floor(half / ratio) - 1);
    const shaped = this.shapes(s);
    // where in the original outline the gain for an output frequency is read
    const read = ratio / (s.formant * (s.preserve ? 1 : ratio));
    yr.fill(0);
    yi.fill(0);
    if (!count) turn.fill(0);
    // The outline of a sound with few partials says nothing about the places between them, and a whistle would vanish or
    // blare when it is moved there. Whatever the outline does to the colour, the frame stays as loud as it was.
    const { gains } = this;
    let hold = 1;
    if (shaped) {
      let was = 1e-20;
      let is = 1e-20;
      for (let k = 0; k <= limit; k++) {
        const g = Math.exp(Math.min(2.3, Math.max(-5, this.outline(k * read) - this.outline(k))));
        gains[k] = g;
        was += energy[k];
        is += energy[k] * g * g;
      }
      hold = Math.sqrt(was / is);
    }
    for (let i = 0; i < count; i++) {
      const p = peaks[i];
      const from = edges[i];
      const to = Math.min(edges[i + 1], half + 1);
      let angle = 0;
      // a sound that just began starts with its own phases: that keeps attacks sharp
      if (energy[p] < lastEnergy[p] * 40) {
        const louder = lr[p] * lr[p] + li[p] * li[p] >= rr[p] * rr[p] + ri[p] * ri[p] ? 0 : 2;
        const a = now[louder][p];
        const b = now[louder + 1][p];
        const c = before[louder][p];
        const d = before[louder + 1][p];
        const expected = (TAU * p * ha) / size;
        let dev = Math.atan2(b * c - a * d, a * c + b * d) - expected;
        dev -= TAU * Math.round(dev / TAU);
        angle = turn[p] + (expected + dev) * (ratio - 1);
        angle -= TAU * Math.round(angle / TAU);
      }
      const cs = Math.cos(angle);
      const sn = Math.sin(angle);
      for (let k = from; k < to; k++) {
        if (k > limit) break;
        const g = shaped ? gains[k] * hold : 1;
        const la = (lr[k] * cs - li[k] * sn) * g;
        const lb = (lr[k] * sn + li[k] * cs) * g;
        const ra = (rr[k] * cs - ri[k] * sn) * g;
        const rb = (rr[k] * sn + ri[k] * cs) * g;
        yr[k] = la - rb;
        yi[k] = lb + ra;
        if (k && k < half) {
          yr[size - k] = la + rb;
          yi[size - k] = ra - lb;
        }
      }
      for (let k = from; k < to; k++) turn[k] = angle;
    }
    this.fft.inverse(yr, yi);
    this.lay(v, ratio);
  }

  /** read the frame at the new speed around its middle and add it to the ring */
  private lay(v: ShiftVoice, ratio: number): void {
    const { size, win, yr, yi, pos, table } = this;
    const len = Math.min(size, Math.floor(size / ratio));
    const start = (size - len) / 2;
    const mid = size / 2;
    const [ol, or] = v.out;
    const k0 = Math.ceil(start);
    for (let j = k0; j < start + len; j++) {
      const u = (j - mid) * ratio + mid;
      const i = Math.floor(u);
      if (i < TAPS / 2 - 1 || i > size - TAPS / 2 - 1) continue;
      const row = Math.round((u - i) * PHASES) * TAPS;
      let a = 0;
      let b = 0;
      const first = i - (TAPS / 2 - 1);
      for (let t = 0; t < TAPS; t++) {
        const w = table[row + t];
        a += yr[first + t] * w;
        b += yi[first + t] * w;
      }
      const x = ((j - start) / len) * size;
      const xi = x | 0;
      const ws = win[xi] + (win[xi + 1] - win[xi]) * (x - xi);
      const ui = win[i] + (win[i + 1] - win[i]) * (u - i);
      const at = pos + j < size ? pos + j : pos + j - size;
      ol[at] += (a / size) * ws;
      or[at] += (b / size) * ws;
      v.norm[at] += ui * ws;
    }
  }
}

/** the dry signal, held back until the shifted one is ready */
export class HoldBack {
  private readonly buf: Float32Array[];
  private pos = 0;
  constructor(private readonly size: number) {
    this.buf = [new Float32Array(size), new Float32Array(size)];
  }
  process(l: Float32Array | null, r: Float32Array | null, n: number, ol: Float32Array, or: Float32Array): void {
    const [a, b] = this.buf;
    for (let i = 0; i < n; i++) {
      const p = this.pos;
      ol[i] = a[p];
      or[i] = b[p];
      a[p] = l ? l[i] : 0;
      b[p] = r ? r[i] : a[p];
      this.pos = p + 1 === this.size ? 0 : p + 1;
    }
  }
}

export const semitones = (st: number): number => Math.pow(2, Math.min(MAX_SHIFT, Math.max(-MAX_SHIFT, st)) / 12);
export type ShiftQuality = 'live' | 'balanced' | 'high';
/** frame length in samples for a quality setting; it is also the delay */
export const frameSize = (q: string, sr: number): number => (q === 'live' ? 1024 : q === 'high' ? 4096 : 2048) * (sr > 64000 ? 2 : 1);

export const PITCH_PARAMS = ['shift', 'formant', 'mix', 'level'] as const;
export type PitchValues = Record<(typeof PITCH_PARAMS)[number], number>;

/** Pitch shifter with dry/wet mix: `shift` and `formant` in semitones, `mix` 0–1, `level` as gain. */
export class PitchShifter {
  private readonly core: SpectralShifter;
  private readonly hold: HoldBack;
  private readonly wet: Float32Array[][];
  private readonly shift: Shift = { ratio: 1, formant: 1, preserve: true };
  private mix = -1;
  private level = 1;
  preserve = true;

  constructor(size: number, block = 128) {
    this.core = new SpectralShifter(size, 1);
    this.hold = new HoldBack(size);
    this.wet = [[new Float32Array(block), new Float32Array(block)]];
  }
  get latency(): number {
    return this.core.latency;
  }
  process(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array, p: PitchValues): void {
    const n = ol.length;
    this.shift.ratio = semitones(p.shift);
    this.shift.formant = semitones(p.formant);
    this.shift.preserve = this.preserve;
    this.core.process(l, r, n, [this.shift], this.wet);
    this.hold.process(l, r, n, ol, or);
    const [wl, wr] = this.wet[0];
    const from = this.mix < 0 ? p.mix : this.mix;
    const g0 = this.mix < 0 ? p.level : this.level;
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / n;
      const m = from + (p.mix - from) * t;
      const g = g0 + (p.level - g0) * t;
      ol[i] = (ol[i] * (1 - m) + wl[i] * m) * g;
      or[i] = (or[i] * (1 - m) + wr[i] * m) * g;
    }
    this.mix = p.mix;
    this.level = p.level;
  }
}
