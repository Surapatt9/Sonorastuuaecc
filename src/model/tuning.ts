/** What the tuner listens for. All frequencies in Hz. */
export interface TunerRange {
  id: string;
  label: string;
  low: number;
  high: number;
  /** the open strings, lowest first, and the sound that plays them */
  strings?: { notes: number[]; preset: string };
}
/** the lowest and the highest frequency that can be chosen */
export const TUNER_LOW = 25;
export const TUNER_HIGH = 5000;
/** the two ends stay a fifth apart, or no note would fit between them */
export const NARROWEST = 1.5;

export const TUNER_RANGES: TunerRange[] = [
  { id: 'all', label: 'ทุกย่าน', low: 27, high: 4300 },
  { id: 'low', label: 'ย่านต่ำ', low: 27, high: 250 },
  { id: 'mid', label: 'ย่านกลาง', low: 200, high: 1000 },
  { id: 'high', label: 'ย่านสูง', low: 800, high: 4300 },
  { id: 'guitar', label: 'กีตาร์', low: 65, high: 1400, strings: { notes: [40, 45, 50, 55, 59, 64], preset: 'steel-guitar' } },
  { id: 'bass', label: 'เบส', low: 28, high: 420, strings: { notes: [28, 33, 38, 43], preset: 'finger-bass' } },
  { id: 'ukulele', label: 'อูคูเลเล่', low: 180, high: 1100, strings: { notes: [67, 60, 64, 69], preset: 'nylon-guitar' } },
  { id: 'violin', label: 'ไวโอลิน', low: 180, high: 3600, strings: { notes: [55, 62, 69, 76], preset: 'violin' } },
  { id: 'voice', label: 'เสียงร้อง', low: 65, high: 1200 },
];
export interface Band {
  low: number;
  high: number;
}
/** a pair of frequencies that makes sense; `moved` is the end that was changed, the other one gives way */
export function fitBand(b: Band, moved: 'low' | 'high' = 'low'): Band {
  const clamp = (v: number, a: number, z: number): number => Math.min(z, Math.max(a, v));
  let low = clamp(b.low, TUNER_LOW, TUNER_HIGH / NARROWEST);
  let high = clamp(b.high, TUNER_LOW * NARROWEST, TUNER_HIGH);
  if (high < low * NARROWEST) {
    if (moved === 'low') high = low * NARROWEST;
    else low = high / NARROWEST;
  }
  return { low: Math.round(low), high: Math.round(high) };
}
/** the preset with exactly these ends, if there is one */
export const rangeOf = (id: string): TunerRange | undefined => TUNER_RANGES.find((r) => r.id === id);
export const bandOf = (id: string, own: Band): Band => rangeOf(id) ?? fitBand(own);
/** the string that is meant by a pitch; null when none is within a fourth */
export function nearestString(hz: number, strings: readonly number[], a4: number): number | null {
  const exact = 69 + 12 * Math.log2(hz / a4);
  let best = 0;
  strings.forEach((s, i) => {
    if (Math.abs(s - exact) < Math.abs(strings[best] - exact)) best = i;
  });
  return Math.abs(strings[best] - exact) <= 3 ? best : null;
}
