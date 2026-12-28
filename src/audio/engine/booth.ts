import type { InstrumentState, Track } from '@/model/types';
import type { Instrument } from '../instruments/types';
import { EffectChain } from './chain';
import { InstrumentUnit } from './unit';

/**
 * A second copy of a track's instrument and effects for the hands of the player. While a performance is recorded as audio
 * it sounds in here, apart from what the track already holds, so that only the performance ends up in the recording.
 */
export class Booth {
  /** what is recorded: after the effects, before the fader */
  readonly output: GainNode;
  readonly channels = 2;
  private readonly monitor: GainNode;
  private readonly chain: EffectChain;
  private unit: InstrumentUnit;

  constructor(
    private readonly ctx: BaseAudioContext,
    track: Track & { instrument: InstrumentState },
    private bpm: number,
    to: AudioNode,
  ) {
    this.output = ctx.createGain();
    this.output.channelCount = 2;
    this.output.channelCountMode = 'explicit';
    this.monitor = ctx.createGain();
    this.chain = new EffectChain(ctx, true, () => {});
    this.chain.output.connect(this.output).connect(this.monitor).connect(to);
    this.chain.sync(track.effects, bpm);
    this.unit = this.build(track.instrument);
  }
  private build(state: InstrumentState): InstrumentUnit {
    const u = new InstrumentUnit(this.ctx, true, state, this.bpm, () => {});
    u.output.connect(this.chain.input);
    return u;
  }
  get instrument(): Instrument {
    return this.unit.instrument;
  }
  /** seconds from a key press to the sound that is recorded */
  get latency(): number {
    return this.unit.chain.latency + this.chain.latency;
  }
  /** does the player hear it? The recording is the same either way */
  setMonitor(on: boolean): void {
    this.monitor.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.01);
  }
  sync(t: Track, bpm: number): void {
    this.bpm = bpm;
    this.chain.sync(t.effects, bpm);
    if (!t.instrument) return;
    if (t.instrument.presetId === this.unit.presetId) {
      this.unit.sync(t.instrument, bpm);
      return;
    }
    const old = this.unit;
    this.unit = this.build(t.instrument);
    old.instrument.stopAll(this.ctx.currentTime);
    setTimeout(() => old.dispose(), 120);
  }
  automate(kind: string, a: string, b: string, value: number, at: number, own: number, jump: boolean): void {
    if (kind === 'pitch') this.instrument.bend?.(value, at, 1, jump);
    else if (kind === 'mod') this.instrument.wheel?.(value / 100, at, 1, jump);
    else if (kind === 'inst') this.instrument.param?.(a, value, at, jump);
    else if (kind === 'ifx') this.unit.chain.node(a)?.param?.(b, value, at, jump);
    else if (kind === 'fx') this.chain.node(a)?.param?.(b, value, at + own, jump);
  }
  dispose(): void {
    this.unit.dispose();
    this.chain.dispose();
    this.output.disconnect();
    this.monitor.disconnect();
  }
}
