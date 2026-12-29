import type { InstrumentState } from '@/model/types';
import { createInstrument } from '../instruments/create';
import { resolveFx, resolveParams } from '../instruments/presets';
import type { Instrument } from '../instruments/types';
import { EffectChain } from './chain';

/** An instrument together with the effects that belong to its sound. */
export class InstrumentUnit {
  readonly instrument: Instrument;
  readonly chain: EffectChain;
  readonly presetId: string;

  constructor(ctx: BaseAudioContext, live: boolean, state: InstrumentState, bpm: number, onLatency: () => void) {
    this.presetId = state.presetId;
    this.instrument = createInstrument(ctx, state);
    this.instrument.setTempo?.(bpm);
    this.chain = new EffectChain(ctx, live, onLatency);
    this.chain.sync(resolveFx(state), bpm);
    this.instrument.output.connect(this.chain.input);
  }
  get output(): AudioNode {
    return this.chain.output;
  }
  sync(state: InstrumentState, bpm: number): void {
    this.instrument.setParams(resolveParams(state), state.pads, state.gear);
    this.instrument.setTempo?.(bpm);
    this.chain.sync(resolveFx(state), bpm);
  }
  dispose(): void {
    this.instrument.dispose();
    this.chain.dispose();
  }
}
