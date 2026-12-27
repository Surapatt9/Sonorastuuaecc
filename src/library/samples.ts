import { renderDrum, type DrumVoice } from '@/audio/dsp/drums';
import * as fx from '@/audio/dsp/fx';
import { renderProject } from '@/audio/render/renderProject';
import { createProject, createTrack } from '@/model/project';
import { barLength, beatsToSeconds } from '@/model/time';
import type { MusicalKey, TimeSignature } from '@/model/types';
import { GROOVES, grooveClip } from './grooves';
import { harmonyClip, PROGRESSIONS } from './harmony';

/** what a sample may adapt to: loops are rendered for the song they go into */
export interface SampleContext {
  bpm: number;
  key: MusicalKey;
  timeSignature: TimeSignature;
}
export interface SampleDef {
  id: string;
  name: string;
  category: 'loop' | 'drum' | 'fx' | 'texture';
  about: string;
  /** beats, for loops: the clip is set to exactly this length */
  beats?: number;
  render: (c: SampleContext) => Promise<AudioBuffer>;
  /** part of the identity of the finished sound; loops differ per tempo and key */
  key: (c: SampleContext) => string;
  loop?: boolean;
}
export const SAMPLE_CATEGORIES: { id: SampleDef['category']; label: string }[] = [
  { id: 'loop', label: 'ลูปตามเพลง' },
  { id: 'drum', label: 'กลองเดี่ยว' },
  { id: 'fx', label: 'เสียงเปลี่ยนท่อน' },
  { id: 'texture', label: 'บรรยากาศ' },
];

const toBuffer = (ch: Float32Array[], rate: number): AudioBuffer => {
  const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: rate });
  ch.forEach((c, i) => b.getChannelData(i).set(c));
  return b;
};
const fixed = () => '1';
const drum = (id: string, name: string, voice: DrumVoice, about: string): SampleDef => ({
  id,
  name,
  category: 'drum',
  about,
  key: fixed,
  render: async () => toBuffer([renderDrum(voice, 48000)], 48000),
});
const effect = (
  id: string,
  name: string,
  about: string,
  f: () => [Float32Array, Float32Array],
  category: SampleDef['category'] = 'fx',
  loop = false,
): SampleDef => ({ id, name, category, about, key: fixed, loop, render: async () => toBuffer(f(), fx.FX_RATE) });
/** transitions that last a whole number of bars of the current song */
const barEffect = (id: string, name: string, about: string, bars: number, f: (sec: number) => [Float32Array, Float32Array]): SampleDef => ({
  id,
  name,
  category: 'fx',
  about,
  key: (c) => `${c.bpm}-${barLength(c.timeSignature)}`,
  render: async (c) => toBuffer(f(beatsToSeconds(bars * barLength(c.timeSignature), c.bpm)), fx.FX_RATE),
});

async function renderLoop(
  build: () => { type: 'drum' | 'instrument'; presetId: string; clip: ReturnType<typeof grooveClip> },
  c: SampleContext,
): Promise<AudioBuffer> {
  const { type, presetId, clip } = build();
  const p = createProject({ bpm: c.bpm, key: c.key, timeSignature: c.timeSignature });
  p.master.effects = [];
  const t = createTrack([], { type, presetId });
  const len = clip.length;
  // two passes, keeping the second: whatever rings over the end is then already in the beginning
  t.clips = [{ ...clip, length: len * 2, loop: { start: 0, length: len } }];
  p.tracks = [t];
  const r = await renderProject({
    project: p,
    from: 0,
    to: len * 2,
    tail: false,
    sampleRate: 48000,
    loadBuffer: async () => {
      throw new Error('no audio');
    },
  });
  const half = Math.round(beatsToSeconds(len, c.bpm) * 48000);
  return toBuffer(
    r.channels.map((x) => x.slice(half, half * 2)),
    48000,
  );
}
const grooveLoop = (id: string, name: string): SampleDef => {
  const g = GROOVES.find((x) => x.id === id)!;
  const clip = grooveClip(g);
  return {
    id: `loop-${id}`,
    name,
    category: 'loop',
    about: 'ลูปกลอง',
    beats: clip.length,
    loop: true,
    key: (c) => `${c.bpm}`,
    render: (c) => renderLoop(() => ({ type: 'drum', presetId: g.kit, clip }), c),
  };
};
const harmonyLoop = (
  id: string,
  name: string,
  prog: string,
  style: Parameters<typeof harmonyClip>[1],
  presetId: string,
  about: string,
): SampleDef => {
  const p = PROGRESSIONS.find((x) => x.id === prog)!;
  return {
    id: `loop-${id}`,
    name,
    category: 'loop',
    about,
    loop: true,
    key: (c) => `${c.bpm}-${c.key.tonic}${c.key.mode}-${barLength(c.timeSignature)}`,
    render: (c) => renderLoop(() => ({ type: 'instrument', presetId, clip: harmonyClip(p, style, c.key, c.timeSignature) }), c),
  };
};

export const SAMPLES: SampleDef[] = [
  grooveLoop('boom-bap', 'Boom Bap Loop'),
  grooveLoop('lofi-chill', 'Lo-Fi Loop'),
  grooveLoop('house', 'House Loop'),
  grooveLoop('trap', 'Trap Loop'),
  grooveLoop('funk', 'Funk Break'),
  grooveLoop('samcha', 'สามช่า Loop'),
  harmonyLoop('keys', 'Electric Piano Loop', 'sensitive', 'pulse', 'electric-piano', 'คอร์ดตามคีย์เพลง'),
  harmonyLoop('guitar', 'Guitar Strum Loop', 'axis', 'strum', 'steel-guitar', 'คอร์ดตามคีย์เพลง'),
  harmonyLoop('arp', 'Pluck Arp Loop', 'sensitive', 'arp', 'digital-pluck', 'อาร์เปจโจตามคีย์เพลง'),
  harmonyLoop('pad', 'Warm Pad Loop', 'axis', 'pad', 'warm-pad', 'แพดตามคีย์เพลง'),
  drum('kick-808', '808 Kick ยาว', { type: 'kick', f0: 45, f1: 160, sweep: 0.03, decay: 1.3, click: 0.4, drive: 2 }, 'ซับลึก'),
  drum('kick-punch', 'Punch Kick', { type: 'kick', f0: 54, f1: 260, sweep: 0.024, decay: 0.28, click: 0.9, drive: 2.6 }, 'กระแทกสั้น'),
  drum(
    'snare-tight',
    'Snare แน่น',
    { type: 'snare', f0: 210, tone: 0.5, noiseDecay: 0.16, noiseHz: 1500, snap: 0.9, drive: 1.8 },
    'ตัดผ่านมิกซ์',
  ),
  drum('snare-fat', 'Snare หนา', { type: 'snare', f0: 165, tone: 0.9, noiseDecay: 0.24, noiseHz: 900, snap: 0.5, drive: 1.6 }, 'เนื้อต่ำเยอะ'),
  drum('clap-wide', 'Clap', { type: 'clap', hz: 1300, decay: 0.24 }, 'ปรบมือ'),
  drum('hat-short', 'Hi-Hat สั้น', { type: 'hat', decay: 0.04, noise: 0.7, tune: 1.9 }, 'ปิด'),
  drum('hat-long', 'Hi-Hat ยาว', { type: 'hat', decay: 0.4, noise: 0.8, tune: 1.9 }, 'เปิด'),
  drum('crash-long', 'Crash', { type: 'cymbal', decay: 2.2, hz: 4300, ping: 0.05 }, 'ฉาบแตก'),
  drum('cowbell-808', 'Cowbell', { type: 'cowbell' }, 'กระดิ่งวัว 808'),
  drum('shaker-one', 'Shaker', { type: 'shaker' }, 'เขย่า'),
  barEffect('riser-1', 'Riser 1 ห้อง', 'ไล่ขึ้นก่อนเข้าท่อน', 1, fx.riser),
  barEffect('riser-2', 'Riser 2 ห้อง', 'ไล่ขึ้นยาว', 2, fx.riser),
  barEffect('down-1', 'Downlifter', 'ไล่ลงหลังดรอป', 1, fx.downlifter),
  barEffect('rev-cym', 'Reverse Cymbal', 'ฉาบย้อนกลับ', 1, fx.reverseCymbal),
  effect('impact', 'Impact', 'กระแทกเปิดท่อน', fx.impact),
  effect('sub-drop', 'Sub Drop', 'เบสดิ่งลง', fx.subDrop),
  effect('whoosh', 'Whoosh', 'ลมพัดผ่าน', fx.whoosh),
  effect('zap', 'Laser Zap', 'เลเซอร์', fx.zap),
  effect('vinyl', 'Vinyl Crackle', 'เสียงแผ่นเสียง วนได้', () => fx.vinyl(8), 'texture', true),
  effect('rain', 'ฝนตก', 'เสียงฝนสังเคราะห์ วนได้', () => fx.rain(10), 'texture', true),
];
export const getSample = (id: string): SampleDef | undefined => SAMPLES.find((s) => s.id === id);

const cache = new Map<string, Promise<AudioBuffer>>();
export const sampleKey = (s: SampleDef, c: SampleContext): string => `lib-${s.id}-${s.key(c)}`.replace(/[^A-Za-z0-9-]/g, '_');
/** the finished sound, rendered once */
export function sampleBuffer(s: SampleDef, c: SampleContext): Promise<AudioBuffer> {
  const k = sampleKey(s, c);
  let p = cache.get(k);
  if (!p) {
    p = s.render(c);
    p.catch(() => cache.delete(k));
    cache.set(k, p);
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
  }
  return p;
}
