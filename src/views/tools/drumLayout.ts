import type { Piece } from '@/audio/instruments/kits';

/** The drawing of a set: every piece, the ones a small screen has room for, or the percussion corner. */
export type Stage = 'full' | 'small' | 'perc';
export interface CymbalPlace {
  piece: Piece;
  x: number;
  y: number;
  rx: number;
  ry: number;
  tilt: number;
  /** the foot of its stand, and how wide its legs are */
  pole?: { x: number; spread: number };
  /** in front of the drums it hangs over */
  over?: boolean;
}
/** the cymbals that each drawing has a place for */
export const CYMBALS: Record<Stage, CymbalPlace[]> = {
  full: [
    { piece: 'crash20', x: 142, y: 84, rx: 134, ry: 44, tilt: -7, pole: { x: 140, spread: 40 } },
    { piece: 'crash18', x: 800, y: 82, rx: 120, ry: 38, tilt: 5, pole: { x: 790, spread: 40 } },
    { piece: 'splash', x: 476, y: 76, rx: 74, ry: 27, tilt: -4, pole: { x: 470, spread: 30 } },
    { piece: 'crash', x: 322, y: 172, rx: 108, ry: 36, tilt: -8, pole: { x: 320, spread: 44 } },
    { piece: 'stack', x: 634, y: 132, rx: 72, ry: 27, tilt: 3 },
    { piece: 'china', x: 1108, y: 78, rx: 112, ry: 38, tilt: 9, pole: { x: 1108, spread: 46 } },
    { piece: 'ride', x: 978, y: 212, rx: 144, ry: 50, tilt: 7, pole: { x: 975, spread: 46 }, over: true },
    { piece: 'sizzle', x: 1130, y: 326, rx: 102, ry: 36, tilt: 6, pole: { x: 1128, spread: 34 }, over: true },
  ],
  small: [
    { piece: 'crash', x: 262, y: 122, rx: 132, ry: 38, tilt: -9, pole: { x: 262, spread: 46 }, over: true },
    { piece: 'ride', x: 772, y: 138, rx: 148, ry: 44, tilt: 8, pole: { x: 772, spread: 46 }, over: true },
  ],
  perc: [],
};
/** pieces that a small screen leaves out until they are added, and then have their own place on the set */
const OWN_PLACE: Record<Stage, Piece[]> = {
  full: ['tomLow', 'sideStick', 'rideBell', 'hatPedal', 'kickE', 'snareE'],
  small: ['tomLow', 'sideStick', 'hatPedal'],
  perc: [],
};

type Point = [x: number, y: number];
interface Room {
  w: number;
  h: number;
  /** where stands and drums meet the floor */
  ground: number;
  /** what one piece that was added takes, which is also where it can be hit */
  cell: { w: number; h: number };
  /** above the set, behind it: places between its own cymbals, then rows of these places */
  gaps: Point[];
  rows: { x: number[]; y: number };
  /** beside the set: the height and the distance from its edge, for the first column on each side */
  right: { edge: number; high: Point[] };
  left: { edge: number; high: Point[] };
  /** in front of it: what stands on the floor */
  front: number[];
}
export const ROOM: Record<Stage, Room> = {
  full: {
    w: 1240,
    h: 690,
    ground: 626,
    cell: { w: 212, h: 100 },
    gaps: [
      [620, -4],
      [958, 6],
      [339, 6],
    ],
    rows: { x: [476, 790, 142, 1108], y: -100 },
    right: {
      edge: 1345,
      high: [
        [1296, 206],
        [1345, 44],
        [1345, 356],
      ],
    },
    left: {
      edge: -105,
      high: [
        [-56, 212],
        [-105, 40],
        [-105, 356],
      ],
    },
    front: [620, 380, 860, 140, 1100],
  },
  small: {
    w: 1000,
    h: 620,
    ground: 560,
    cell: { w: 240, h: 116 },
    gaps: [[510, 98]],
    rows: { x: [375, 625, 125, 875], y: -8 },
    right: {
      edge: 1046,
      high: [
        [1012, 262],
        [1046, 100],
      ],
    },
    left: {
      edge: -110,
      high: [
        [10, 128],
        [-110, 284],
      ],
    },
    front: [375, 625, 125, 875],
  },
  perc: {
    w: 1000,
    h: 620,
    ground: 596,
    cell: { w: 240, h: 116 },
    gaps: [],
    rows: { x: [375, 625, 125, 875], y: -26 },
    right: {
      edge: 1100,
      high: [
        [1100, 130],
        [1100, 300],
      ],
    },
    left: {
      edge: -100,
      high: [
        [-100, 130],
        [-100, 300],
      ],
    },
    front: [375, 625, 125, 875],
  },
};
const COLUMN = 220;
const FRONT_ROW = 206;

export interface Placed {
  id: string;
  x: number;
  /** the middle of a cymbal or of what hangs on a stand; the floor below what stands on it */
  y: number;
  /** the foot of its stand */
  pole?: number;
  /** a cymbal of the set that is not there leaves its place to this one, which may be this wide */
  rx?: number;
  /** before the set instead of behind it */
  front?: boolean;
}
export interface Bounds {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** the stands that a set has anyway; what hangs close above one shares it */
const STANDS: Record<Stage, number[]> = {
  full: [...CYMBALS.full.flatMap((c) => c.pole?.x ?? []), 150],
  small: [...CYMBALS.small.flatMap((c) => c.pole?.x ?? []), 118],
  perc: [],
};
const footOf = (stage: Stage, x: number): number => STANDS[stage].find((s) => Math.abs(s - x) < 24) ?? x;

/** The place `n` in the air above the set: first between its cymbals, then in rows that are set off against each other. */
function above(stage: Stage, n: number): Omit<Placed, 'id'> {
  const room = ROOM[stage];
  if (n < room.gaps.length) return { x: room.gaps[n][0], y: room.gaps[n][1], pole: footOf(stage, room.gaps[n][0]) };
  let k = n - room.gaps.length;
  const { x: wide, y } = room.rows;
  const narrow = room.gaps.length === 3 ? room.gaps.map((g) => g[0]) : [500, 250, 750];
  for (let row = 0; ; row++) {
    const xs = row % 2 ? narrow : wide;
    if (k < xs.length) {
      // the outer ones hang a little lower, so that the row bends around the drummer
      const bend = (Math.abs(xs[k] - room.w / 2) / room.w) * 28;
      return { x: xs[k], y: y - row * room.cell.h + bend, pole: footOf(stage, xs[k]) };
    }
    k -= xs.length;
  }
}
/** the place `n` beside the set, right and left in turn: at the height of its cymbals, or on the floor */
function beside(room: Room, n: number, floor: boolean): Omit<Placed, 'id'> {
  const right = n % 2 === 0;
  const side = right ? room.right : room.left;
  const k = Math.floor(n / 2);
  const out = right ? 1 : -1;
  if (floor) return { x: side.edge + out * COLUMN * k, y: room.ground };
  const per = side.high.length;
  const col = Math.floor(k / per);
  const [x, y] = side.high[k % per];
  if (!col) return { x, y, pole: side.edge };
  const further = side.edge + out * COLUMN * col;
  // not at the same height as their neighbours, except the lowest, which stay clear of the drums on the floor
  return { x: further, y: y + (col % 2 ? [14, 30, 0][k % per] : 0), pole: further };
}
const inFront = (room: Room, n: number): Omit<Placed, 'id'> => ({
  x: room.front[n % room.front.length],
  y: room.ground + FRONT_ROW * (Math.floor(n / room.front.length) + 1),
  front: true,
});

/**
 * Puts what was added into the set: a cymbal in the place of one that was taken off, else among the
 * others above the set or beside it, a drum on the floor; whichever leaves the whole set larger in `box`.
 * One after the other, so that adding a piece never moves those that are there.
 */
export function arrange(
  stage: Stage,
  items: { id: string; kind: 'cymbal' | 'stand' | 'floor'; at?: CymbalPlace }[],
  box: { w: number; h: number },
): { placed: Placed[]; bounds: Bounds } {
  const room = ROOM[stage];
  const { cell } = room;
  let bounds: Bounds = { l: 0, t: 0, r: room.w, b: room.h };
  const size = (b: Bounds): number => Math.min(box.w / (b.r - b.l), box.h / (b.b - b.t));
  const with_ = (p: Omit<Placed, 'id'>, floor: boolean): Bounds => ({
    l: Math.min(bounds.l, p.x - cell.w / 2 - 4),
    r: Math.max(bounds.r, p.x + cell.w / 2 + 4),
    t: Math.min(bounds.t, p.y - (floor ? 0 : cell.h / 2 + 4)),
    b: Math.max(bounds.b, p.y + (floor ? 24 : 0)),
  });
  const used = { above: 0, high: 0, low: 0, front: 0 };
  const placed = items.map(({ id, kind, at }): Placed => {
    if (at) return { id, x: at.x, y: at.y, pole: at.pole?.x, rx: at.rx * 1.1 };
    const floor = kind === 'floor';
    const a = floor ? inFront(room, used.front) : above(stage, used.above);
    const b = beside(room, floor ? used.low : used.high, floor);
    const [ba, bb] = [with_(a, floor), with_(b, floor)];
    if (size(ba) >= size(bb)) {
      used[floor ? 'front' : 'above']++;
      bounds = ba;
      return { id, ...a };
    }
    used[floor ? 'low' : 'high']++;
    bounds = bb;
    return { id, ...b };
  });
  return { placed, bounds };
}

/** Which pieces the drawing has a place for, and which cymbal places are empty for something else, in the order they became so. */
export function vacancies(
  stage: Stage,
  gear: Record<string, boolean>,
  has: (piece: Piece) => boolean,
  isCymbal: (id: string) => boolean,
): { own: (id: string) => boolean; free: (id: string) => CymbalPlace | undefined } {
  const spots = CYMBALS[stage];
  const own = (id: string): boolean =>
    spots.some((c) => c.piece === id) || OWN_PLACE[stage].includes(id as Piece) || (id === 'rideBell' && stage !== 'perc' && has('ride'));
  // never on this kit, so empty from the start
  const never = spots.filter((c) => !has(c.piece) && !(c.piece in gear));
  const taken = new Map<string, CymbalPlace>();
  const open = [...never];
  for (const id of Object.keys(gear)) {
    const spot = spots.find((c) => c.piece === id);
    if (spot) {
      if (!has(spot.piece)) open.push(spot);
    } else if (gear[id] && isCymbal(id) && !own(id) && open.length) taken.set(id, open.shift()!);
  }
  return { own, free: (id) => taken.get(id) };
}
