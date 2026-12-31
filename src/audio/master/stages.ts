import { num, select, type ParamDef } from '@/model/params';
import type { StageId } from '@/model/mastering';

export interface StageDef {
  id: StageId;
  name: string;
  about: string;
  params: ParamDef[];
}

/** below and above these the filters are open and do nothing */
export const OPEN_LOW = 20.5;
export const OPEN_HIGH = 19900;
export const BAND_NAMES = ['Low', 'Low Mid', 'High Mid', 'High'] as const;

const band = (i: number): ParamDef[] => [
  num(`t${i}`, 'Threshold', -60, 0, -24, { unit: 'dB', step: 0.1, hint: 'ดังกว่านี้จึงเริ่มบีบ' }),
  num(`r${i}`, 'Ratio', 1, 10, 2, { unit: ':1', step: 0.1, curve: 'log', hint: 'ยิ่งสูงยิ่งบีบมาก' }),
  num(`g${i}`, 'Gain', -12, 12, 0, { unit: 'dB', step: 0.1, origin: 0, hint: 'ความดังของย่านนี้หลังบีบ' }),
];

/** every processor of the chain, in the order in which the sound runs through them */
export const STAGE_DEFS: Record<StageId, StageDef> = {
  input: {
    id: 'input',
    name: 'Input Gain',
    about: 'ปรับระดับมิกซ์ให้พอดีก่อนเข้าขั้นต่อไป',
    params: [num('gain', 'Gain', -24, 24, 0, { unit: 'dB', step: 0.1, origin: 0 })],
  },
  cut: {
    id: 'cut',
    name: 'High Pass / Low Pass',
    about: 'ตัดเสียงต่ำและแหลมที่ไม่จำเป็น',
    params: [
      num('low', 'High Pass', 20, 400, 20, { unit: 'Hz', curve: 'log', step: 1, hint: 'ตัดเสียงที่ต่ำกว่านี้ ซ้ายสุดคือไม่ตัด' }),
      num('high', 'Low Pass', 2000, 20000, 20000, { unit: 'Hz', curve: 'log', step: 10, hint: 'ตัดเสียงที่สูงกว่านี้ ขวาสุดคือไม่ตัด' }),
    ],
  },
  eq: {
    id: 'eq',
    name: 'Equalizer',
    about: 'โทนเสียงของ Preset รวมกับ EQ ที่ปรับเอง',
    params: [num('amount', 'โทน Preset', 0, 150, 100, { unit: '%', step: 1, hint: 'โทนเสียงของ Preset มาแรงแค่ไหน EQ ที่ปรับเองไม่เปลี่ยนตาม' })],
  },
  multiband: {
    id: 'multiband',
    name: 'Multiband Compressor',
    about: 'คุมความดังแยก 4 ย่านความถี่',
    params: [
      ...[1, 2, 3, 4].flatMap(band),
      num('x1', 'แบ่งย่าน 1', 40, 300, 120, { unit: 'Hz', curve: 'log', step: 1, hint: 'จุดแบ่ง Low กับ Low Mid' }),
      num('x2', 'แบ่งย่าน 2', 300, 3000, 900, { unit: 'Hz', curve: 'log', step: 1, hint: 'จุดแบ่ง Low Mid กับ High Mid' }),
      num('x3', 'แบ่งย่าน 3', 3000, 12000, 5500, { unit: 'Hz', curve: 'log', step: 10, hint: 'จุดแบ่ง High Mid กับ High' }),
      num('attack', 'Attack', 1, 100, 20, { unit: 'ms', curve: 'log', step: 0.1 }),
      num('release', 'Release', 30, 800, 160, { unit: 'ms', curve: 'log', step: 1 }),
    ],
  },
  dynamics: {
    id: 'dynamics',
    name: 'Dynamic Processor',
    about: 'ปรับแรงปะทะ และบีบทั้งเพลงให้เกาะกัน',
    params: [
      num('transient', 'Transient', -100, 100, 0, { unit: '%', step: 1, origin: 0, hint: 'ขวาหัวเสียงคมชัดขึ้น ซ้ายนุ่มลง' }),
      num('threshold', 'Threshold', -50, 0, -18, { unit: 'dB', step: 0.1 }),
      num('ratio', 'Ratio', 1, 10, 2, { unit: ':1', step: 0.1, curve: 'log' }),
      num('attack', 'Attack', 0.5, 100, 20, { unit: 'ms', curve: 'log', step: 0.1 }),
      num('release', 'Release', 30, 1000, 160, { unit: 'ms', curve: 'log', step: 1 }),
      num('makeup', 'Makeup', 0, 12, 0, { unit: 'dB', step: 0.1 }),
      num('mix', 'Mix', 0, 100, 100, { unit: '%', step: 1, hint: 'ผสมเสียงที่บีบแล้วกับเสียงเดิม' }),
    ],
  },
  saturation: {
    id: 'saturation',
    name: 'Saturation',
    about: 'เติมฮาร์มอนิกให้เนื้อเสียงอุ่นและหนา',
    params: [
      select('type', 'แบบ', 'clean', [
        ['clean', 'Clean'],
        ['tape', 'Tape'],
        ['tube', 'Tube'],
      ]),
      num('drive', 'Drive', 0, 18, 3, { unit: 'dB', step: 0.1 }),
      num('mix', 'Mix', 0, 100, 100, { unit: '%', step: 1 }),
    ],
  },
  imager: {
    id: 'imager',
    name: 'Stereo Imager',
    about: 'คุมความกว้าง และเติมมิติห้องเล็กน้อย',
    params: [
      num('width', 'Width', 0, 200, 100, { unit: '%', step: 1, origin: 100, hint: '0 คือ Mono 100 คือเท่าเดิม' }),
      num('high', 'Width แหลม', 50, 200, 100, { unit: '%', step: 1, origin: 100, hint: 'ความกว้างเฉพาะเสียงเหนือ 4 kHz' }),
      num('mono', 'Mono ต่ำกว่า', 20, 300, 20, { unit: 'Hz', curve: 'log', step: 1, hint: 'รวมเสียงต่ำไว้ตรงกลาง ซ้ายสุดคือไม่รวม' }),
      num('spread', 'Spread', 0, 100, 0, { unit: '%', step: 1, hint: 'สร้างความกว้างให้เสียงที่อยู่ตรงกลาง โดยไม่หายเมื่อฟังแบบ Mono' }),
      num('space', 'Space', 0, 40, 0, { unit: '%', step: 0.5, hint: 'Reverb สั้น ไม่รวมเสียงต่ำ' }),
      num('decay', 'Decay', 0.3, 4, 1.2, { unit: 's', curve: 'log', step: 0.05, hint: 'ความยาวของ Space' }),
    ],
  },
  exciter: {
    id: 'exciter',
    name: 'Exciter',
    about: 'สร้างประกายเสียงแหลมจากเสียงเดิม',
    params: [
      num('amount', 'Amount', 0, 100, 0, { unit: '%', step: 1 }),
      num('freq', 'ตั้งแต่', 2000, 12000, 5000, { unit: 'Hz', curve: 'log', step: 10 }),
    ],
  },
  limiter: {
    id: 'limiter',
    name: 'Limiter',
    about: 'เพิ่มความดังโดยยอดเสียงไม่เกินเพดาน',
    params: [
      num('drive', 'Drive', -12, 24, 0, { unit: 'dB', step: 0.1, origin: 0, hint: 'ยิ่งมากยิ่งดังและยิ่งแน่น' }),
      num('release', 'Release', 10, 500, 70, { unit: 'ms', curve: 'log', step: 1 }),
    ],
  },
  truepeak: {
    id: 'truepeak',
    name: 'True Peak Protection',
    about: 'กันยอดเสียงระหว่างแซมเปิลที่มิเตอร์ทั่วไปมองไม่เห็น',
    params: [num('ceiling', 'Ceiling', -6, 0, -1, { unit: 'dB', step: 0.1, hint: 'เพดานของเสียงขาออก หน่วย dBTP' })],
  },
  output: {
    id: 'output',
    name: 'Output Gain',
    about: 'ลดระดับขาออกหลังผ่าน Limiter',
    params: [num('gain', 'Gain', -24, 0, 0, { unit: 'dB', step: 0.1 })],
  },
};
