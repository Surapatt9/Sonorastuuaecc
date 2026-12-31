import { num, type NumberParam } from '@/model/params';
import type { EffectInstance, Track } from '@/model/types';
import { AUTOMATABLE, EFFECTS } from '../effects/defs';
import { controlLabel } from '../instruments/keyControls';
import { getPreset, paramDefs, resolveFx, resolveParams } from '../instruments/presets';

/** Everything on a track that can follow a curve. */
export interface Target {
  id: string;
  label: string;
  group: string;
  def: NumberParam;
}

/** volume and pan move on top of the fader and the pan knob, so both stay usable */
const VOLUME = num('volume', 'Volume', -60, 6, 0, { unit: 'dB', step: 0.1, origin: 0 });
const PAN = num('pan', 'Pan', -100, 100, 0, { unit: '%', step: 1, origin: 0 });
export const PITCH_RANGE = 12;
const PITCH = num('pitch', 'Pitch', -PITCH_RANGE, PITCH_RANGE, 0, { unit: 'st', step: 0.01, origin: 0 });
/** the pedal rests all the way down: a track without a curve sounds in full */
export const EXPRESSION = num('expression', 'Expression', 0, 100, 100, { unit: '%', step: 1, origin: 100 });
const MOD = num('mod', 'Mod Wheel', 0, 100, 0, { unit: '%', step: 1 });

const SOUND: Record<'sampler' | 'synth' | 'drum' | 'crystal', string[]> = {
  sampler: ['brightness', 'tone', 'body', 'resonance', 'width', 'layer', 'tremolo', 'autopan', 'lfoRate', 'level'],
  synth: ['cutoff', 'resonance', 'lfoRate', 'lfoFilter', 'tone', 'body', 'tremolo', 'level'],
  drum: ['tone', 'body', 'tremolo', 'level'],
  crystal: ['brightness', 'tone', 'resonance', 'reverb', 'chorus', 'width', 'body', 'tremolo', 'lfoRate', 'level'],
};
/** settings that shape a note when it starts, or that only make sense in whole steps */
const FIXED = /Unison|Phase|Detune|Fade|Octave|Semi|^voices$|^bendRange$|^transpose$|^width$|^dynamics$/;
/** controls of the pro synth that share a short name on their panel */
const LONG: Record<string, string> = {
  cutoff: 'Filter Cutoff',
  resonance: 'Filter Resonance',
  fAttack: 'Filter Attack',
  fDecay: 'Filter Decay',
  fSustain: 'Filter Sustain',
  fRelease: 'Filter Release',
};
export function paramLabel(def: NumberParam): string {
  const m = /^(osc|lfo)(\d)/.exec(def.key);
  if (m) return `${m[1].toUpperCase()} ${m[2]} ${def.label}`;
  return LONG[def.key] ?? def.label;
}

const effectTargets = (list: readonly EffectInstance[], prefix: string, where: string): Target[] =>
  list.flatMap((e) => {
    const d = EFFECTS[e.type];
    return d.params
      .filter((p): p is NumberParam => p.kind === 'number' && AUTOMATABLE[e.type].includes(p.key))
      .map((def) => ({ id: `${prefix}:${e.id}:${def.key}`, label: `${d.name} ${def.label}`, group: `${where}${d.name}`, def }));
  });

const cache = new WeakMap<Track, Target[]>();
export function targetsOf(t: Track): Target[] {
  let out = cache.get(t);
  if (out) return out;
  out = [
    { id: 'volume', label: 'Volume', group: 'Track', def: VOLUME },
    { id: 'pan', label: 'Pan', group: 'Track', def: PAN },
  ];
  if (t.instrument && t.midiOut?.type !== 'device') {
    const p = getPreset(t.instrument.presetId);
    if (p.engine !== 'drum')
      out.push(
        { id: 'pitch', label: 'Pitch', group: 'การเล่น', def: PITCH },
        { id: 'mod', label: 'Mod Wheel', group: 'การเล่น', def: MOD },
        { id: 'expression', label: 'Expression', group: 'การเล่น', def: EXPRESSION },
      );
    const engine = p.engine;
    // keyboards go by the names on their sound panel
    const keys = p.category === 'keys' || p.category === 'glass';
    for (const d of paramDefs(p)) {
      if (d.kind !== 'number' || (engine === 'pro' ? FIXED.test(d.key) : !SOUND[engine].includes(d.key))) continue;
      out.push({ id: `inst:${d.key}`, label: (keys && controlLabel(p, d.key)) || paramLabel(d), group: p.name, def: d });
    }
    out.push(...effectTargets(resolveFx(t.instrument), 'ifx', 'ในตัวเสียง: '));
  }
  out.push(...effectTargets(t.effects, 'fx', 'Effect: '));
  cache.set(t, out);
  return out;
}
export const targetOf = (t: Track, id: string): Target | undefined => targetsOf(t).find((x) => x.id === id);
/** where a control stands when no curve moves it */
export function restValue(t: Track, id: string): number {
  const target = targetOf(t, id);
  if (!target) return 0;
  const [kind, a, b] = id.split(':');
  const stored =
    kind === 'inst'
      ? resolveParams(t.instrument!)[a]
      : kind === 'ifx'
        ? resolveFx(t.instrument!).find((e) => e.id === a)?.params[b]
        : kind === 'fx'
          ? t.effects.find((e) => e.id === a)?.params[b]
          : undefined;
  return typeof stored === 'number' ? stored : target.def.default;
}
