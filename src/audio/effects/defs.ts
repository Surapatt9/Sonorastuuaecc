import { defaults, num, select, toggle, type ParamDef } from '@/model/params';
import { uid } from '@/model/id';
import type { EffectInstance, EffectType, Params } from '@/model/types';

export interface EffectPreset {
  name: string;
  params: Params;
}
export interface EffectDef {
  type: EffectType;
  name: string;
  about: string;
  params: ParamDef[];
  presets: EffectPreset[];
  /** settings that belong to the song and stay as they are when a preset is chosen */
  keep?: string[];
}

export const DELAY_DIVISIONS: [string, string, number][] = [
  ['1/1', '1/1', 4],
  ['1/2', '1/2', 2],
  ['1/2D', '1/2 จุด', 3],
  ['1/4', '1/4', 1],
  ['1/4D', '1/4 จุด', 1.5],
  ['1/4T', '1/4 T', 2 / 3],
  ['1/8', '1/8', 0.5],
  ['1/8D', '1/8 จุด', 0.75],
  ['1/8T', '1/8 T', 1 / 3],
  ['1/16', '1/16', 0.25],
  ['1/16D', '1/16 จุด', 0.375],
  ['free', 'กำหนดเอง', 0],
];

const KEY_NAMES = ['C', 'C♯ / D♭', 'D', 'D♯ / E♭', 'E', 'F', 'F♯ / G♭', 'G', 'G♯ / A♭', 'A', 'A♯ / B♭', 'B'];
const QUALITY = select(
  'quality',
  'คุณภาพ',
  'balanced',
  [
    ['live', 'เล่นสด (ดีเลย์ต่ำ)'],
    ['balanced', 'สมดุล'],
    ['high', 'ละเอียดสุด'],
  ],
  'เล่นสดหน่วง 21 ms สมดุล 43 ms ละเอียดสุด 85 ms เพลงที่เล่นกลับจะชดเชยให้ตรงเสมอ',
);
const INTERVAL_NAMES: [string, string][] = [
  ['off', 'ปิด'],
  ['unison', 'Unison'],
  ['thirdUp', 'Third Up'],
  ['thirdDown', 'Third Down'],
  ['fourthUp', 'Fourth Up'],
  ['fourthDown', 'Fourth Down'],
  ['fifthUp', 'Fifth Up'],
  ['fifthDown', 'Fifth Down'],
  ['sixthUp', 'Sixth Up'],
  ['sixthDown', 'Sixth Down'],
  ['octUp', 'Octave Up'],
  ['octDown', 'Octave Down'],
  ['custom', 'Custom'],
];
const harmonyVoice = (i: number, interval: string, pan: number): ParamDef[] => [
  select(`h${i}Interval`, `เสียงที่ ${i}`, interval, INTERVAL_NAMES, 'ระยะจากเสียงหลัก เดินตามโน้ตในคีย์ที่เลือก'),
  num(`h${i}Level`, `Volume ${i}`, -60, 6, -6, { unit: 'dB', step: 0.1, origin: 0 }),
  num(`h${i}Pan`, `Pan ${i}`, -100, 100, pan, { unit: '%', step: 1, origin: 0 }),
  num(`h${i}Pitch`, `Pitch ${i}`, -100, 100, 0, { unit: 'ct', step: 1, origin: 0, hint: 'จูนละเอียดของเสียงประสานนี้' }),
  num(`h${i}Custom`, `Custom ${i}`, -24, 24, 0, { unit: 'st', step: 1, origin: 0, hint: 'ใช้เมื่อเลือกระยะเป็น Custom' }),
];

const SLOPE = select('slope', 'ความชัน', '12', [
  ['12', '12 dB'],
  ['24', '24 dB'],
]);

export const EFFECTS: Record<EffectType, EffectDef> = {
  pitch: {
    type: 'pitch',
    name: 'Pitch Shifter',
    about: 'เปลี่ยนระดับเสียงโดยไม่เปลี่ยนความเร็ว',
    params: [
      num('semitones', 'Semitone', -12, 12, 0, { unit: 'st', step: 1, origin: 0 }),
      num('octave', 'Octave', -2, 2, 0, { step: 1, origin: 0 }),
      num('fine', 'Fine Tune', -100, 100, 0, { unit: 'ct', step: 1, origin: 0 }),
      num('bend', 'Pitch Bend', -12, 12, 0, { unit: 'st', step: 0.01, origin: 0, hint: 'เลื่อนเสียงแบบต่อเนื่อง เหมาะกับการทำ Automation' }),
      num('formant', 'Formant', -12, 12, 0, { unit: 'st', step: 0.1, origin: 0, hint: 'ซ้ายเสียงใหญ่ทุ้ม ขวาเสียงเล็กใส โดยโน้ตไม่เปลี่ยน' }),
      toggle('preserve', 'คงเนื้อเสียง', true, 'เปิด: เปลี่ยนโน้ตแต่ยังเป็นเสียงคนเดิม ปิด: เสียงเล็กลงหรือใหญ่ขึ้นตามโน้ต'),
      num('mix', 'Wet / Dry', 0, 100, 100, { unit: '%', step: 1, hint: '0% เสียงเดิมล้วน 100% เสียงที่ปรับแล้วล้วน' }),
      num('level', 'Output', -24, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      QUALITY,
    ],
    presets: [
      { name: 'ขึ้นหนึ่ง Octave', params: { octave: 1 } },
      { name: 'ลงหนึ่ง Octave', params: { octave: -1 } },
      { name: 'ขึ้นครึ่งเสียง', params: { semitones: 1 } },
      { name: 'ลงครึ่งเสียง', params: { semitones: -1 } },
      { name: 'เสียงเล็กแบบการ์ตูน', params: { semitones: 7, preserve: false } },
      { name: 'เสียงยักษ์', params: { semitones: -7, preserve: false, formant: -2 } },
      { name: 'ร้องหนาเบื้องหลัง', params: { fine: 14, formant: -1, mix: 40 } },
      { name: 'เบสซ้อนล่าง', params: { octave: -1, mix: 45, preserve: false } },
      { name: 'กีตาร์ 12 สาย', params: { octave: 1, fine: 6, mix: 35, preserve: false } },
    ],
  },
  harmony: {
    type: 'harmony',
    name: 'Harmonizer',
    about: 'สร้างเสียงประสานตามคีย์และสเกลของเพลง',
    keep: ['key', 'scale'],
    params: [
      select(
        'key',
        'Key',
        '0',
        KEY_NAMES.map((k, i) => [String(i), k]),
        'เสียงประสานทุกเสียงจะเป็นโน้ตในคีย์นี้',
      ),
      select('scale', 'Scale', 'major', [
        ['major', 'Major'],
        ['minor', 'Minor'],
        ['harmonic', 'Harmonic Minor'],
      ]),
      select('voices', 'จำนวนเสียงประสาน', '2', [
        ['1', '1 เสียง'],
        ['2', '2 เสียง'],
        ['3', '3 เสียง'],
      ]),
      num('dry', 'Original', -60, 6, 0, { unit: 'dB', step: 0.1, origin: 0, hint: 'ความดังของเสียงต้นฉบับ' }),
      num('glide', 'Glide', 5, 300, 30, { unit: 'ms', curve: 'log', hint: 'เวลาที่เสียงประสานเลื่อนไปโน้ตใหม่' }),
      toggle('preserve', 'คงเนื้อเสียง', true, 'ให้เสียงประสานยังฟังเป็นคนหรือเครื่องดนตรีเดิม'),
      QUALITY,
      ...harmonyVoice(1, 'thirdUp', -35),
      ...harmonyVoice(2, 'fifthUp', 35),
      ...harmonyVoice(3, 'octDown', 0),
    ],
    presets: [
      { name: 'Third Up', params: { voices: '1', h1Interval: 'thirdUp', h1Pan: 0, h1Level: -5 } },
      { name: 'Third Down', params: { voices: '1', h1Interval: 'thirdDown', h1Pan: 0, h1Level: -5 } },
      { name: 'สามเสียงแบบคอรัส', params: { voices: '2', h1Interval: 'thirdUp', h2Interval: 'fifthUp' } },
      { name: 'บนและล่าง', params: { voices: '2', h1Interval: 'thirdUp', h2Interval: 'fourthDown' } },
      {
        name: 'Unison กว้าง',
        params: { voices: '2', h1Interval: 'unison', h2Interval: 'unison', h1Pitch: 13, h2Pitch: -13, h1Pan: -90, h2Pan: 90 },
      },
      { name: 'Octave คู่', params: { voices: '2', h1Interval: 'octUp', h2Interval: 'octDown', h1Level: -10, h2Level: -8 } },
      {
        name: 'คณะประสานเสียง',
        params: {
          voices: '3',
          h1Interval: 'thirdUp',
          h2Interval: 'fifthUp',
          h3Interval: 'octDown',
          h1Pitch: 5,
          h2Pitch: -6,
          h1Pan: -60,
          h2Pan: 60,
          h3Level: -9,
        },
      },
      { name: 'Power (คู่ห้า)', params: { voices: '2', h1Interval: 'custom', h1Custom: 7, h2Interval: 'octDown', preserve: false } },
    ],
  },
  eq: {
    type: 'eq',
    name: 'EQ',
    about: 'ปรับสมดุลเสียงทุ้ม กลาง แหลม',
    params: [
      num('lowCut', 'Low Cut', 20, 1000, 20, { unit: 'Hz', curve: 'log', hint: 'ตัดเสียงต่ำที่ไม่ต้องการ' }),
      num('lowFreq', 'Low Freq', 40, 600, 110, { unit: 'Hz', curve: 'log' }),
      num('lowGain', 'Low', -18, 18, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      num('mid1Freq', 'Mid 1 Freq', 80, 4000, 400, { unit: 'Hz', curve: 'log' }),
      num('mid1Gain', 'Mid 1', -18, 18, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      num('mid1Q', 'Mid 1 Q', 0.2, 12, 1, { curve: 'log' }),
      num('mid2Freq', 'Mid 2 Freq', 400, 14000, 2500, { unit: 'Hz', curve: 'log' }),
      num('mid2Gain', 'Mid 2', -18, 18, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      num('mid2Q', 'Mid 2 Q', 0.2, 12, 1, { curve: 'log' }),
      num('highFreq', 'High Freq', 1500, 16000, 8000, { unit: 'Hz', curve: 'log' }),
      num('highGain', 'High', -18, 18, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      num('highCut', 'High Cut', 1000, 20000, 20000, { unit: 'Hz', curve: 'log', hint: 'ตัดเสียงแหลมที่ไม่ต้องการ' }),
      num('level', 'Output', -18, 18, 0, { unit: 'dB', step: 0.1, origin: 0 }),
    ],
    presets: [
      {
        name: 'เสียงร้องชัด',
        params: {
          lowCut: 95,
          mid1Freq: 320,
          mid1Gain: -3,
          mid1Q: 1.1,
          mid2Freq: 3200,
          mid2Gain: 2.8,
          mid2Q: 0.8,
          highFreq: 10500,
          highGain: 2.5,
        },
      },
      {
        name: 'กลองคมหนัก',
        params: {
          lowFreq: 75,
          lowGain: 4,
          mid1Freq: 380,
          mid1Gain: -4,
          mid1Q: 1,
          mid2Freq: 4500,
          mid2Gain: 2.5,
          highFreq: 10000,
          highGain: 2,
        },
      },
      {
        name: 'เบสแน่น',
        params: { lowCut: 32, lowFreq: 90, lowGain: 3, mid1Freq: 260, mid1Gain: -2.5, mid2Freq: 900, mid2Gain: 2.5, highCut: 7500 },
      },
      { name: 'กีตาร์ใส', params: { lowCut: 90, mid1Freq: 250, mid1Gain: -2, mid2Freq: 3000, mid2Gain: 2.2, highFreq: 9000, highGain: 3 } },
      { name: 'เสียงโทรศัพท์', params: { lowCut: 480, mid2Freq: 1700, mid2Gain: 7, mid2Q: 0.9, highCut: 3200 } },
    ],
  },
  lowpass: {
    type: 'lowpass',
    name: 'Low Pass Filter',
    about: 'ตัดเสียงแหลมออก ให้เสียงนุ่มและถอยไปอยู่ข้างหลัง',
    params: [
      num('cutoff', 'Cutoff', 60, 20000, 2600, { unit: 'Hz', curve: 'log' }),
      num('resonance', 'Resonance', 0, 100, 10, { unit: '%', step: 1 }),
      SLOPE,
    ],
    presets: [
      { name: 'นุ่มอยู่ข้างหลัง', params: { cutoff: 1800, resonance: 0, slope: '12' } },
      { name: 'ใต้น้ำ', params: { cutoff: 420, resonance: 22, slope: '24' } },
      { name: 'ตัดแค่ปลายแหลม', params: { cutoff: 9000, resonance: 0, slope: '12' } },
    ],
  },
  highpass: {
    type: 'highpass',
    name: 'High Pass Filter',
    about: 'ตัดเสียงทุ้มออก เว้นที่ให้เบสและกระเดื่อง',
    params: [
      num('cutoff', 'Cutoff', 20, 8000, 220, { unit: 'Hz', curve: 'log' }),
      num('resonance', 'Resonance', 0, 100, 0, { unit: '%', step: 1 }),
      SLOPE,
    ],
    presets: [
      { name: 'เว้นที่ให้เบส', params: { cutoff: 180, resonance: 0, slope: '12' } },
      { name: 'โปร่งบาง', params: { cutoff: 520, resonance: 0, slope: '12' } },
      { name: 'เสียงวิทยุ', params: { cutoff: 1100, resonance: 30, slope: '24' } },
    ],
  },
  shimmer: {
    type: 'shimmer',
    name: 'Shimmer Reverb',
    about: 'ห้องก้องที่หางเสียงลอยขึ้นไปอีกหนึ่ง Octave',
    params: [
      num('amount', 'Shimmer', 0, 100, 60, { unit: '%', step: 1, hint: 'เสียงสูงที่ลอยขึ้นมาในหางเสียง' }),
      select('interval', 'ลอยขึ้น', '12', [
        ['7', 'คู่ห้า'],
        ['12', '1 Octave'],
        ['19', 'Octave กับคู่ห้า'],
        ['24', '2 Octave'],
      ]),
      num('decay', 'Decay', 0.8, 10, 4.5, { unit: 's', curve: 'log' }),
      num('predelay', 'Pre-delay', 0, 200, 20, { unit: 'ms', step: 1 }),
      num('lowCut', 'Low Cut', 20, 1000, 240, { unit: 'Hz', curve: 'log' }),
      num('highCut', 'High Cut', 1000, 20000, 9000, { unit: 'Hz', curve: 'log' }),
      num('mix', 'Mix', 0, 100, 34, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'ลอยเบา ๆ', params: { amount: 40, decay: 3.6, highCut: 7000, mix: 26 } },
      { name: 'สวรรค์เปิด', params: { amount: 85, decay: 7.5, highCut: 11000, mix: 48 } },
      { name: 'ออร์แกนไกล ๆ', params: { amount: 70, interval: '19', decay: 5.5, highCut: 6000, mix: 36 } },
    ],
  },
  ensemble: {
    type: 'ensemble',
    name: 'Ensemble',
    about: 'สามเสียงไหวไม่พร้อมกัน แบบสตริงแมชชีนยุค 70',
    params: [
      num('rate', 'Rate', 0.1, 3, 0.6, { unit: 'Hz', curve: 'log' }),
      num('depth', 'Depth', 0, 100, 55, { unit: '%', step: 1 }),
      num('shake', 'Shimmer', 0, 100, 40, { unit: '%', step: 1, hint: 'การสั่นเร็วที่ซ้อนอยู่บนการไหวช้า' }),
      num('width', 'Width', 0, 100, 90, { unit: '%', step: 1 }),
      num('mix', 'Mix', 0, 100, 60, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'สตริงแมชชีน', params: { rate: 0.6, depth: 65, shake: 55, width: 90, mix: 78 } },
      { name: 'วงเล็กนุ่ม', params: { rate: 0.35, depth: 35, shake: 20, width: 80, mix: 45 } },
      { name: 'หมุนกว้าง', params: { rate: 1.1, depth: 70, shake: 25, width: 100, mix: 70 } },
    ],
  },
  motion: {
    type: 'motion',
    name: 'Modulation',
    about: 'ให้ความดัง ซ้ายขวา และความสว่างขยับเป็นคลื่น',
    params: [
      num('rate', 'Rate', 0.02, 12, 0.25, { unit: 'Hz', curve: 'log' }),
      toggle('sync', 'Sync BPM', false),
      select(
        'division',
        'จังหวะ',
        '1/1',
        DELAY_DIVISIONS.filter(([v]) => v !== 'free').map(([v, l]) => [v, l]),
        'ใช้เมื่อเปิด Sync BPM',
      ),
      num('volume', 'Volume', 0, 100, 30, { unit: '%', step: 1, hint: 'ความดังขึ้นลงมากแค่ไหน' }),
      num('pan', 'Pan', 0, 100, 35, { unit: '%', step: 1, hint: 'เสียงเดินซ้ายขวามากแค่ไหน' }),
      num('filter', 'Filter', 0, 100, 25, { unit: '%', step: 1, hint: 'เสียงมืดลงและสว่างขึ้นมากแค่ไหน' }),
      num('depth', 'Depth', 0, 100, 100, { unit: '%', step: 1, hint: 'ความแรงของทั้งสามอย่างรวมกัน' }),
    ],
    presets: [
      { name: 'หายใจช้า', params: { rate: 0.12, sync: false, volume: 45, pan: 0, filter: 40, depth: 100 } },
      { name: 'เดินซ้ายขวา', params: { rate: 0.2, sync: false, volume: 0, pan: 85, filter: 0, depth: 100 } },
      { name: 'เต้นตามเพลง', params: { sync: true, division: '1/4', volume: 80, pan: 0, filter: 30, depth: 100 } },
    ],
  },
  compressor: {
    type: 'compressor',
    name: 'Compressor',
    about: 'คุมเสียงดังเบาให้นิ่งและแน่น',
    params: [
      num('threshold', 'Threshold', -60, 0, -20, { unit: 'dB', step: 0.1 }),
      num('ratio', 'Ratio', 1, 20, 3, { unit: ':1', curve: 'log' }),
      num('attack', 'Attack', 0.1, 200, 10, { unit: 'ms', curve: 'log' }),
      num('release', 'Release', 10, 1500, 130, { unit: 'ms', curve: 'log' }),
      num('knee', 'Knee', 0, 24, 6, { unit: 'dB', step: 0.5 }),
      num('makeup', 'Makeup', 0, 24, 0, { unit: 'dB', step: 0.1 }),
      num('mix', 'Mix', 0, 100, 100, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'เสียงร้องนุ่ม', params: { threshold: -24, ratio: 3, attack: 8, release: 120, knee: 8, makeup: 4, mix: 100 } },
      { name: 'เสียงร้องแน่น', params: { threshold: -28, ratio: 5, attack: 3, release: 90, knee: 4, makeup: 7, mix: 100 } },
      { name: 'กลอง Punch', params: { threshold: -20, ratio: 4, attack: 28, release: 90, knee: 4, makeup: 4, mix: 100 } },
      { name: 'เบสนิ่ง', params: { threshold: -24, ratio: 5, attack: 14, release: 160, knee: 6, makeup: 5, mix: 100 } },
      { name: 'Parallel บีบหนัก', params: { threshold: -40, ratio: 12, attack: 2, release: 120, knee: 3, makeup: 14, mix: 38 } },
      { name: 'กาวมิกซ์รวม', params: { threshold: -16, ratio: 2, attack: 30, release: 220, knee: 10, makeup: 1.5, mix: 100 } },
    ],
  },
  reverb: {
    type: 'reverb',
    name: 'Reverb',
    about: 'จำลองเสียงก้องของห้อง',
    params: [
      select('space', 'ห้อง', 'hall', [
        ['room', 'Room'],
        ['chamber', 'Chamber'],
        ['hall', 'Hall'],
        ['plate', 'Plate'],
        ['cathedral', 'Cathedral'],
      ]),
      num('decay', 'Decay', 0.2, 10, 1.8, { unit: 's', curve: 'log' }),
      num('predelay', 'Pre-delay', 0, 200, 18, { unit: 'ms', step: 1 }),
      num('damping', 'Damping', 0, 100, 45, { unit: '%', step: 1, hint: 'เสียงแหลมในหางหายเร็วแค่ไหน' }),
      num('lowCut', 'Low Cut', 20, 1000, 160, { unit: 'Hz', curve: 'log' }),
      num('highCut', 'High Cut', 1000, 20000, 12000, { unit: 'Hz', curve: 'log' }),
      num('width', 'Width', 0, 100, 100, { unit: '%', step: 1 }),
      num('mix', 'Mix', 0, 100, 18, { unit: '%', step: 1 }),
    ],
    presets: [
      {
        name: 'เสียงร้อง Plate',
        params: { space: 'plate', decay: 1.6, predelay: 32, damping: 35, lowCut: 220, highCut: 11000, width: 100, mix: 17 },
      },
      {
        name: 'ห้องเล็กอบอุ่น',
        params: { space: 'room', decay: 0.55, predelay: 4, damping: 55, lowCut: 120, highCut: 8000, width: 80, mix: 20 },
      },
      {
        name: 'กลองห้องอัด',
        params: { space: 'room', decay: 0.8, predelay: 6, damping: 40, lowCut: 180, highCut: 12000, width: 100, mix: 15 },
      },
      {
        name: 'คอนเสิร์ตฮอลล์',
        params: { space: 'hall', decay: 2.8, predelay: 28, damping: 48, lowCut: 150, highCut: 10000, width: 100, mix: 24 },
      },
      {
        name: 'แอมเบียนต์กว้างมาก',
        params: { space: 'cathedral', decay: 6.5, predelay: 40, damping: 40, lowCut: 200, highCut: 9000, width: 100, mix: 42 },
      },
    ],
  },
  delay: {
    type: 'delay',
    name: 'Delay',
    about: 'เสียงสะท้อนซ้ำตามจังหวะเพลง',
    params: [
      select(
        'division',
        'จังหวะ',
        '1/8D',
        DELAY_DIVISIONS.map(([v, l]) => [v, l]),
      ),
      num('time', 'เวลา', 10, 2000, 350, { unit: 'ms', curve: 'log', hint: 'ใช้เมื่อเลือก “กำหนดเอง”' }),
      num('feedback', 'Feedback', 0, 95, 35, { unit: '%', step: 1 }),
      toggle('pingpong', 'Ping-pong', false, 'สลับซ้ายขวา'),
      num('lowCut', 'Low Cut', 20, 1000, 180, { unit: 'Hz', curve: 'log' }),
      num('highCut', 'High Cut', 500, 18000, 6500, { unit: 'Hz', curve: 'log' }),
      num('mix', 'Mix', 0, 100, 20, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'Echo เสียงร้อง 1/4', params: { division: '1/4', feedback: 28, pingpong: false, lowCut: 260, highCut: 5000, mix: 16 } },
      { name: 'Ping-pong 1/8 จุด', params: { division: '1/8D', feedback: 42, pingpong: true, lowCut: 200, highCut: 7000, mix: 24 } },
      { name: 'Slapback', params: { division: 'free', time: 105, feedback: 8, pingpong: false, lowCut: 150, highCut: 6000, mix: 24 } },
      { name: 'Dub Echo', params: { division: '1/4D', feedback: 68, pingpong: false, lowCut: 320, highCut: 2600, mix: 30 } },
    ],
  },
  chorus: {
    type: 'chorus',
    name: 'Chorus',
    about: 'ทำให้เสียงหนาและกว้างขึ้น',
    params: [
      num('rate', 'Rate', 0.05, 8, 0.6, { unit: 'Hz', curve: 'log' }),
      num('depth', 'Depth', 0, 100, 40, { unit: '%', step: 1 }),
      num('delay', 'Delay', 1, 35, 14, { unit: 'ms', curve: 'log' }),
      num('feedback', 'Feedback', 0, 80, 0, { unit: '%', step: 1 }),
      num('width', 'Width', 0, 100, 90, { unit: '%', step: 1 }),
      num('mix', 'Mix', 0, 100, 35, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'กว้างนุ่ม', params: { rate: 0.4, depth: 35, delay: 16, feedback: 0, width: 100, mix: 35 } },
      { name: 'กีตาร์ยุค 80', params: { rate: 0.9, depth: 55, delay: 11, feedback: 8, width: 100, mix: 45 } },
      { name: 'Flanger', params: { rate: 0.18, depth: 60, delay: 2.2, feedback: 62, width: 60, mix: 45 } },
      { name: 'Vibrato สั่นเร็ว', params: { rate: 5.2, depth: 22, delay: 6, feedback: 0, width: 0, mix: 100 } },
    ],
  },
  phaser: {
    type: 'phaser',
    name: 'Phaser',
    about: 'เสียงหมุนวนแบบกวาดรอยบากผ่านย่านความถี่',
    params: [
      num('rate', 'Rate', 0.02, 10, 0.4, { unit: 'Hz', curve: 'log' }),
      num('depth', 'Depth', 0, 100, 65, { unit: '%', step: 1 }),
      num('center', 'Center', 100, 6000, 800, { unit: 'Hz', curve: 'log' }),
      select('stages', 'จำนวนขั้น', '6', [
        ['4', '4'],
        ['6', '6'],
        ['8', '8'],
        ['12', '12'],
      ]),
      num('feedback', 'Feedback', 0, 90, 35, { unit: '%', step: 1 }),
      num('width', 'Width', 0, 100, 60, { unit: '%', step: 1 }),
      num('mix', 'Mix', 0, 100, 50, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'หมุนช้านุ่ม', params: { rate: 0.18, depth: 60, center: 700, stages: '4', feedback: 15, width: 80, mix: 45 } },
      { name: 'เปียโนไฟฟ้ายุค 70', params: { rate: 0.9, depth: 70, center: 900, stages: '4', feedback: 30, width: 40, mix: 50 } },
      { name: 'กวาดลึก', params: { rate: 0.09, depth: 95, center: 1100, stages: '12', feedback: 62, width: 100, mix: 50 } },
      { name: 'สั่นเร็ว', params: { rate: 4.8, depth: 45, center: 1300, stages: '6', feedback: 20, width: 100, mix: 50 } },
    ],
  },
  flanger: {
    type: 'flanger',
    name: 'Flanger',
    about: 'เสียงกวาดแบบเครื่องบินไอพ่น จากดีเลย์สั้นมากที่ขยับไปมา',
    params: [
      num('rate', 'Rate', 0.02, 10, 0.25, { unit: 'Hz', curve: 'log' }),
      num('depth', 'Depth', 0, 100, 70, { unit: '%', step: 1 }),
      num('delay', 'Delay', 0.3, 12, 2.4, { unit: 'ms', curve: 'log' }),
      num('feedback', 'Feedback', -94, 94, 45, { unit: '%', step: 1, origin: 0 }),
      num('width', 'Width', 0, 100, 60, { unit: '%', step: 1 }),
      num('mix', 'Mix', 0, 100, 50, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'เครื่องบินไอพ่น', params: { rate: 0.08, depth: 95, delay: 3.2, feedback: 72, width: 60, mix: 50 } },
      { name: 'กีตาร์ใสกว้าง', params: { rate: 0.35, depth: 55, delay: 1.8, feedback: 25, width: 100, mix: 40 } },
      { name: 'โลหะกลวง', params: { rate: 0.12, depth: 60, delay: 1.1, feedback: -80, width: 40, mix: 50 } },
      { name: 'ลีดซินธ์', params: { rate: 0.6, depth: 45, delay: 2.6, feedback: 50, width: 80, mix: 45 } },
    ],
  },
  distortion: {
    type: 'distortion',
    name: 'Distortion',
    about: 'เพิ่มความแตก ความอุ่น หรือความดิบ',
    params: [
      select('mode', 'แบบ', 'tube', [
        ['soft', 'Soft Clip'],
        ['tube', 'Tube'],
        ['hard', 'Hard Clip'],
        ['fuzz', 'Fuzz'],
        ['crush', 'Bit Crush'],
      ]),
      num('drive', 'Drive', 0, 100, 30, { unit: '%', step: 1 }),
      num('lowCut', 'Low Cut', 20, 800, 20, { unit: 'Hz', curve: 'log' }),
      num('tone', 'Tone', 500, 20000, 9000, { unit: 'Hz', curve: 'log' }),
      num('level', 'Output', -24, 12, 0, { unit: 'dB', step: 0.1, origin: 0 }),
      num('mix', 'Mix', 0, 100, 100, { unit: '%', step: 1 }),
    ],
    presets: [
      { name: 'อุ่นแบบหลอด', params: { mode: 'tube', drive: 22, lowCut: 20, tone: 12000, level: 0, mix: 70 } },
      { name: 'กีตาร์ Crunch', params: { mode: 'tube', drive: 55, lowCut: 100, tone: 5200, level: -2, mix: 100 } },
      { name: 'Fuzz ดิบ', params: { mode: 'fuzz', drive: 70, lowCut: 80, tone: 4500, level: -4, mix: 100 } },
      { name: 'กลองบดหยาบ', params: { mode: 'hard', drive: 48, lowCut: 20, tone: 9000, level: -2, mix: 40 } },
      { name: '8-Bit', params: { mode: 'crush', drive: 62, lowCut: 20, tone: 14000, level: 0, mix: 100 } },
    ],
  },
  gate: {
    type: 'gate',
    name: 'Noise Gate',
    about: 'ปิดเสียงรบกวนช่วงที่ไม่ได้ร้องหรือเล่น',
    params: [
      num('threshold', 'Threshold', -80, 0, -45, { unit: 'dB', step: 0.5 }),
      num('attack', 'Attack', 0.1, 100, 1.5, { unit: 'ms', curve: 'log' }),
      num('hold', 'Hold', 1, 1000, 60, { unit: 'ms', curve: 'log' }),
      num('release', 'Release', 5, 2000, 160, { unit: 'ms', curve: 'log' }),
      num('range', 'Range', -80, -3, -60, { unit: 'dB', step: 1, hint: 'ลดเสียงลงเท่าไรเมื่อประตูปิด' }),
    ],
    presets: [
      { name: 'ไมค์ร้อง', params: { threshold: -46, attack: 2, hold: 120, release: 260, range: -30 } },
      { name: 'กีตาร์แอมป์', params: { threshold: -50, attack: 1, hold: 60, release: 180, range: -70 } },
      { name: 'กลองสั้นกระชับ', params: { threshold: -28, attack: 0.3, hold: 40, release: 90, range: -60 } },
    ],
  },
  limiter: {
    type: 'limiter',
    name: 'Limiter',
    about: 'กันเสียงแตก และดันความดังรวม',
    params: [
      num('gain', 'Gain', 0, 24, 0, { unit: 'dB', step: 0.1, hint: 'ดันสัญญาณเข้า Limiter' }),
      num('ceiling', 'Ceiling', -12, 0, -1, { unit: 'dB', step: 0.1 }),
      num('release', 'Release', 5, 1000, 80, { unit: 'ms', curve: 'log' }),
    ],
    presets: [
      { name: 'กันแตกอย่างเดียว', params: { gain: 0, ceiling: -1, release: 80 } },
      { name: 'ดังระดับสตรีมมิง', params: { gain: 4, ceiling: -1, release: 90 } },
      { name: 'ดังเต็มที่', params: { gain: 9, ceiling: -0.5, release: 60 } },
    ],
  },
};
export const EFFECT_ORDER: EffectType[] = [
  'pitch',
  'harmony',
  'eq',
  'lowpass',
  'highpass',
  'compressor',
  'reverb',
  'shimmer',
  'delay',
  'chorus',
  'ensemble',
  'motion',
  'phaser',
  'flanger',
  'distortion',
  'gate',
  'limiter',
];

/** controls that can follow an automation curve to the exact moment */
export const AUTOMATABLE: Record<EffectType, string[]> = {
  pitch: ['semitones', 'octave', 'fine', 'bend', 'formant', 'mix', 'level'],
  harmony: ['dry', 'h1Level', 'h2Level', 'h3Level', 'h1Pan', 'h2Pan', 'h3Pan'],
  eq: ['lowCut', 'lowGain', 'mid1Freq', 'mid1Gain', 'mid2Freq', 'mid2Gain', 'highGain', 'highCut', 'level'],
  lowpass: ['cutoff', 'resonance'],
  highpass: ['cutoff', 'resonance'],
  compressor: [],
  shimmer: ['mix', 'amount', 'lowCut', 'highCut'],
  ensemble: ['mix', 'rate', 'depth', 'shake', 'width'],
  motion: ['rate', 'volume', 'pan', 'filter', 'depth'],
  reverb: ['mix', 'predelay', 'width', 'lowCut', 'highCut'],
  delay: ['mix', 'feedback'],
  chorus: ['mix', 'rate', 'depth'],
  phaser: ['mix', 'rate', 'depth', 'center', 'feedback'],
  flanger: ['mix', 'rate', 'depth', 'delay', 'feedback'],
  distortion: ['mix', 'tone', 'level'],
  gate: [],
  limiter: [],
};

export const createEffect = (type: EffectType, params: Params = {}): EffectInstance => ({
  id: uid(),
  type,
  enabled: true,
  params: { ...defaults(EFFECTS[type].params), ...params },
});

/** seconds between repeats, following the song's tempo unless set by hand */
export function delaySeconds(p: Params, bpm: number): number {
  const d = DELAY_DIVISIONS.find(([v]) => v === p.division);
  const sec = d && d[2] > 0 ? (d[2] * 60) / bpm : (typeof p.time === 'number' ? p.time : 350) / 1000;
  return Math.min(5, Math.max(0.01, sec));
}

/** a factory preset laid over the settings of a running effect */
export const presetOf = (type: EffectType, preset: EffectPreset, now: Params): Params => {
  const d = EFFECTS[type];
  return { ...defaults(d.params), ...preset.params, ...Object.fromEntries((d.keep ?? []).map((k) => [k, now[k]])) };
};
/** which factory preset an effect stands on; −1 when a control was moved */
export function presetIndex(type: EffectType, params: Params): number {
  return EFFECTS[type].presets.findIndex((p) => Object.entries(presetOf(type, p, params)).every(([k, v]) => params[k] === v));
}
