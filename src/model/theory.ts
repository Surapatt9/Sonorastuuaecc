import type { Mode, MusicalKey } from './types';

const SHARP = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
/** sharps (+) or flats (−) in the key signature, indexed by tonic */
const MAJOR_SF = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
const MINOR_SF = [-3, 4, -1, -6, 1, -4, 3, -2, 5, 0, -5, 2];

export const SCALES: Record<Mode, number[]> = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };

export const keySignature = (k: MusicalKey): number => (k.mode === 'major' ? MAJOR_SF : MINOR_SF)[k.tonic];
export const usesFlats = (k: MusicalKey): boolean => keySignature(k) < 0;
export const tonicName = (k: MusicalKey): string => (k.mode === 'major' ? MAJOR_NAMES : MINOR_NAMES)[k.tonic];
export const keyName = (k: MusicalKey): string => `${tonicName(k)} ${k.mode === 'major' ? 'Major' : 'Minor'}`;
export const keyShort = (k: MusicalKey): string => `${tonicName(k)}${k.mode === 'minor' ? 'm' : ''}`;

/** the 24 keys in circle-of-fifths order, which keeps related keys next to each other */
export const ALL_KEYS: MusicalKey[] = (['major', 'minor'] as Mode[]).flatMap((mode) =>
  [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5].map((t) => ({ mode, tonic: mode === 'major' ? t : (t + 9) % 12 })),
);

export const pitchClassName = (pc: number, flats = false): string => (flats ? FLAT : SHARP)[((pc % 12) + 12) % 12];
/** C4 = 60 */
export const noteName = (pitch: number, flats = false): string => `${pitchClassName(pitch, flats)}${Math.floor(pitch / 12) - 1}`;
export const isBlackKey = (pitch: number): boolean => [1, 3, 6, 8, 10].includes(((pitch % 12) + 12) % 12);

export const scalePitchClasses = (k: MusicalKey): Set<number> => new Set(SCALES[k.mode].map((i) => (i + k.tonic) % 12));
export const inScale = (pitch: number, k: MusicalKey): boolean => scalePitchClasses(k).has(((pitch % 12) + 12) % 12);

export function snapToScale(pitch: number, k: MusicalKey): number {
  const pcs = scalePitchClasses(k);
  for (const d of [0, -1, 1, -2, 2]) if (pcs.has((((pitch + d) % 12) + 12) % 12)) return pitch + d;
  return pitch;
}

/** scale degree (0-based, may be negative or above 6) → MIDI pitch, where degree 0 is the tonic at or above `base` */
export function degreeToPitch(degree: number, k: MusicalKey, base: number): number {
  const scale = SCALES[k.mode];
  const oct = Math.floor(degree / 7);
  const tonic = base + ((((k.tonic - base) % 12) + 12) % 12);
  return tonic + oct * 12 + scale[((degree % 7) + 7) % 7];
}

/** smallest move that takes one tonic to another: −5 … +6 semitones */
export function transposeInterval(from: MusicalKey, to: MusicalKey): number {
  const d = (((to.tonic - from.tonic) % 12) + 12) % 12;
  return d > 6 ? d - 12 : d;
}

export interface Chord {
  degree: number;
  roman: string;
  name: string;
  pitches: number[];
}
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** the seven triads that belong to a key, voiced close to middle C */
export function diatonicChords(k: MusicalKey, seventh = false): Chord[] {
  return ROMAN.map((r, i) => {
    const root = degreeToPitch(i, k, 48);
    const pitches = [0, 2, 4, ...(seventh ? [6] : [])].map((x) => degreeToPitch(i + x, k, 48));
    const third = pitches[1] - root;
    const fifth = pitches[2] - root;
    const minor = third === 3;
    const dim = minor && fifth === 6;
    const sev = seventh ? pitches[3] - root : 0;
    const quality = dim ? (seventh ? 'm7♭5' : 'dim') : `${minor ? 'm' : ''}${seventh ? (sev === 11 ? 'maj7' : '7') : ''}`;
    let p = pitches;
    while (p[0] > 57) p = p.map((x) => x - 12);
    return {
      degree: i,
      roman: dim ? `${r.toLowerCase()}°` : minor ? r.toLowerCase() : r,
      name: `${pitchClassName(root, usesFlats(k))}${quality}`,
      pitches: p,
    };
  });
}

/**
 * A chord as a hand would hold it: the bass note on the lowest string that has it close to the nut, then on every thinner
 * string the nearest note of the chord. Strings below the bass note stay silent (null).
 */
export function chordShape(pitches: readonly number[], strings: readonly number[], reach = 4): (number | null)[] {
  const pcs = new Set(pitches.map((p) => p % 12));
  const root = pitches[0] % 12;
  const fretFor = (open: number, want: (pc: number) => boolean): number | null => {
    for (let f = 0; f <= reach; f++) if (want((open + f) % 12)) return f;
    return null;
  };
  const bass = strings.findIndex((s) => fretFor(s, (pc) => pc === root) !== null);
  return strings.map((s, i) => {
    if (i < bass) return null;
    const f = fretFor(s, i === bass ? (pc) => pc === root : (pc) => pcs.has(pc));
    return f === null ? null : s + f;
  });
}

const QUALITY: Record<string, string> = {
  '0,7': '5',
  '0,4,7': '',
  '0,3,7': 'm',
  '0,3,6': 'dim',
  '0,4,8': 'aug',
  '0,2,7': 'sus2',
  '0,5,7': 'sus4',
  '0,4,7,9': '6',
  '0,3,7,9': 'm6',
  '0,4,7,10': '7',
  '0,4,10': '7',
  '0,4,7,11': 'maj7',
  '0,4,11': 'maj7',
  '0,3,7,10': 'm7',
  '0,3,10': 'm7',
  '0,3,7,11': 'm(maj7)',
  '0,3,6,10': 'm7♭5',
  '0,3,6,9': 'dim7',
  '0,5,7,10': '7sus4',
  '0,2,4,7': 'add9',
  '0,2,3,7': 'm(add9)',
  '0,2,4,7,10': '9',
  '0,2,4,7,11': 'maj9',
  '0,2,3,7,10': 'm9',
};
/** name of the chord these keys make, or null; the lowest note is preferred as its root */
export function chordName(pitches: readonly number[], flats = false): string | null {
  const low = Math.min(...pitches);
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  if (pcs.length < 2) return null;
  const bass = low % 12;
  for (const root of [bass, ...pcs.filter((p) => p !== bass)]) {
    const q =
      QUALITY[
        pcs
          .map((p) => (p - root + 12) % 12)
          .sort((a, b) => a - b)
          .join()
      ];
    // two notes only name a chord when they are a fifth above the bass
    if (q !== undefined && (pcs.length > 2 || root === bass))
      return `${pitchClassName(root, flats)}${q}${root === bass ? '' : `/${pitchClassName(bass, flats)}`}`;
  }
  return null;
}
