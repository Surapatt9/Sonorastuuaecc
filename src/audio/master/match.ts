import type { MasterPresetId, MasterSettings, SoundReport } from '@/model/mastering';
import { MASTER_PRESETS, PRESET_ORDER, towards } from './presets';
import { blend, wantedTone } from './resolve';
import { THIRDS } from './tone';

/** What two pieces of music have in common and where they differ, in numbers that were measured on both. */

export type Metric = 'lufs' | 'truePeak' | 'lra' | 'dr' | 'width' | 'low' | 'mid' | 'high';
export interface MetricDef {
  id: Metric;
  name: string;
  unit: string;
  digits: number;
  hint: string;
}
export const METRICS: MetricDef[] = [
  { id: 'lufs', name: 'Integrated Loudness', unit: 'LUFS', digits: 1, hint: 'ความดังเฉลี่ยทั้งเพลงตามมาตรฐาน ITU-R BS.1770' },
  { id: 'truePeak', name: 'True Peak', unit: 'dBTP', digits: 1, hint: 'ยอดเสียงสูงสุด รวมยอดที่อยู่ระหว่างแซมเปิล' },
  { id: 'lra', name: 'Loudness Range', unit: 'LU', digits: 1, hint: 'ช่วงห่างระหว่างท่อนเบากับท่อนดัง' },
  { id: 'dr', name: 'Dynamic Range', unit: 'dB', digits: 1, hint: 'ระยะจากเนื้อเสียงถึงยอดเสียง มากแปลว่าบีบน้อย' },
  { id: 'width', name: 'Stereo Width', unit: '%', digits: 0, hint: '0 คือ Mono ยิ่งมากยิ่งกว้าง' },
  { id: 'low', name: 'Low-End Energy', unit: 'dB', digits: 1, hint: 'พลังงานต่ำกว่า 200 Hz เทียบกับทั้งเพลง' },
  { id: 'mid', name: 'Midrange Balance', unit: 'dB', digits: 1, hint: 'พลังงาน 200 Hz ถึง 4 kHz เทียบกับทั้งเพลง' },
  { id: 'high', name: 'High-Frequency Balance', unit: 'dB', digits: 1, hint: 'พลังงานเหนือ 4 kHz เทียบกับทั้งเพลง' },
];

/** average of a curve over a range, dB */
const over = (curve: readonly number[], from: number, to: number): number => {
  const part = curve.filter((_, i) => THIRDS[i] >= from && THIRDS[i] < to);
  return part.reduce((n, v) => n + v, 0) / Math.max(1, part.length);
};
/** what has to be added in the lows, the mids and the highs to sound like the reference */
export function toneGap(src: SoundReport, ref: SoundReport): { low: number; mid: number; high: number } {
  const c = towards(src.spectrum, ref.spectrum, 8);
  return { low: over(c, 40, 200), mid: over(c, 200, 4000), high: over(c, 4000, 14000) };
}

/** the preset that already goes furthest in the direction of the reference */
export function nearestPreset(s: MasterSettings, src: SoundReport, ref: SoundReport): MasterPresetId {
  const goal = towards(src.spectrum, ref.spectrum, 8);
  const plain: MasterSettings = { ...s, match: { ...s.match, on: false } };
  const score = (id: MasterPresetId): number => {
    const p = MASTER_PRESETS[id];
    const tone = wantedTone({ ...plain, preset: id }, src, null);
    const off = Math.sqrt(tone.reduce((n, v, i) => n + (THIRDS[i] >= 40 && THIRDS[i] <= 14000 ? (v - goal[i]) ** 2 : 0), 0) / 26);
    const wide =
      src.width > 1 ? Math.abs((p.imager ? blend(p.imager.width, 50) : 100) / 100 - Math.min(1.8, Math.max(1, ref.width) / src.width)) : 0;
    // punch keeps the distance between body and peaks, tape takes it away
    const edge = (p.dynamics.transient / 100) * (src.dr - ref.dr) * 0.15;
    return off + Math.abs(blend(p.loud, 50) - ref.lufs) * 0.35 + wide * 1.5 + edge;
  };
  return PRESET_ORDER.reduce((best, id) => (score(id) < score(best) ? id : best));
}

export interface Advice {
  id: 'preset' | 'tone' | 'loudness' | 'width' | 'dynamics';
  title: string;
  text: string;
}
const db = (v: number): string => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)} dB`;
/** what the comparison suggests, in words; the same numbers drive the processors when the match is used */
export function advise(s: MasterSettings, src: SoundReport, ref: SoundReport): Advice[] {
  const a = s.match.amount / 100;
  const out: Advice[] = [];
  out.push({ id: 'preset', title: 'Preset ที่ใกล้ที่สุด', text: MASTER_PRESETS[nearestPreset(s, src, ref)].name });
  const gap = toneGap(src, ref);
  const parts = (
    [
      ['เสียงต่ำ', gap.low],
      ['เสียงกลาง', gap.mid],
      ['เสียงแหลม', gap.high],
    ] as const
  ).flatMap(([name, v]) => (Math.abs(v * a) >= 0.3 ? [`${name} ${db(v * a)}`] : []));
  out.push({ id: 'tone', title: 'EQ', text: parts.length ? parts.join(', ') : 'โทนใกล้กันอยู่แล้ว' });
  const loud = Math.max(-20, Math.min(-8, ref.lufs));
  out.push({
    id: 'loudness',
    title: 'ความดัง',
    text:
      Math.abs(loud - src.lufs) < 0.5
        ? 'ใกล้กันอยู่แล้ว'
        : `${loud > src.lufs ? 'ดังขึ้น' : 'เบาลง'}ราว ${Math.abs((loud - src.lufs) * a).toFixed(1)} LU`,
  });
  const ratio = src.width > 1 ? Math.max(40, Math.min(180, (100 * Math.max(1, ref.width)) / src.width)) : 100;
  const width = 100 * (1 - a) + ratio * a;
  out.push({
    id: 'width',
    title: 'ความกว้าง',
    text:
      src.width <= 1
        ? 'มิกซ์นี้เป็น Mono จึงปรับความกว้างตามไม่ได้'
        : Math.abs(width - 100) < 5
          ? 'ใกล้กันอยู่แล้ว'
          : `ตั้ง Width ราว ${Math.round(width)}%`,
  });
  const d = src.dr - ref.dr;
  out.push({
    id: 'dynamics',
    title: 'ไดนามิก',
    text:
      Math.abs(d) < 1
        ? 'ใกล้กันอยู่แล้ว'
        : d > 0
          ? `เพลงอ้างอิงแน่นกว่า ${d.toFixed(1)} dB จึงบีบมากขึ้น`
          : `เพลงอ้างอิงเปิดกว่า ${(-d).toFixed(1)} dB จึงบีบน้อยลง`,
  });
  return out;
}
