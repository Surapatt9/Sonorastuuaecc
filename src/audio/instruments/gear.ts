import { KITS, type DrumKit, type PadDef, type Piece } from './kits';

/** What stands on a drum set beyond, or instead of, the pieces it comes with: `true` was put there, `false` was taken away. */
export type Gear = Record<string, boolean>;
export type GearGroup = 'cymbal' | 'metal' | 'wood' | 'drum';
export interface GearDef {
  id: string;
  group: GearGroup;
  pad: PadDef;
  /** the note it has in kits where something else already sits on its own */
  alt?: number;
  /** other names that kits have for the same thing */
  also?: string;
}

const g = (
  id: string,
  group: GearGroup,
  note: number,
  name: string,
  sprite: string,
  gain: number,
  pan: number,
  x: Partial<PadDef> & { alt?: number; also?: string } = {},
): GearDef => {
  const { alt, also, ...pad } = x;
  return { id, group, alt, also, pad: { note, name, source: { sprite }, gain, pan, home: `gear:${id}`, ...pad } };
};
const RING = { choke: 5 };

/** Cymbals and percussion for any kit. Notes are the General MIDI ones wherever there is one. */
export const GEAR: GearDef[] = [
  g('crash14', 'cymbal', 30, 'Crash 14"', 'crash1', -9, -0.3, { tune: 3, decay: 0.8 }),
  g('trash', 'cymbal', 32, 'Trash Crash', 'crash2', -9, 0.35, { tune: -2, decay: 0.7, layer: { source: { sprite: 'china' }, gain: -2 } }),
  g('smash', 'cymbal', 91, 'Smash Crash', 'cym-smash', -8, -0.4),
  g('splash8', 'cymbal', 33, 'Splash 8"', 'splash', -10, -0.15, { tune: 5, decay: 0.7 }),
  g('splash12', 'cymbal', 34, 'Splash 12"', 'splash', -9, 0.15, { tune: -2 }),
  g('china20', 'cymbal', 88, 'China 20"', 'china', -8, 0.5, { tune: -3 }),
  g('ride22', 'cymbal', 89, 'Ride 22"', 'ride2', -9, 0.4, { tune: -2 }),
  g('cupChime', 'cymbal', 90, 'Cup Chime', 'cym-bell', -11, 0.2, { tune: 5 }),
  g('zing', 'cymbal', 92, 'Zing', 'cym-zing', -11, 0.3),
  g('roll', 'cymbal', 93, 'Cymbal Roll', 'cym-roll', -12, 0),
  g('concert', 'cymbal', 94, 'Concert Cymbals', 'cym-concert', -7, 0),
  g('reverse', 'cymbal', 95, 'Reverse Cymbal', 'cym-reverse', -11, 0),

  g('cowbell', 'metal', 56, 'Cowbell', 'cowbell', -10, 0.15),
  g('cowbellLow', 'metal', 96, 'Cowbell ต่ำ', 'cowbell', -9, 0.25, { tune: -5 }),
  g('tambourine', 'metal', 54, 'Tambourine', 'tambourine', -10, -0.25),
  g('agogoHigh', 'metal', 67, 'Agogo สูง', 'agogo-high', -12, 0.3),
  g('agogoLow', 'metal', 68, 'Agogo ต่ำ', 'agogo-low', -12, 0.3),
  g('triangle', 'metal', 81, 'Triangle', 'triangle', -14, 0.4, RING),
  g('triangleMute', 'metal', 80, 'Triangle สั้น', 'triangle', -14, 0.4, { ...RING, decay: 0.12 }),
  g('sleighBells', 'metal', 83, 'Sleigh Bells', 'sleigh-bells', -12, -0.35),
  g('bellTree', 'metal', 84, 'Bell Tree', 'bell-tree', -13, -0.4),

  g('woodblock', 'wood', 76, 'Woodblock', 'woodblock', -8, -0.1),
  g('woodblockLow', 'wood', 77, 'Woodblock ต่ำ', 'woodblock-low', -8, -0.2),
  g('clave', 'wood', 75, 'Clave', 'clave', -8, 0.15, { alt: 101 }),
  g('castanets', 'wood', 85, 'Castanets', 'castanets', -9, 0.25),
  g('guiroShort', 'wood', 73, 'Guiro สั้น', 'guiro-short', -10, -0.3),
  g('guiroLong', 'wood', 74, 'Guiro ยาว', 'guiro-long', -10, -0.3),
  g('vibraslap', 'wood', 58, 'Vibraslap', 'vibraslap', -11, 0.35, { alt: 97 }),
  g('shaker', 'wood', 82, 'Shaker', 'shaker', -11, -0.3),
  g('maracas', 'wood', 70, 'Maracas', 'maracas', -6, -0.35, { alt: 98 }),
  g('cabasa', 'wood', 69, 'Cabasa', 'cabasa', -8, 0.4),
  g('clap', 'wood', 39, 'Clap', 'clap', -5, 0, { alt: 99 }),
  g('whistle', 'wood', 72, 'Whistle', 'whistle', -16, 0),

  g('timbaleHigh', 'drum', 65, 'Timbale สูง', 'timbale-high', -6, -0.3),
  g('timbaleLow', 'drum', 66, 'Timbale ต่ำ', 'timbale-low', -6, -0.2),
  g('congaHigh', 'drum', 63, 'Conga สูง', 'conga-high', -3, 0.25, { alt: 100, also: 'Conga' }),
  g('congaLow', 'drum', 64, 'Conga ต่ำ', 'conga-low', -3, 0.35),
  g('bongoHigh', 'drum', 60, 'Bongo สูง', 'bongo-high', -3, -0.25),
  g('bongoLow', 'drum', 61, 'Bongo ต่ำ', 'bongo-low', -3, -0.35),
  g('taiko', 'drum', 87, 'Taiko', 'taiko', -2, 0),
  g('granCassa', 'drum', 86, 'Gran Cassa', 'gran-cassa', -2, 0),
];
const BY_ID = new Map(GEAR.map((x) => [x.id, x]));
export const gearDef = (id: string): GearDef | undefined => BY_ID.get(id);

/** the pad of a kit's own that a piece or a piece of gear is */
export function ownPad(kitId: string, id: string): PadDef | undefined {
  const def = BY_ID.get(id);
  return KITS[kitId]?.pads.find((p) => (def ? !p.piece && (p.name === def.pad.name || p.name === def.also) : p.piece === id));
}
/** The pad that `id` is on a kit: its own if it has one, else one that comes along with its sound. */
export function gearPad(kitId: string, id: string): PadDef | undefined {
  const own = ownPad(kitId, id);
  if (own) return own;
  const def = BY_ID.get(id);
  if (def) return KITS[kitId]?.pads.some((p) => p.note === def.pad.note) ? { ...def.pad, note: def.alt! } : def.pad;
  // the percussion set has no cymbals; the ones it is given are those of the first kit
  const p = KITS['kit-studio'].pads.find((x) => x.piece === (id as Piece));
  return p && !KITS[kitId]?.pads.some((x) => x.note === p.note) ? { ...p, home: `kit-studio:${p.note}` } : undefined;
}

const cache = new Map<string, DrumKit>();
/**
 * A kit with its gear. What was taken away stays in the list as `off`: notes that were recorded
 * with it still sound and keep their name, but it is no longer shown or played.
 */
export function kitOf(kitId: string, gear?: Gear): DrumKit {
  const base = KITS[kitId];
  if (!base || !gear || !Object.keys(gear).length) return base;
  const key = `${kitId} ${JSON.stringify(gear)}`;
  let kit = cache.get(key);
  if (!kit) {
    const pads = [...base.pads];
    for (const [id, on] of Object.entries(gear)) {
      const pad = gearPad(kitId, id);
      if (!pad) continue;
      const i = pads.findIndex((p) => p.note === pad.note);
      if (i < 0) pads.push(on ? pad : { ...pad, off: true });
      else if (!on) pads[i] = { ...pad, off: true };
    }
    kit = { ...base, pads };
    if (cache.size > 200) cache.clear();
    cache.set(key, kit);
  }
  return kit;
}

/* ---- what is drawn ---- */

/** the whole set, the nine pieces a small screen has room for, or plain pads */
export type KitView = 'full' | 'small' | 'pads';
const SMALL_SET = new Set<string>(['kick', 'snare', 'hatClosed', 'hatHalf', 'hatOpen', 'crash', 'ride', 'tomHigh', 'tomMid', 'tomFloor']);
/** more than this would leave too little room for a finger on each */
export const MAX_EXTRA = 12;

/** has this view a place for it, as long as nobody takes it away? */
export function hasPlace(kitId: string, id: string, view: KitView): boolean {
  if (!ownPad(kitId, id)) return false;
  if (view === 'pads' || kitId === 'kit-perc') return true;
  return !BY_ID.has(id) && (view === 'full' || SMALL_SET.has(id));
}
export const isOn = (kitId: string, gear: Gear | undefined, id: string, view: KitView): boolean => gear?.[id] ?? hasPlace(kitId, id, view);
/** the pieces that were added and stand around the set */
export const extrasOf = (kitId: string, gear: Gear | undefined, view: KitView): { id: string; pad: PadDef }[] =>
  Object.entries(gear ?? {}).flatMap(([id, on]) => {
    const pad = on && !hasPlace(kitId, id, view) ? gearPad(kitId, id) : undefined;
    return pad ? [{ id, pad }] : [];
  });
/** notes that have a place in the drawing; the rest of the kit is shown as small pads */
export function drawnNotes(kitId: string, gear: Gear | undefined, view: KitView): Set<number> {
  const out = new Set(extrasOf(kitId, gear, view).map((x) => x.pad.note));
  for (const p of kitOf(kitId, gear).pads)
    if (!p.off && !p.home && (kitId === 'kit-perc' || (p.piece && hasPlace(kitId, p.piece, view)))) out.add(p.note);
  return out;
}

/** put something on the set or take it away */
export function withGear(kitId: string, gear: Gear | undefined, id: string, on: boolean, view: KitView): Gear {
  const out = { ...gear };
  const place = hasPlace(kitId, id, view);
  if (on ? place : ownPad(kitId, id) && !place) delete out[id];
  else out[id] = on;
  return out;
}
/** the set as it comes; what was added is remembered as taken away, for the sake of notes that were recorded with it */
export const plainGear = (kitId: string, gear: Gear | undefined): Gear =>
  Object.fromEntries(Object.keys(gear ?? {}).flatMap((id) => (ownPad(kitId, id) ? [] : [[id, false] as const])));
