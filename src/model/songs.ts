import type { ClickAccent } from './click';
import { barLength, beatsToSeconds } from './time';
import { uid } from './id';
import { keyShort, pitchClassName } from './theory';
import type { Id, MusicalKey, TimeSignature } from './types';

/** The band's repertoire: songs with everything a rehearsal needs, and the setlists they are played in. */
export const SECTION_KINDS = ['intro', 'verse', 'prechorus', 'chorus', 'bridge', 'solo', 'outro'] as const;
export type SectionKind = (typeof SECTION_KINDS)[number];
export const SECTION_NAMES: Record<SectionKind, string> = {
  intro: 'Intro',
  verse: 'Verse',
  prechorus: 'Pre-Chorus',
  chorus: 'Chorus',
  bridge: 'Bridge',
  solo: 'Solo',
  outro: 'Outro',
};
export interface SongSection {
  id: Id;
  kind: SectionKind;
  name: string;
  bars: number;
  chords: string;
  note: string;
}
export interface SongFile {
  id: Id;
  name: string;
  kind: 'audio' | 'midi';
  assetId: Id;
  bytes: number;
}

/** everything about the click that can be stored with a song or as a preset */
export interface MetronomeSetup {
  sound: string;
  /** sound of the first beat; 'same' only makes it higher and louder */
  accentSound: string;
  volume: number;
  /** clicks per beat: 1–4 */
  subdivision: number;
  /** % */
  swing: number;
  /** one entry per beat, or empty for the usual accents of the time signature */
  accents: ClickAccent[];
  countInBars: number;
}

export const DIFFICULTY = ['ไม่ระบุ', 'ง่ายมาก', 'ง่าย', 'ปานกลาง', 'ยาก', 'ยากมาก'] as const;

export interface Song {
  id: Id;
  title: string;
  artist: string;
  album: string;
  genre: string;
  key: MusicalKey;
  bpm: number;
  timeSignature: TimeSignature;
  /** 0 = work it out from the sections */
  seconds: number;
  /** 0 unknown, 1–5 */
  difficulty: number;
  notes: string;
  /** how it is to be played: cues, sounds, who starts */
  playNotes: string;
  addedAt: number;
  updatedAt: number;
  sections: SongSection[];
  metronome?: MetronomeSetup;
  projectId?: Id;
  files: SongFile[];
}
export interface SetlistItem {
  id: Id;
  songId: Id;
  note: string;
}
export interface Setlist {
  id: Id;
  name: string;
  occasion: string;
  /** yyyy-mm-dd */
  date: string;
  venue: string;
  notes: string;
  items: SetlistItem[];
  createdAt: number;
  updatedAt: number;
}
export const OCCASIONS = [
  'Rehearsal',
  'Live Performance',
  'Concert',
  'Practice Session',
  'Original Songs',
  'Cover Songs',
  'งานแต่งงาน',
  'งานเลี้ยง',
] as const;

export const createSection = (kind: SectionKind, bars = 8, chords = ''): SongSection => ({
  id: uid(),
  kind,
  name: SECTION_NAMES[kind],
  bars,
  chords,
  note: '',
});
export function createSong(o: Partial<Song> = {}): Song {
  const now = Date.now();
  return {
    id: uid(),
    title: 'เพลงใหม่',
    artist: '',
    album: '',
    genre: '',
    key: { tonic: 0, mode: 'major' },
    bpm: 120,
    timeSignature: { beats: 4, unit: 4 },
    seconds: 0,
    difficulty: 0,
    notes: '',
    playNotes: '',
    addedAt: now,
    updatedAt: now,
    sections: [],
    files: [],
    ...o,
  };
}
export function createSetlist(o: Partial<Setlist> = {}): Setlist {
  const now = Date.now();
  return {
    id: uid(),
    name: 'เซตลิสต์ใหม่',
    occasion: 'Rehearsal',
    date: '',
    venue: '',
    notes: '',
    items: [],
    createdAt: now,
    updatedAt: now,
    ...o,
  };
}
export const createItem = (songId: Id, note = ''): SetlistItem => ({ id: uid(), songId, note });

export const sectionBars = (s: Pick<Song, 'sections'>): number => s.sections.reduce((n, x) => n + Math.max(0, x.bars), 0);
/** length of a song: as entered, else counted from its bars */
export function songSeconds(s: Pick<Song, 'seconds' | 'sections' | 'bpm' | 'timeSignature'>): number {
  return s.seconds > 0 ? s.seconds : beatsToSeconds(sectionBars(s) * barLength(s.timeSignature), s.bpm);
}
/** beat at which every section begins */
export function sectionStarts(s: Pick<Song, 'sections' | 'timeSignature'>): number[] {
  const bar = barLength(s.timeSignature);
  let at = 0;
  return s.sections.map((x) => {
    const b = at;
    at += Math.max(0, x.bars) * bar;
    return b;
  });
}
export const setlistSeconds = (l: Setlist, songs: Map<Id, Song>): number =>
  l.items.reduce((n, i) => {
    const s = songs.get(i.songId);
    return n + (s ? songSeconds(s) : 0);
  }, 0);

/** case, accents and spaces do not matter; every word must appear somewhere */
export function matchesSong(s: Song, query: string): boolean {
  const hay = `${s.title} ${s.artist} ${s.album} ${s.genre}`.toLocaleLowerCase();
  return query
    .toLocaleLowerCase()
    .split(/\s+/)
    .every((w) => hay.includes(w));
}
export const moveItem = <T>(list: readonly T[], from: number, to: number): T[] => {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
};

/** the parts of a song that can be used again for another one */
export type SongTemplate = Pick<Song, 'genre' | 'key' | 'bpm' | 'timeSignature' | 'sections' | 'metronome' | 'playNotes'>;
export const songTemplate = (s: Song): SongTemplate => ({
  genre: s.genre,
  key: s.key,
  bpm: s.bpm,
  timeSignature: s.timeSignature,
  sections: s.sections,
  metronome: s.metronome,
  playNotes: s.playNotes,
});
export const songFromTemplate = (t: SongTemplate, title: string): Song =>
  createSong({ ...t, title, sections: t.sections.map((x) => ({ ...x, id: uid() })) });
export type SetlistTemplate = Pick<Setlist, 'occasion' | 'venue' | 'notes' | 'items'>;
export const setlistTemplate = (l: Setlist): SetlistTemplate => ({ occasion: l.occasion, venue: l.venue, notes: l.notes, items: l.items });
export const setlistFromTemplate = (t: SetlistTemplate, name: string): Setlist =>
  createSetlist({ ...t, name, items: t.items.map((x) => ({ ...x, id: uid() })) });

const ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** move written chords by semitones: roots and basses change, everything else stays as it was typed */
export function transposeChords(text: string, by: number, flats: boolean): string {
  if (!by) return text;
  return text.replace(
    /(^|[\s|/(,–-])([A-G])([#b♯♭]?)(?=$|[\s|/),–-]|m(?![a-z]*[ก-๙])|maj|min|dim|aug|sus|add|M|\d|[°ø+(])/g,
    (_, before: string, root: string, sign: string) =>
      before + pitchClassName(ROOTS[root] + (sign === '#' || sign === '♯' ? 1 : sign ? -1 : 0) + by, flats),
  );
}
/** "3:45", "3.45" or "225" */
export function parseLength(text: string): number | null {
  const t = text.trim();
  if (!t) return 0;
  const m = /^(\d{1,3})[:.](\d{1,2})$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return /^\d{1,5}$/.test(t) ? Number(t) : null;
}
export const lengthText = (sec: number): string => {
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
};
/** the setlist as a message for the band's chat */
export function setlistText(l: Setlist, songs: Map<Id, Song>): string {
  const head = [l.name, [l.occasion, l.date, l.venue].filter(Boolean).join(' · '), l.notes].filter(Boolean);
  const rows = l.items.map((it, i) => {
    const s = songs.get(it.songId);
    if (!s) return `${i + 1}. (เพลงถูกลบไปแล้ว)`;
    const facts = [keyShort(s.key), `${s.bpm} BPM`, `${s.timeSignature.beats}/${s.timeSignature.unit}`];
    if (songSeconds(s)) facts.push(lengthText(songSeconds(s)));
    return `${i + 1}. ${s.title}${s.artist ? ` – ${s.artist}` : ''} (${facts.join(', ')})${it.note ? `\n   ${it.note}` : ''}`;
  });
  return [...head, '', ...rows, '', `รวม ${l.items.length} เพลง ${lengthText(setlistSeconds(l, songs))}`].join('\n');
}
/** sections of a song from the markers of its project */
export function sectionsFromMarkers(markers: readonly { beat: number; name: string }[], end: number, ts: TimeSignature): SongSection[] {
  const bar = barLength(ts);
  const list = [...markers].sort((a, b) => a.beat - b.beat);
  return list.map((m, i) => {
    const plain = m.name.toLowerCase().replace(/[^a-z]/g, '');
    const kind = ([...SECTION_KINDS].sort((a, b) => b.length - a.length).find((k) => plain.startsWith(k)) ?? 'verse') as SectionKind;
    return {
      ...createSection(kind, Math.max(1, Math.round(((list[i + 1]?.beat ?? Math.max(end, m.beat + bar)) - m.beat) / bar))),
      name: m.name,
    };
  });
}
/** which part of the song is playing */
export function sectionAt(s: Pick<Song, 'sections' | 'timeSignature'>, beat: number): number {
  const starts = sectionStarts(s);
  let at = -1;
  starts.forEach((b, i) => {
    if (beat >= b - 1e-6 && s.sections[i].bars > 0) at = i;
  });
  return beat >= sectionBars(s) * barLength(s.timeSignature) ? -1 : at;
}
