import { setSettings, useSettings } from '@/store/settings';

/** the computer keyboard as a piano; key positions, not letters, so the Thai layout works too */
export const NOTE_KEYS = [
  ...['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK'],
  ...['KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'],
];
/** how far from the first key of the octave a note may be put on a key */
export const NOTE_RANGE = [-12, 36] as const;

const cache = new WeakMap<Record<string, string>, Map<number, string>>();
/** semitones above the C of the chosen octave → key */
export function noteKeyMap(chosen: Record<string, string>): Map<number, string> {
  let out = cache.get(chosen);
  if (out) return out;
  out = new Map(Object.entries(chosen).map(([k, code]) => [Number(k), code]));
  const taken = new Set(out.values());
  // a note keeps its usual key as long as nobody else took it
  NOTE_KEYS.forEach((code, i) => {
    if (!out!.has(i) && !taken.has(code)) out!.set(i, code);
  });
  cache.set(chosen, out);
  return out;
}
export function typedNote(code: string): number | null {
  for (const [i, k] of noteKeyMap(useSettings.getState().noteKeys)) if (k === code) return i;
  return null;
}
export function assignNoteKey(offset: number, code: string): void {
  const rest = Object.entries(useSettings.getState().noteKeys).filter(([k, c]) => c !== code && Number(k) !== offset);
  setSettings({ noteKeys: { ...Object.fromEntries(rest), [offset]: code } });
}
export const resetNoteKeys = (): void => setSettings({ noteKeys: {} });
