import { KITS, type DrumKit } from '@/audio/instruments/kits';
import { setSettings, useSettings } from '@/store/settings';

/** The pieces of a drum set. A key that was chosen for the snare plays the snare of every kit. */
export type Piece = 'kick' | 'snare' | 'hatClosed' | 'hatOpen' | 'crash' | 'ride' | 'tomHigh' | 'tomMid' | 'tomFloor';
export const PIECES: { id: Piece; name: string }[] = [
  { id: 'kick', name: 'Kick' },
  { id: 'snare', name: 'Snare' },
  { id: 'hatClosed', name: 'Hi-Hat Closed' },
  { id: 'hatOpen', name: 'Hi-Hat Open' },
  { id: 'crash', name: 'Crash' },
  { id: 'ride', name: 'Ride' },
  { id: 'tomHigh', name: 'High Tom' },
  { id: 'tomMid', name: 'Mid Tom' },
  { id: 'tomFloor', name: 'Floor Tom' },
];
const FIXED: Partial<Record<Piece, number>> = { kick: 36, snare: 38, hatClosed: 42, hatOpen: 46, crash: 49, ride: 51 };
const cache = new Map<string, Partial<Record<Piece, number>>>();
/** which note plays each piece in a kit; toms are told apart by their height */
export function piecesOf(kit: DrumKit): Partial<Record<Piece, number>> {
  let out = cache.get(kit.id);
  if (!out) {
    const has = (n: number): boolean => kit.pads.some((p) => p.note === n);
    out = {};
    for (const [k, n] of Object.entries(FIXED) as [Piece, number][]) if (has(n)) out[k] = n;
    const toms = kit.pads
      .filter((p) => /^Tom/.test(p.name))
      .map((p) => p.note)
      .sort((a, b) => b - a);
    if (toms.length >= 3) Object.assign(out, { tomHigh: toms[0], tomMid: toms[1], tomFloor: toms[toms.length - 1] });
    cache.set(kit.id, out);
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

/** keys in the order of the pads, unless somebody chose their own */
export const PAD_KEYS = [
  ...['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyO', 'KeyP'],
  ...['Semicolon', 'Quote'],
];
/** keys that can be chosen: everything that writes a character, without the ones that change octave and velocity */
export const canAssign = (code: string): boolean =>
  /^(Key[A-Z]|Digit\d|Numpad\d|Semicolon|Quote|Comma|Period|Slash|BracketLeft|BracketRight|Backslash|Minus|Equal|Backquote)$/.test(code) &&
  !['KeyZ', 'KeyX', 'KeyC', 'KeyV'].includes(code);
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
export function typedPad(kitId: string, code: string): number | null {
  const kit = KITS[kitId];
  if (!kit) return null;
  for (const [note, k] of padKeyMap(kit, useSettings.getState().padKeys)) if (k === code) return note;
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
export function mappedMidi(kitId: string | null, pitch: number): number {
  const id = useSettings.getState().padNotes[pitch];
  const kit = kitId ? KITS[kitId] : undefined;
  return (id && kit && noteOf(kit, id)) || pitch;
}
