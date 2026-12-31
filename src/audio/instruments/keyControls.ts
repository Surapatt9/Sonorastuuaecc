import type { EffectType } from '@/model/types';
import type { InstrumentPreset } from './presets';

/**
 * The sound panel of the keyboard library: thirteen controls that mean the same on every keyboard, whatever makes its
 * sound. A recording, a synth and a calculated glass each have their own setting behind a name; `controlTarget` finds it.
 */
export type KeyControlId =
  | 'attack'
  | 'decay'
  | 'sustain'
  | 'sustainLevel'
  | 'release'
  | 'brightness'
  | 'tone'
  | 'resonance'
  | 'width'
  | 'reverb'
  | 'chorus'
  | 'delay'
  | 'velocity';
export interface KeyControl {
  id: KeyControlId;
  label: string;
  hint: string;
}
export const KEY_CONTROL_GROUPS: { title: string; controls: KeyControl[] }[] = [
  {
    title: 'Envelope',
    controls: [
      { id: 'attack', label: 'Attack', hint: 'เสียงขึ้นเร็วหรือค่อย ๆ มา' },
      { id: 'decay', label: 'Decay', hint: 'หลังหัวโน้ต เสียงจางเร็วหรือช้า' },
      { id: 'sustain', label: 'Sustain', hint: 'โน้ตที่กดค้างดังอยู่นานแค่ไหน 100% คือดังตามธรรมชาติของเสียง' },
      { id: 'sustainLevel', label: 'Sustain Level', hint: 'ระดับเสียงที่เหลือหลังหัวโน้ต' },
      { id: 'release', label: 'Release', hint: 'ปล่อยคีย์แล้วเสียงหายช้าหรือเร็ว' },
    ],
  },
  {
    title: 'Tone',
    controls: [
      { id: 'brightness', label: 'Brightness', hint: 'ซ้ายหม่น ขวาใสประกาย' },
      { id: 'tone', label: 'Tone', hint: 'ซ้ายทุ้มนุ่ม ขวาแหลมคม' },
      { id: 'resonance', label: 'Resonance', hint: 'ความกังวานของตัวเครื่อง ในเสียงซินธ์คือยอดแหลมของฟิลเตอร์' },
    ],
  },
  {
    title: 'Space',
    controls: [
      { id: 'width', label: 'Stereo Width', hint: 'เสียงกว้างออกซ้ายขวาแค่ไหน' },
      { id: 'reverb', label: 'Reverb', hint: 'เสียงก้องของห้อง' },
      { id: 'chorus', label: 'Chorus', hint: 'ซ้อนเสียงให้หนาและไหว' },
      { id: 'delay', label: 'Delay', hint: 'เสียงสะท้อนตามจังหวะเพลง' },
    ],
  },
  {
    title: 'Dynamics',
    controls: [{ id: 'velocity', label: 'Velocity Response', hint: 'กดแรงกดเบาต่างกันมากแค่ไหน 0% คือดังเท่ากันเสมอ' }],
  },
];
export const KEY_CONTROLS: KeyControl[] = KEY_CONTROL_GROUPS.flatMap((g) => g.controls);

/** a setting of the instrument, or how much of an effect is mixed in */
export type ControlTarget = { param: string } | { fx: EffectType };
const PLAIN: Partial<Record<KeyControlId, string>> = {
  attack: 'attack',
  decay: 'decay',
  sustain: 'hold',
  sustainLevel: 'sustain',
  release: 'release',
  tone: 'tone',
  resonance: 'resonance',
  velocity: 'dynamics',
};
/** do the oscillators have copies of themselves to put left and right? */
const hasCopies = (p: InstrumentPreset): boolean =>
  [1, 2, 3].some((i) => p.params[`osc${i}On`] && Number(p.params[`osc${i}Unison`] ?? 1) > 1);

export function controlTarget(p: InstrumentPreset, id: KeyControlId): ControlTarget {
  const plain = PLAIN[id];
  if (plain) return { param: plain };
  if (id === 'brightness') return { param: p.engine === 'pro' || p.engine === 'synth' ? 'cutoff' : 'brightness' };
  if (id === 'width') return { param: p.engine === 'pro' && !hasCopies(p) ? 'wide' : 'width' };
  if (p.engine === 'crystal' && id !== 'delay') return { param: id };
  return { fx: id as EffectType };
}
const NAMES = new Map(KEY_CONTROLS.map((c) => [c.id, c.label]));
/** what a setting of this instrument is called on the panel, for everywhere else it is shown */
export function controlLabel(p: InstrumentPreset, param: string): string | undefined {
  const c = KEY_CONTROLS.find(({ id }) => {
    const t = controlTarget(p, id);
    return 'param' in t && t.param === param;
  });
  return c && NAMES.get(c.id);
}
/** what else can be set on a pad without opening the synth */
export const PAD_CONTROLS = ['layer', 'envAmount', 'fAttack', 'tone', 'drive', 'dynamics', 'glide', 'transpose'];
/** settings of one engine that are only useful now and then, in the order they are shown */
export const MORE_CONTROLS: Record<InstrumentPreset['engine'], string[]> = {
  sampler: ['layer', 'drive', 'body', 'tremolo', 'autopan', 'lfoRate', 'vibrato', 'glide', 'transpose'],
  crystal: ['space', 'tremolo', 'lfoRate', 'body', 'transpose'],
  synth: ['drive', 'body', 'tremolo', 'lfoRate', 'vibrato', 'glide', 'transpose'],
  pro: ['drive', 'envAmount', 'fDecay', 'glide', 'transpose'],
  drum: [],
};
