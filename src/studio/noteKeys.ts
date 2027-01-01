import { useMemo } from 'react';
import { degreeToPitch, diatonicChords } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';

/** how the computer keyboard is laid over the notes; key positions, not letters, so the Thai layout works too */
export type KeyLayout = 'row' | 'piano' | 'scale' | 'chords';
export const KEY_LAYOUTS: { id: KeyLayout; label: string; about: string }[] = [
  { id: 'row', label: 'แถวเดียว', about: 'แบบเดิม แถว A เป็นคีย์ขาว แถวบนเป็นคีย์ดำ ปุ่มที่เหลือเป็นคีย์ลัด' },
  { id: 'piano', label: 'เปียโน 2 มือ', about: 'สองแถวเหมือนคีย์บอร์ด 2 ชั้น มือซ้ายเล่นเสียงต่ำ มือขวาเล่นทำนอง รวม 32 โน้ต' },
  { id: 'scale', label: 'ตามคีย์เพลง', about: 'ทุกปุ่มเป็นโน้ตในคีย์ของเพลง กดปุ่มไหนก็เข้ากัน สามแถวไล่จากต่ำไปสูง' },
  { id: 'chords', label: 'คอร์ด + ทำนอง', about: 'แถวล่างเล่นคอร์ดทั้งคอร์ดด้วยปุ่มเดียว แถวเลขเป็นคอร์ดเซเวนธ์ สองแถวกลางเล่นทำนองในคีย์เดียวกัน' },
];
/** what a key plays, in semitones above the C of the chosen octave */
export interface KeyNotes {
  code: string;
  offsets: number[];
  /** for a whole chord */
  chord?: string;
}

const letters = (s: string): string[] => [...s].map((c) => `Key${c}`);
/** the rows of a computer keyboard, as they lie on the table */
export const KEY_ROWS = [
  ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal'],
  [...letters('QWERTYUIOP'), 'BracketLeft', 'BracketRight'],
  [...letters('ASDFGHJKL'), 'Semicolon', 'Quote'],
  [...letters('ZXCVBNM'), 'Comma', 'Period', 'Slash'],
];
const [DIGITS, UPPER, HOME, LOWER] = KEY_ROWS;
/** one octave and a half in the two rows in the middle */
export const NOTE_KEYS = [
  ...['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK'],
  ...['KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'],
];
const RIGHT = [
  ...['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU'],
  ...['KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP', 'BracketLeft', 'Equal', 'BracketRight'],
];
const LEFT = [
  ...['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM'],
  ...['Comma', 'KeyL', 'Period', 'Semicolon', 'Slash'],
];
/** how far from the first key of the octave a note may be put on a key */
export const NOTE_RANGE = [-12, 36] as const;

const one = (codes: string[], from: (i: number) => number): KeyNotes[] => codes.map((code, i) => ({ code, offsets: [from(i)] }));
function usual(layout: KeyLayout, key: MusicalKey): KeyNotes[] {
  if (layout === 'row') return one(NOTE_KEYS, (i) => i);
  if (layout === 'piano') return [...one(RIGHT, (i) => i), ...one(LEFT, (i) => i - 12)];
  const step = (d: number): number => degreeToPitch(d, key, 60) - 60;
  const tune = [...one(HOME, step), ...one(UPPER, (i) => step(i + 7))];
  if (layout === 'scale') return [...tune, ...one(LOWER, (i) => step(i - 7))];
  const chords = (codes: string[], seventh: boolean): KeyNotes[] =>
    diatonicChords(key, seventh).map((c, i) => ({ code: codes[i], chord: c.name, offsets: c.pitches.map((p) => p - 60) }));
  return [...tune, ...chords(LOWER, false), ...chords(DIGITS, true)];
}

/* ---- keys that were chosen by hand; every layout has its own, those of the first one carry no name ---- */

const mark = (layout: KeyLayout): string => (layout === 'row' ? '' : `${layout}:`);
const belongs = (k: string, layout: KeyLayout): boolean => (layout === 'row' ? !k.includes(':') : k.startsWith(mark(layout)));
export const hasOwnKeys = (chosen: Record<string, string>, layout: KeyLayout): boolean =>
  Object.keys(chosen).some((k) => belongs(k, layout));

const cache = new WeakMap<Record<string, string>, Map<string, KeyNotes[]>>();
const MAJOR: MusicalKey = { tonic: 0, mode: 'major' };
/** every key that plays, and what */
export function notesOfKeys(chosen: Record<string, string>, layout: KeyLayout = 'row', key: MusicalKey = MAJOR): KeyNotes[] {
  let mine = cache.get(chosen);
  if (!mine) cache.set(chosen, (mine = new Map()));
  const id = `${layout}.${key.tonic}.${key.mode}`;
  let out = mine.get(id);
  if (out) return out;
  const own = Object.entries(chosen)
    .filter(([k]) => belongs(k, layout))
    .map(([k, code]): KeyNotes => ({ code, offsets: [Number(k.slice(mark(layout).length))] }));
  const taken = new Set(own.map((x) => x.code));
  const moved = new Set(own.map((x) => x.offsets[0]));
  // a note keeps its usual key as long as nobody else took it
  out = [...own, ...usual(layout, key).filter((x) => !taken.has(x.code) && (x.chord || !moved.has(x.offsets[0])))];
  mine.set(id, out);
  return out;
}
/** semitones above the C of the chosen octave → the key to show on that note */
export function noteKeyMap(chosen: Record<string, string>, layout: KeyLayout = 'row', key: MusicalKey = MAJOR): Map<number, string> {
  const out = new Map<number, string>();
  for (const x of notesOfKeys(chosen, layout, key)) if (!x.chord && !out.has(x.offsets[0])) out.set(x.offsets[0], x.code);
  return out;
}

const songKey = (): MusicalKey => useProject.getState().project?.key ?? useSettings.getState().freeKey;
/** the key of the song, or the one that was set without a song */
const useSongKey = (): MusicalKey => {
  const song = useProject((s) => s.project?.key);
  const free = useSettings((s) => s.freeKey);
  return song ?? free;
};
export const useKeyNotes = (): KeyNotes[] =>
  notesOfKeys(
    useSettings((s) => s.noteKeys),
    useSettings((s) => s.keyLayout),
    useSongKey(),
  );
export function useNoteKeys(): Map<number, string> {
  const [chosen, layout, key] = [useSettings((s) => s.noteKeys), useSettings((s) => s.keyLayout), useSongKey()];
  return useMemo(() => noteKeyMap(chosen, layout, key), [chosen, layout, key]);
}
export function typedNotes(code: string): number[] {
  const { noteKeys, keyLayout } = useSettings.getState();
  return notesOfKeys(noteKeys, keyLayout, songKey()).find((x) => x.code === code)?.offsets ?? [];
}
/** Z X C V and R play notes in every layout but the first: there the arrows change the octave, and Shift R records */
export const allKeysPlay = (): boolean => useSettings.getState().keyLayout !== 'row';

export function assignNoteKey(offset: number, code: string): void {
  const { noteKeys, keyLayout } = useSettings.getState();
  const id = `${mark(keyLayout)}${offset}`;
  const rest = Object.entries(noteKeys).filter(([k, c]) => !belongs(k, keyLayout) || (c !== code && k !== id));
  setSettings({ noteKeys: { ...Object.fromEntries(rest), [id]: code } });
}
export function resetNoteKeys(): void {
  const { noteKeys, keyLayout } = useSettings.getState();
  setSettings({ noteKeys: Object.fromEntries(Object.entries(noteKeys).filter(([k]) => !belongs(k, keyLayout))) });
}
