import type { EffectInstance, EffectType, Params } from '@/model/types';
import { createEffect, EFFECTS, presetOf } from './defs';

type Step = [EffectType, (string | Params)?];
export interface FactoryChain {
  id: string;
  name: string;
  about: string;
  steps: Step[];
}

/** whole racks to start from; a step is an effect with one of its presets or with its own settings */
export const FACTORY_CHAINS: FactoryChain[] = [
  {
    id: 'vocal-harmony',
    name: 'ร้องประสาน',
    about: 'จูนละเอียด ประสานตามคีย์ แล้วเข้าห้องเสียง',
    steps: [
      ['pitch', { quality: 'balanced' }],
      ['harmony', 'สามเสียงแบบคอรัส'],
      ['eq', 'เสียงร้องชัด'],
      ['compressor', 'เสียงร้องนุ่ม'],
      ['reverb', 'เสียงร้อง Plate'],
    ],
  },
  {
    id: 'vocal-lead',
    name: 'ร้องนำพร้อมมิกซ์',
    about: 'ตัดเสียงรบกวน เก็บย่าน บีบให้นิ่ง เติมมิติ',
    steps: [
      ['gate', 'ไมค์ร้อง'],
      ['eq', 'เสียงร้องชัด'],
      ['compressor', 'เสียงร้องแน่น'],
      ['delay', 'Echo เสียงร้อง 1/4'],
      ['reverb', 'เสียงร้อง Plate'],
    ],
  },
  {
    id: 'vocal-choir',
    name: 'คณะประสานเสียง',
    about: 'หนึ่งเสียงร้องกลายเป็นทั้งคณะในฮอลล์',
    steps: [
      ['harmony', 'คณะประสานเสียง'],
      ['chorus', 'กว้างนุ่ม'],
      ['eq', { lowCut: 140, highGain: 2 }],
      ['reverb', 'คอนเสิร์ตฮอลล์'],
    ],
  },
  {
    id: 'drum-punch',
    name: 'กลองคมหนัก',
    about: 'เน้นหัวเสียงและห้องอัด',
    steps: [
      ['eq', 'กลองคมหนัก'],
      ['compressor', 'กลอง Punch'],
      ['reverb', 'กลองห้องอัด'],
    ],
  },
  {
    id: 'bass-solid',
    name: 'เบสแน่นนิ่ง',
    about: 'ย่านต่ำชัด ระดับเสมอทั้งเพลง',
    steps: [
      ['compressor', 'เบสนิ่ง'],
      ['eq', 'เบสแน่น'],
    ],
  },
  {
    id: 'guitar-12',
    name: 'กีตาร์ใสสิบสองสาย',
    about: 'ซ้อน Octave บน คอรัสกว้าง ห้องอุ่น',
    steps: [
      ['pitch', 'กีตาร์ 12 สาย'],
      ['eq', 'กีตาร์ใส'],
      ['chorus', 'กีตาร์ยุค 80'],
      ['reverb', 'ห้องเล็กอบอุ่น'],
    ],
  },
  {
    id: 'guitar-lead',
    name: 'กีตาร์ลีดคู่ประสาน',
    about: 'เสียงแตกสองตัวเดินคู่สามตามคีย์',
    steps: [
      ['harmony', 'Third Up'],
      ['distortion', 'กีตาร์ Crunch'],
      ['delay', 'Slapback'],
      ['reverb', 'ห้องเล็กอบอุ่น'],
    ],
  },
  {
    id: 'shimmer',
    name: 'Shimmer ฝันลอย',
    about: 'เสียงขึ้นหนึ่ง Octave ลอยในแอมเบียนต์กว้าง',
    steps: [
      ['pitch', { octave: 1, mix: 38, preserve: false }],
      ['chorus', 'กว้างนุ่ม'],
      ['delay', 'Ping-pong 1/8 จุด'],
      ['reverb', 'แอมเบียนต์กว้างมาก'],
    ],
  },
  {
    id: 'pad-live',
    name: 'Pad คลอวงสด',
    about: 'เว้นที่ให้เบส หนาแบบ Ensemble แล้วเข้าฮอลล์',
    steps: [
      ['highpass', 'เว้นที่ให้เบส'],
      ['ensemble', 'วงเล็กนุ่ม'],
      ['delay', { division: '1/4', feedback: 30, pingpong: true, mix: 12 }],
      ['reverb', 'คอนเสิร์ตฮอลล์'],
    ],
  },
  {
    id: 'pad-heaven',
    name: 'Pad ลอยเหนือเมฆ',
    about: 'นุ่ม กว้าง หางเสียงลอยขึ้นหนึ่ง Octave',
    steps: [
      ['lowpass', 'ตัดแค่ปลายแหลม'],
      ['chorus', 'กว้างนุ่ม'],
      ['phaser', 'หมุนช้านุ่ม'],
      ['shimmer', 'สวรรค์เปิด'],
    ],
  },
  {
    id: 'pad-pulse',
    name: 'Pad เต้นตามเพลง',
    about: 'ความดังและความสว่างขยับตาม BPM',
    steps: [
      ['highpass', 'เว้นที่ให้เบส'],
      ['motion', 'เต้นตามเพลง'],
      ['chorus', 'กว้างนุ่ม'],
      ['reverb', 'คอนเสิร์ตฮอลล์'],
    ],
  },
  {
    id: 'master',
    name: 'มาสเตอร์พร้อมปล่อย',
    about: 'รวมมิกซ์ให้แน่นและกันเสียงแตก',
    steps: [
      ['eq', { lowCut: 28, highGain: 1 }],
      ['compressor', 'กาวมิกซ์รวม'],
      ['limiter', 'ดังระดับสตรีมมิง'],
    ],
  },
];

export const buildChain = (c: FactoryChain): EffectInstance[] =>
  c.steps.map(([type, p]) => {
    if (typeof p !== 'string') return createEffect(type, p);
    const preset = EFFECTS[type].presets.find((x) => x.name === p);
    if (!preset) throw new Error(`${c.id}: ${type} has no preset “${p}”`);
    return createEffect(type, presetOf(type, preset, createEffect(type).params));
  });
