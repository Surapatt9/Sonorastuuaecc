import type { InstrumentState } from '@/model/types';
import { CrystalInstrument } from './crystal';
import { DrumInstrument } from './drums';
import { LayeredInstrument } from './layered';
import { PadInstrument } from './pad';
import { getPreset, instrumentFromPreset, presetTrim, resolveParams } from './presets';
import { ProInstrument } from './pro';
import { SamplerInstrument } from './sampler';
import { SynthInstrument } from './synth';
import type { Instrument } from './types';

/** `trim` can be switched off to measure a preset's raw loudness */
export function createInstrument(ctx: BaseAudioContext, state: InstrumentState, trim = true): Instrument {
  const p = getPreset(state.presetId);
  const db = trim ? presetTrim(p.id) : 0;
  const inst: Instrument =
    p.engine === 'sampler'
      ? p.layers
        ? new LayeredInstrument(ctx, p.source!, p.layers, { trimDb: db, cabinet: p.cabinet }, p.params)
        : new SamplerInstrument(ctx, p.source!, { trimDb: db, cabinet: p.cabinet })
      : p.engine === 'drum'
        ? new DrumInstrument(ctx, p.source!, db)
        : p.engine === 'pro'
          ? p.category === 'pad'
            ? new PadInstrument(ctx, p.layers ?? [], db, p.params, (id) => createInstrument(ctx, instrumentFromPreset(id)))
            : new ProInstrument(ctx, db)
          : p.engine === 'crystal'
            ? new CrystalInstrument(ctx, p.source!, db)
            : new SynthInstrument(ctx, db);
  inst.setParams(resolveParams(state), state.pads, state.gear, state.stack);
  return inst;
}
