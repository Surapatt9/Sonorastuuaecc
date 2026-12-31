import { num, select, toggle, defaults, type ParamDef } from '@/model/params';
import type { EffectInstance, EffectType, InstrumentState, Params } from '@/model/types';
import { createEffect } from '../effects/defs';
import trims from './preset-trims.json';
import { GLASS_KEYS, GLASS_PRESETS } from './crystalPresets';
import { KEYBOARD_LIBRARY } from './keyboardLibrary';
import { RECORDED_KEYS, SYNTH_KEYBOARDS } from './keyboardPresets';
import type { Layer } from './layered';
import { PAD_LIBRARY } from './padPresets';
import { HOLD_HINT, proDefs } from './proParams';
import { PRO_INIT, PRO_KEYS, PRO_PRESETS, type ProPreset } from './proPresets';
import { isStereo } from './sampleBank';

export type InstrumentCategory = 'keys' | 'glass' | 'drums' | 'bass' | 'guitar' | 'synth' | 'pro' | 'pad' | 'strings' | 'more';
export const CATEGORIES: { id: InstrumentCategory; label: string }[] = [
  { id: 'keys', label: 'เปียโนและคีย์บอร์ด' },
  { id: 'glass', label: 'Glass & Crystal Keys' },
  { id: 'drums', label: 'ชุดกลอง' },
  { id: 'bass', label: 'เบส' },
  { id: 'guitar', label: 'กีตาร์' },
  { id: 'synth', label: 'ซินธิไซเซอร์' },
  { id: 'pro', label: 'SONORA Pro Synth' },
  { id: 'pad', label: 'Synth Pad' },
  { id: 'strings', label: 'เครื่องสาย' },
  { id: 'more', label: 'เครื่องเป่าและอื่น ๆ' },
];

export interface InstrumentPreset {
  id: string;
  name: string;
  category: InstrumentCategory;
  group: string;
  engine: 'sampler' | 'synth' | 'pro' | 'drum' | 'crystal';
  /** sample set, kit or glass tone */
  source?: string;
  cabinet?: boolean;
  /** more recordings that sound together with the first */
  layers?: Layer[];
  params: Params;
  /** effects that are part of the sound */
  fx?: [type: EffectType, params: Params][];
  /** playable range shown on the keyboard */
  low: number;
  high: number;
  /** where the on-screen keyboard opens */
  home: number;
  /** General MIDI program for MIDI files */
  program: number;
  about: string;
}

const common: ParamDef[] = [
  num('level', 'ความดัง', -24, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
  num('tone', 'โทนเสียง', 0, 100, 50, { origin: 50, step: 1, hint: 'ซ้ายทุ้มนุ่ม ขวาใสคม' }),
  num('body', 'เนื้อเสียงต่ำ', -12, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
  num('drive', 'Drive', 0, 100, 0, { unit: '%', step: 1, hint: 'ความแตกอุ่นของเสียง' }),
];
const samplerDefs: ParamDef[] = [
  ...common,
  num('attack', 'Attack', 0, 2000, 0, { unit: 'ms', step: 1 }),
  num('sustain', 'Sustain', 0, 100, 100, { unit: '%', step: 1, hint: 'ลดลงเสียงจะสั้นลงเหมือนเอามือแตะสาย' }),
  num('release', 'ความยาวหาง', 20, 4000, 250, { unit: 'ms', curve: 'log', hint: 'เสียงค้างนานเท่าไรหลังปล่อยโน้ต' }),
  num('dynamics', 'น้ำหนักมือ', 0, 150, 100, { unit: '%', step: 1, hint: 'เสียงดังเบาตามแรงกดมากแค่ไหน' }),
  num('vibrato', 'Vibrato', 0, 100, 0, { unit: '%', step: 1 }),
  num('tremolo', 'Tremolo', 0, 100, 0, { unit: '%', step: 1 }),
  num('lfoRate', 'ความเร็วสั่น', 0.1, 14, 5, { unit: 'Hz', curve: 'log' }),
  num('glide', 'Glide', 0, 600, 0, { unit: 'ms', step: 1, hint: 'โน้ตที่เล่นต่อเนื่องกันจะไหลเข้าหากัน (Portamento)' }),
  num('transpose', 'ย้ายคีย์', -24, 24, 0, { unit: 'st', step: 1, origin: 0 }),
  num('decay', 'Decay', 10, 200, 100, { unit: '%', step: 1, origin: 100, hint: 'เสียงจางเร็วหรือช้ากว่าที่อัดมา 100% คือตามจริง' }),
  num('hold', 'Hold', 0, 100, 100, { unit: '%', step: 1, hint: HOLD_HINT }),
  num('brightness', 'Brightness', 0, 100, 50, { origin: 50, step: 1, hint: 'ซ้ายหม่น ขวาเพิ่มประกาย' }),
  num('resonance', 'Resonance', 0, 100, 0, { unit: '%', step: 1, hint: 'สายอื่นในตัวเครื่องสั่นกังวานตามโน้ตที่เล่น' }),
  num('width', 'Stereo Width', 0, 150, 100, { unit: '%', step: 1, hint: '0% คือโมโน' }),
  num('autopan', 'Auto Pan', 0, 100, 0, { unit: '%', step: 1, hint: 'เทรโมโลสเตอริโอ เสียงวิ่งซ้ายขวาตามความเร็วสั่น' }),
  num('layer', 'เสียงซ้อน', 0, 100, 0, { unit: '%', step: 1, hint: 'ความดังของเสียงที่ซ้อนอยู่ข้างใต้' }),
];
const WAVES: [string, string][] = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['sawtooth', 'Saw'],
  ['square', 'Square'],
  ['pulse', 'Pulse'],
  ['hollow', 'Hollow'],
  ['glass', 'Glass'],
  ['vocal', 'Vocal'],
  ['organ', 'Organ'],
];
const synthDefs: ParamDef[] = [
  ...common,
  select('osc1Wave', 'Osc 1', 'sawtooth', WAVES),
  num('osc1Octave', 'Octave 1', -3, 3, 0, { step: 1, origin: 0 }),
  num('osc1Level', 'ระดับ 1', 0, 100, 100, { unit: '%', step: 1 }),
  select('osc2Wave', 'Osc 2', 'sawtooth', WAVES),
  num('osc2Octave', 'Octave 2', -3, 3, 0, { step: 1, origin: 0 }),
  num('osc2Semi', 'Semitone 2', -12, 12, 0, { unit: 'st', step: 1, origin: 0 }),
  num('osc2Detune', 'Detune 2', -50, 50, 0, { unit: 'ct', step: 1, origin: 0 }),
  num('osc2Level', 'ระดับ 2', 0, 100, 0, { unit: '%', step: 1 }),
  num('subLevel', 'Sub', 0, 100, 0, { unit: '%', step: 1 }),
  num('noiseLevel', 'Noise', 0, 100, 0, { unit: '%', step: 1 }),
  num('unison', 'Unison', 1, 7, 1, { step: 1 }),
  num('spread', 'Detune', 0, 60, 0, { unit: 'ct', step: 1 }),
  num('width', 'ความกว้าง', 0, 100, 0, { unit: '%', step: 1 }),
  num('fmAmount', 'FM', 0, 100, 0, { unit: '%', step: 1 }),
  num('fmRatio', 'FM Ratio', 0.5, 12, 2, { step: 0.01 }),
  num('fmDecay', 'FM Decay', 10, 4000, 400, { unit: 'ms', curve: 'log' }),
  num('fmSustain', 'FM Sustain', 0, 100, 20, { unit: '%', step: 1 }),
  select('filterType', 'ชนิดฟิลเตอร์', 'lowpass', [
    ['lowpass', 'Low-pass'],
    ['bandpass', 'Band-pass'],
    ['highpass', 'High-pass'],
  ]),
  num('cutoff', 'Cutoff', 40, 18000, 4000, { unit: 'Hz', curve: 'log' }),
  num('resonance', 'Resonance', 0, 100, 5, { unit: '%', step: 1 }),
  num('envAmount', 'Filter Env', -100, 100, 0, { unit: '%', step: 1, origin: 0 }),
  num('keytrack', 'Key Track', 0, 100, 40, { unit: '%', step: 1 }),
  num('fAttack', 'F Attack', 1, 4000, 1, { unit: 'ms', curve: 'log' }),
  num('fDecay', 'F Decay', 5, 6000, 300, { unit: 'ms', curve: 'log' }),
  num('fSustain', 'F Sustain', 0, 100, 0, { unit: '%', step: 1 }),
  num('attack', 'Attack', 1, 4000, 2, { unit: 'ms', curve: 'log' }),
  num('decay', 'Decay', 5, 6000, 300, { unit: 'ms', curve: 'log' }),
  num('sustain', 'Sustain', 0, 100, 70, { unit: '%', step: 1 }),
  num('release', 'Release', 20, 6000, 200, { unit: 'ms', curve: 'log' }),
  num('lfoRate', 'LFO Rate', 0.05, 14, 5, { unit: 'Hz', curve: 'log' }),
  num('vibrato', 'Vibrato', 0, 100, 0, { unit: '%', step: 1 }),
  num('lfoFilter', 'LFO Filter', 0, 100, 0, { unit: '%', step: 1 }),
  num('tremolo', 'Tremolo', 0, 100, 0, { unit: '%', step: 1 }),
  num('punch', 'Punch', 0, 100, 0, { unit: '%', step: 1 }),
  toggle('mono', 'Mono', false),
  num('glide', 'Glide', 0, 600, 0, { unit: 'ms', step: 1 }),
  num('dynamics', 'น้ำหนักมือ', 0, 150, 80, { unit: '%', step: 1 }),
  num('transpose', 'ย้ายคีย์', -24, 24, 0, { unit: 'st', step: 1, origin: 0 }),
  num('hold', 'Hold', 0, 100, 100, { unit: '%', step: 1, hint: HOLD_HINT }),
];
const drumDefs: ParamDef[] = [
  ...common,
  num('tune', 'จูนทั้งชุด', -12, 12, 0, { unit: 'st', step: 0.5, origin: 0 }),
  num('decay', 'ความยาวเสียง', 5, 100, 100, { unit: '%', step: 1 }),
  num('dynamics', 'น้ำหนักมือ', 0, 150, 100, { unit: '%', step: 1, hint: 'เสียงดังเบาตามแรงกดมากแค่ไหน' }),
];
const crystalDefs: ParamDef[] = [
  num('attack', 'Attack', 0, 2000, 1, { unit: 'ms', step: 1 }),
  num('decay', 'Decay', 50, 8000, 1500, { unit: 'ms', curve: 'log', hint: 'เวลาที่เสียงลดจากหัวโน้ตลงถึง Sustain' }),
  num('sustain', 'Sustain', 0, 100, 60, { unit: '%', step: 1, hint: 'เสียงกังวานที่เหลือหลัง Decay' }),
  num('release', 'Release', 20, 8000, 900, { unit: 'ms', curve: 'log' }),
  num('brightness', 'Brightness', 0, 100, 50, { origin: 50, step: 1, hint: 'ซ้ายนวล ขวาใสประกาย' }),
  num('resonance', 'Resonance', 0, 100, 0, { unit: '%', step: 1, hint: 'แก้วรอบตัวสั่นกังวานตามโน้ตที่เล่น' }),
  num('reverb', 'Reverb', 0, 100, 0, { unit: '%', step: 1 }),
  num('space', 'ความยาว Reverb', 0.4, 10, 2.6, { unit: 's', curve: 'log' }),
  num('chorus', 'Chorus', 0, 100, 0, { unit: '%', step: 1 }),
  num('width', 'Stereo Width', 0, 150, 100, { unit: '%', step: 1 }),
  num('dynamics', 'Velocity', 0, 150, 100, { unit: '%', step: 1, hint: 'เสียงดังและใสตามแรงกดมากแค่ไหน' }),
  num('tremolo', 'Tremolo', 0, 100, 0, { unit: '%', step: 1 }),
  num('lfoRate', 'ความเร็วสั่น', 0.1, 14, 5, { unit: 'Hz', curve: 'log' }),
  num('body', 'เนื้อเสียงต่ำ', -12, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
  num('transpose', 'ย้ายคีย์', -24, 24, 0, { unit: 'st', step: 1, origin: 0 }),
  num('level', 'ความดัง', -24, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
  num('hold', 'Hold', 0, 100, 100, { unit: '%', step: 1, hint: HOLD_HINT }),
  num('tone', 'Tone', 0, 100, 50, { origin: 50, step: 1, hint: 'ซ้ายทุ้มนุ่ม ขวาใสคม' }),
];
export const ENGINE_PARAMS: Record<InstrumentPreset['engine'], ParamDef[]> = {
  sampler: samplerDefs,
  synth: synthDefs,
  pro: proDefs,
  drum: drumDefs,
  crystal: crystalDefs,
};

/** the settings of one sound: those of its engine, without the ones it has no use for */
export const paramDefs = (p: InstrumentPreset): ParamDef[] => ENGINE_PARAMS[p.engine].filter((d) => d.key !== 'layer' || !!p.layers);

/** how the synth's many controls are laid out on its panel */
export const SYNTH_GROUPS: { title: string; keys: string[] }[] = [
  {
    title: 'Oscillator',
    keys: [
      'osc1Wave',
      'osc1Octave',
      'osc1Level',
      'osc2Wave',
      'osc2Octave',
      'osc2Semi',
      'osc2Detune',
      'osc2Level',
      'subLevel',
      'noiseLevel',
    ],
  },
  { title: 'Unison และ FM', keys: ['unison', 'spread', 'width', 'fmAmount', 'fmRatio', 'fmDecay', 'fmSustain'] },
  { title: 'Filter', keys: ['filterType', 'cutoff', 'resonance', 'envAmount', 'keytrack', 'fAttack', 'fDecay', 'fSustain'] },
  { title: 'Envelope', keys: ['attack', 'decay', 'sustain', 'hold', 'release', 'punch'] },
  { title: 'LFO และการเล่น', keys: ['lfoRate', 'vibrato', 'lfoFilter', 'tremolo', 'mono', 'glide', 'dynamics', 'transpose'] },
  { title: 'Output', keys: ['tone', 'body', 'drive', 'level'] },
];

const P: InstrumentPreset[] = [];
const sampler = (
  id: string,
  name: string,
  category: InstrumentCategory,
  group: string,
  source: string,
  params: Params,
  low: number,
  high: number,
  home: number,
  program: number,
  about: string,
  cabinet = false,
) => P.push({ id, name, category, group, engine: 'sampler', source, params, low, high, home, program, about, cabinet });
/** effects that belong to a sound */
const withFx = (id: string, fx: InstrumentPreset['fx']) => {
  P.find((p) => p.id === id)!.fx = fx;
};
const synth = (
  id: string,
  name: string,
  category: InstrumentCategory,
  group: string,
  params: Params,
  home: number,
  program: number,
  about: string,
) => P.push({ id, name, category, group, engine: 'synth', params, low: 21, high: 108, home, program, about });
const kit = (id: string, name: string, group: string, program: number, about: string, params: Params = {}) =>
  P.push({ id, name, category: 'drums', group, engine: 'drum', source: id, params, low: 24, high: 81, home: 36, program, about });

sampler('grand-piano', 'Grand Piano', 'keys', 'Piano', 'grand-piano', { release: 260 }, 21, 108, 48, 0, 'แกรนด์เปียโนจริง สองระดับน้ำหนักมือ');
sampler(
  'bright-piano',
  'Bright Piano Classic',
  'keys',
  'Piano',
  'grand-piano',
  { release: 220, tone: 68, body: -2.5 },
  21,
  108,
  48,
  1,
  'เปียโนใส เด่นในวงดนตรี',
);
sampler(
  'felt-piano',
  'Felt Piano Classic',
  'keys',
  'Piano',
  'grand-piano',
  { release: 500, tone: 27, body: 2, attack: 6 },
  21,
  108,
  48,
  0,
  'เปียโนนุ่มแบบสักหลาด เหมาะกับเพลงช้า',
);
sampler(
  'electric-piano',
  'Electric Piano',
  'keys',
  'Electric',
  'electric-piano',
  { release: 220, tremolo: 18, lfoRate: 4.6 },
  24,
  96,
  48,
  4,
  'เปียโนไฟฟ้าแบบซี่โลหะ อุ่นและกลม',
);
sampler(
  'dirty-ep',
  'Dirty EP',
  'keys',
  'Electric',
  'electric-piano',
  { release: 200, drive: 26, tone: 44 },
  24,
  96,
  48,
  4,
  'เปียโนไฟฟ้าแตกนิด ๆ แนวโซล',
  true,
);
synth(
  'drawbar-organ',
  'Drawbar Organ',
  'keys',
  'Organ',
  {
    osc1Wave: 'organ',
    osc2Wave: 'sine',
    osc2Octave: 2,
    osc2Level: 14,
    cutoff: 7000,
    attack: 4,
    decay: 60,
    sustain: 95,
    release: 50,
    vibrato: 7,
    tremolo: 22,
    lfoRate: 6.3,
    dynamics: 20,
    drive: 6,
  },
  48,
  16,
  'ออร์แกนพร้อมลำโพงหมุน',
);

kit('kit-studio', 'Acoustic Studio Kit', 'กลองจริง', 0, 'กลองชุดสตูดิโอ เสียงสะอาด ใช้ได้ทุกแนว');
kit('kit-room', 'Room Kit', 'กลองจริง', 8, 'กลองชุดในห้องอัด มีบรรยากาศ');
kit('kit-rock', 'Rock Kit', 'กลองจริง', 16, 'กลองหนักแน่นสำหรับร็อก');
kit('kit-jazz', 'Jazz Brush Kit', 'กลองจริง', 32, 'กลองแจ๊สพร้อมแปรงปัด');
kit('kit-perc', 'Percussion Kit', 'กลองจริง', 0, 'คองก้า บองโก้ และเครื่องเคาะมือ');
kit('kit-808', 'Analog 808', 'ดรัมแมชชีน', 25, 'ดรัมแมชชีนอนาล็อก คิกยาวทุ้มลึก');
kit('kit-909', 'House 909', 'ดรัมแมชชีน', 24, 'คิกกระแทก ไฮแฮตคม สำหรับเฮาส์และเทคโน');
kit('kit-trap', 'Trap Kit', 'ดรัมแมชชีน', 25, 'ซับหนัก สแนร์แห้ง ไฮแฮตถี่');
kit('kit-lofi', 'Lo-Fi Kit', 'ดรัมแมชชีน', 0, 'กลองผ่านแซมเพลอร์เก่า เสียงฝุ่น ๆ');

sampler('finger-bass', 'Finger Bass', 'bass', 'Electric Bass', 'finger-bass', { release: 90 }, 28, 67, 28, 33, 'เบสไฟฟ้าดีดนิ้ว กลมและแน่น');
sampler('pick-bass', 'Pick Bass', 'bass', 'Electric Bass', 'pick-bass', { release: 90, tone: 56 }, 28, 67, 28, 34, 'เบสไฟฟ้าใช้ปิ๊ก หัวเสียงชัด');
sampler('slap-bass', 'Slap Bass', 'bass', 'Electric Bass', 'slap-bass', { release: 80 }, 28, 67, 28, 36, 'เบสสแลป เด้งและคม');
sampler(
  'drive-bass',
  'Drive Bass',
  'bass',
  'Electric Bass',
  'pick-bass',
  { release: 90, drive: 34, body: 3 },
  28,
  67,
  28,
  34,
  'เบสแตกผ่านแอมป์ สำหรับร็อก',
  true,
);
sampler('upright-bass', 'Acoustic Bass', 'bass', 'Electric Bass', 'upright-bass', { release: 120 }, 28, 67, 28, 32, 'ดับเบิลเบสดีด สำหรับแจ๊ส');
synth(
  'sub-bass',
  'Sub Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sine',
    osc2Wave: 'triangle',
    osc2Level: 18,
    cutoff: 900,
    attack: 3,
    decay: 200,
    sustain: 100,
    release: 90,
    mono: true,
    glide: 30,
    drive: 6,
    dynamics: 40,
  },
  24,
  38,
  'ซับลึก นิ่ง รองพื้นเพลง',
);
synth(
  'analog-bass',
  'Analog Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'square',
    osc2Octave: -1,
    osc2Level: 55,
    subLevel: 35,
    cutoff: 340,
    resonance: 18,
    envAmount: 42,
    fDecay: 210,
    fSustain: 12,
    attack: 2,
    decay: 420,
    sustain: 70,
    release: 90,
    mono: true,
    glide: 25,
    drive: 10,
  },
  24,
  38,
  'เบสอนาล็อกหนา มีหัวฟิลเตอร์',
);
synth(
  'acid-bass',
  'Acid Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sawtooth',
    cutoff: 300,
    resonance: 66,
    envAmount: 72,
    fDecay: 190,
    fSustain: 4,
    attack: 2,
    decay: 380,
    sustain: 55,
    release: 70,
    mono: true,
    glide: 55,
    drive: 30,
  },
  24,
  38,
  'เบสแอซิด ฟิลเตอร์ร้องได้',
);
synth(
  'reese-bass',
  'Reese Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'sawtooth',
    osc2Detune: 14,
    osc2Level: 90,
    unison: 2,
    spread: 16,
    subLevel: 45,
    cutoff: 780,
    resonance: 8,
    lfoFilter: 16,
    lfoRate: 0.35,
    attack: 6,
    decay: 300,
    sustain: 90,
    release: 140,
    mono: true,
    glide: 40,
    drive: 14,
  },
  24,
  39,
  'เบสกว้างหมุนวน แนว D&B',
);
synth(
  '808-bass',
  '808 Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sine',
    osc2Wave: 'triangle',
    osc2Level: 8,
    cutoff: 1500,
    punch: 44,
    attack: 1,
    decay: 2600,
    sustain: 0,
    release: 320,
    mono: true,
    glide: 70,
    drive: 30,
    dynamics: 50,
  },
  24,
  39,
  'เบส 808 หางยาว สไลด์ได้',
);
synth(
  'fm-bass',
  'FM Bass',
  'bass',
  'Synth Bass',
  {
    osc1Wave: 'sine',
    fmAmount: 42,
    fmRatio: 1,
    fmDecay: 260,
    fmSustain: 14,
    subLevel: 30,
    cutoff: 5000,
    attack: 1,
    decay: 700,
    sustain: 40,
    release: 90,
    mono: true,
    drive: 8,
  },
  24,
  38,
  'เบสดิจิทัล หัวเสียงแข็ง',
);

sampler(
  'nylon-guitar',
  'Acoustic Nylon',
  'guitar',
  'Acoustic Guitar',
  'nylon-guitar',
  { release: 220 },
  40,
  88,
  40,
  24,
  'กีตาร์คลาสสิกสายไนลอน นุ่ม',
);
sampler(
  'steel-guitar',
  'Acoustic Steel String',
  'guitar',
  'Acoustic Guitar',
  'steel-guitar',
  { release: 260 },
  40,
  88,
  40,
  25,
  'กีตาร์โปร่งสายเหล็ก ใสกังวาน',
);
sampler('clean-guitar', 'Clean Electric', 'guitar', 'Electric Guitar', 'clean-guitar', { release: 180 }, 40, 88, 40, 27, 'กีตาร์ไฟฟ้าเสียงคลีน');
sampler(
  'muted-guitar',
  'Palm Mute',
  'guitar',
  'Electric Guitar',
  'muted-guitar',
  { release: 120 },
  40,
  88,
  40,
  28,
  'กีตาร์ไฟฟ้าอุดสาย สำหรับริทึม',
);
sampler(
  'crunch-guitar',
  'Crunch',
  'guitar',
  'Electric Guitar',
  'clean-guitar',
  { release: 180, drive: 38 },
  40,
  88,
  40,
  29,
  'กีตาร์คลีนผ่านแอมป์หลอด แตกกำลังดี',
  true,
);
sampler(
  'overdrive-guitar',
  'Overdrive Lead',
  'guitar',
  'Electric Guitar',
  'overdrive-guitar',
  { release: 200, vibrato: 10 },
  40,
  88,
  52,
  29,
  'กีตาร์โอเวอร์ไดรฟ์ เสียงยาวสำหรับโซโล',
);
sampler(
  'distortion-guitar',
  'Distortion',
  'guitar',
  'Electric Guitar',
  'distortion-guitar',
  { release: 160 },
  40,
  88,
  40,
  30,
  'กีตาร์แตกหนัก สำหรับพาวเวอร์คอร์ด',
);

synth(
  'warm-pad',
  'Warm Pad',
  'synth',
  'Pad',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'triangle',
    osc2Octave: -1,
    osc2Level: 45,
    unison: 4,
    spread: 16,
    width: 90,
    cutoff: 1300,
    resonance: 6,
    lfoFilter: 7,
    lfoRate: 0.22,
    attack: 620,
    decay: 900,
    sustain: 85,
    release: 1700,
    dynamics: 50,
  },
  48,
  89,
  'แพดอุ่น กว้าง ปูพื้นเพลง',
);
synth(
  'vocal-pad',
  'Vocal Pad',
  'synth',
  'Pad',
  {
    osc1Wave: 'vocal',
    osc2Wave: 'vocal',
    osc2Detune: 9,
    osc2Level: 70,
    unison: 3,
    spread: 12,
    width: 80,
    cutoff: 3200,
    attack: 480,
    decay: 800,
    sustain: 90,
    release: 1300,
    vibrato: 7,
    lfoRate: 4.4,
    noiseLevel: 6,
    dynamics: 50,
  },
  48,
  91,
  'แพดคล้ายเสียงคนร้องประสาน',
);
synth(
  'synth-strings',
  'Synth Strings',
  'synth',
  'Pad',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'sawtooth',
    osc2Octave: 1,
    osc2Level: 40,
    unison: 5,
    spread: 20,
    width: 100,
    cutoff: 4200,
    attack: 260,
    decay: 600,
    sustain: 90,
    release: 700,
    vibrato: 5,
    dynamics: 50,
  },
  48,
  50,
  'สตริงสังเคราะห์ยุค 80',
);
synth(
  'saw-lead',
  'Saw Lead',
  'synth',
  'Lead',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'sawtooth',
    osc2Octave: 1,
    osc2Level: 28,
    unison: 3,
    spread: 12,
    width: 30,
    cutoff: 5200,
    resonance: 10,
    envAmount: 14,
    fDecay: 260,
    attack: 3,
    decay: 300,
    sustain: 85,
    release: 160,
    vibrato: 9,
    lfoRate: 5.4,
    mono: true,
    glide: 35,
  },
  60,
  81,
  'ลีดหนา ตัดผ่านมิกซ์',
);
synth(
  'square-lead',
  'Square Lead',
  'synth',
  'Lead',
  {
    osc1Wave: 'square',
    osc2Wave: 'pulse',
    osc2Level: 40,
    osc2Detune: 7,
    cutoff: 3600,
    resonance: 8,
    attack: 4,
    decay: 250,
    sustain: 85,
    release: 140,
    vibrato: 12,
    lfoRate: 5.6,
    mono: true,
    glide: 45,
  },
  60,
  80,
  'ลีดกลมแบบเกมยุคเก่า',
);
synth(
  'soft-lead',
  'Soft Lead',
  'synth',
  'Lead',
  {
    osc1Wave: 'triangle',
    osc2Wave: 'sine',
    osc2Octave: 1,
    osc2Level: 30,
    noiseLevel: 5,
    cutoff: 6000,
    attack: 28,
    decay: 300,
    sustain: 90,
    release: 240,
    vibrato: 14,
    lfoRate: 5,
    mono: true,
    glide: 60,
  },
  60,
  80,
  'ลีดนุ่มคล้ายขลุ่ย',
);
synth(
  'digital-pluck',
  'Digital Pluck',
  'synth',
  'Pluck',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'square',
    osc2Octave: 1,
    osc2Level: 25,
    unison: 3,
    spread: 10,
    width: 60,
    cutoff: 700,
    resonance: 14,
    envAmount: 74,
    fDecay: 180,
    attack: 1,
    decay: 420,
    sustain: 0,
    release: 380,
  },
  60,
  88,
  'พลัคสั้นสดใส สำหรับ EDM',
);
synth(
  'soft-pluck',
  'Soft Pluck',
  'synth',
  'Pluck',
  {
    osc1Wave: 'triangle',
    fmAmount: 16,
    fmRatio: 3,
    fmDecay: 120,
    fmSustain: 0,
    osc2Wave: 'sine',
    osc2Octave: 1,
    osc2Level: 22,
    cutoff: 5000,
    attack: 1,
    decay: 700,
    sustain: 0,
    release: 600,
  },
  60,
  88,
  'พลัคนุ่มแบบกล่องดนตรี',
);
synth(
  'ambient-drift',
  'Drift',
  'synth',
  'Ambient',
  {
    osc1Wave: 'glass',
    osc2Wave: 'sine',
    osc2Octave: -1,
    osc2Level: 60,
    unison: 3,
    spread: 14,
    width: 100,
    noiseLevel: 9,
    cutoff: 2600,
    lfoFilter: 14,
    lfoRate: 0.11,
    attack: 1500,
    decay: 1500,
    sustain: 90,
    release: 3600,
    dynamics: 40,
  },
  48,
  95,
  'แอมเบียนต์ลอย ค่อย ๆ เปลี่ยน',
);
synth(
  'ambient-aurora',
  'Aurora',
  'synth',
  'Ambient',
  {
    osc1Wave: 'sine',
    fmAmount: 9,
    fmRatio: 5.02,
    fmDecay: 2600,
    fmSustain: 40,
    osc2Wave: 'vocal',
    osc2Octave: 1,
    osc2Level: 22,
    unison: 4,
    spread: 11,
    width: 100,
    cutoff: 5200,
    lfoFilter: 9,
    lfoRate: 0.17,
    attack: 900,
    decay: 1200,
    sustain: 80,
    release: 3000,
    tremolo: 10,
    dynamics: 40,
  },
  48,
  99,
  'ประกายแสงกว้าง สำหรับซาวด์สเคป',
);
synth(
  'supersaw',
  'Supersaw',
  'synth',
  'Electronic',
  {
    osc1Wave: 'sawtooth',
    osc2Wave: 'sawtooth',
    osc2Octave: 1,
    osc2Level: 30,
    unison: 7,
    spread: 26,
    width: 100,
    cutoff: 9500,
    attack: 4,
    decay: 400,
    sustain: 85,
    release: 320,
    dynamics: 60,
  },
  48,
  81,
  'ซูเปอร์ซอว์ สำหรับดรอป',
);
synth(
  'stab',
  'Techno Stab',
  'synth',
  'Electronic',
  {
    osc1Wave: 'pulse',
    osc2Wave: 'sawtooth',
    osc2Semi: 7,
    osc2Level: 60,
    unison: 2,
    spread: 9,
    width: 50,
    cutoff: 600,
    resonance: 26,
    envAmount: 58,
    fDecay: 150,
    attack: 1,
    decay: 240,
    sustain: 0,
    release: 200,
    drive: 14,
  },
  48,
  90,
  'คอร์ดสแตปสั้น แนวเทคโน',
);
synth(
  'fm-bell',
  'FM Bell',
  'synth',
  'Electronic',
  {
    osc1Wave: 'sine',
    fmAmount: 46,
    fmRatio: 3.5,
    fmDecay: 900,
    fmSustain: 6,
    osc2Wave: 'sine',
    osc2Octave: 1,
    osc2Level: 25,
    cutoff: 12000,
    attack: 1,
    decay: 1800,
    sustain: 0,
    release: 1500,
  },
  60,
  14,
  'ระฆังดิจิทัล กังวาน',
);
synth(
  'chip',
  '8-Bit',
  'synth',
  'Electronic',
  { osc1Wave: 'square', cutoff: 16000, attack: 1, decay: 90, sustain: 70, release: 40, dynamics: 40, vibrato: 4, lfoRate: 7 },
  60,
  80,
  'เสียงเกมคอนโซลยุคแรก',
);

sampler(
  'violin',
  'Violin',
  'strings',
  'Solo',
  'violin',
  { attack: 40, release: 180, vibrato: 12, lfoRate: 5.6 },
  55,
  100,
  60,
  40,
  'ไวโอลินเดี่ยว',
);
sampler(
  'cello',
  'Cello',
  'strings',
  'Solo',
  'cello',
  { attack: 45, release: 220, vibrato: 10, lfoRate: 5.2 },
  36,
  76,
  36,
  42,
  'เชลโลเดี่ยว ทุ้มลึก',
);
sampler(
  'string-ensemble',
  'String Ensemble',
  'strings',
  'Ensemble',
  'string-ensemble',
  { attack: 90, release: 520 },
  28,
  98,
  48,
  48,
  'วงเครื่องสายเต็มวง',
);
sampler(
  'slow-strings',
  'Slow Strings',
  'strings',
  'Ensemble',
  'string-ensemble',
  { attack: 520, release: 1100, tone: 44 },
  28,
  98,
  48,
  49,
  'เครื่องสายค่อย ๆ โผล่ สำหรับเพลงช้า',
);
sampler('pizzicato', 'Pizzicato', 'strings', 'Ensemble', 'pizzicato', { release: 400 }, 28, 98, 48, 45, 'เครื่องสายดีดนิ้ว');

sampler('choir', 'Choir Aahs', 'more', 'เสียงร้อง', 'choir', { attack: 110, release: 420 }, 36, 84, 48, 52, 'คอรัสประสานเสียง “อา”');
sampler(
  'brass-section',
  'Brass Section',
  'more',
  'เครื่องเป่า',
  'brass-section',
  { attack: 12, release: 140 },
  36,
  88,
  48,
  61,
  'วงเครื่องทองเหลือง',
);
sampler('alto-sax', 'Alto Sax', 'more', 'เครื่องเป่า', 'alto-sax', { attack: 14, release: 110, vibrato: 14 }, 49, 81, 55, 65, 'อัลโตแซกโซโฟน');
sampler('flute', 'Flute', 'more', 'เครื่องเป่า', 'flute', { attack: 22, release: 130, vibrato: 12 }, 60, 96, 60, 73, 'ฟลุต ใสและเบา');
sampler('dulcimer', 'Hammered Dulcimer', 'more', 'เครื่องเคาะ', 'dulcimer', { release: 900 }, 48, 100, 60, 15, 'พิณตีด้วยไม้ โทนใกล้เคียงขิม');
sampler('marimba', 'Marimba', 'more', 'เครื่องเคาะ', 'marimba', { release: 500 }, 45, 96, 48, 12, 'มาริมบาไม้ เสียงกลม');
sampler(
  'orchestra-hit',
  'Orchestra Hit',
  'more',
  'ออร์เคสตรา',
  'orchestra-hit',
  { release: 700 },
  36,
  96,
  48,
  55,
  'ทั้งวงกระแทกพร้อมกันสั้น ๆ สำหรับเน้นจังหวะและช่วงเปลี่ยนท่อน',
);

/* Newer sounds stay behind the older ones: the MIDI importer takes the first match for a General MIDI program. */
sampler(
  'upright-piano',
  'Upright Piano',
  'keys',
  'Piano',
  'upright-piano',
  { release: 240 },
  21,
  108,
  48,
  0,
  'อัปไรต์เปียโน Kawai อัดจริง เสียงใกล้ชิดแบบห้องซ้อม',
);
sampler(
  'soft-piano',
  'Soft Piano',
  'keys',
  'Piano',
  'upright-piano',
  { release: 620, tone: 31, body: 2.5, attack: 9, dynamics: 70 },
  21,
  108,
  48,
  0,
  'เปียโนนุ่มหางยาว สำหรับบัลลาดและดนตรีประกอบ',
);
withFx('soft-piano', [['reverb', { space: 'hall', decay: 2.6, predelay: 12, damping: 60, mix: 20 }]]);
sampler(
  'rhodes-piano',
  'Rhodes Electric Piano',
  'keys',
  'Electric',
  'rhodes-piano',
  { release: 240 },
  29,
  100,
  48,
  4,
  'Rhodes Mark I อัดจริงสามระดับน้ำหนักมือ เบานุ่ม แรงแล้วกัด',
);
withFx('rhodes-piano', [['chorus', { rate: 0.55, depth: 28, delay: 11, width: 90, mix: 26 }]]);
sampler(
  'wurlitzer-piano',
  'Wurlitzer',
  'keys',
  'Electric',
  'wurlitzer-piano',
  { release: 170, tremolo: 34, lfoRate: 5.6, drive: 8 },
  33,
  96,
  48,
  4,
  'Wurlitzer EP200 อัดจริง หัวเสียงกัดพร้อมเทรโมโล',
);
sampler(
  'stage-piano',
  'Stage Piano',
  'keys',
  'Electric',
  'stage-piano',
  { release: 230, tone: 56 },
  27,
  108,
  48,
  2,
  'Yamaha CP80 เปียโนเวทีสายจริงยุค 80 คมชัดท่ามกลางวง',
);
withFx('stage-piano', [['chorus', { rate: 0.7, depth: 32, delay: 9, width: 100, mix: 28 }]]);
sampler(
  'clavinet',
  'Clavinet',
  'keys',
  'Electric',
  'clavinet',
  { release: 60, tone: 60, dynamics: 120 },
  31,
  91,
  48,
  7,
  'คลาวิเน็ต เด้งแบบฟังก์',
);
sampler('pipe-organ', 'Pipe Organ', 'keys', 'Organ', 'pipe-organ', { release: 420, dynamics: 0 }, 36, 96, 48, 19, 'ออร์แกนท่อในโบสถ์');
withFx('pipe-organ', [['reverb', { space: 'cathedral', decay: 4.2, predelay: 24, mix: 24 }]]);
sampler(
  'hammond-organ',
  'Hammond Organ',
  'keys',
  'Organ',
  'hammond-organ',
  { release: 60, dynamics: 15, drive: 12, tremolo: 16, lfoRate: 6.6 },
  36,
  96,
  48,
  17,
  'แฮมมอนด์ B3 ผ่านลำโพงหมุน',
);
withFx('hammond-organ', [['chorus', { rate: 6.4, depth: 9, delay: 4, width: 100, mix: 50 }]]);

kit('kit-pop', 'Pop Kit', 'กลองจริง', 0, 'สแนร์ซ้อนเสียงตบมือ คิกสั้นกระชับ ใสพร้อมออกอากาศ');
kit('kit-club', 'Jazz Kit', 'กลองจริง', 32, 'ชุดเล็กจูนสูงแบบบีบอป กังวาน มีฉาบไรด์นำ');
kit('kit-vintage', 'Vintage Kit', 'กลองจริง', 0, 'กลองยุค 60–70 หนังอุดผ้า อัดผ่านเทป แห้งและอุ่น');
kit('kit-electronic', 'Electronic Kit', 'ดรัมแมชชีน', 24, 'กลองสังเคราะห์ล้วน ทอมดิ่งแบบ Simmons สำหรับ EDM และซินธ์ป๊อป');
kit('kit-hiphop', 'Hip-Hop Kit', 'ดรัมแมชชีน', 25, 'คิกซับหนา สแนร์แซมเปิลกร้าน แนว Boom Bap');

const pro = (x: ProPreset, category: InstrumentCategory, group: string = x.group) =>
  P.push({
    id: x.id,
    name: x.name,
    category,
    group,
    engine: 'pro',
    params: x.params,
    fx: x.fx,
    low: 21,
    high: 108,
    home: x.home,
    program: x.program,
    about: x.about,
  });
for (const x of PRO_KEYS) pro(x, 'keys', x.id === 'digital-piano' ? 'Electric' : 'Piano');
for (const x of PRO_PRESETS) pro(x, 'pro');
pro(PRO_INIT, 'pro');

for (const [list, group] of [
  [GLASS_KEYS, 'เครื่องดนตรี'],
  [GLASS_PRESETS, 'พรีเซ็ต'],
] as const)
  for (const { tone, ...x } of list) P.push({ ...x, category: 'glass', group, engine: 'crystal', source: tone });
sampler(
  'fretless-bass',
  'Fretless Bass',
  'bass',
  'Electric Bass',
  'fretless-bass',
  { release: 130, vibrato: 8 },
  28,
  67,
  28,
  35,
  'เบสไร้เฟรต เสียงร้องหวาน เลื่อนโน้ตนุ่ม',
);
sampler(
  'electric-bass',
  'Electric Bass',
  'bass',
  'Electric Bass',
  'finger-bass',
  { release: 100, drive: 12, body: 1.5, tone: 46 },
  28,
  67,
  28,
  33,
  'เบสไฟฟ้าผ่านแอมป์หลอดและตู้ลำโพง อุ่นและเข้ากับทุกแนว',
  true,
);
sampler(
  'muted-bass',
  'Muted Bass',
  'bass',
  'Electric Bass',
  'finger-bass',
  { release: 60, sustain: 6, tone: 34, body: 2 },
  28,
  67,
  28,
  33,
  'เบสอุดสายด้วยสันมือ สั้น ทุ้ม แน่น',
);
sampler(
  'jazz-guitar',
  'Jazz Guitar',
  'guitar',
  'Electric Guitar',
  'jazz-guitar',
  { release: 190 },
  40,
  88,
  40,
  26,
  'กีตาร์ฮอลโลว์บอดี้ เสียงกลมอุ่น สำหรับแจ๊ส',
);
sampler(
  'ambient-guitar',
  'Ambient Guitar',
  'guitar',
  'Electric Guitar',
  'clean-guitar',
  { release: 900, attack: 45, tone: 54 },
  40,
  88,
  40,
  27,
  'กีตาร์คลีนลอยในห้องกว้าง มีเสียงสะท้อนยาว',
);
withFx('ambient-guitar', [
  ['chorus', { rate: 0.4, depth: 40, delay: 14, width: 100, mix: 34 }],
  ['delay', { mix: 30 }],
  ['reverb', { space: 'cathedral', decay: 6, predelay: 30, mix: 42 }],
]);

/* the rest of the keyboard library */
for (const x of RECORDED_KEYS) P.push({ ...x, category: 'keys', engine: 'sampler' });
for (const x of SYNTH_KEYBOARDS) pro(x, 'keys', x.id === 'space-keys' ? 'Cinematic' : 'Synth Keys');

/* pads that are held under a song */
for (const f of PAD_LIBRARY)
  for (const x of f.sounds) P.push({ ...x, category: 'pad', group: f.label, engine: 'pro', low: 24, high: 96, home: 48 });

/** the sounds of the virtual keyboard, in the order they are offered */
export const KEYBOARD_SOUNDS = KEYBOARD_LIBRARY.flatMap((c) => [...c.sounds, ...c.more]);
{
  // they are listed in the same order everywhere else
  const keys = KEYBOARD_SOUNDS.map((id) => P.find((p) => p.id === id && p.category === 'keys')).filter((p) => !!p);
  P.forEach((p, i) => {
    if (p.category === 'keys') P[i] = keys.shift() ?? p;
  });
}
/** the kits of the virtual drum set, in the order they are offered */
export const DRUM_SETS = [
  'kit-studio',
  'kit-rock',
  'kit-pop',
  'kit-club',
  'kit-jazz',
  'kit-electronic',
  'kit-hiphop',
  'kit-vintage',
  'kit-perc',
];

export const PRESETS: readonly InstrumentPreset[] = P;
const byId = new Map(P.map((p) => [p.id, p]));
export const getPreset = (id: string): InstrumentPreset => byId.get(id) ?? byId.get('grand-piano')!;
export const presetsIn = (c: InstrumentCategory): InstrumentPreset[] => P.filter((p) => p.category === c);

/** dB that brings every preset to the same loudness, measured by tests/calibrate */
export const presetTrim = (id: string): number => (trims as Record<string, number>)[id] ?? 0;

export const presetParams = (p: InstrumentPreset): Params => ({
  ...defaults(ENGINE_PARAMS[p.engine]),
  // a recording in mono has no width of its own
  ...(p.engine === 'sampler' && !isStereo(p.source!) ? { width: 0 } : {}),
  ...p.params,
});
export const instrumentFromPreset = (id: string): InstrumentState => {
  const p = getPreset(id);
  return { presetId: p.id, params: presetParams(p) };
};
/** settings of a stored instrument, completed with defaults added in newer versions */
export const resolveParams = (i: InstrumentState): Params => ({ ...presetParams(getPreset(i.presetId)), ...i.params });
/** pads have a place for a hall beside the one for the other rooms */
const ownFxId = (presetId: string, type: EffectType, params: Params): string =>
  type === 'reverb' && params.space === 'hall' && getPreset(presetId).category === 'pad' ? 'own-hall' : `own-${type}`;
const builtIn = new Map<string, EffectInstance[]>();
/** effects of the sound itself: the user's version, or the ones its preset comes with */
export function resolveFx(i: InstrumentState): EffectInstance[] {
  if (i.fx) return i.fx;
  let fx = builtIn.get(i.presetId);
  if (!fx) {
    fx = (getPreset(i.presetId).fx ?? []).map(([type, params]) => ({
      ...createEffect(type, params),
      id: ownFxId(i.presetId, type, params),
    }));
    builtIn.set(i.presetId, fx);
  }
  return fx;
}
export const isDrumPreset = (id: string): boolean => getPreset(id).engine === 'drum';
