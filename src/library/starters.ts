import { createEffect, EFFECTS } from '@/audio/effects/defs';
import { uid } from '@/model/id';
import { createTrack, type NewTrack } from '@/model/project';
import { barLength } from '@/model/time';
import type { EffectInstance, EffectType, MidiClip, Project, Track } from '@/model/types';
import { GROOVES, grooveClip } from './grooves';
import { harmonyClip, PROGRESSIONS, type HarmonyStyle } from './harmony';

export interface Starter {
  id: 'blank' | 'voice' | 'beat' | 'band' | 'edm';
  name: string;
  about: string;
  /** suggested tempo; used until another one is typed */
  bpm: number;
  build: (p: Project) => Project;
}

const add = (p: Project, o: NewTrack, extra: Partial<Track> = {}): Track => {
  const t = { ...createTrack(p.tracks, o), ...extra };
  p.tracks.push(t);
  return t;
};
/** an effect from the preset list, by name, with a few values changed */
const fx = (type: EffectType, preset: string, more: Record<string, number | string> = {}): EffectInstance =>
  createEffect(type, { ...EFFECTS[type].presets.find((x) => x.name === preset)?.params, ...more });
const at = (c: MidiClip, bar: number, start: number, bars: number): MidiClip => ({ ...c, start: start * bar, length: bars * bar });

/** a beat in the metre of the song; there is none for the rarer metres, whose drum track then starts empty */
function beat(p: Project, wanted: string, bars: number): { kit: string; clips: MidiClip[] } {
  const { beats, unit } = p.timeSignature;
  const fits = GROOVES.filter((g) => g.ts.beats === beats && g.ts.unit === unit);
  const g = fits.find((x) => x.id === wanted) ?? fits[0];
  return g ? { kit: g.kit, clips: [at(grooveClip(g), barLength(p.timeSignature), 0, bars)] } : { kit: 'kit-studio', clips: [] };
}
const song = (p: Project, major: string, minor: string) => {
  const id = p.key.mode === 'major' ? major : minor;
  const prog = PROGRESSIONS.find((x) => x.id === id)!;
  return (style: HarmonyStyle, start: number, bars: number): MidiClip =>
    at(harmonyClip(prog, style, p.key, p.timeSignature), barLength(p.timeSignature), start, bars);
};
const voice = (): EffectInstance[] => [
  fx('eq', 'เสียงร้องชัด'),
  fx('compressor', 'เสียงร้องนุ่ม'),
  createEffect('reverb', { space: 'plate', decay: 1.6, mix: 14 }),
];

export const STARTERS: Starter[] = [
  { id: 'blank', name: 'ว่างเปล่า', about: 'เพิ่มแทร็กเองทั้งหมด', bpm: 120, build: (p) => p },
  {
    id: 'voice',
    name: 'ร้องและกีตาร์',
    about: 'แทร็กอัดเสียงสองแทร็กพร้อม EQ และ Reverb กับจังหวะเบา ๆ ให้เล่นตาม',
    bpm: 92,
    build: (p) => {
      const b = beat(p, 'ballad', 8);
      add(p, { type: 'audio', name: 'เสียงร้อง' }, { effects: voice() });
      add(
        p,
        { type: 'audio', name: 'กีตาร์' },
        { effects: [fx('eq', 'กีตาร์ใส'), createEffect('reverb', { space: 'room', decay: 0.9, mix: 10 })] },
      );
      add(p, { type: 'drum', presetId: b.kit, name: 'จังหวะ', clips: b.clips }, { volume: -8 });
      return p;
    },
  },
  {
    id: 'beat',
    name: 'บีต',
    about: 'กลอง เบส และคีย์บอร์ดวนตามคอร์ดในคีย์ที่เลือก พร้อมแทร็กร้อง',
    bpm: 88,
    build: (p) => {
      const b = beat(p, 'boom-bap', 8);
      const h = song(p, 'twofive', 'minorpop');
      add(p, { type: 'drum', presetId: b.kit, name: 'กลอง', clips: b.clips });
      add(p, { type: 'instrument', presetId: '808-bass', name: 'เบส', clips: [h('bass', 0, 8)] }, { volume: -3 });
      add(
        p,
        { type: 'instrument', presetId: 'electric-piano', name: 'คีย์บอร์ด', clips: [h('pad', 0, 8)] },
        { volume: -7, effects: [createEffect('chorus', { mix: 30 })] },
      );
      add(p, { type: 'audio', name: 'แร็ปหรือร้อง' }, { effects: voice() });
      return { ...p, loop: { enabled: true, start: 0, end: 8 * barLength(p.timeSignature) } };
    },
  },
  {
    id: 'band',
    name: 'วงดนตรี',
    about: 'กลองชุด เบสไฟฟ้า กีตาร์ และเปียโนเล่นคอร์ดเดียวกัน พร้อมแทร็กร้อง',
    bpm: 112,
    build: (p) => {
      const b = beat(p, 'pop-straight', 8);
      const h = song(p, 'axis', 'epic');
      add(p, { type: 'drum', presetId: b.kit, name: 'กลองชุด', clips: b.clips });
      add(p, { type: 'instrument', presetId: 'finger-bass', name: 'เบส', clips: [h('bass8', 0, 8)] }, { volume: -3 });
      add(p, { type: 'instrument', presetId: 'steel-guitar', name: 'กีตาร์', clips: [h('strum', 0, 8)] }, { volume: -7, pan: -0.35 });
      add(p, { type: 'instrument', presetId: 'grand-piano', name: 'เปียโน', clips: [h('pad', 0, 8)] }, { volume: -9, pan: 0.3 });
      add(p, { type: 'audio', name: 'เสียงร้อง' }, { effects: voice() });
      return p;
    },
  },
  {
    id: 'edm',
    name: 'อิเล็กทรอนิกส์',
    about: 'กลอง 909 เบสซินธ์ พลักอาร์เปจโจ และแพด',
    bpm: 124,
    build: (p) => {
      const b = beat(p, 'house', 8);
      const h = song(p, 'sensitive', 'andalus');
      add(p, { type: 'drum', presetId: b.kit, name: 'กลอง', clips: b.clips });
      add(p, { type: 'instrument', presetId: 'analog-bass', name: 'เบส', clips: [h('octave', 0, 8)] }, { volume: -4 });
      add(
        p,
        { type: 'instrument', presetId: 'digital-pluck', name: 'พลัก', clips: [h('arp', 0, 8)] },
        { volume: -10, effects: [createEffect('delay', { division: '1/8D', feedback: 38, mix: 26 })] },
      );
      add(
        p,
        { type: 'instrument', presetId: 'warm-pad', name: 'แพด', clips: [h('pad', 0, 8)] },
        { volume: -12, effects: [createEffect('reverb', { space: 'hall', decay: 2.8, mix: 28 })] },
      );
      return { ...p, loop: { enabled: true, start: 0, end: 8 * barLength(p.timeSignature) } };
    },
  },
];

/* ---- a finished little song, to look around in and take apart ---- */

export const DEMO = { name: 'ฝนต้นเดือน', bpm: 84, key: { tonic: 9, mode: 'minor' as const }, timeSignature: { beats: 4, unit: 4 } };
/** beat, pitch, length; eight bars over Am F C G */
const MELODY: [number, number, number][] = [
  [0.5, 76, 1],
  [1.5, 76, 0.5],
  [2, 79, 1],
  [3, 76, 1],
  [4, 72, 1.5],
  [5.5, 74, 0.5],
  [6, 72, 0.5],
  [6.5, 69, 1.5],
  [8.5, 67, 0.5],
  [9, 72, 1],
  [10, 74, 0.5],
  [10.5, 76, 1.5],
  [12, 74, 2.75],
  [15, 71, 0.5],
  [15.5, 72, 0.5],
  [16.5, 76, 1],
  [17.5, 76, 0.5],
  [18, 81, 1],
  [19, 79, 1],
  [20, 81, 1],
  [21, 79, 0.5],
  [21.5, 77, 0.5],
  [22, 76, 0.5],
  [22.5, 72, 1.5],
  [24, 76, 1],
  [25, 74, 0.5],
  [25.5, 72, 1],
  [26.5, 74, 0.5],
  [27, 76, 1],
  [28, 74, 2],
  [30, 71, 1],
  [31, 69, 1],
];
export function demoSong(p: Project): Project {
  const bar = 4;
  const chords = PROGRESSIONS.find((x) => x.id === 'epic')!;
  const h = (s: HarmonyStyle, start: number, bars: number, name: string): MidiClip =>
    at(harmonyClip(chords, s, p.key, p.timeSignature, name), bar, start, bars);
  const lofi = GROOVES.find((g) => g.id === 'lofi-chill')!;
  const bap = GROOVES.find((g) => g.id === 'boom-bap')!;
  const tune: MidiClip = {
    kind: 'midi',
    id: uid(),
    name: 'ทำนอง',
    start: 12 * bar,
    length: 8 * bar,
    offset: 0,
    loop: null,
    notes: MELODY.map(([start, pitch, duration], i) => ({ id: uid(), start, pitch, duration, velocity: 88 + ((i * 7) % 4) * 6 })),
  };
  add(
    p,
    {
      type: 'drum',
      presetId: 'kit-lofi',
      name: 'กลอง',
      clips: [
        { ...at(grooveClip(lofi), bar, 4, 8), name: 'ท่อนแรก' },
        { ...at(grooveClip(bap), bar, 12, 8), name: 'ท่อนฮุก' },
      ],
    },
    { effects: [fx('compressor', 'กลอง Punch', { mix: 60 })] },
  );
  add(
    p,
    {
      type: 'instrument',
      presetId: 'finger-bass',
      name: 'เบส',
      clips: [h('bass', 4, 8, 'เบสท่อนแรก'), h('bass8', 12, 8, 'เบสท่อนฮุก'), h('bass', 20, 4, 'เบสจบ')],
    },
    { volume: -2, effects: [fx('compressor', 'เบสนิ่ง')] },
  );
  add(
    p,
    { type: 'instrument', presetId: 'electric-piano', name: 'เปียโนไฟฟ้า', clips: [h('pad', 0, 24, 'คอร์ด')] },
    { volume: -5, pan: -0.15, effects: [createEffect('chorus', { mix: 28 })] },
  );
  add(
    p,
    { type: 'instrument', presetId: 'soft-pluck', name: 'พลัก', clips: [h('arp', 8, 12, 'อาร์เปจโจ')] },
    { volume: -11, pan: 0.4, effects: [createEffect('delay', { division: '1/8D', feedback: 36, mix: 28 })] },
  );
  add(
    p,
    { type: 'instrument', presetId: 'nylon-guitar', name: 'กีตาร์นำ', clips: [tune] },
    { volume: -1, effects: [createEffect('reverb', { space: 'plate', decay: 1.9, mix: 22 })] },
  );
  add(
    p,
    { type: 'instrument', presetId: 'slow-strings', name: 'เครื่องสาย', clips: [h('pad', 12, 12, 'สาย')] },
    { volume: -12, pan: 0.2, effects: [createEffect('reverb', { space: 'hall', decay: 2.6, mix: 30 })] },
  );
  return {
    ...p,
    markers: (
      [
        ['อินโทร', 0],
        ['ท่อนแรก', 4],
        ['ท่อนฮุก', 12],
        ['ท่อนจบ', 20],
      ] as const
    ).map(([name, b]) => ({ id: uid(), name, beat: b * bar })),
    loop: { enabled: false, start: 12 * bar, end: 20 * bar },
  };
}
