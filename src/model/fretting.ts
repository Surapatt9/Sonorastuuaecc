import type { Chord } from './theory';

/** fret under every finger, lowest string first; 0 is an open string, null one that is not played */
export type Frets = (number | null)[];

/** open strings, lowest first */
export const TUNING = { guitar: [40, 45, 50, 55, 59, 64], bass: [28, 33, 38, 43] } as const;
export type Fretted = keyof typeof TUNING;

export interface Quality {
  id: string;
  label: string;
  intervals: number[];
  /** hand shapes that can be moved along the neck: root on the lowest string, root on the next one */
  e?: string;
  a?: string;
}
export const QUALITIES: Quality[] = [
  { id: '', label: 'Major', intervals: [0, 4, 7], e: '022100', a: 'x02220' },
  { id: 'm', label: 'Minor', intervals: [0, 3, 7], e: '022000', a: 'x02210' },
  { id: '7', label: '7', intervals: [0, 4, 7, 10], e: '020100', a: 'x02020' },
  { id: 'maj7', label: 'maj7', intervals: [0, 4, 7, 11], e: '021100', a: 'x02120' },
  { id: 'm7', label: 'm7', intervals: [0, 3, 7, 10], e: '020000', a: 'x02010' },
  { id: 'sus2', label: 'sus2', intervals: [0, 2, 7], a: 'x02200' },
  { id: 'sus4', label: 'sus4', intervals: [0, 5, 7], e: '022200', a: 'x02230' },
  { id: '7sus4', label: '7sus4', intervals: [0, 5, 7, 10], e: '020200', a: 'x02030' },
  { id: 'add9', label: 'add9', intervals: [0, 2, 4, 7], a: 'x02420' },
  { id: '6', label: '6', intervals: [0, 4, 7, 9], e: '022120', a: 'x02222' },
  { id: 'm6', label: 'm6', intervals: [0, 3, 7, 9], e: '022020', a: 'x02212' },
  { id: '9', label: '9', intervals: [0, 2, 4, 7, 10], e: '020102', a: 'x02423' },
  { id: 'dim', label: 'dim', intervals: [0, 3, 6], a: 'x0121x' },
  { id: 'dim7', label: 'dim7', intervals: [0, 3, 6, 9], a: 'x01212' },
  { id: 'm7♭5', label: 'm7♭5', intervals: [0, 3, 6, 10], a: 'x0101x' },
  { id: 'aug', label: 'aug', intervals: [0, 4, 8], e: '032110', a: 'x03221' },
  { id: '5', label: '5 (Power)', intervals: [0, 7], e: '022xxx', a: 'x022xx' },
];
/** the shapes everybody learns first, by root and quality */
const OPEN: Record<string, string> = {
  '0:': 'x32010',
  '2:': 'xx0232',
  '7:': '320003',
  '2:m': 'xx0231',
  '0:7': 'x32310',
  '2:7': 'xx0212',
  '7:7': '320001',
  '11:7': 'x21202',
  '0:maj7': 'x32000',
  '2:maj7': 'xx0222',
  '5:maj7': 'xx3210',
  '7:maj7': '320002',
  '2:m7': 'xx0211',
  '0:sus2': 'x30013',
  '2:sus2': 'xx0230',
  '0:sus4': 'x33011',
  '2:sus4': 'xx0233',
  '7:sus4': '330013',
  '0:add9': 'x32030',
  '7:add9': '300003',
};
const read = (shape: string, by = 0): Frets => [...shape].map((c) => (c === 'x' ? null : Number(c) + by));

/** how a hand holds a chord on a guitar: the open shape where there is one, else the barre closest to the nut */
export function guitarFrets(root: number, quality: string): Frets {
  const pc = ((root % 12) + 12) % 12;
  const open = OPEN[`${pc}:${quality}`];
  if (open) return read(open);
  const q = QUALITIES.find((x) => x.id === quality) ?? QUALITIES[0];
  const low = (pc + 12 - 4) % 12;
  const high = (pc + 12 - 9) % 12;
  if (q.e && (!q.a || low <= high)) return read(q.e, low);
  return read(q.a!, high);
}
export const fretPitches = (frets: Frets, kind: Fretted = 'guitar'): (number | null)[] =>
  frets.map((f, s) => (f === null ? null : TUNING[kind][s] + f));

/** root and quality of one of the seven chords of a key */
export const splitChord = (c: Chord): { root: number; quality: string } => ({
  root: c.pitches[0] % 12,
  quality: c.name.replace(/^[A-G][♯♭]?/, ''),
});
