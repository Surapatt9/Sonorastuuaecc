import type { PadStack, PadState, Params } from '@/model/types';

export interface Voice {
  readonly pitch: number;
  readonly startAt: number;
  /** context time after which the voice is silent; Infinity while a key is held */
  endAt: number;
  release(time: number): void;
  /** fast fade, for stop buttons and voice stealing */
  kill(time: number): void;
}

/** Sound source of a track. The same classes run in the live AudioContext and in offline renders. */
export interface Instrument {
  readonly output: AudioNode;
  readonly ready: Promise<void>;
  /** `duration` null means "until release" (a key that is being held) */
  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null;
  setParams(params: Params, pads?: Record<string, PadState>, gear?: Record<string, boolean>, stack?: PadStack): void;
  /** silence everything; voices that have not begun yet are dropped */
  stopAll(time: number): void;
  /** drop voices scheduled to begin at or after `time`, let the others ring */
  cancelFrom(time: number): void;
  readonly activeVoices: number;
  /** pitch wheel in semitones. Automation (slot 1) and the player's hand (slot 0) add up */
  bend?(semitones: number, at: number, slot?: 0 | 1, jump?: boolean): void;
  /** modulation wheel, 0–1 */
  wheel?(value: number, at: number, slot?: 0 | 1, jump?: boolean): void;
  /** one step of an automation curve; `jump` starts a new run */
  param?(key: string, value: number, at: number, jump: boolean): void;
  /** drop automation that lies after `at` */
  cancelControl?(at: number): void;
  setTempo?(bpm: number): void;
  /** offline only: call when every note has been handed over, before rendering starts */
  commit?(): void;
  dispose(): void;
}

/** voices that are held and let go as one */
export function joined(pitch: number, list: (Voice | null)[]): Voice | null {
  const voices = list.filter((v): v is Voice => !!v);
  if (voices.length < 2) return voices[0] ?? null;
  return {
    pitch,
    startAt: voices[0].startAt,
    get endAt() {
      return Math.max(...voices.map((v) => v.endAt));
    },
    release: (t) => voices.forEach((v) => v.release(t)),
    kill: (t) => voices.forEach((v) => v.kill(t)),
  };
}

/** Bookkeeping shared by all instruments: polyphony limit, stealing, cancellation. */
export class VoicePool {
  private voices: Voice[] = [];
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly limit: number,
  ) {}

  add(v: Voice): void {
    this.sweep();
    this.voices.push(v);
    if (typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext) return;
    const at = v.startAt;
    const sounding = this.voices.filter((x) => x.startAt <= at && x.endAt > at);
    if (sounding.length > this.limit) sounding[0].kill(at);
  }
  private sweep(): void {
    const now = this.ctx.currentTime;
    if (this.voices.length > 24) this.voices = this.voices.filter((v) => v.endAt > now);
  }
  get size(): number {
    const now = this.ctx.currentTime;
    return this.voices.reduce((n, v) => n + (v.startAt <= now && v.endAt > now ? 1 : 0), 0);
  }
  stopAll(t: number): void {
    for (const v of this.voices) v.kill(t);
    this.voices = [];
  }
  stopPitch(pitch: number, t: number): void {
    for (const v of this.voices) if (v.pitch === pitch) v.kill(t);
  }
  cancelFrom(t: number): void {
    this.voices = this.voices.filter((v) => {
      if (v.startAt >= t) {
        v.kill(t);
        return false;
      }
      return true;
    });
  }
}

export const velocityGain = (velocity: number, dynamics = 1): number => Math.pow(Math.max(1, velocity) / 127, 1.7 * dynamics);
