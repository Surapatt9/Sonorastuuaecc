import type { ArpClock, ArpNote } from './arpeggiator';
import { Ticker } from './ticker';

/** a chord as the left hand holds it: what each string sounds, lowest string first; null is a string that stays silent */
export type Shape = readonly (number | null)[];

export interface StrumPattern {
  id: string;
  name: string;
  /** beats of one round */
  beats: number;
  /**
   * What the right hand does on every step.
   * D U strum down and up, d u the same softly, x hits the damped strings, B plucks the bass string,
   * 1–4 a single string counted from the thinnest, P the three thinnest together, · nothing
   */
  steps: string;
}
export const STRUM_PATTERNS: StrumPattern[] = [
  { id: 'quarters', name: 'ลงทุกจังหวะ', beats: 1, steps: 'D' },
  { id: 'pop', name: 'Pop', beats: 4, steps: 'D·DU·UDU' },
  { id: 'folk', name: 'Folk', beats: 4, steps: 'D·DUD·DU' },
  { id: 'eighths', name: 'Rock เขบ็ต', beats: 4, steps: 'DdDdDdDd' },
  { id: 'ballad', name: 'Ballad', beats: 4, steps: 'D···D·du' },
  { id: 'reggae', name: 'Reggae', beats: 4, steps: '··U···U·' },
  { id: 'funk', name: 'Funk 16', beats: 4, steps: 'D·xuxuD·x·Duxudu' },
  { id: 'pick', name: 'เกาสาย', beats: 4, steps: 'B321B321' },
  { id: 'travis', name: 'เกาสลับเบส', beats: 4, steps: 'B·3·B2·1B·3·B2·1' },
  { id: 'waltz', name: 'Waltz', beats: 3, steps: 'B·P·P·' },
  { id: 'waltz-strum', name: 'Waltz ตีคอร์ด', beats: 3, steps: 'D·DUDU' },
  { id: 'six-eight', name: '6/8', beats: 3, steps: 'D·dU·u' },
  { id: 'six-pick', name: '6/8 เกาสาย', beats: 3, steps: 'B32123' },
];
/** patterns that go round evenly in a bar of so many beats */
export const patternsFor = (bar: number): StrumPattern[] => STRUM_PATTERNS.filter((p) => Math.abs((bar / p.beats) % 1) < 1e-6);

export interface Stroke {
  string: number;
  pitch: number;
  velocity: number;
  /** 0 … 1 on the way across the strings */
  late: number;
  damped: boolean;
}
/** which strings a step of a pattern hits, in the order the hand gets to them */
export function strokes(step: string, shape: Shape, velocity: number): Stroke[] {
  const on = shape.flatMap((pitch, string) => (pitch === null ? [] : [{ string, pitch }]));
  if (!on.length) return [];
  const level = (k: number): number => Math.max(1, Math.min(127, Math.round(velocity * k)));
  const one = (x: { string: number; pitch: number } | undefined, k: number): Stroke[] =>
    x ? [{ ...x, velocity: level(k), late: 0, damped: false }] : [];
  if (step === 'B') return one(on[0], 1);
  // counted on the chord, so that a shape without the thinnest string is picked too
  if (step >= '1' && step <= '4') return one(on[Math.max(1, on.length - Number(step))] ?? on[0], 0.86);
  if (step === 'P') return on.slice(Math.max(1, on.length - 3)).map((x) => ({ ...x, velocity: level(0.8), late: 0, damped: false }));
  const up = step === 'U' || step === 'u';
  if (!up && step !== 'D' && step !== 'd' && step !== 'x') return [];
  // an upstroke catches the thin strings first and hits the thick ones less
  const list = up ? [...on].reverse() : on;
  const k = step === 'x' ? 0.6 : (up ? 0.9 : 1) * (step === 'u' || step === 'd' ? 0.74 : 1);
  return list.map((x, i) => ({
    ...x,
    velocity: level(k * (up ? 1 - i * 0.06 : 1 - i * 0.02)),
    late: list.length > 1 ? i / (list.length - 1) : 0,
    damped: step === 'x',
  }));
}

export interface StrumState {
  pattern: StrumPattern;
  shape: Shape;
  velocity: number;
  /** ms the hand needs from the first string to the last */
  spread: number;
}
const AHEAD = 0.1;

/** The right hand of a guitar player: goes round a pattern in time with the song, over whatever chord is held. */
export class Strummer {
  private next = 0;
  private step = 0;
  private running = false;
  private grid = false;
  private used: Shape = [];
  /** the last note of every string */
  private readonly ringing = new Map<number, ArpNote>();
  private ahead: ArpNote[] = [];
  private readonly ticker = new Ticker(() => this.tick(), 20);

  constructor(
    private state: StrumState,
    private readonly clock: ArpClock,
    private readonly play: (pitch: number, velocity: number, at: number, seconds: number) => ArpNote | null,
  ) {}
  get on(): boolean {
    return this.running;
  }
  set(s: StrumState): void {
    this.state = s;
  }
  start(): void {
    if (this.running) return;
    this.running = true;
    this.align();
    this.ticker.start();
    this.tick();
  }
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.ticker.stop();
    this.silence(this.clock.now());
  }
  /** take back what has not sounded yet, let go of the rest */
  private silence(now: number): void {
    for (const n of new Set([...this.ahead, ...this.ringing.values()])) {
      if (n.voice.startAt > now) {
        n.voice.kill(now);
        n.undo?.();
      } else n.cut?.(now);
    }
    this.ahead = [];
    this.ringing.clear();
  }

  private get each(): number {
    return this.state.pattern.beats / this.state.pattern.steps.length;
  }
  private align(): void {
    const now = this.clock.now() + 0.006;
    this.grid = this.clock.rolling();
    this.next = now;
    this.step = 0;
    if (!this.grid) return;
    const past = this.clock.beatAt(now) / this.each;
    const wait = Math.ceil(past - 1e-6) - past;
    this.next = now + (wait * this.each * 60) / this.clock.bpm();
  }
  private tick(): void {
    if (!this.running) return;
    const now = this.clock.now();
    if (this.clock.rolling() !== this.grid) {
      this.silence(now);
      this.align();
    } else if (this.next < now - 0.2) this.align();
    while (this.next < now + AHEAD) {
      const { pattern, shape, velocity, spread } = this.state;
      const n = pattern.steps.length;
      const sec = (this.each * 60) / this.clock.bpm();
      // steps are places in the song, so the pattern stays with the bar through jumps and loops
      const slot = this.grid ? Math.round(this.clock.beatAt(this.next) / this.each) : this.step;
      const at = this.next;
      const list = strokes(pattern.steps[((slot % n) + n) % n], shape, velocity);
      if (list.length && this.used !== shape) {
        for (const [string, x] of this.ringing) if (this.used[string] !== shape[string]) x.cut?.(at);
        this.used = shape;
      }
      for (const s of list) {
        const t = at + Math.min(spread / 1000, sec * 0.8) * s.late;
        const x = this.play(s.pitch, s.velocity, t, s.damped ? 0.045 : Math.max(0.05, this.rest(slot, s.string) * sec - (t - at)));
        if (!x) continue;
        this.ringing.set(s.string, x);
        this.ahead.push(x);
      }
      this.step++;
      this.next += sec;
      if (this.grid) {
        const beat = this.clock.beatAt(this.next);
        const off = beat - Math.round(beat / this.each) * this.each;
        if (Math.abs(off) < this.each * 0.45) this.next -= (off * 60) / this.clock.bpm();
      }
    }
    this.ahead = this.ahead.filter((x) => x.voice.startAt > now);
  }
  /** steps until this string is hit again */
  private rest(slot: number, string: number): number {
    const { pattern, shape } = this.state;
    const n = pattern.steps.length;
    for (let i = 1; i <= n; i++)
      if (strokes(pattern.steps[(((slot + i) % n) + n) % n], shape, 1).some((s) => s.string === string)) return i;
    return n;
  }
}
