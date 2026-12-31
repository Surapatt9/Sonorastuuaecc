import { pitchClassName, SCALES } from './theory';
import type { MusicalKey, PadPlay, PadStep } from './types';

/** Chords as a pad plays them: which there are, how they are voiced, and progressions that move with the key. */
export interface Quality {
  /** as written behind the name of the chord */
  id: string;
  name: string;
  notes: number[];
}
export const QUALITIES: Quality[] = [
  { id: '', name: 'Major', notes: [0, 4, 7] },
  { id: 'm', name: 'Minor', notes: [0, 3, 7] },
  { id: 'maj7', name: 'Major 7', notes: [0, 4, 7, 11] },
  { id: 'm7', name: 'Minor 7', notes: [0, 3, 7, 10] },
  { id: '7', name: 'Dominant 7', notes: [0, 4, 7, 10] },
  { id: 'sus2', name: 'Sus2', notes: [0, 2, 7] },
  { id: 'sus4', name: 'Sus4', notes: [0, 5, 7] },
  { id: 'add9', name: 'Add9', notes: [0, 4, 7, 14] },
  { id: 'maj9', name: 'Maj9', notes: [0, 4, 7, 11, 14] },
  { id: 'm9', name: 'Min9', notes: [0, 3, 7, 10, 14] },
  { id: 'dim', name: 'Dim', notes: [0, 3, 6] },
];
export const qualityOf = (id: string): Quality => QUALITIES.find((q) => q.id === id) ?? QUALITIES[0];

export interface PadChord {
  /** pitch class, 0–11 */
  root: number;
  quality: string;
}
export const padChordName = (c: PadChord, flats: boolean): string => `${pitchClassName(c.root, flats)}${c.quality}`;
/** the triad that belongs to a key on this root; a root outside the key is major */
export function qualityInKey(root: number, k: MusicalKey): string {
  const scale = SCALES[k.mode];
  const i = scale.indexOf((((root - k.tonic) % 12) + 12) % 12);
  if (i < 0) return '';
  const up = (n: number): number => (scale[(i + n) % 7] - scale[i] + 12) % 12;
  return up(2) === 4 ? '' : up(4) === 6 ? 'dim' : 'm';
}
export const chordOfStep = (s: PadStep, tonic: number): PadChord => ({ root: (s.root + tonic) % 12, quality: s.quality });

/* ---- voicing ---- */

export type Voicing = Pick<PadPlay, 'voicing' | 'bass' | 'octave'>;
/** the middle of the hands: E4, where pads lie under a voice and over the bass */
const CENTRE = 62;

/** the keys a chord is held on, lowest first; `before` is what was held until now, so that the hands move as little as they can */
export function voiceChord(c: PadChord, v: Voicing, before: readonly number[] = []): number[] {
  const shift = v.octave * 12;
  const notes = qualityOf(c.quality).notes;
  let out: number[];
  if (v.voicing === 'open') {
    // the third goes up an octave, so that the chord spreads over two hands
    out = notes.map((n, i) => 48 + c.root + (i === 1 ? n + 12 : n));
  } else if (v.voicing === 'root') out = notes.map((n) => 48 + c.root + n);
  else {
    const pcs = [...new Set(notes.map((n) => (n + c.root) % 12))];
    const last = before.map((p) => p - shift);
    let best: { cost: number; keys: number[] } | null = null;
    for (let low = 50; low <= 64; low++) {
      if (!pcs.includes(low % 12)) continue;
      const keys = [low];
      for (let p = low + 1; keys.length < pcs.length; p++) if (pcs.includes(p % 12)) keys.push(p);
      const middle = keys.reduce((a, b) => a + b, 0) / keys.length;
      const way = last.length ? keys.reduce((sum, k) => sum + Math.min(...last.map((l) => Math.abs(l - k))), 0) : 0;
      // seconds at the bottom of a chord sound muddy
      const cost = way + Math.abs(middle - CENTRE) * 0.45 + (keys[1] - keys[0] < 3 ? 2 : 0);
      if (!best || cost < best.cost - 1e-9) best = { cost, keys };
    }
    out = best!.keys;
  }
  out = out.map((p) => p + shift);
  if (v.bass) {
    const low = 36 + c.root + shift;
    if (!out.includes(low)) out.push(low);
  }
  return [...new Set(out.map((p) => Math.max(0, Math.min(127, p))))].sort((a, b) => a - b);
}

/* ---- progressions, written in semitones above the tonic ---- */

export interface Progression {
  id: string;
  name: string;
  mode: MusicalKey['mode'];
  steps: PadStep[];
}
const steps = (text: string): PadStep[] =>
  text.split(' ').map((s) => {
    const [root, quality = '', bars = '1'] = s.split(':');
    return { root: Number(root), quality, bars: Number(bars) };
  });
export const PROGRESSIONS: Progression[] = [
  { id: 'pop', name: 'I · V · vi · IV', mode: 'major', steps: steps('0 7 9:m 5') },
  { id: 'ballad', name: 'I · vi · IV · V', mode: 'major', steps: steps('0 9:m 5 7') },
  { id: 'lift', name: 'vi · IV · I · V', mode: 'major', steps: steps('9:m 5 0 7') },
  { id: 'worship', name: 'IV · I · V · vi', mode: 'major', steps: steps('5:maj7 0 7 9:m7') },
  { id: 'sus', name: 'I · Isus4 · IV · I', mode: 'major', steps: steps('0 0:sus4 5:add9 0') },
  { id: 'jazz', name: 'ii · V · I', mode: 'major', steps: steps('2:m9 7:7 0:maj9:2') },
  { id: 'canon', name: 'Canon', mode: 'major', steps: steps('0 7 9:m 4:m 5 0 5 7') },
  { id: 'minor', name: 'i · VI · III · VII', mode: 'minor', steps: steps('0:m 8 3 10') },
  { id: 'andalus', name: 'i · VII · VI · VII', mode: 'minor', steps: steps('0:m 10 8 10') },
  { id: 'dark', name: 'i · iv · VI · v', mode: 'minor', steps: steps('0:m9 5:m7 8:maj7 7:m7') },
  { id: 'cinema', name: 'i · III · VII · IV', mode: 'minor', steps: steps('0:m 3 10 5') },
];
export const MAX_STEPS = 16;

export const DEFAULT_PAD: PadPlay = {
  mode: 'sustain',
  steps: PROGRESSIONS[0].steps,
  from: 1,
  change: 'bar',
  pattern: 'pulse',
  division: '1/8',
  order: 'up',
  octaves: 1,
  voicing: 'smooth',
  bass: true,
  octave: 0,
};

/** which chord of a progression sounds `bars` after its beginning, and when it began and ends; it goes round and round */
export function stepAt(list: readonly PadStep[], bars: number): { index: number; start: number; end: number } | null {
  const total = list.reduce((n, s) => n + s.bars, 0);
  if (bars < -1e-6 || total <= 0) return null;
  const round = Math.floor((bars + 1e-6) / total) * total;
  let start = round;
  for (let index = 0; index < list.length; index++) {
    const end = start + list[index].bars;
    if (bars < end - 1e-6) return { index, start, end };
    start = end;
  }
  return { index: 0, start: round + total, end: round + total + list[0].bars };
}
