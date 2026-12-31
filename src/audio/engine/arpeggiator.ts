import type { ArpMode, ArpState } from '@/model/types';
import { divisionBeats } from '../instruments/proParams';
import type { Voice } from '../instruments/types';
import { Ticker } from './ticker';

export interface HeldKey {
  pitch: number;
  velocity: number;
}
/** the notes an arpeggio walks through; for random play they are the choice it picks from */
export function arpSequence(held: readonly HeldKey[], mode: ArpMode, octaves: number): HeldKey[] {
  const base = mode === 'played' ? [...held] : [...held].sort((a, b) => a.pitch - b.pitch);
  const up = Array.from({ length: Math.max(1, octaves) }, (_, o) => base.map((k) => ({ ...k, pitch: k.pitch + 12 * o })))
    .flat()
    .filter((k) => k.pitch <= 127);
  if (mode === 'down') return up.reverse();
  // the turning points are not played twice
  if (mode === 'updown' && up.length > 2) return [...up, ...up.slice(1, -1).reverse()];
  return up;
}

/** the clock an arpeggio follows */
export interface ArpClock {
  now(): number;
  bpm(): number;
  /** the song is moving: steps fall on its grid */
  rolling(): boolean;
  beatAt(time: number): number;
  /** when the song begins to move; a count-in may come first */
  begins?(): number;
}
const AHEAD = 0.1;
export interface ArpNote {
  voice: Voice;
  /** the note was called off before it sounded */
  undo?: () => void;
  /** it is stopped while it rings */
  cut?: (at: number) => void;
}

/** Turns held keys into a stream of notes placed on the audio clock. */
export class Arpeggiator {
  private held: HeldKey[] = [];
  /** keys that are physically down; with hold the chord outlives them */
  private down = new Set<number>();
  private step = 0;
  private next = 0;
  private lastPick = -1;
  private notes: ArpNote[] = [];
  private readonly ticker = new Ticker(() => this.tick(), 20);
  private state: ArpState;

  constructor(
    state: ArpState,
    private readonly clock: ArpClock,
    private readonly play: (pitch: number, velocity: number, at: number, seconds: number) => ArpNote | null,
  ) {
    this.state = state;
  }
  get running(): boolean {
    return this.held.length > 0;
  }
  set(state: ArpState): void {
    const letGo = this.state.hold && !state.hold;
    this.state = state;
    if (letGo) {
      this.held = this.held.filter((k) => this.down.has(k.pitch));
      if (!this.held.length) this.stop();
    }
  }
  press(pitch: number, velocity: number): void {
    // a new chord replaces the one that was held over
    if (!this.down.size) this.held = [];
    this.down.add(pitch);
    const first = !this.held.length;
    this.held = [...this.held.filter((k) => k.pitch !== pitch), { pitch, velocity }];
    if (first) {
      this.step = 0;
      this.next = this.firstStep();
      this.ticker.start();
      this.tick();
    }
  }
  lift(pitch: number): void {
    this.down.delete(pitch);
    if (this.state.hold) return;
    this.held = this.held.filter((k) => k.pitch !== pitch);
    if (!this.held.length) this.stop();
  }
  stop(): void {
    this.held = [];
    this.down.clear();
    this.ticker.stop();
    const now = this.clock.now();
    for (const n of this.notes)
      if (n.voice.startAt > now) {
        n.voice.kill(now);
        n.undo?.();
      }
    this.notes = [];
  }

  private get beats(): number {
    return divisionBeats(this.state.division, 0.25);
  }
  private seconds(): number {
    return this.state.sync ? (this.beats * 60) / this.clock.bpm() : 1 / Math.max(0.2, this.state.hz);
  }
  private onGrid(): boolean {
    return this.state.sync && this.clock.rolling();
  }
  private firstStep(): number {
    const now = this.clock.now() + 0.006;
    if (!this.onGrid()) return now;
    const beat = this.clock.beatAt(now);
    const past = beat % this.beats;
    const sec = 60 / this.clock.bpm();
    // a hand that is a moment late still gets its first note at once
    if (past * sec < 0.05) return now;
    return now + (this.beats - past) * sec;
  }
  private tick(): void {
    const now = this.clock.now();
    if (this.next < now - 0.2) this.next = this.firstStep();
    while (this.held.length && this.next < now + AHEAD) {
      const len = this.seconds();
      const notes = arpSequence(this.held, this.state.mode, this.state.octaves);
      let i = this.step % notes.length;
      if (this.state.mode === 'random' && notes.length > 1) {
        do i = Math.floor(Math.random() * notes.length);
        while (i === this.lastPick);
        this.lastPick = i;
      }
      // swing belongs to the grid of the song, not to the order of the notes
      const slot = this.onGrid() ? Math.round(this.clock.beatAt(this.next) / this.beats) : this.step;
      const late = slot % 2 ? ((this.state.swing / 100) * len) / 3 : 0;
      const k = notes[i];
      const n = this.play(k.pitch, k.velocity, this.next + late, Math.max(0.02, (len * this.state.gate) / 100));
      if (n) this.notes.push(n);
      this.step++;
      this.next += len;
      if (this.onGrid()) {
        // stay on the song's grid through tempo changes and loops
        const beat = this.clock.beatAt(this.next);
        const off = beat - Math.round(beat / this.beats) * this.beats;
        if (Math.abs(off) < this.beats * 0.45) this.next -= (off * 60) / this.clock.bpm();
      }
    }
    if (this.notes.length > 32) this.notes = this.notes.filter((n) => n.voice.endAt > now);
  }
}
