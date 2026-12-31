import type { EffectType } from '@/model/types';
import type { Tone } from '@/ui/tone';

/** effects that do the same kind of thing share a colour: pitch, tone, level, space, movement and dirt */
export const EFFECT_TONE: Record<EffectType, Tone> = {
  pitch: 'pro',
  harmony: 'pro',
  eq: 'glass',
  lowpass: 'glass',
  highpass: 'glass',
  compressor: 'guitar',
  gate: 'guitar',
  limiter: 'guitar',
  reverb: 'keys',
  shimmer: 'keys',
  delay: 'keys',
  chorus: 'synth',
  ensemble: 'synth',
  motion: 'synth',
  phaser: 'synth',
  flanger: 'synth',
  distortion: 'drums',
};
