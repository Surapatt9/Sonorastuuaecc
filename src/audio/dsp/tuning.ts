import { Fft } from './fft';

export interface Pitch {
  hz: number;
  /** 0 … 1: how exactly the wave repeats itself; noise and chords stay low */
  clarity: number;
}
export interface TunedNote {
  /** MIDI number of the nearest note */
  note: number;
  /** distance from that note, −50 … 50 */
  cents: number;
}

/** notes in tune give 0 cents with A4 at `a4` Hz */
export const hzToNote = (hz: number, a4 = 440): TunedNote => {
  const exact = 69 + 12 * Math.log2(hz / a4);
  const note = Math.round(exact);
  return { note, cents: (exact - note) * 100 };
};
export const noteToHz = (note: number, a4 = 440): number => a4 * 2 ** ((note - 69) / 12);

/** below this level (RMS of full scale) there is only the room */
const SILENCE = 4e-4;
/** a wave has to fit this often for a sure answer */
const TURNS = 4.5;
/**
 * How high the first top has to be, next to the best one. Its multiples are nearly as high; a top at half the period,
 * where only the even overtones fit, is lower. While a note starts nothing repeats exactly yet, so more is let through.
 */
const enough = (best: number): number => 1 - 0.04 - 3 * (1 - best);
/** what a wave has to reach to be called a note at all */
const CLEAR = 0.85;

/**
 * Finds the pitch of a single note: McLeod's normalised square difference, computed through the FFT. The period is then
 * measured again over as many turns as fit, so high notes are as exact as low ones.
 */
export class PitchDetector {
  /** samples it wants to see */
  readonly size: number;
  private readonly fft: Fft;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly nsdf: Float64Array;
  private readonly longest: number;

  constructor(
    private readonly rate: number,
    lowest: number,
  ) {
    // a little below the range, so that a string that is far too low is still found
    const low = Math.max(16, lowest * 0.94);
    this.longest = Math.ceil(rate / low) + 2;
    this.size = Math.max(4096, 2 ** Math.ceil(Math.log2((TURNS * rate) / low)));
    this.fft = new Fft(this.size * 2);
    this.re = new Float64Array(this.size * 2);
    this.im = new Float64Array(this.size * 2);
    this.nsdf = new Float64Array(this.size);
  }

  /** the pitch of the newest `size` samples of `x`, or null when there is none; `last` is what was heard just before */
  detect(x: Float32Array, last?: number | null): Pitch | null {
    const { size, re, im, nsdf, fft } = this;
    const from = x.length - size;
    if (from < 0) throw new Error('too few samples');
    let mean = 0;
    for (let i = 0; i < size; i++) mean += x[from + i];
    mean /= size;
    let power = 0;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < size; i++) {
      re[i] = x[from + i] - mean;
      power += re[i] * re[i];
    }
    if (Math.sqrt(power / size) < SILENCE) return null;
    // what is left of the energy when the wave is moved by a lag, counted before the FFT writes over the samples
    let left = 2 * power;
    for (let lag = 0; lag < size; lag++) {
      nsdf[lag] = left;
      left -= re[lag] * re[lag] + re[size - 1 - lag] * re[size - 1 - lag];
    }
    fft.forward(re, im);
    for (let i = 0; i < re.length; i++) {
      re[i] = re[i] * re[i] + im[i] * im[i];
      im[i] = 0;
    }
    fft.inverse(re, im);
    const reach = Math.floor(size * 0.8);
    for (let lag = 0; lag < size; lag++) nsdf[lag] = lag < reach && nsdf[lag] > 1e-9 ? (2 * re[lag]) / re.length / nsdf[lag] : 0;

    const longest = Math.min(this.longest, reach - 2);
    let lag = 1;
    while (lag <= longest && nsdf[lag] > 0) lag++;
    const tops: { lag: number; height: number }[] = [];
    let best = 0;
    while (lag <= longest) {
      while (lag <= longest && nsdf[lag] <= 0) lag++;
      let k = lag;
      while (lag <= longest && nsdf[lag] > 0) {
        if (nsdf[lag] > nsdf[k]) k = lag;
        lag++;
      }
      if (k > 1 && k < longest) {
        const t = this.top(k);
        tops.push(t);
        best = Math.max(best, t.height);
      }
    }
    if (best < CLEAR) return null;
    let first = tops.find((t) => t.height >= enough(best))!;
    if (last) {
      // a string that rings out loses its fundamental, but it does not jump up an octave: it stays while it fits better
      const same = tops.find((t) => Math.abs((t.lag * last) / this.rate - 1) < 0.02);
      if (same && same.height > first.height + 0.05) first = same;
    }
    let period = first.lag;
    // the second turn, the third …: an error of a part of a sample is shared by all of them
    for (let turn = 2; turn * period < size * 0.6; turn++) {
      const want = turn * period;
      const wide = Math.max(1, Math.min(period * 0.12, want * 0.01));
      let k = Math.round(want);
      for (let i = Math.max(1, Math.floor(want - wide)); i <= want + wide; i++) if (nsdf[i] > nsdf[k]) k = i;
      if (nsdf[k] < nsdf[k - 1] || nsdf[k] < nsdf[k + 1]) break;
      const t = this.top(k);
      if (t.height < first.height * 0.93) break;
      period = t.lag / turn;
    }
    return { hz: this.rate / period, clarity: Math.min(1, first.height) };
  }
  /** the top of the curve lies between two samples */
  private top(k: number): { lag: number; height: number } {
    const a = this.nsdf[k - 1];
    const b = this.nsdf[k];
    const c = this.nsdf[k + 1];
    const bend = a - 2 * b + c;
    if (bend > -1e-12) return { lag: k, height: b };
    const d = Math.max(-1, Math.min(1, (0.5 * (a - c)) / bend));
    return { lag: k + d, height: b - 0.25 * (a - c) * d };
  }
}

/** Makes a calm display out of single readings: a stray one is ignored, a new note has to be heard more than once. */
export class PitchFollower {
  private recent: number[] = [];
  private shown: number | null = null;
  /** the note before, also for a moment after it has ended */
  private before: number | null = null;
  private misses = 0;

  constructor(private readonly keep = 5) {}
  reset(): void {
    this.recent = [];
    this.shown = null;
    this.before = null;
    this.misses = 0;
  }
  /** Hz to show, or null after the note has ended */
  push(hz: number | null): number | null {
    if (hz === null) {
      this.misses++;
      if (this.misses >= 12) this.reset();
      else if (this.misses >= 3) {
        this.recent = [];
        this.shown = null;
      }
      return this.shown;
    }
    this.misses = 0;
    const last = this.recent.at(-1);
    // more than a semitone away is another note, or a slip
    if (last !== undefined && Math.abs(12 * Math.log2(hz / last)) > 0.8) this.recent = [];
    this.recent.push(hz);
    if (this.recent.length > this.keep) this.recent.shift();
    if (this.recent.length < (this.doubtful(hz) ? 5 : 2)) return this.shown;
    const sorted = [...this.recent].sort((a, b) => a - b);
    const m = sorted.length >> 1;
    this.shown = sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
    this.before = this.shown;
    return this.shown;
  }
  /** While one note gives way to the next, both together repeat at a half, a third … of the first one. That passes. */
  private doubtful(hz: number): boolean {
    const k = (this.before ?? 0) / hz;
    return k > 1.5 && k < 6.5 && Math.abs(k / Math.round(k) - 1) < 0.02;
  }
}
