import type { InstrumentState } from '@/model/types';
import type { Instrument } from '../instruments/types';
import { Leaving } from './leaving';
import { InstrumentUnit } from './unit';

/** Auditions sounds outside the song: library instruments, samples and files that have not been added yet. */
export class Preview {
  readonly output: GainNode;
  private cache = new Map<string, InstrumentUnit>();
  /** a sound that plays on while others are tried, by its preset */
  pinned: string | null = null;
  /** tempo for sounds that follow the beat */
  bpm = 120;
  private source: { src: AudioBufferSourceNode; gain: GainNode; key: string; startedAt: number; from: number; duration: number } | null =
    null;
  private listeners = new Set<() => void>();
  private timers: ReturnType<typeof setTimeout>[] = [];
  private readonly leaving: Leaving;

  constructor(
    private readonly ctx: AudioContext,
    dest: AudioNode,
  ) {
    this.output = ctx.createGain();
    this.output.connect(dest);
    this.leaving = new Leaving(ctx, true);
  }
  on(l: () => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }

  instrument(state: InstrumentState): Instrument {
    return this.unit(state).instrument;
  }
  unit(state: InstrumentState): InstrumentUnit {
    let i = this.cache.get(state.presetId);
    if (i) {
      this.cache.delete(state.presetId);
      this.cache.set(state.presetId, i);
      i.sync(state, this.bpm);
      return i;
    }
    i = new InstrumentUnit(this.ctx, true, state, this.bpm, () => {});
    i.output.connect(this.output);
    this.cache.set(state.presetId, i);
    if (this.cache.size > 4) {
      const [k, old] = [...this.cache].find(([id]) => id !== this.pinned)!;
      this.cache.delete(k);
      this.leaving.add(old);
    }
    return i;
  }

  /** play a list of notes: [seconds, pitch, velocity, duration]; `bend` moves all of them by parts of a semitone */
  async phrase(state: InstrumentState, notes: [number, number, number, number][], key: string, bend = 0): Promise<void> {
    this.stop();
    const inst = this.instrument(state);
    this.playingKey = key;
    this.emit();
    try {
      await inst.ready;
    } catch (e) {
      this.playingKey = null;
      this.emit();
      throw e;
    }
    if (this.playingKey !== key) return;
    const t = this.ctx.currentTime + 0.05;
    if (bend && inst.bend) {
      inst.bend(bend, this.ctx.currentTime, 0, true);
      this.bent = inst;
    }
    let end = 0;
    for (const [at, pitch, vel, dur] of notes) {
      inst.play(pitch, vel, t + at, dur);
      end = Math.max(end, at + dur);
    }
    this.timers.push(
      setTimeout(
        () => {
          if (this.playingKey === key) {
            this.straighten();
            this.playingKey = null;
            this.emit();
          }
        },
        end * 1000 + 250,
      ),
    );
  }
  private bent: Instrument | null = null;
  /** the same instrument is played by hand too, and there it is in tune with the rest */
  private straighten(): void {
    this.bent?.bend?.(0, this.ctx.currentTime, 0, true);
    this.bent = null;
  }
  private playingKey: string | null = null;
  /** key of the sound being auditioned */
  get playing(): string | null {
    return this.source?.key ?? this.playingKey;
  }

  buffer(buffer: AudioBuffer, key: string, from = 0, gain = 1): void {
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.output);
    src.start(0, from);
    const item = { src, gain: g, key, startedAt: this.ctx.currentTime, from, duration: buffer.duration };
    this.source = item;
    this.emit();
    src.onended = () => {
      src.disconnect();
      g.disconnect();
      if (this.source === item) {
        this.source = null;
        this.emit();
      }
    };
  }
  /** seconds into the file being auditioned */
  position(): number {
    const s = this.source;
    return s ? Math.min(s.duration, s.from + this.ctx.currentTime - s.startedAt) : 0;
  }

  stop(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    const t = this.ctx.currentTime;
    if (this.playingKey) {
      for (const i of this.cache.values()) i.instrument.stopAll(t);
      this.playingKey = null;
      this.straighten();
      this.emit();
    }
    if (this.source) {
      const s = this.source;
      this.source = null;
      s.gain.gain.setTargetAtTime(0, t, 0.008);
      s.src.stop(t + 0.05);
      this.emit();
    }
  }
}
