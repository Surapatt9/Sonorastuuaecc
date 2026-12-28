import { HoldBack, semitones, SpectralShifter, type Shift } from './pitch';

/** Hears which note a voice or an instrument is on (McLeod's method). Made for one note at a time. */
export class PitchTracker {
  private readonly step: number;
  private readonly rate: number;
  private readonly size: number;
  private readonly ring: Float32Array;
  private readonly x: Float32Array;
  private readonly nsdf: Float32Array;
  private readonly hop: number;
  private pos = 0;
  private since = 0;
  private n = 0;
  private sum = 0;
  private lp1 = 0;
  private lp2 = 0;
  private readonly a: number;
  /** MIDI note with decimals, or null while nothing with a pitch is heard */
  note: number | null = null;
  clarity = 0;

  constructor(sr: number) {
    this.step = Math.max(1, Math.round(sr / 12000));
    this.rate = sr / this.step;
    this.size = Math.round(this.rate * 0.04);
    this.ring = new Float32Array(this.size);
    this.x = new Float32Array(this.size);
    this.nsdf = new Float32Array(Math.ceil(this.rate / 62) + 2);
    this.hop = Math.round(this.rate * 0.008);
    this.a = 1 - Math.exp((-2 * Math.PI * 2200) / sr);
  }
  push(l: Float32Array | null, r: Float32Array | null, n: number): void {
    for (let i = 0; i < n; i++) {
      const v = l ? (r ? 0.5 * (l[i] + r[i]) : l[i]) : 0;
      this.lp1 += this.a * (v - this.lp1);
      this.lp2 += this.a * (this.lp1 - this.lp2);
      this.sum += this.lp2;
      if (++this.n < this.step) continue;
      this.ring[this.pos] = this.sum / this.step;
      this.pos = (this.pos + 1) % this.size;
      this.n = 0;
      this.sum = 0;
      if (++this.since >= this.hop) {
        this.since = 0;
        this.detect();
      }
    }
  }
  private detect(): void {
    const { size, x, nsdf, rate } = this;
    let power = 0;
    for (let i = 0; i < size; i++) {
      x[i] = this.ring[(this.pos + i) % size];
      power += x[i] * x[i];
    }
    this.clarity = 0;
    this.note = null;
    if (power / size < 1e-7) return;
    const longest = Math.min(nsdf.length - 1, Math.floor(rate / 62));
    let m = 2 * power;
    for (let lag = 0; lag <= longest; lag++) {
      let ac = 0;
      const end = size - lag;
      for (let i = 0; i < end; i++) ac += x[i] * x[i + lag];
      nsdf[lag] = m > 1e-12 ? (2 * ac) / m : 0;
      m -= x[lag] * x[lag] + x[size - 1 - lag] * x[size - 1 - lag];
    }
    // the tops between the places where the curve crosses zero
    let lag = 1;
    while (lag <= longest && nsdf[lag] > 0) lag++;
    let top = 0;
    const tops: number[] = [];
    while (lag < longest) {
      while (lag < longest && nsdf[lag] <= 0) lag++;
      let best = lag;
      while (lag < longest && nsdf[lag] > 0) {
        if (nsdf[lag] > nsdf[best]) best = lag;
        lag++;
      }
      if (best > 1 && best < longest && nsdf[best] > 0.3) {
        tops.push(best);
        top = Math.max(top, nsdf[best]);
      }
    }
    if (top < 0.55) return;
    const pick = tops.find((t) => nsdf[t] >= top * 0.88)!;
    const a = nsdf[pick - 1];
    const b = nsdf[pick];
    const c = nsdf[pick + 1];
    const bend = a - 2 * b + c;
    const exact = pick + (Math.abs(bend) > 1e-9 ? (0.5 * (a - c)) / bend : 0);
    this.clarity = b;
    this.note = 69 + 12 * Math.log2(rate / exact / 440);
  }
}

export const SCALES: Record<string, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
};
/** steps along the scale, or a fixed distance in semitones */
export const INTERVALS: Record<string, { steps: number } | { fixed: number }> = {
  unison: { fixed: 0 },
  octUp: { fixed: 12 },
  octDown: { fixed: -12 },
  thirdUp: { steps: 2 },
  thirdDown: { steps: -2 },
  fourthUp: { steps: 3 },
  fourthDown: { steps: -3 },
  fifthUp: { steps: 4 },
  fifthDown: { steps: -4 },
  sixthUp: { steps: 5 },
  sixthDown: { steps: -5 },
};
/** the scale note next to `note`, as its number counted from the key note */
function degreeOf(note: number, tonic: number, scale: readonly number[]): number {
  const rel = note - tonic;
  const oct = Math.floor(rel / 12);
  const pc = rel - oct * 12;
  let best = 0;
  let dist = 99;
  for (let i = 0; i <= scale.length; i++) {
    const v = i < scale.length ? scale[i] : 12;
    if (Math.abs(v - pc) < dist - 1e-6) {
      dist = Math.abs(v - pc);
      best = i;
    }
  }
  return oct * scale.length + best;
}
const noteAt = (degree: number, tonic: number, scale: readonly number[]): number => {
  const oct = Math.floor(degree / scale.length);
  return tonic + oct * 12 + scale[degree - oct * scale.length];
};
/** semitones from a sung note to its harmony, so that the harmony is a note of the scale */
export function harmonyShift(note: number, tonic: number, scale: string, interval: string, custom = 0): number {
  const def = INTERVALS[interval];
  if (!def) return custom;
  if ('fixed' in def) return def.fixed;
  const s = SCALES[scale] ?? SCALES.major;
  const n = Math.round(note);
  return noteAt(degreeOf(n, tonic, s) + def.steps, tonic, s) - n;
}

export interface HarmonyVoice {
  interval: string;
  /** semitones, for the interval "custom" */
  custom: number;
  cents: number;
  on: boolean;
}
export interface HarmonySettings {
  tonic: number;
  scale: string;
  preserve: boolean;
  /** seconds the harmony takes to move to a new note */
  glide: number;
  voices: HarmonyVoice[];
}
export const HARMONY_VOICES = 3;
export const HARMONY_PARAMS = ['dry', 'level1', 'level2', 'level3', 'pan1', 'pan2', 'pan3'] as const;
export type HarmonyValues = Record<(typeof HARMONY_PARAMS)[number], number>;

/** Up to three more voices that sing along in the chosen key. */
export class Harmonizer {
  private readonly core: SpectralShifter;
  private readonly hold: HoldBack;
  private readonly tracker: PitchTracker;
  private readonly wet: Float32Array[][];
  private readonly shifts: Shift[];
  private readonly active: (Shift | null)[];
  private readonly now: Float64Array;
  private readonly gains = new Float64Array(1 + HARMONY_VOICES * 2);
  private first = true;
  /** the note the harmonies are built on; it stays put while a singer slides or breathes */
  private root: number | null = null;
  settings: HarmonySettings;

  constructor(
    size: number,
    private readonly sr: number,
    settings: HarmonySettings,
    block = 128,
  ) {
    this.settings = settings;
    this.core = new SpectralShifter(size, HARMONY_VOICES);
    this.hold = new HoldBack(size);
    this.tracker = new PitchTracker(sr);
    this.wet = Array.from({ length: HARMONY_VOICES }, () => [new Float32Array(block), new Float32Array(block)]);
    this.shifts = Array.from({ length: HARMONY_VOICES }, () => ({ ratio: 1, formant: 1, preserve: true }));
    this.active = Array.from({ length: HARMONY_VOICES }, () => null);
    this.now = new Float64Array(HARMONY_VOICES);
  }
  get latency(): number {
    return this.core.latency;
  }
  process(l: Float32Array | null, r: Float32Array | null, ol: Float32Array, or: Float32Array, p: HarmonyValues): void {
    const n = ol.length;
    const s = this.settings;
    this.tracker.push(l, r, n);
    const heard = this.tracker.note;
    // half a semitone and a bit: vibrato must not make the harmony jump between two notes
    if (heard !== null && (this.root === null || Math.abs(heard - this.root) > 0.62)) this.root = Math.round(heard);
    const k = this.first ? 1 : 1 - Math.exp(-n / (Math.max(0.004, s.glide) * this.sr));
    for (let v = 0; v < HARMONY_VOICES; v++) {
      const h = s.voices[v];
      if (!h?.on) {
        this.active[v] = null;
        continue;
      }
      const goal = harmonyShift(this.root ?? 60 + s.tonic, s.tonic, s.scale, h.interval, h.custom) + h.cents / 100;
      this.now[v] = this.active[v] ? this.now[v] + (goal - this.now[v]) * k : goal;
      const x = this.shifts[v];
      x.ratio = semitones(this.now[v]);
      x.preserve = s.preserve;
      this.active[v] = x;
    }
    this.core.process(l, r, n, this.active, this.wet);
    this.hold.process(l, r, n, ol, or);
    const goals = [p.dry];
    for (let v = 0; v < HARMONY_VOICES; v++) {
      const g = this.active[v] ? [p.level1, p.level2, p.level3][v] : 0;
      const a = ((Math.min(1, Math.max(-1, [p.pan1, p.pan2, p.pan3][v])) + 1) * Math.PI) / 4;
      goals.push(g * Math.cos(a) * Math.SQRT2, g * Math.sin(a) * Math.SQRT2);
    }
    if (this.first) goals.forEach((g, i) => (this.gains[i] = g));
    this.first = false;
    for (let i = 0; i < n; i++) {
      ol[i] *= this.gains[0] + ((goals[0] - this.gains[0]) * i) / n;
      or[i] *= this.gains[0] + ((goals[0] - this.gains[0]) * i) / n;
    }
    for (let v = 0; v < HARMONY_VOICES; v++) {
      const a = this.gains[1 + v * 2];
      const b = this.gains[2 + v * 2];
      const [wl, wr] = this.wet[v];
      for (let i = 0; i < n; i++) {
        ol[i] += wl[i] * (a + ((goals[1 + v * 2] - a) * i) / n);
        or[i] += wr[i] * (b + ((goals[2 + v * 2] - b) * i) / n);
      }
    }
    goals.forEach((g, i) => (this.gains[i] = g));
  }
}
