import { uid } from '@/model/id';
import { degreeToPitch, diatonicChords } from '@/model/theory';
import { barLength } from '@/model/time';
import type { MidiClip, MusicalKey, Note, TimeSignature } from '@/model/types';

export interface Progression {
  id: string;
  name: string;
  mood: string;
  mode: 'major' | 'minor' | 'any';
  /** scale degrees, one chord per bar */ degrees: number[];
}
export const PROGRESSIONS: Progression[] = [
  { id: 'axis', name: 'I – V – vi – IV', mood: 'ป๊อปยอดนิยม', mode: 'major', degrees: [0, 4, 5, 3] },
  { id: 'sensitive', name: 'vi – IV – I – V', mood: 'ซึ้ง กินใจ', mode: 'major', degrees: [5, 3, 0, 4] },
  { id: 'royal', name: 'IV – V – iii – vi', mood: 'หวานปนเศร้า', mode: 'major', degrees: [3, 4, 2, 5] },
  { id: 'doowop', name: 'I – vi – IV – V', mood: 'ย้อนยุค อบอุ่น', mode: 'major', degrees: [0, 5, 3, 4] },
  { id: 'canon', name: 'Canon 8 ห้อง', mood: 'งานแต่ง คลาสสิก', mode: 'major', degrees: [0, 4, 5, 2, 3, 0, 3, 4] },
  { id: 'twofive', name: 'ii – V – I – vi', mood: 'แจ๊ส โซล', mode: 'major', degrees: [1, 4, 0, 5] },
  { id: 'folk', name: 'I – IV – I – V', mood: 'โฟล์ก ลูกทุ่ง', mode: 'major', degrees: [0, 3, 0, 4] },
  { id: 'andalus', name: 'i – VII – VI – VII', mood: 'เข้ม ลุ้น', mode: 'minor', degrees: [0, 6, 5, 6] },
  { id: 'epic', name: 'i – VI – III – VII', mood: 'ยิ่งใหญ่ ซาบซึ้ง', mode: 'minor', degrees: [0, 5, 2, 6] },
  { id: 'dark', name: 'i – iv – VI – v', mood: 'มืด หม่น', mode: 'minor', degrees: [0, 3, 5, 4] },
  { id: 'trapmin', name: 'i – i – VI – v', mood: 'Trap นิ่ง ๆ', mode: 'minor', degrees: [0, 0, 5, 4] },
  { id: 'minorpop', name: 'i – III – VII – iv', mood: 'ป๊อปเศร้า', mode: 'minor', degrees: [0, 2, 6, 3] },
];

export type HarmonyStyle = 'pad' | 'pulse' | 'arp' | 'strum' | 'bass' | 'bass8' | 'octave';
export const HARMONY_STYLES: { id: HarmonyStyle; name: string; about: string; bass: boolean }[] = [
  { id: 'pad', name: 'คอร์ดยาว', about: 'กดค้างทั้งห้อง', bass: false },
  { id: 'pulse', name: 'ย้ำจังหวะ', about: 'ตอกตามบีต', bass: false },
  { id: 'arp', name: 'อาร์เปจโจ', about: 'ไล่ทีละโน้ต', bass: false },
  { id: 'strum', name: 'ตีคอร์ด', about: 'แบบกีตาร์', bass: false },
  { id: 'bass', name: 'เบสตัวยืน', about: 'เล่นโน้ตหลัก', bass: true },
  { id: 'bass8', name: 'เบสเดิน 8', about: 'ย้ำเขบ็ต', bass: true },
  { id: 'octave', name: 'เบสสลับคู่แปด', about: 'เด้งแบบดิสโก้', bass: true },
];

/** spread a triad so that neighbouring chords stay close together */
function voice(pitches: number[], previous: number[] | null): number[] {
  const inversions = [pitches, [pitches[1], pitches[2], pitches[0] + 12], [pitches[2] - 12, pitches[0], pitches[1]]];
  if (!previous) return pitches;
  const cost = (v: number[]): number =>
    v.reduce((s, p, i) => s + Math.abs(p - previous[i]), 0) + Math.max(0, 50 - v[0]) * 2 + Math.max(0, v[2] - 72) * 2;
  return inversions.reduce((a, b) => (cost(b) < cost(a) ? b : a));
}

export function harmonyClip(p: Progression, style: HarmonyStyle, key: MusicalKey, ts: TimeSignature, name?: string): MidiClip {
  const bar = barLength(ts);
  const chords = diatonicChords(key);
  const notes: Note[] = [];
  const add = (start: number, pitch: number, duration: number, velocity: number): void => {
    notes.push({ id: uid(), pitch, start, duration, velocity });
  };
  let prev: number[] | null = null;
  p.degrees.forEach((deg, i) => {
    const at = i * bar;
    const chord = voice(
      chords[deg].pitches.map((x) => x + 12),
      prev,
    );
    prev = chord;
    let root = degreeToPitch(deg, key, 28);
    while (root > 43) root -= 12;
    const compound = ts.unit === 8;
    if (style === 'pad') {
      chord.forEach((x, k) => add(at, x, bar * 0.97, 84 - k * 3));
      add(at, root + 12, bar * 0.97, 80);
    } else if (style === 'pulse')
      for (let b = 0; b < bar - 1e-6; b += compound ? 0.5 : 1) {
        const strong = Math.abs(b % (compound ? 1.5 : 2)) < 1e-6;
        chord.forEach((x) => add(at + b, x, compound ? 0.42 : 0.8, strong ? 92 : 74));
      }
    else if (style === 'arp') {
      const run = [chord[0], chord[1], chord[2], chord[0] + 12, chord[2], chord[1]];
      for (let b = 0, k = 0; b < bar - 1e-6; b += 0.5, k++)
        add(
          at + b,
          run[k % (compound || bar === 3 ? 6 : [0, 1, 2, 3, 2, 1, 0, 1].length)] ?? run[[0, 1, 2, 3, 2, 1, 2, 1][k % 8]],
          0.48,
          k % 2 ? 74 : 90,
        );
    } else if (style === 'strum') {
      const hits = compound
        ? [
            [0, 96],
            [1, 70],
            [1.5, 88],
            [2.5, 72],
          ]
        : bar === 3
          ? [
              [0, 98],
              [1, 78],
              [1.5, 66],
              [2, 84],
              [2.5, 66],
            ]
          : bar === 2
            ? [
                [0, 98],
                [1, 84],
                [1.5, 68],
              ]
            : [
                [0, 100],
                [1, 80],
                [1.5, 70],
                [2.5, 86],
                [3, 74],
                [3.5, 68],
              ];
      hits.forEach(([b, v], h) => {
        const next = hits[h + 1]?.[0] ?? bar;
        const all = [root + 12, ...chord];
        const down = h % 2 === 0;
        (down ? all : [...all].reverse()).forEach((x, k) => add(at + b + k * 0.018, x, next - b - 0.04, v - k * 2));
      });
    } else if (style === 'bass') {
      add(at, root, bar * (bar >= 4 ? 0.6 : 0.9), 104);
      if (bar >= 4) {
        add(at + 2.5, root, 0.45, 86);
        add(at + 3, root + 7 > 45 ? root - 5 : root + 7, 0.9, 92);
      }
    } else if (style === 'bass8') for (let b = 0; b < bar - 1e-6; b += 0.5) add(at + b, root, 0.42, b % 1 ? 86 : 104);
    else for (let b = 0; b < bar - 1e-6; b += 0.5) add(at + b, b % 1 ? root + 12 : root, 0.38, b % 1 ? 92 : 106);
  });
  const length = p.degrees.length * bar;
  return { kind: 'midi', id: uid(), name: name ?? p.name, start: 0, length, offset: 0, loop: { start: 0, length }, notes };
}
