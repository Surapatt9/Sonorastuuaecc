import type { InstrumentState } from '@/model/types';
import { write } from '../automate';
import { createInstrument } from '../instruments/create';
import { resolveFx, resolveParams } from '../instruments/presets';
import type { Instrument } from '../instruments/types';
import { EffectChain } from './chain';

/** An instrument together with the effects that belong to its sound. */
export class InstrumentUnit {
  readonly instrument: Instrument;
  readonly chain: EffectChain;
  readonly presetId: string;
  /** the expression pedal, in front of the effects, so that a room goes on ringing: by hand, and as a curve of the song */
  private readonly hand: GainNode;
  private readonly curve: GainNode;

  constructor(ctx: BaseAudioContext, live: boolean, state: InstrumentState, bpm: number, onLatency: () => void) {
    this.presetId = state.presetId;
    this.instrument = createInstrument(ctx, state);
    this.instrument.setTempo?.(bpm);
    this.chain = new EffectChain(ctx, live, onLatency);
    this.chain.sync(resolveFx(state), bpm);
    this.hand = ctx.createGain();
    this.curve = ctx.createGain();
    this.instrument.output.connect(this.hand).connect(this.curve).connect(this.chain.input);
  }
  get output(): AudioNode {
    return this.chain.output;
  }
  /** 0–1, with the curve that MIDI gives a pedal */
  express(v: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    const g = v * v;
    if (slot === 1) write(this.curve.gain, g, at, jump);
    else if (jump) {
      this.hand.gain.cancelScheduledValues(at);
      this.hand.gain.setValueAtTime(g, at);
    } else this.hand.gain.setTargetAtTime(g, at, 0.025);
  }
  cancelControl(at: number): void {
    this.instrument.cancelControl?.(at);
    this.curve.gain.cancelScheduledValues(at);
  }
  sync(state: InstrumentState, bpm: number): void {
    this.instrument.setParams(resolveParams(state), state.pads, state.gear, state.stack);
    this.instrument.setTempo?.(bpm);
    this.chain.sync(resolveFx(state), bpm);
  }
  dispose(): void {
    this.instrument.dispose();
    this.hand.disconnect();
    this.curve.disconnect();
    this.chain.dispose();
  }
}
