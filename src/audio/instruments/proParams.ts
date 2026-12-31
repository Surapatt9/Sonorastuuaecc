import { b, n, num, s, select, toggle, type ParamDef } from '@/model/params';
import type { Params } from '@/model/types';
import { FILTERS, LFO_SHAPES, LFO_TARGETS, MODES, SYNTH_KEYS, WHEEL_TARGETS } from '../dsp/polysynth';
import { WAVES } from '../dsp/wavetable';

/** Controls of SONORA PRO SYNTH, and how they reach the audio thread. */
export const PRO_WAVES: [string, string][] = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['sawtooth', 'Sawtooth'],
  ['square', 'Square'],
  ['pulse', 'Pulse'],
  ['organ', 'Organ'],
  ['hollow', 'Hollow'],
  ['glass', 'Glass'],
  ['vocal', 'Vocal'],
  ['noise', 'Noise'],
];
export const LFO_SHAPE_NAMES: [string, string][] = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['sawup', 'Saw ขึ้น'],
  ['sawdown', 'Saw ลง'],
  ['square', 'Square'],
  ['random', 'สุ่ม (S&H)'],
];
export const SYNC_DIVISIONS: [string, string, number][] = [
  ['4/1', '4 ห้อง', 16],
  ['2/1', '2 ห้อง', 8],
  ['1/1', '1 ห้อง', 4],
  ['1/2', '1/2', 2],
  ['1/4D', '1/4 จุด', 1.5],
  ['1/4', '1/4', 1],
  ['1/4T', '1/4 T', 2 / 3],
  ['1/8D', '1/8 จุด', 0.75],
  ['1/8', '1/8', 0.5],
  ['1/8T', '1/8 T', 1 / 3],
  ['1/16', '1/16', 0.25],
  ['1/16T', '1/16 T', 1 / 6],
  ['1/32', '1/32', 0.125],
];
export const divisionBeats = (d: string, fallback = 1): number => SYNC_DIVISIONS.find(([v]) => v === d)?.[2] ?? fallback;

/** says the same on every kind of instrument */
export const HOLD_HINT = 'โน้ตที่กดค้างดังอยู่นานแค่ไหน 100% คือดังตามธรรมชาติของเสียง';

const osc = (i: number, on: boolean, wave: string, level: number): ParamDef[] => [
  toggle(`osc${i}On`, `เปิด OSC ${i}`, on),
  select(`osc${i}Wave`, 'Waveform', wave, PRO_WAVES),
  num(`osc${i}Octave`, 'Octave', -3, 3, 0, { step: 1, origin: 0 }),
  num(`osc${i}Semi`, 'Semitone', -12, 12, 0, { unit: 'st', step: 1, origin: 0 }),
  num(`osc${i}Fine`, 'Fine Tune', -100, 100, 0, { unit: 'ct', step: 1, origin: 0 }),
  num(`osc${i}Level`, 'Volume', 0, 100, level, { unit: '%', step: 1 }),
  num(`osc${i}Detune`, 'Detune', 0, 100, 12, { unit: 'ct', step: 1, hint: 'ระยะห่างของเสียงที่ซ้อนกัน ใช้เมื่อ Unison มากกว่า 1' }),
  num(`osc${i}Unison`, 'Unison', 1, 7, 1, { step: 1, hint: 'จำนวนเสียงที่ซ้อนกัน' }),
  num(`osc${i}Phase`, 'Phase', 0, 360, 0, { unit: '°', step: 1, hint: 'จุดเริ่มของคลื่น' }),
];
const lfo = (i: number, to: string, depth: number, rate: number): ParamDef[] => [
  select(`lfo${i}To`, 'คุมค่า', to, [
    ['off', 'ปิด'],
    ['filter', 'Filter Cutoff'],
    ['pitch', 'Pitch'],
    ['volume', 'Volume'],
    ['pan', 'Pan'],
    ['fm', 'FM'],
  ]),
  select(`lfo${i}Shape`, 'Shape', 'sine', LFO_SHAPE_NAMES),
  num(`lfo${i}Rate`, 'Rate', 0.02, 20, rate, { unit: 'Hz', curve: 'log' }),
  num(`lfo${i}Depth`, 'Depth', 0, 100, depth, { unit: '%', step: 1 }),
  num(`lfo${i}Fade`, 'Fade In', 0, 4000, 0, { unit: 'ms', step: 10, hint: 'LFO ค่อย ๆ เข้ามาหลังเริ่มโน้ต' }),
  toggle(`lfo${i}Sync`, 'Sync BPM', false),
  select(
    `lfo${i}Div`,
    'จังหวะ',
    '1/4',
    SYNC_DIVISIONS.map(([v, l]) => [v, l]),
  ),
];

export const proDefs: ParamDef[] = [
  num('level', 'ความดัง', -24, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
  ...osc(1, true, 'sawtooth', 80),
  ...osc(2, false, 'square', 60),
  ...osc(3, false, 'sine', 50),
  num('width', 'Stereo Width', 0, 100, 70, { unit: '%', step: 1 }),
  num('detune', 'Detune', 0, 300, 100, {
    unit: '%',
    step: 1,
    origin: 100,
    hint: 'ความคลาดเคลื่อนของ Oscillator ทุกตัวพร้อมกัน 0% คือตรงกันสนิท',
  }),
  num('fm', 'FM 2→1', 0, 100, 0, { unit: '%', step: 1, hint: 'OSC 2 ดัดคลื่นของ OSC 1 ต้องเปิด OSC 2 แต่ลด Volume ของมันเหลือ 0 ได้' }),
  num('fmEnv', 'FM ตาม Env', 0, 100, 0, { unit: '%', step: 1, hint: 'ให้ Filter Envelope คุมความแรงของ FM' }),
  select('filterType', 'ชนิดฟิลเตอร์', 'lowpass', [
    ['lowpass', 'Low Pass'],
    ['bandpass', 'Band Pass'],
    ['highpass', 'High Pass'],
  ]),
  select('slope', 'ความชัน', '12', [
    ['12', '12 dB'],
    ['24', '24 dB'],
  ]),
  num('cutoff', 'Cutoff', 20, 20000, 8000, { unit: 'Hz', curve: 'log' }),
  num('resonance', 'Resonance', 0, 100, 10, { unit: '%', step: 1 }),
  num('drive', 'Drive', 0, 100, 0, { unit: '%', step: 1 }),
  num('envAmount', 'Env Amount', -100, 100, 0, { unit: '%', step: 1, origin: 0 }),
  num('keytrack', 'Key Track', 0, 100, 30, { unit: '%', step: 1, hint: 'โน้ตสูงเปิดฟิลเตอร์มากขึ้น' }),
  num('fAttack', 'Attack', 1, 8000, 2, { unit: 'ms', curve: 'log' }),
  num('fDecay', 'Decay', 5, 8000, 350, { unit: 'ms', curve: 'log' }),
  num('fSustain', 'Sustain', 0, 100, 0, { unit: '%', step: 1 }),
  num('fRelease', 'Release', 5, 8000, 300, { unit: 'ms', curve: 'log' }),
  num('pitchEnv', 'Env → Pitch', -48, 48, 0, { unit: 'st', step: 1, origin: 0, hint: 'ให้ Filter Envelope ดันระดับเสียงด้วย' }),
  num('attack', 'Attack', 1, 8000, 4, { unit: 'ms', curve: 'log' }),
  num('decay', 'Decay', 5, 8000, 300, { unit: 'ms', curve: 'log' }),
  num('sustain', 'Sustain', 0, 100, 75, { unit: '%', step: 1 }),
  num('release', 'Release', 5, 8000, 220, { unit: 'ms', curve: 'log' }),
  ...lfo(1, 'off', 20, 5),
  ...lfo(2, 'off', 20, 0.3),
  select('mode', 'การเล่น', 'poly', [
    ['poly', 'Poly'],
    ['mono', 'Mono'],
    ['legato', 'Legato'],
  ]),
  num('glide', 'Portamento', 0, 2000, 0, { unit: 'ms', step: 5, hint: 'เวลาไถลจากโน้ตหนึ่งไปอีกโน้ต' }),
  num('voices', 'จำนวนเสียง', 1, 16, 12, { step: 1 }),
  num('bendRange', 'ช่วง Pitch Bend', 1, 24, 2, { unit: 'st', step: 1 }),
  select('wheelTo', 'Mod Wheel คุม', 'vibrato', [
    ['vibrato', 'Vibrato'],
    ['lfo', 'ความแรง LFO 1'],
    ['filter', 'Filter Cutoff'],
    ['fm', 'FM'],
  ]),
  num('dynamics', 'น้ำหนักมือ', 0, 150, 70, { unit: '%', step: 1 }),
  num('transpose', 'ย้ายคีย์', -24, 24, 0, { unit: 'st', step: 1, origin: 0 }),
  num('hold', 'Hold', 0, 100, 100, { unit: '%', step: 1, hint: HOLD_HINT }),
  num('tone', 'Tone', 0, 100, 50, { origin: 50, step: 1, hint: 'ซ้ายทุ้มนุ่ม ขวาใสคม' }),
  num('layer', 'เสียงซ้อน', 0, 100, 0, { unit: '%', step: 1, hint: 'ความดังของเสียงอัดจริงที่ซ้อนอยู่ข้างใต้' }),
  num('wide', 'Widen', 0, 150, 0, { unit: '%', step: 1, hint: 'แผ่เสียงออกซ้ายขวา รวมเป็นโมโนแล้วยังเหมือนเดิม' }),
];

const defOf = new Map(proDefs.map((d) => [d.key, d]));
const at = (list: readonly string[], v: string): number => Math.max(0, list.indexOf(v));

/** one control as the audio thread wants it: seconds, 0–1, octaves above 1 Hz, list positions */
export function proValue(key: string, p: Params, bpm: number): number {
  const lfoKey = /^lfo([12])(Hz|Shape|To)$/.exec(key);
  if (lfoKey) {
    const i = lfoKey[1];
    if (lfoKey[2] === 'Shape') return at(LFO_SHAPES, s(p, `lfo${i}Shape`, 'sine'));
    if (lfoKey[2] === 'To') return at(LFO_TARGETS, s(p, `lfo${i}To`, 'off'));
    return b(p, `lfo${i}Sync`) ? bpm / 60 / divisionBeats(s(p, `lfo${i}Div`, '1/4')) : n(p, `lfo${i}Rate`, 1);
  }
  if (/^osc\dOn$/.test(key)) return b(p, key) ? 1 : 0;
  if (/^osc\dWave$/.test(key)) return at(WAVES, s(p, key, 'sawtooth'));
  switch (key) {
    case 'filterType':
      return at(FILTERS, s(p, key, 'lowpass'));
    case 'slope':
      return s(p, key, '12') === '24' ? 1 : 0;
    case 'mode':
      return at(MODES, s(p, key, 'poly'));
    case 'wheelTo':
      return at(WHEEL_TARGETS, s(p, key, 'vibrato'));
    case 'cutoff':
      return Math.log2(Math.max(16, n(p, key, 8000)));
    case 'level':
      return Math.pow(10, n(p, key) / 20);
  }
  const d = defOf.get(key);
  const v = n(p, key, d?.kind === 'number' ? d.default : 0);
  if (d?.kind === 'number' && d.unit === '%') return v / 100;
  if (d?.kind === 'number' && d.unit === 'ms') return v / 1000;
  return v;
}
export const proVector = (p: Params, bpm: number): number[] => SYNTH_KEYS.map((k) => proValue(k, p, bpm));

/** which slot of the audio thread a knob writes to, for automation */
export const proSlot = (key: string): string => key.replace(/^(lfo[12])Rate$/, '$1Hz');
