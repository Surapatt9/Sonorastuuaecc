import { type DrumKit, type Piece } from '@/audio/instruments/kits';
import { setSettings, useSettings } from '@/store/settings';

export type { Piece };
/** The pieces of a drum set. A key that was chosen for the snare plays the snare of every kit. */
export const PIECES: { id: Piece; name: string }[] = [
  { id: 'kick', name: 'Kick' },
  { id: 'snare', name: 'Snare' },
  { id: 'sideStick', name: 'Side Stick' },
  { id: 'tomHigh', name: 'High Tom' },
  { id: 'tomMid', name: 'Mid Tom' },
  { id: 'tomLow', name: 'Low Tom' },
  { id: 'tomFloor', name: 'Floor Tom' },
  { id: 'kickE', name: 'Electronic Kick' },
  { id: 'snareE', name: 'Electronic Snare' },
  { id: 'hatClosed', name: 'Hi-Hat Closed' },
  { id: 'hatHalf', name: 'Hi-Hat Half Open' },
  { id: 'hatOpen', name: 'Hi-Hat Open' },
  { id: 'hatPedal', name: 'Hi-Hat Pedal' },
  { id: 'crash', name: 'Crash 16"' },
  { id: 'crash18', name: 'Crash 18"' },
  { id: 'crash20', name: 'Crash 20"' },
  { id: 'ride', name: 'Ride' },
  { id: 'rideBell', name: 'Ride Bell' },
  { id: 'splash', name: 'Splash' },
  { id: 'china', name: 'China' },
  { id: 'stack', name: 'Stack' },
  { id: 'sizzle', name: 'Sizzle' },
];
export const PIECE_NAME = Object.fromEntries(PIECES.map((p) => [p.id, p.name])) as Record<Piece, string>;
const cache = new WeakMap<DrumKit, Partial<Record<Piece, number>>>();
/** which note plays each piece in a kit */
export function piecesOf(kit: DrumKit): Partial<Record<Piece, number>> {
  let out = cache.get(kit);
  if (!out) {
    out = {};
    for (const p of kit.pads) if (p.piece) out[p.piece] = p.note;
    cache.set(kit, out);
  }
  return out;
}
/** name a pad goes by in the settings: its piece, or its note for everything else */
export function padId(kit: DrumKit, note: number): string {
  for (const [k, n] of Object.entries(piecesOf(kit))) if (n === note) return k;
  return `n${note}`;
}
export function noteOf(kit: DrumKit, id: string): number | null {
  if (/^n\d+$/.test(id)) return kit.pads.some((p) => p.note === Number(id.slice(1))) ? Number(id.slice(1)) : null;
  return piecesOf(kit)[id as Piece] ?? null;
}

/** keys in the order of the pads, unless somebody chose their own; R is left out because it records */
export const PAD_KEYS = [
  ...['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyO', 'KeyP'],
  ...['Semicolon', 'Quote', 'Backslash', 'KeyQ', 'KeyI', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'BracketLeft', 'BracketRight'],
  ...['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'],
];
/** keys that can be chosen: everything that writes a character, without the ones that change octave and velocity, or record */
export const canAssign = (code: string, /** where those play notes as well */ all = false): boolean =>
  /^(Key[A-Z]|Digit\d|Numpad\d|Semicolon|Quote|Comma|Period|Slash|BracketLeft|BracketRight|Backslash|Minus|Equal|Backquote)$/.test(code) &&
  (all || !RESERVED[code]);
/** what a key that cannot be chosen does already */
const RESERVED: Record<string, string> = { KeyZ: 'ลด Octave', KeyX: 'เพิ่ม Octave', KeyC: 'ลด Velocity', KeyV: 'เพิ่ม Velocity', KeyR: 'บันทึก' };
export const whyNot = (code: string): string => (RESERVED[code] ? `ปุ่ม ${keyLetter(code)} ใช้${RESERVED[code]}อยู่ เลือกปุ่มอื่น` : '');
const SYMBOL: Record<string, string> = {
  Semicolon: ';',
  Quote: '’',
  Comma: ',',
  Period: '.',
  Slash: '/',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Minus: '−',
  Equal: '=',
  Backquote: '`',
};
export const keyLetter = (code: string): string => SYMBOL[code] ?? code.replace(/^(Key|Digit)/, '').replace('Numpad', 'Num ');

/** note → key of every pad in a kit */
export function padKeyMap(kit: DrumKit, chosen: Record<string, string>): Map<number, string> {
  const out = new Map<number, string>();
  for (const p of kit.pads) {
    const own = chosen[padId(kit, p.note)];
    if (own) out.set(p.note, own);
  }
  const taken = new Set(out.values());
  const rest = PAD_KEYS.filter((k) => !taken.has(k));
  // a pad keeps the key of its place as long as nobody else took it
  kit.pads.forEach((p, i) => {
    if (out.has(p.note) || !PAD_KEYS[i] || taken.has(PAD_KEYS[i])) return;
    out.set(p.note, PAD_KEYS[i]);
  });
  const used = new Set(out.values());
  const spare = rest.filter((k) => !used.has(k));
  for (const p of kit.pads)
    if (!out.has(p.note)) {
      const k = spare.shift();
      if (k) out.set(p.note, k);
    }
  return out;
}
export function typedPad(kit: DrumKit, code: string): number | null {
  for (const [note, k] of padKeyMap(kit, useSettings.getState().padKeys))
    if (k === code) return kit.pads.some((p) => p.note === note && !p.off) ? note : null;
  return null;
}
export function assignKey(id: string, code: string): void {
  const next = Object.fromEntries(Object.entries(useSettings.getState().padKeys).filter(([k, c]) => c !== code && k !== id));
  setSettings({ padKeys: { ...next, [id]: code } });
}
export const resetPadKeys = (): void => setSettings({ padKeys: {}, padNotes: {} });

/** pads of a MIDI device can be sent to any drum */
export function assignMidi(id: string, pitch: number): void {
  const next = Object.fromEntries(Object.entries(useSettings.getState().padNotes).filter(([, x]) => x !== id));
  setSettings({ padNotes: { ...next, [pitch]: id } });
}
export function mappedMidi(kit: DrumKit | null, pitch: number): number {
  const id = useSettings.getState().padNotes[pitch];
  return (id && kit && noteOf(kit, id)) || pitch;
}
