import type { EffectType, Params } from '@/model/types';

/** a place in the chain of a sound; two places may hold the same effect with other settings */
export interface FxSlot {
  id: string;
  type: EffectType;
  name: string;
  about?: string;
  /** how it begins */
  params?: Params;
}

/** the effects of a pad, in the order in which the sound runs through them */
const slot = (type: EffectType, name: string, x: Partial<FxSlot> = {}): FxSlot => ({ id: `own-${type}`, type, name, ...x });
export const PAD_FX: FxSlot[] = [
  slot('highpass', 'High Pass Filter'),
  slot('lowpass', 'Low Pass Filter'),
  slot('motion', 'Modulation'),
  slot('phaser', 'Slow Phaser', {
    about: 'คลื่นที่หมุนช้า ๆ ผ่านทั้งเสียง',
    params: { rate: 0.12, depth: 60, feedback: 25, stages: '6', mix: 45 },
  }),
  slot('chorus', 'Chorus'),
  slot('ensemble', 'Ensemble'),
  slot('delay', 'Stereo Delay', { params: { pingpong: true } }),
  slot('reverb', 'Reverb'),
  slot('reverb', 'Hall Reverb', {
    id: 'own-hall',
    about: 'ห้องแสดงดนตรีใหญ่ หางเสียงยาวและอุ่น',
    params: { space: 'hall', decay: 4.2, mix: 34, lowCut: 180 },
  }),
  slot('shimmer', 'Shimmer Reverb'),
];
