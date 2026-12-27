import { uid } from '@/model/id';
import type { MidiClip, Note, TimeSignature } from '@/model/types';

export interface Groove {
  id: string;
  name: string;
  genre: string;
  /** tempo it was written for; it plays at any tempo */
  bpm: number;
  ts: TimeSignature;
  kit: string;
  swing?: number;
  /** drum note → one character per sixteenth: X loud, x normal, o soft, - ghost */
  lanes: Record<number, string>;
}
const V: Record<string, number> = { X: 122, x: 102, o: 78, '-': 48 };
const F: TimeSignature = { beats: 4, unit: 4 };
const W: TimeSignature = { beats: 3, unit: 4 };
const S: TimeSignature = { beats: 6, unit: 8 };
const T: TimeSignature = { beats: 2, unit: 4 };

export const GROOVES: Groove[] = [
  {
    id: 'pop-straight',
    name: 'Pop ตรงจังหวะ',
    genre: 'Pop',
    bpm: 112,
    ts: F,
    kit: 'kit-studio',
    lanes: { 36: 'X.......X.x.....', 38: '....X.......X...', 42: 'x.o.x.o.x.o.x.o.' },
  },
  {
    id: 'pop-drive',
    name: 'Pop สนุก',
    genre: 'Pop',
    bpm: 122,
    ts: F,
    kit: 'kit-studio',
    lanes: {
      36: 'X..x..x.X..x..x.X..x..x.X.x...x.',
      38: '....X.......X.......X.......X..x',
      42: 'x.o.x.o.x.o.x.o.x.o.x.o.x.o.x...',
      46: '..............................o.',
      49: 'x...............................',
    },
  },
  {
    id: 'ballad',
    name: 'บัลลาดช้า',
    genre: 'Pop',
    bpm: 72,
    ts: F,
    kit: 'kit-studio',
    lanes: { 36: 'X.......x.x.....', 37: '....x.......x...', 42: 'o.-.o.-.o.-.o.-.' },
  },
  {
    id: 'rock-basic',
    name: 'Rock 8 บีต',
    genre: 'Rock',
    bpm: 128,
    ts: F,
    kit: 'kit-rock',
    lanes: { 36: 'X.....x.X.x.....', 38: '....X.......X...', 42: 'X.x.X.x.X.x.X.x.' },
  },
  {
    id: 'rock-half',
    name: 'Rock Half-time',
    genre: 'Rock',
    bpm: 140,
    ts: F,
    kit: 'kit-rock',
    lanes: {
      36: 'X.....x...x.....X.x.......x...x.',
      38: '........X...............X.......',
      51: 'X...x...X...x...X...x...X...x...',
      49: 'X...............................',
    },
  },
  {
    id: 'rock-fill',
    name: 'ส่งกลอง 1 ห้อง',
    genre: 'Rock',
    bpm: 124,
    ts: F,
    kit: 'kit-rock',
    lanes: {
      36: 'X...x...X...x...',
      38: 'x.xxx.........X.',
      48: '......xx........',
      47: '........xx......',
      45: '..........xx....',
      41: '............xxX.',
    },
  },
  {
    id: 'boom-bap',
    name: 'Boom Bap',
    genre: 'Hip-hop',
    bpm: 90,
    ts: F,
    kit: 'kit-lofi',
    swing: 45,
    lanes: {
      36: 'X..x..x...x.....X......x.xx.....',
      38: '....X.......X.......X.......X...',
      42: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x...',
      46: '..............................x.',
    },
  },
  {
    id: 'lofi-chill',
    name: 'Lo-Fi นั่งชิลล์',
    genre: 'Hip-hop',
    bpm: 78,
    ts: F,
    kit: 'kit-lofi',
    swing: 60,
    lanes: {
      36: 'X.....x...x.....X.....x..x......',
      38: '....x.......x..-....x.......x...',
      42: 'x-o.x-o.x-o.x-o.x-o.x-o.x-o.x-o.',
      70: '..o...o...o...o...o...o...o...o.',
    },
  },
  {
    id: 'trap',
    name: 'Trap',
    genre: 'Hip-hop',
    bpm: 142,
    ts: F,
    kit: 'kit-trap',
    lanes: {
      36: 'X.....x.......x...X.....x.......',
      38: '........X...............X.......',
      39: '........o...............x.......',
      42: 'x.x.x.xxx.x.x.x.xxx.x.x.x.xxxxxx',
      46: '....................x...........',
    },
  },
  {
    id: 'drill',
    name: 'Drill',
    genre: 'Hip-hop',
    bpm: 142,
    ts: F,
    kit: 'kit-trap',
    lanes: { 36: 'X.....x....x....X..x......x.....', 38: '......X.......X.......X.......X.', 42: 'x..x..x.x..x..x.x..x..x.x..xx.x.' },
  },
  {
    id: 'rnb',
    name: 'R&B นุ่ม',
    genre: 'R&B',
    bpm: 84,
    ts: F,
    kit: 'kit-808',
    swing: 30,
    lanes: { 36: 'X......x..x.....', 39: '....x.......x...', 42: 'x.xox.xox.xox.xo', 70: '..o...o...o...o.', 75: '..........o.....' },
  },
  {
    id: 'funk',
    name: 'Funk',
    genre: 'R&B',
    bpm: 104,
    ts: F,
    kit: 'kit-studio',
    swing: 18,
    lanes: { 36: 'X.x....x..X..x..', 38: '....X..-.-..X..-', 42: 'x.xxx.xxx.xxx.x.', 46: '..............x.' },
  },
  {
    id: 'house',
    name: 'House',
    genre: 'EDM',
    bpm: 124,
    ts: F,
    kit: 'kit-909',
    lanes: { 36: 'X...X...X...X...', 39: '....X.......X...', 46: '..x...x...x...x.', 42: 'o..oo..oo..oo..o' },
  },
  {
    id: 'techno',
    name: 'Techno',
    genre: 'EDM',
    bpm: 132,
    ts: F,
    kit: 'kit-909',
    lanes: { 36: 'X...X...X...X...', 42: '..x...x...x...x.', 37: '...x..x....x..x.', 39: '....o.......o...', 51: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'dnb',
    name: 'Drum & Bass',
    genre: 'EDM',
    bpm: 174,
    ts: F,
    kit: 'kit-909',
    lanes: { 36: 'X.........x.....X.........x.....', 38: '....X..-.-..X..-....X..-.-..X.x.', 42: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'reggaeton',
    name: 'Reggaeton',
    genre: 'Latin',
    bpm: 94,
    ts: F,
    kit: 'kit-808',
    lanes: { 36: 'X...X...X...X...', 38: '...X..X....X..X.', 42: 'x.x.x.x.x.x.x.x.' },
  },
  {
    id: 'reggae',
    name: 'Reggae One Drop',
    genre: 'Latin',
    bpm: 76,
    ts: F,
    kit: 'kit-room',
    swing: 30,
    lanes: { 36: '........X.......', 37: '........X.......', 42: 'x.o.x.o.x.o.x.o.', 46: '..............o.' },
  },
  {
    id: 'bossa',
    name: 'Bossa Nova',
    genre: 'Latin',
    bpm: 132,
    ts: F,
    kit: 'kit-jazz',
    lanes: { 36: 'x.....xxx.....xxx.....xxx.....xx', 37: 'x.....x.....x.......x.....x.....', 42: 'xoxoxoxoxoxoxoxoxoxoxoxoxoxoxoxo' },
  },
  {
    id: 'samcha',
    name: 'สามช่า',
    genre: 'ไทย',
    bpm: 126,
    ts: F,
    kit: 'kit-perc',
    lanes: {
      36: 'X.......X.......',
      56: 'x...x...x...x...',
      64: '............x.x.',
      63: '....x..........o',
      69: 'x...x.x.x...x.x.',
      39: '....o.......o...',
    },
  },
  {
    id: 'luktung',
    name: 'ลูกทุ่งจังหวะกลาง',
    genre: 'ไทย',
    bpm: 104,
    ts: F,
    kit: 'kit-studio',
    lanes: { 36: 'X.....x.X.......', 38: '....x.......x..o', 42: 'x.o.x.o.x.o.x.o.', 54: '....o.......o...' },
  },
  {
    id: 'ramwong',
    name: 'รำวง',
    genre: 'ไทย',
    bpm: 112,
    ts: F,
    kit: 'kit-perc',
    lanes: { 36: 'X...x.......x...', 64: 'x..xx.......x...', 63: '......x.x.x...x.', 75: 'x...x...x...x...' },
  },
  { id: 'jazz-swing', name: 'Jazz Swing', genre: 'Jazz', bpm: 138, ts: F, kit: 'kit-jazz', swing: 0, lanes: {} },
  {
    id: 'waltz',
    name: 'วอลตซ์',
    genre: '3/4',
    bpm: 108,
    ts: W,
    kit: 'kit-jazz',
    lanes: { 36: 'X...........', 37: '....x...x...', 42: 'o.-.o.-.o.-.' },
  },
  {
    id: 'pop-waltz',
    name: 'Pop 3/4',
    genre: '3/4',
    bpm: 96,
    ts: W,
    kit: 'kit-studio',
    lanes: { 36: 'X.....x.....', 38: '....x...x...', 42: 'x.o.x.o.x.o.' },
  },
  {
    id: 'six-ballad',
    name: 'บัลลาด 6/8',
    genre: '6/8',
    bpm: 60,
    ts: S,
    kit: 'kit-studio',
    lanes: { 36: 'X.........x.', 38: '......X.....', 42: 'x.o.o.x.o.o.' },
  },
  {
    id: 'six-folk',
    name: 'โฟล์ก 6/8',
    genre: '6/8',
    bpm: 84,
    ts: S,
    kit: 'kit-room',
    lanes: { 36: 'X...x.......', 37: '......x...o.', 54: 'x.o.o.x.o.o.' },
  },
  {
    id: 'march',
    name: 'มาร์ช 2/4',
    genre: '2/4',
    bpm: 116,
    ts: T,
    kit: 'kit-room',
    lanes: { 36: 'X.......', 38: '..x-x.x-', 42: 'x...x...' },
  },
  {
    id: 'polka',
    name: 'โพลกา 2/4',
    genre: '2/4',
    bpm: 120,
    ts: T,
    kit: 'kit-studio',
    lanes: { 36: 'X...X...', 38: '..x...x.', 42: '..x...x.' },
  },
];

/** swing ride cannot be written on a sixteenth grid, so this one is spelled out in triplets */
function swingNotes(): Note[] {
  const out: Note[] = [];
  const add = (start: number, pitch: number, velocity: number): void => {
    out.push({ id: uid(), pitch, start, duration: 0.2, velocity });
  };
  for (let b = 0; b < 8; b++) {
    add(b, 51, b % 2 ? 104 : 88);
    if (b % 2) {
      add(b + 2 / 3, 51, 72);
      add(b, 44, 92);
    }
    if (b % 4 === 0) add(b, 36, 58);
  }
  add(2 + 2 / 3, 38, 52);
  add(6 + 2 / 3, 38, 46);
  return out;
}

export function grooveClip(g: Groove): MidiClip {
  const notes =
    g.id === 'jazz-swing'
      ? swingNotes()
      : Object.entries(g.lanes).flatMap(([p, line]) =>
          [...line].flatMap((c, i): Note[] =>
            V[c] ? [{ id: uid(), pitch: Number(p), start: i * 0.25, duration: 0.2, velocity: V[c] }] : [],
          ),
        );
  const length = g.id === 'jazz-swing' ? 8 : Math.max(...Object.values(g.lanes).map((l) => l.length)) * 0.25;
  return {
    kind: 'midi',
    id: uid(),
    name: g.name,
    start: 0,
    length,
    offset: 0,
    loop: { start: 0, length },
    notes: notes.sort((a, b) => a.start - b.start),
    swing: g.swing,
  };
}
export const GROOVE_GENRES = [...new Set(GROOVES.map((g) => g.genre))];
