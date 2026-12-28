import type { Mode } from '../dsp/modal';

/** What a glass or metal keyboard is made of. The numbers are the modes such bodies really have. */
export interface CrystalTone {
  id: string;
  /** a recording of the strike, with its level in dB; `velocity` holds it in its soft layer */
  sample?: { set: string; db: number; velocity?: number };
  /** the note itself */
  body: readonly Mode[];
  /** what the strike adds on top, more of it when played harder or brighter */
  spark: readonly Mode[];
  /** cents between the paired tones of a mode */
  beat: number;
  /** how much shorter each octave rings */
  keyDecay: number;
}

const tones: CrystalTone[] = [
  {
    // steel plates over wooden boxes
    id: 'celesta',
    sample: { set: 'celesta', db: 0 },
    body: [
      [1, -9, 3.2],
      [2, -26, 2],
    ],
    spark: [
      [7.25, -15, 0.5],
      [13, -23, 0.2],
    ],
    beat: 2,
    keyDecay: 0.5,
  },
  {
    // a marimba's bars (1 : 4 : 9.2) cast in glass, struck with a soft mallet
    id: 'glass-marimba',
    sample: { set: 'marimba', db: -5 },
    body: [
      [1, 0, 2.6],
      [2, -20, 2.2],
      [3.98, -14, 1.3],
    ],
    spark: [
      [9.2, -10, 0.55],
      [16.3, -16, 0.25],
      [24, -20, 0.12],
    ],
    beat: 4,
    keyDecay: 0.6,
  },
  {
    // the ring modes of a wine glass
    id: 'glass-bell',
    body: [
      [1, 0, 5.5],
      [2.32, -9, 3.6],
      [4.25, -14, 2.4],
    ],
    spark: [
      [6.63, -8, 1.3],
      [9.38, -12, 0.8],
      [12.22, -16, 0.5],
      [15.4, -20, 0.35],
    ],
    beat: 6,
    keyDecay: 0.45,
  },
  {
    // nearly harmonic, stretched like short thick strings
    id: 'crystal-keys',
    body: [
      [1, 0, 3.4],
      [2.002, -5, 3],
      [3.008, -13, 2.4],
      [4.02, -10, 2.2],
    ],
    spark: [
      [6.06, -10, 1.4],
      [8.14, -9, 1.2],
      [12.4, -14, 0.8],
      [16.9, -15, 0.6],
    ],
    beat: 8,
    keyDecay: 0.5,
  },
  {
    // free steel bars (1 : 2.76 : 5.4 : 8.9)
    id: 'glockenspiel',
    sample: { set: 'glockenspiel', db: 0 },
    body: [[1, -11, 3.5]],
    spark: [
      [2.756, -12, 1.2],
      [5.404, -10, 0.6],
      [8.933, -16, 0.3],
    ],
    beat: 2,
    keyDecay: 0.5,
  },
  {
    // aluminium bars tuned 1 : 4 : 10 above tubes
    id: 'vibraphone',
    sample: { set: 'vibraphone', db: 0 },
    body: [
      [1, -6, 7],
      [4, -24, 2.4],
    ],
    spark: [
      [10, -16, 0.4],
      [17, -24, 0.15],
    ],
    beat: 1.5,
    keyDecay: 0.5,
  },
  {
    // plucked steel tongues, fixed at one end (1 : 6.27 : 17.55)
    id: 'music-box',
    sample: { set: 'music-box', db: 0 },
    body: [[1, -12, 2.4]],
    spark: [
      [6.267, -10, 0.35],
      [17.55, -18, 0.12],
    ],
    beat: 2.5,
    keyDecay: 0.6,
  },
  {
    // hard mallets on short wooden bars (1 : 3 : 6)
    id: 'mallet-keys',
    sample: { set: 'xylophone', db: -3 },
    body: [
      [1, 0, 1.1],
      [3, -12, 0.6],
      [2, -24, 0.8],
    ],
    spark: [
      [6.1, -10, 0.2],
      [9.2, -14, 0.12],
    ],
    beat: 1,
    keyDecay: 0.6,
  },
  {
    // the ear hears the note an octave below the strongest modes (2 : 3 : 4.06 : 5.3)
    id: 'tubular-bells',
    sample: { set: 'tubular-bells', db: 0 },
    body: [
      [1, -10, 6],
      [2, -4, 6],
      [2.97, -5, 5],
      [4.06, -8, 3.6],
    ],
    spark: [
      [5.3, -8, 2],
      [6.7, -12, 1.2],
      [8.2, -16, 0.8],
    ],
    beat: 3,
    keyDecay: 0.3,
  },
  {
    // a felt piano with a glass rod on every string
    id: 'soft-bell-piano',
    sample: { set: 'grand-piano', db: 2, velocity: 60 },
    body: [
      [1, -11, 3.2],
      [2.001, -13, 2.8],
      [4.01, -19, 2],
    ],
    spark: [
      [6.3, -14, 0.7],
      [10.1, -20, 0.4],
    ],
    beat: 5,
    keyDecay: 0.5,
  },
];
export const CRYSTAL_TONES: ReadonlyMap<string, CrystalTone> = new Map(tones.map((t) => [t.id, t]));
