import type { DrumVoice } from '../dsp/drums';

export interface PadDef {
  /** General MIDI drum note, so exported MIDI plays correctly elsewhere */
  note: number;
  name: string;
  source: { sprite: string } | { synth: DrumVoice };
  /** Hz: through an old sampler, coarse and dark */
  lofi?: number;
  /** Hz: through a tape machine, dark and warm */
  tape?: number;
  /** a second sound on top, in dB relative to the first */
  layer?: { source: { sprite: string } | { synth: DrumVoice }; gain: number };
  /** dB */
  gain: number;
  pan: number;
  tune?: number;
  /** 0–1, 1 = let it ring */
  decay?: number;
  /** pads in one group cut each other off (hi-hats) */
  choke?: number;
}
export interface DrumKit {
  id: string;
  pads: PadDef[];
  /** soft saturation baked into the skins, the way finished drum samples are: more body for the same peak */
  punch?: number;
}

const sp = (note: number, name: string, sprite: string, gain = 0, pan = 0, x: Partial<PadDef> = {}): PadDef => ({
  note,
  name,
  source: { sprite },
  gain,
  pan,
  ...x,
});
const sy = (note: number, name: string, synth: DrumVoice, gain = 0, pan = 0, x: Partial<PadDef> = {}): PadDef => ({
  note,
  name,
  source: { synth },
  gain,
  pan,
  ...x,
});
const HAT = { choke: 1 };

const acousticTop = (g = 0): PadDef[] => [
  sp(42, 'Hi-Hat ปิด', 'hat-closed', -9 + g, 0.22, HAT),
  sp(44, 'Hi-Hat เหยียบ', 'hat-pedal', -10 + g, 0.22, HAT),
  sp(46, 'Hi-Hat เปิด', 'hat-open', -9 + g, 0.22, HAT),
];
const acousticCymbals = (g = 0): PadDef[] => [
  sp(49, 'Crash 1', 'crash1', -7 + g, -0.35),
  sp(57, 'Crash 2', 'crash2', -8 + g, 0.4),
  sp(51, 'Ride', 'ride', -9 + g, 0.32),
  sp(53, 'Ride Bell', 'ride-bell', -10 + g, 0.32),
  sp(55, 'Splash', 'splash', -9 + g, -0.2),
];
const acousticPerc = (g = 0): PadDef[] => [
  sp(37, 'Rimshot', 'rim', -6 + g, -0.05),
  sp(56, 'Cowbell', 'cowbell', -10 + g, 0.15),
  sp(54, 'Tambourine', 'tambourine', -10 + g, -0.25),
  sp(39, 'Clap', 'clap', -5 + g, 0),
];

export const KITS: Record<string, DrumKit> = {
  'kit-studio': {
    id: 'kit-studio',
    punch: 1.9,
    pads: [
      sp(36, 'Kick', 'kick-std', 0),
      sp(38, 'Snare', 'snare-std', -2),
      sp(40, 'Snare 2', 'snare-std2', -2),
      ...acousticTop(),
      sp(43, 'Tom ต่ำ', 'tom-floor', -3, 0.38),
      sp(45, 'Tom กลาง', 'tom-low', -3, 0.12),
      sp(48, 'Tom สูง', 'tom-himid', -3, -0.18),
      sp(50, 'Tom สูงสุด', 'tom-high', -3, -0.35),
      ...acousticCymbals(),
      ...acousticPerc(),
    ],
  },
  'kit-rock': {
    id: 'kit-rock',
    punch: 2.2,
    pads: [
      sp(36, 'Kick', 'kick-power', 0),
      sp(35, 'Kick 2', 'kick-power2', 0),
      sp(38, 'Snare', 'snare-power', -1.5),
      sp(40, 'Snare 2', 'snare-power2', -1.5),
      ...acousticTop(-1),
      sp(41, 'Tom ต่ำ', 'ptom-floor', -2, 0.4),
      sp(45, 'Tom กลาง', 'ptom-low', -2, 0.14),
      sp(47, 'Tom สูง', 'ptom-mid', -2, -0.16),
      sp(48, 'Tom สูงสุด', 'ptom-high', -2, -0.36),
      ...acousticCymbals(1),
      ...acousticPerc(),
    ],
  },
  'kit-room': {
    id: 'kit-room',
    punch: 2.0,
    pads: [
      sp(36, 'Kick', 'kick-room', 0),
      sp(38, 'Snare', 'snare-room', -2),
      sp(40, 'Snare 2', 'snare-power2', -3),
      ...acousticTop(),
      sp(41, 'Tom ต่ำ', 'tom-floor2', -3, 0.4),
      sp(45, 'Tom กลาง', 'tom-low', -3, 0.12),
      sp(47, 'Tom สูง', 'tom-mid', -3, -0.16),
      sp(50, 'Tom สูงสุด', 'tom-high', -3, -0.36),
      ...acousticCymbals(),
      ...acousticPerc(),
    ],
  },
  'kit-jazz': {
    id: 'kit-jazz',
    punch: 1.3,
    pads: [
      sp(36, 'Kick', 'kick-jazz', -2),
      sp(38, 'Snare', 'snare-jazz', -4),
      sp(37, 'Rimshot', 'rim', -6),
      sp(39, 'Brush Tap', 'brush-tap', -4),
      sp(40, 'Brush Swirl', 'brush-swirl', -5),
      sp(41, 'Brush Slap', 'brush-slap', -4),
      ...acousticTop(1),
      sp(43, 'Tom ต่ำ', 'tom-floor', -5, 0.35),
      sp(45, 'Tom กลาง', 'tom-low', -5, 0.1),
      sp(48, 'Tom สูง', 'tom-himid', -5, -0.25),
      sp(51, 'Ride', 'ride', -5, 0.3),
      sp(59, 'Ride 2', 'ride2', -6, 0.34),
      sp(53, 'Ride Bell', 'ride-bell', -7, 0.3),
      sp(49, 'Crash', 'crash1', -8, -0.3),
      sp(55, 'Splash', 'splash', -9, -0.2),
    ],
  },
  'kit-808': {
    id: 'kit-808',
    pads: [
      sy(36, 'Kick', { type: 'kick', f0: 46, f1: 130, sweep: 0.03, decay: 0.85, click: 0.22, drive: 1.5 }),
      sy(35, 'Kick สั้น', { type: 'kick', f0: 52, f1: 150, sweep: 0.025, decay: 0.3, click: 0.35 }),
      sy(38, 'Snare', { type: 'snare', f0: 178, tone: 0.75, noiseDecay: 0.14, noiseHz: 1500, snap: 0.35 }, -2),
      sy(39, 'Clap', { type: 'clap' }, -4),
      sy(37, 'Rimshot', { type: 'rim' }, -8),
      sy(42, 'Hi-Hat ปิด', { type: 'hat', decay: 0.045 }, -10, 0.12, HAT),
      sy(46, 'Hi-Hat เปิด', { type: 'hat', decay: 0.36 }, -11, 0.12, HAT),
      sy(43, 'Tom ต่ำ', { type: 'tom', f0: 82, decay: 0.42, sweep: 0.03, noise: 0.05 }, -4, 0.3),
      sy(45, 'Tom กลาง', { type: 'tom', f0: 122, decay: 0.36, sweep: 0.03, noise: 0.05 }, -4),
      sy(48, 'Tom สูง', { type: 'tom', f0: 172, decay: 0.3, sweep: 0.03, noise: 0.05 }, -4, -0.3),
      sy(49, 'Cymbal', { type: 'cymbal', decay: 1.1, hz: 6200 }, -11, -0.2),
      sy(56, 'Cowbell', { type: 'cowbell' }, -9, 0.2),
      sy(70, 'Maracas', { type: 'shaker', decay: 0.045, hz: 7800 }, -12, -0.25),
      sy(75, 'Clave', { type: 'clave' }, -12, 0.3),
      sy(63, 'Conga', { type: 'conga', f0: 205 }, -6, -0.3),
      sy(51, 'Ride', { type: 'cymbal', decay: 0.7, hz: 7200, ping: 0.35 }, -15, 0.25),
    ],
  },
  'kit-909': {
    id: 'kit-909',
    pads: [
      sy(36, 'Kick', { type: 'kick', f0: 52, f1: 235, sweep: 0.028, decay: 0.34, click: 0.75, drive: 2.4 }),
      sy(38, 'Snare', { type: 'snare', f0: 205, tone: 0.55, noiseDecay: 0.2, noiseHz: 1100, snap: 0.8, drive: 1.6 }, -2.5),
      sy(39, 'Clap', { type: 'clap', hz: 1300, decay: 0.2 }, -4),
      sy(37, 'Rimshot', { type: 'rim', hz: 1500 }, -8),
      sy(42, 'Hi-Hat ปิด', { type: 'hat', decay: 0.06, noise: 0.9, tune: 1.8 }, -10, 0.1, HAT),
      sy(44, 'Hi-Hat เหยียบ', { type: 'hat', decay: 0.03, noise: 0.9, tune: 1.8 }, -12, 0.1, HAT),
      sy(46, 'Hi-Hat เปิด', { type: 'hat', decay: 0.42, noise: 0.9, tune: 1.8 }, -11, 0.1, HAT),
      sy(43, 'Tom ต่ำ', { type: 'tom', f0: 88, decay: 0.34 }, -4, 0.3),
      sy(45, 'Tom กลาง', { type: 'tom', f0: 130, decay: 0.3 }, -4),
      sy(48, 'Tom สูง', { type: 'tom', f0: 185, decay: 0.26 }, -4, -0.3),
      sy(49, 'Crash', { type: 'cymbal', decay: 1.7, hz: 4300, ping: 0.05 }, -10, -0.25),
      sy(51, 'Ride', { type: 'cymbal', decay: 1.1, hz: 6400, tune: 2.3, ping: 0.7 }, -14, 0.28),
      sy(70, 'Shaker', { type: 'shaker' }, -12, -0.3),
    ],
  },
  'kit-trap': {
    id: 'kit-trap',
    pads: [
      sy(36, 'Kick', { type: 'kick', f0: 44, f1: 210, sweep: 0.022, decay: 1.15, click: 0.6, drive: 3.2, hold: 0.03 }),
      sy(35, 'Kick สั้น', { type: 'kick', f0: 54, f1: 260, sweep: 0.02, decay: 0.22, click: 0.9, drive: 2.6 }),
      sy(38, 'Snare', { type: 'snare', f0: 225, tone: 0.42, toneDecay: 0.08, noiseDecay: 0.13, noiseHz: 2300, snap: 1, drive: 2 }, -2),
      sy(39, 'Clap', { type: 'clap', hz: 1500, decay: 0.13, spread: 0.008 }, -4),
      sy(37, 'Rimshot', { type: 'rim', hz: 2050 }, -8),
      sy(42, 'Hi-Hat ปิด', { type: 'hat', decay: 0.03, hz: 9200, noise: 0.7, tune: 2.1 }, -9, 0.08, HAT),
      sy(46, 'Hi-Hat เปิด', { type: 'hat', decay: 0.24, hz: 8600, noise: 0.8, tune: 2.1 }, -10, 0.08, HAT),
      sy(45, 'Tom', { type: 'tom', f0: 96, decay: 0.45, sweep: 0.06, noise: 0.02 }, -4),
      sy(48, 'Tom สูง', { type: 'tom', f0: 168, decay: 0.34, sweep: 0.05, noise: 0.02 }, -4, -0.25),
      sy(49, 'Crash', { type: 'cymbal', decay: 1.6, hz: 4800, ping: 0 }, -11, -0.2),
      sy(56, 'Cowbell', { type: 'cowbell' }, -10, 0.25),
      sy(63, 'Perc', { type: 'conga', f0: 330, decay: 0.12, slap: 0.5 }, -7, 0.3),
      sy(70, 'Shaker', { type: 'shaker', decay: 0.05, hz: 8200 }, -13, -0.3),
      sy(43, 'Tom ต่ำ', { type: 'tom', f0: 66, decay: 0.55, sweep: 0.07, noise: 0.02 }, -4, 0.25),
      sy(51, 'Ride', { type: 'cymbal', decay: 0.8, hz: 7600, tune: 2.6, ping: 0.4 }, -15, 0.28),
    ],
  },
  'kit-lofi': {
    id: 'kit-lofi',
    punch: 1.8,
    pads: [
      sp(36, 'Kick', 'kick-jazz', 0, 0, { lofi: 3200 }),
      sp(38, 'Snare', 'snare-std2', -3, 0, { lofi: 4600 }),
      sp(39, 'Clap', 'clap', -6, 0, { lofi: 4200 }),
      sp(37, 'Rimshot', 'rim', -7, 0.05, { lofi: 4600 }),
      sp(42, 'Hi-Hat ปิด', 'hat-closed', -11, 0.18, { ...HAT, lofi: 6800 }),
      sp(44, 'Hi-Hat เหยียบ', 'hat-pedal', -11, 0.18, { ...HAT, lofi: 6400 }),
      sp(46, 'Hi-Hat เปิด', 'hat-open', -12, 0.18, { ...HAT, lofi: 6400 }),
      sp(43, 'Tom ต่ำ', 'tom-floor', -4, 0.3, { lofi: 3600 }),
      sp(48, 'Tom สูง', 'tom-himid', -4, -0.25, { lofi: 4000 }),
      sp(51, 'Ride', 'ride', -12, 0.28, { lofi: 5600 }),
      sp(49, 'Crash', 'crash2', -11, -0.3, { lofi: 5200 }),
      sp(70, 'Shaker', 'cabasa', -11, -0.25, { lofi: 6200 }),
      sp(41, 'Brush', 'brush-slap', -6, 0, { lofi: 4600 }),
      sp(45, 'Tom กลาง', 'tom-low', -4, 0.05, { lofi: 3800 }),
    ],
  },
  'kit-pop': {
    id: 'kit-pop',
    punch: 2.6,
    pads: [
      sp(36, 'Kick', 'kick-power2', 0, 0, {
        decay: 0.42,
        layer: { source: { synth: { type: 'kick', f0: 58, f1: 250, sweep: 0.018, decay: 0.16, click: 0.9, drive: 2 } }, gain: -5 },
      }),
      sp(38, 'Snare', 'snare-std2', -1.5, 0, { tune: 2.5, layer: { source: { sprite: 'clap' }, gain: -5 } }),
      sp(40, 'Snare 2', 'snare-std', -2, 0, { tune: 1.5 }),
      sp(37, 'Rimshot', 'rim', -6, -0.05, { tune: 2 }),
      sp(39, 'Clap', 'clap', -4, 0, { tune: 1 }),
      sp(42, 'Hi-Hat ปิด', 'hat-closed', -9, 0.2, { ...HAT, tune: 3, decay: 0.45 }),
      sp(44, 'Hi-Hat เหยียบ', 'hat-pedal', -10, 0.2, { ...HAT, tune: 3 }),
      sp(46, 'Hi-Hat เปิด', 'hat-open', -10, 0.2, { ...HAT, tune: 3, decay: 0.6 }),
      sp(43, 'Tom ต่ำ', 'ptom-floor', -3, 0.4, { tune: 2, decay: 0.55 }),
      sp(47, 'Tom กลาง', 'ptom-mid', -3, 0.05, { tune: 3, decay: 0.55 }),
      sp(50, 'Tom สูง', 'ptom-high', -3, -0.3, { tune: 4, decay: 0.55 }),
      sp(49, 'Crash', 'crash2', -7, -0.35, { tune: 2 }),
      sp(57, 'Splash', 'splash', -9, 0.35, { tune: 2 }),
      sp(51, 'Ride', 'ride2', -9, 0.32, { tune: 2 }),
      sp(53, 'Ride Bell', 'ride-bell', -10, 0.32, { tune: 2 }),
      sp(54, 'Tambourine', 'tambourine', -8, -0.28, { tune: 2 }),
      sp(70, 'Shaker', 'cabasa', -8, 0.35, { tune: 3 }),
    ],
  },
  'kit-vintage': {
    id: 'kit-vintage',
    punch: 1.6,
    pads: [
      sp(36, 'Kick', 'kick-room', 0, 0, { tune: -2, decay: 0.38, tape: 3600 }),
      sp(38, 'Snare', 'snare-room', -2, 0, { tune: -3, decay: 0.34, tape: 5200 }),
      sp(40, 'Snare กว้าง', 'snare-std', -2.5, 0, { tune: -4, decay: 0.6, tape: 4800 }),
      sp(37, 'Rimshot', 'rim', -6, -0.05, { tune: -2, tape: 5000 }),
      sp(39, 'Clap', 'clap', -6, 0, { tune: -2, tape: 4600 }),
      sp(42, 'Hi-Hat ปิด', 'hat-closed', -8, 0.28, { ...HAT, tune: -3, decay: 0.5, tape: 7800 }),
      sp(44, 'Hi-Hat เหยียบ', 'hat-pedal', -9, 0.28, { ...HAT, tune: -3, tape: 7400 }),
      sp(46, 'Hi-Hat เปิด', 'hat-open', -9, 0.28, { ...HAT, tune: -3, decay: 0.55, tape: 7800 }),
      sp(43, 'Tom ต่ำ', 'tom-floor2', -2, 0.45, { tune: -4, decay: 0.32, tape: 3200 }),
      sp(47, 'Tom กลาง', 'tom-mid', -2, 0.05, { tune: -4, decay: 0.32, tape: 3600 }),
      sp(50, 'Tom สูง', 'tom-high', -2, -0.4, { tune: -4, decay: 0.32, tape: 4000 }),
      sp(49, 'Crash', 'crash1', -8, -0.4, { tune: -3, decay: 0.7, tape: 7200 }),
      sp(51, 'Ride', 'ride', -7, 0.4, { tune: -3, tape: 7000 }),
      sp(53, 'Ride Bell', 'ride-bell', -9, 0.4, { tune: -3, tape: 7000 }),
      sp(54, 'Tambourine', 'tambourine', -8, -0.3, { tune: -2, tape: 7000 }),
      sp(56, 'Cowbell', 'cowbell', -9, 0.2, { tune: -2, tape: 5600 }),
    ],
  },
  'kit-electronic': {
    id: 'kit-electronic',
    pads: [
      sy(36, 'Kick', { type: 'kick', f0: 49, f1: 340, sweep: 0.03, decay: 0.4, click: 1, drive: 3.4, hold: 0.02 }),
      sy(35, 'Kick แห้ง', { type: 'kick', f0: 62, f1: 420, sweep: 0.014, decay: 0.16, click: 1.2, drive: 2.6 }),
      sy(38, 'Snare', { type: 'snare', f0: 232, tone: 0.5, toneDecay: 0.09, noiseDecay: 0.3, noiseHz: 900, snap: 0.9, drive: 2.4 }, -2, 0, {
        layer: { source: { synth: { type: 'clap', hz: 1700, decay: 0.24, spread: 0.007 } }, gain: -4 },
      }),
      sy(
        40,
        'Snare Gated',
        { type: 'snare', f0: 160, tone: 0.8, toneDecay: 0.22, noiseDecay: 0.36, noiseHz: 700, snap: 0.5, drive: 3 },
        -3,
      ),
      sy(39, 'Clap', { type: 'clap', hz: 1250, decay: 0.3, spread: 0.012 }, -4),
      sy(37, 'Zap', { type: 'tom', f0: 240, decay: 0.12, sweep: 0.02, noise: 0 }, -8),
      sy(42, 'Hi-Hat ปิด', { type: 'hat', decay: 0.035, hz: 10200, noise: 1.6, tune: 2.7 }, -10, 0.14, HAT),
      sy(46, 'Hi-Hat เปิด', { type: 'hat', decay: 0.3, hz: 9600, noise: 1.6, tune: 2.7 }, -11, 0.14, HAT),
      sy(43, 'Tom ต่ำ', { type: 'tom', f0: 70, decay: 0.62, sweep: 0.17, noise: 0.22 }, -4, 0.42),
      sy(47, 'Tom กลาง', { type: 'tom', f0: 112, decay: 0.54, sweep: 0.15, noise: 0.22 }, -4, 0),
      sy(50, 'Tom สูง', { type: 'tom', f0: 176, decay: 0.46, sweep: 0.13, noise: 0.22 }, -4, -0.42),
      sy(49, 'Crash', { type: 'cymbal', decay: 2.2, hz: 3400, tune: 3.1, ping: 0 }, -10, -0.3),
      sy(51, 'Ride', { type: 'cymbal', decay: 0.6, hz: 8200, tune: 3.3, ping: 1.1 }, -14, 0.3),
      sy(70, 'Shaker', { type: 'shaker', decay: 0.09, hz: 9400 }, -12, -0.3),
      sy(75, 'Blip', { type: 'clave', hz: 1480 }, -13, 0.35),
      sy(56, 'Cowbell', { type: 'cowbell' }, -11, 0.2),
    ],
  },
  'kit-hiphop': {
    id: 'kit-hiphop',
    punch: 2.8,
    pads: [
      sp(36, 'Kick', 'kick-jazz', 0, 0, {
        tune: -3,
        layer: { source: { synth: { type: 'kick', f0: 45, f1: 110, sweep: 0.03, decay: 0.5, click: 0, drive: 1.8 } }, gain: -2 },
      }),
      sp(35, 'Kick แห้ง', 'kick-std', 0, 0, { tune: -4, lofi: 5200 }),
      sp(38, 'Snare', 'snare-power', -1.5, 0, { tune: -1.5, decay: 0.3, lofi: 7800, layer: { source: { sprite: 'rim' }, gain: -4 } }),
      sp(40, 'Snare แหลม', 'snare-std', -2, 0, { tune: 4, decay: 0.5, lofi: 8600 }),
      sp(39, 'Clap', 'clap', -3, 0, { tune: -2, lofi: 7200, layer: { source: { sprite: 'snare-std2' }, gain: -8 } }),
      sp(37, 'Rimshot', 'rim', -5, 0.05, { tune: -3, lofi: 7000 }),
      sp(42, 'Hi-Hat ปิด', 'hat-pedal', -8, 0.12, { ...HAT, tune: 1, decay: 0.4, lofi: 9200 }),
      sp(46, 'Hi-Hat เปิด', 'hat-open', -10, 0.12, { ...HAT, tune: 1, decay: 0.4, lofi: 9000 }),
      sp(43, 'Tom ต่ำ', 'ptom-floor', -3, 0.3, { tune: -5, decay: 0.5, lofi: 5200 }),
      sp(47, 'Tom กลาง', 'ptom-low', -3, 0, { tune: -4, decay: 0.5, lofi: 5600 }),
      sp(50, 'Tom สูง', 'ptom-mid', -3, -0.3, { tune: -3, decay: 0.5, lofi: 6000 }),
      sp(49, 'Crash', 'crash2', -10, -0.3, { tune: -4, decay: 0.55, lofi: 7600 }),
      sp(51, 'Ride', 'ride2', -11, 0.3, { tune: -4, lofi: 7400 }),
      sp(54, 'Tambourine', 'tambourine', -9, -0.25, { tune: -3, lofi: 8000 }),
      sp(70, 'Shaker', 'maracas', -8, 0.3, { lofi: 8800 }),
      sp(63, 'Conga', 'conga-high', -6, -0.35, { tune: -2, lofi: 6200 }),
    ],
  },
  'kit-club': {
    id: 'kit-club',
    punch: 1.2,
    pads: [
      sp(36, 'Kick', 'kick-jazz', -2, 0, { tune: 5 }),
      sp(38, 'Snare', 'snare-jazz', -3, 0, { tune: 3 }),
      sp(40, 'Snare Ghost', 'brush-tap', -5, 0, { tune: 2 }),
      sp(37, 'Cross Stick', 'rim', -5, -0.05, { tune: 1 }),
      sp(39, 'Brush Swirl', 'brush-swirl', -5, 0),
      sp(41, 'Brush Slap', 'brush-slap', -4, 0),
      sp(42, 'Hi-Hat ปิด', 'hat-pedal', -8, 0.25, { ...HAT, tune: -2 }),
      sp(44, 'Hi-Hat เหยียบ', 'hat-pedal', -7, 0.25, HAT),
      sp(46, 'Hi-Hat เปิด', 'hat-open', -10, 0.25, { ...HAT, tune: -4, decay: 0.7 }),
      sp(43, 'Tom ต่ำ', 'tom-low', -4, 0.4, { tune: 3 }),
      sp(47, 'Tom กลาง', 'tom-himid', -4, 0.05, { tune: 4 }),
      sp(50, 'Tom สูง', 'tom-high', -4, -0.3, { tune: 5 }),
      sp(49, 'Crash', 'splash', -7, -0.35, { tune: -5 }),
      sp(51, 'Ride', 'ride2', -4, 0.35, { tune: -1 }),
      sp(59, 'Ride 2', 'ride', -5, 0.3),
      sp(53, 'Ride Bell', 'ride-bell', -7, 0.32),
    ],
  },
  'kit-perc': {
    id: 'kit-perc',
    punch: 1.5,
    pads: [
      sp(63, 'Conga สูง', 'conga-high', 0, 0.2),
      sp(64, 'Conga ต่ำ', 'conga-low', 0, 0.3),
      sp(60, 'Bongo สูง', 'bongo-high', 0, -0.2),
      sp(61, 'Bongo ต่ำ', 'bongo-low', 0, -0.3),
      sp(36, 'Kick', 'kick-jazz', -2),
      sp(39, 'Clap', 'clap', -4),
      sp(54, 'Tambourine', 'tambourine', -8, -0.4),
      sp(56, 'Cowbell', 'cowbell', -8, 0.35),
      sp(69, 'Cabasa', 'cabasa', -6, 0.4),
      sp(70, 'Maracas', 'maracas', -4, -0.35),
      sp(75, 'Clave', 'clave', -6, 0.15),
      sp(76, 'Woodblock', 'woodblock', -6, -0.1),
      sp(81, 'Triangle', 'triangle', -12, 0.4),
      sp(37, 'Rimshot', 'rim', -6),
    ],
  },
};
