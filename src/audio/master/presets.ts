import { flatBands, type EqBand, type EqPresetId, type MasterPresetId, type SoundReport } from '@/model/mastering';
import { fit, shapeOf, THIRDS } from './tone';

/** a value at light, normal and heavy intensity */
export type Three = readonly [light: number, normal: number, heavy: number];
/** [kind, frequency, gain at normal intensity, Q] */
export type Stroke = readonly ['bell' | 'lowshelf' | 'highshelf', number, number, number];

export interface MasterPreset {
  id: MasterPresetId;
  name: string;
  /** what it is good for, and what it does */
  about: string;
  does: string;
  /** the tone it draws */
  tone: readonly Stroke[];
  /** 0–1: how far it leads the mix towards the spectrum that records usually have */
  balance: number;
  cut: { low: Three; high?: Three };
  /** thresholds are distances from the level that the music really has in that band */
  multiband?: {
    over: readonly [number, number, number, number];
    ratio: readonly [number, number, number, number];
    gain?: readonly [number, number, number, number];
    attack: number;
    release: number;
  };
  dynamics: { transient: number; over: number; ratio: number; attack: number; release: number; makeup?: number; mix?: number };
  saturation?: { type: 'clean' | 'tape' | 'tube'; drive: Three; mix: Three };
  imager?: { width: Three; high: number; mono: number; spread?: number; space?: number; decay?: number };
  exciter?: { amount: Three; freq: number };
  /** loudness it goes for, LUFS */
  loud: Three;
  /** the limiter never takes away more than this from the peaks, dB */
  most: Three;
  release: number;
}

export const MASTER_PRESETS: Record<MasterPresetId, MasterPreset> = {
  universal: {
    id: 'universal',
    name: 'Universal',
    about: 'ใช้ได้กับเพลงทุกแนว',
    does: 'EQ สมดุล คุมไดนามิกพอดี ภาพ Stereo เป็นธรรมชาติ',
    tone: [
      ['bell', 300, -1, 0.9],
      ['bell', 3200, 0.8, 0.8],
      ['highshelf', 10000, 1.2, 0.7],
    ],
    balance: 0.55,
    cut: { low: [22, 25, 28] },
    multiband: { over: [2, 2, 2, 2], ratio: [2, 1.8, 1.8, 1.8], attack: 25, release: 160 },
    dynamics: { transient: 0, over: 1, ratio: 1.8, attack: 25, release: 180 },
    saturation: { type: 'clean', drive: [1, 2, 4], mix: [40, 60, 80] },
    imager: { width: [102, 108, 114], high: 108, mono: 90 },
    exciter: { amount: [4, 8, 14], freq: 6000 },
    loud: [-16, -14, -11],
    most: [3, 4.5, 7],
    release: 80,
  },
  fire: {
    id: 'fire',
    name: 'Fire',
    about: 'หนักแน่น มีพลัง',
    does: 'เบสและหัวเสียงแรงขึ้น คุมย่านแหลมไม่ให้บาดหู',
    tone: [
      ['lowshelf', 75, 2.4, 0.8],
      ['bell', 350, -1.6, 1],
      ['bell', 1800, 1.2, 0.7],
      ['highshelf', 9000, -0.4, 0.7],
    ],
    balance: 0.25,
    cut: { low: [25, 28, 30] },
    multiband: { over: [1, 2, 1, -1], ratio: [2.5, 2, 2.2, 3], gain: [1, 0, 0.5, 0], attack: 12, release: 90 },
    dynamics: { transient: 45, over: -1, ratio: 4, attack: 12, release: 90, makeup: 2.5, mix: 65 },
    saturation: { type: 'tube', drive: [2.5, 5, 8], mix: [50, 70, 85] },
    imager: { width: [104, 110, 116], high: 105, mono: 110 },
    loud: [-13, -10.5, -8.5],
    most: [4, 6, 8.5],
    release: 55,
  },
  clarity: {
    id: 'clarity',
    name: 'Clarity',
    about: 'ร้องชัด รายละเอียดใส',
    does: 'ลดความขุ่น เสริมย่านเสียงร้องและความใส คุมเสียงต่ำ',
    tone: [
      ['lowshelf', 110, -1.2, 0.7],
      ['bell', 280, -2.2, 1],
      ['bell', 1500, 0.6, 0.8],
      ['bell', 3500, 2.4, 0.8],
      ['highshelf', 11000, 2.6, 0.7],
    ],
    balance: 0.35,
    cut: { low: [28, 32, 36] },
    multiband: { over: [0, 0, 3, 2], ratio: [2.6, 2.2, 1.6, 1.8], attack: 20, release: 130 },
    dynamics: { transient: 12, over: 2, ratio: 1.6, attack: 30, release: 160 },
    saturation: { type: 'clean', drive: [0.5, 1, 2], mix: [30, 40, 60] },
    imager: { width: [104, 110, 116], high: 120, mono: 100 },
    exciter: { amount: [14, 28, 42], freq: 5000 },
    loud: [-15, -13, -11],
    most: [3, 4.5, 6.5],
    release: 80,
  },
  tape: {
    id: 'tape',
    name: 'Tape',
    about: 'อุ่น นุ่ม แบบเทปอนาล็อก',
    does: 'Tape Saturation เติมฮาร์มอนิก หัวเสียงนุ่ม โทนอุ่น',
    tone: [
      ['bell', 65, 1.6, 0.8],
      ['bell', 200, 0.9, 0.8],
      ['bell', 3000, -0.6, 0.7],
      ['highshelf', 8000, -2, 0.7],
    ],
    balance: 0.2,
    cut: { low: [24, 28, 30], high: [19000, 17500, 15500] },
    dynamics: { transient: -45, over: 0, ratio: 2, attack: 35, release: 250 },
    saturation: { type: 'tape', drive: [4, 8, 12], mix: [70, 100, 100] },
    loud: [-15, -13, -11],
    most: [3, 4.5, 6.5],
    release: 110,
  },
  natural: {
    id: 'natural',
    name: 'Natural',
    about: 'ใกล้ต้นฉบับที่สุด',
    does: 'EQ โปร่ง บีบน้อยมาก รักษาไดนามิกของมิกซ์',
    tone: [
      ['bell', 300, -0.5, 0.8],
      ['highshelf', 12000, 0.6, 0.7],
    ],
    balance: 0.2,
    cut: { low: [20, 22, 24] },
    dynamics: { transient: 0, over: 3, ratio: 1.4, attack: 40, release: 300 },
    loud: [-17, -15.5, -14],
    most: [2, 3, 4],
    release: 120,
  },
  spatial: {
    id: 'spatial',
    name: 'Spatial',
    about: 'กว้าง มีมิติ',
    does: 'ขยาย Stereo เติม Reverb สั้น เก็บเบสไว้ตรงกลาง',
    tone: [
      ['bell', 400, -0.8, 0.8],
      ['highshelf', 9000, 1.5, 0.7],
    ],
    balance: 0.3,
    cut: { low: [24, 28, 30] },
    multiband: { over: [3, 3, 3, 3], ratio: [1.6, 1.5, 1.5, 1.5], attack: 30, release: 200 },
    dynamics: { transient: 0, over: 3, ratio: 1.5, attack: 30, release: 200 },
    imager: { width: [115, 135, 155], high: 150, mono: 120, spread: 35, space: 10, decay: 1.1 },
    exciter: { amount: [5, 10, 16], freq: 7000 },
    loud: [-15, -13.5, -11.5],
    most: [3, 4, 6],
    release: 90,
  },
  cinematic: {
    id: 'cinematic',
    name: 'Cinematic',
    about: 'ลึก ยิ่งใหญ่',
    does: 'เสียงต่ำลึก ภาพกว้าง ห้องก้องยาว ไดนามิกยังกว้าง',
    tone: [
      ['lowshelf', 60, 2.6, 0.7],
      ['bell', 120, 0.8, 0.9],
      ['bell', 900, -1.2, 0.6],
      ['bell', 3500, -0.4, 0.8],
      ['highshelf', 10000, 1, 0.7],
    ],
    balance: 0.2,
    cut: { low: [20, 22, 24] },
    multiband: { over: [2, 3, 3, 3], ratio: [1.8, 1.4, 1.4, 1.4], gain: [0.5, 0, 0, 0], attack: 45, release: 400 },
    dynamics: { transient: 0, over: 2, ratio: 1.7, attack: 50, release: 500 },
    saturation: { type: 'tape', drive: [1, 2, 4], mix: [30, 40, 60] },
    imager: { width: [112, 128, 144], high: 120, mono: 90, spread: 15, space: 8, decay: 2 },
    loud: [-18, -16, -13.5],
    most: [2.5, 4, 6],
    release: 160,
  },
  punch: {
    id: 'punch',
    name: 'Punch',
    about: 'กระชับ มีแรงปะทะ',
    does: 'หัวเสียงคม Compressor เน้นจังหวะ เบสแน่น',
    tone: [
      ['bell', 60, 1.4, 1],
      ['bell', 180, -2, 1.2],
      ['bell', 4000, 1.6, 0.8],
      ['highshelf', 12000, 0.6, 0.7],
    ],
    balance: 0.25,
    cut: { low: [30, 34, 38] },
    multiband: { over: [-1, 3, 3, 3], ratio: [3, 1.6, 1.6, 1.6], attack: 30, release: 90 },
    dynamics: { transient: 60, over: -2, ratio: 4, attack: 30, release: 90, makeup: 3, mix: 60 },
    saturation: { type: 'clean', drive: [2, 4, 7], mix: [60, 80, 100] },
    imager: { width: [102, 104, 108], high: 104, mono: 130 },
    loud: [-13.5, -11, -9],
    most: [4, 6, 8],
    release: 45,
  },
};
export const PRESET_ORDER: MasterPresetId[] = ['universal', 'fire', 'clarity', 'tape', 'natural', 'spatial', 'cinematic', 'punch'];

/* ---- the equaliser that is set by hand ---- */

export interface EqPreset {
  id: EqPresetId;
  name: string;
  about: string;
  /** frequency, gain and Q of the six bands */
  bands?: readonly (readonly [number, number, number])[];
  low?: number;
  high?: number;
}
export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Flat', about: 'ไม่ปรับ' },
  {
    id: 'warm',
    name: 'Warm',
    about: 'อุ่น หนา ปลายนุ่ม',
    bands: [
      [110, 2, 0.71],
      [220, 1.5, 0.8],
      [800, 0, 1],
      [3000, -1, 0.8],
      [6500, -0.8, 0.9],
      [10000, -2, 0.71],
    ],
  },
  {
    id: 'bright',
    name: 'Bright',
    about: 'สว่าง ชัด',
    bands: [
      [90, 0, 0.71],
      [280, -1, 0.9],
      [900, 0, 1],
      [3200, 1.5, 0.8],
      [7000, 2, 0.8],
      [11000, 2.5, 0.71],
    ],
  },
  {
    id: 'vocal',
    name: 'Vocal Focus',
    about: 'ดันเสียงร้องมาข้างหน้า',
    bands: [
      [90, -1.5, 0.71],
      [260, -2, 1.1],
      [1200, 1, 0.9],
      [3000, 2.5, 0.8],
      [6500, 0.8, 1.2],
      [12000, 1, 0.71],
    ],
    low: 35,
  },
  {
    id: 'bass',
    name: 'Bass Boost',
    about: 'เบสลึกขึ้น ไม่บวม',
    bands: [
      [85, 4, 0.8],
      [260, -1.5, 1],
      [800, 0, 1],
      [2500, 0.5, 0.8],
      [6000, 0, 1],
      [11000, 0.5, 0.71],
    ],
    low: 26,
  },
  { id: 'balanced', name: 'Balanced', about: 'คำนวณจากเพลงนี้ให้ทุกย่านพอดีกัน' },
  {
    id: 'airy',
    name: 'Airy',
    about: 'โปร่ง มีอากาศ',
    bands: [
      [90, -0.5, 0.71],
      [300, -1.5, 0.8],
      [900, -0.5, 0.9],
      [2800, 0.5, 0.8],
      [8000, 1.5, 0.7],
      [13000, 4, 0.71],
    ],
  },
  {
    id: 'smooth',
    name: 'Smooth',
    about: 'ลดความแข็งและบาดหู',
    bands: [
      [90, 1, 0.71],
      [250, 0.5, 0.8],
      [900, 0, 1],
      [3300, -2.5, 0.9],
      [7200, -2, 1.1],
      [12000, -0.5, 0.71],
    ],
  },
  { id: 'custom', name: 'Custom', about: 'ค่าที่ปรับเอง' },
];

/**
 * How loud each third of an octave is in released popular music on average, against 100 Hz: about 5 dB less per octave
 * and hertz up to 4 kHz, steeper above, and little below 60 Hz (Pestana, Ma, Reiss: Spectral Characteristics of Popular
 * Commercial Recordings 1950–2010, AES 135). A third of an octave grows with its frequency, which gives 3 dB back.
 */
export const RECORDS: number[] = [
  -22, -15, -9, -4.5, -1.5, 0, 0.3, 0, -0.7, -1.3, -2, -2.7, -3.3, -4, -4.7, -5.3, -6, -6.7, -7.3, -8, -8.7, -9.3, -10, -10.6, -11.6, -12.8,
  -14.4, -16.4, -19, -23.5, -32,
];

/** the gains that lead a song from its own spectrum towards the usual one */
export function balancedBands(r: SoundReport): EqBand[] {
  const curve = towards(r.spectrum, RECORDS, 5).map((v) => v * 0.6);
  const bands = flatBands();
  const g = fit(
    bands.map((b) => shapeOf(b.kind, b.freq, 1, b.q)),
    curve,
    0.8,
    4,
  );
  return bands.map((b, i) => ({ ...b, gain: Math.round(g[i] * 10) / 10 }));
}
export function eqBands(id: EqPresetId, r: SoundReport | null): EqBand[] {
  if (id === 'balanced' && r) return balancedBands(r);
  const p = EQ_PRESETS.find((x) => x.id === id);
  return flatBands().map((b, i) => (p?.bands ? { ...b, freq: p.bands[i][0], gain: p.bands[i][1], q: p.bands[i][2] } : b));
}

/**
 * What has to be added to one spectrum to get to another, dB. Both are compared at the same loudness, and smoothed: it is
 * the broad balance that is followed, not single notes of another song.
 */
export function towards(from: readonly number[], to: readonly number[], limit: number): number[] {
  const raw = to.map((v, i) => v - from[i]);
  // the range where music has most of its weight decides how loud both are
  let sum = 0;
  let weight = 0;
  THIRDS.forEach((f, i) => {
    const w = f >= 80 && f <= 8000 ? 1 : 0;
    sum += raw[i] * w;
    weight += w;
  });
  const mean = sum / weight;
  const top = Math.max(...from);
  const flat = raw.map((v, i) => {
    const d = v - mean;
    // where the song has nothing, there is nothing to raise
    return from[i] < top - 55 ? Math.min(0, d) : d;
  });
  const soft = flat.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let k = -4; k <= 4; k++) {
      const j = Math.min(flat.length - 1, Math.max(0, i + k));
      const w = Math.exp((-k * k) / 6);
      s += flat[j] * w;
      n += w;
    }
    return s / n;
  });
  return soft.map((v, i) => {
    const f = THIRDS[i];
    const edge = f < 40 ? Math.max(0.2, (f - 16) / 24) : f > 13000 ? Math.max(0.3, 1 - (f - 13000) / 12000) : 1;
    // large differences are only followed part of the way
    return limit * Math.tanh(v / limit) * edge;
  });
}
