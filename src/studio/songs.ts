import { useMemo } from 'react';
import { create } from 'zustand';
import { uniqueName } from '@/model/project';
import { createItem, createSetlist, createSong, type Setlist, type Song } from '@/model/songs';
import type { Id } from '@/model/types';
import { uid } from '@/model/id';
import { isQuotaError, storage } from '@/storage';
import { toast } from '@/store/toasts';
import { purgeAssets } from './session';

/** The band's song library and its setlists. Every change is written a moment after it was made. */
interface Repertoire {
  songs: Song[] | null;
  setlists: Setlist[] | null;
  save: 'saved' | 'saving' | 'error';
}
export const useRepertoire = create<Repertoire>(() => ({ songs: null, setlists: null, save: 'saved' }));

type Kind = 'songs' | 'setlists';
const pending = new Map<Id, { kind: Kind; item: Song | Setlist }>();
let timer: ReturnType<typeof setTimeout> | undefined;
export async function flushRepertoire(): Promise<void> {
  clearTimeout(timer);
  if (!pending.size) return;
  const list = [...pending];
  pending.clear();
  try {
    const s = await storage();
    for (const [, { kind, item }] of list) await (kind === 'songs' ? s.songs.put(item as Song) : s.setlists.put(item as Setlist));
    if (!pending.size) useRepertoire.setState({ save: 'saved' });
  } catch (e) {
    for (const [id, x] of list) if (!pending.has(id)) pending.set(id, x);
    useRepertoire.setState({ save: 'error' });
    toast('error', isQuotaError(e) ? 'พื้นที่เก็บข้อมูลเต็ม บันทึกคลังเพลงไม่ได้ ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่' : 'บันทึกคลังเพลงไม่สำเร็จ', {
      action: { label: 'ลองใหม่', run: () => void flushRepertoire() },
    });
  }
}
function queue(kind: Kind, item: Song | Setlist): void {
  pending.set(item.id, { kind, item });
  useRepertoire.setState({ save: 'saving' });
  clearTimeout(timer);
  timer = setTimeout(() => void flushRepertoire(), 400);
}

let loading: Promise<void> | null = null;
async function read(): Promise<void> {
  const s = await storage();
  const [songs, setlists] = await Promise.all([s.songs.list(), s.setlists.list()]);
  // what was changed while reading is newer than what was read
  if (!pending.size) useRepertoire.setState({ songs, setlists });
}
export function loadRepertoire(): Promise<void> {
  loading ??= (async () => {
    await read();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void flushRepertoire();
      else if (!pending.size) void read().catch(() => {}); // another tab may have changed something
    });
    window.addEventListener('pagehide', () => void flushRepertoire());
  })().catch(() => {
    loading = null;
    useRepertoire.setState((s) => ({ songs: s.songs ?? [], setlists: s.setlists ?? [] }));
    toast('error', 'อ่านคลังเพลงไม่สำเร็จ ลองโหลดหน้านี้ใหม่');
  });
  return loading;
}

const songs = (): Song[] => useRepertoire.getState().songs ?? [];
const setlists = (): Setlist[] => useRepertoire.getState().setlists ?? [];
export const findSong = (id: Id | null | undefined): Song | undefined => songs().find((s) => s.id === id);
export const findSetlist = (id: Id | null | undefined): Setlist | undefined => setlists().find((s) => s.id === id);
export const useSong = (id: Id | null | undefined): Song | undefined => useRepertoire((s) => s.songs?.find((x) => x.id === id));
export const useSetlist = (id: Id | null | undefined): Setlist | undefined => useRepertoire((s) => s.setlists?.find((x) => x.id === id));
export function useSongMap(): Map<Id, Song> {
  const list = useRepertoire((s) => s.songs);
  return useMemo(() => new Map((list ?? []).map((s) => [s.id, s])), [list]);
}

/* ---- songs ---- */

function putSong(s: Song): void {
  useRepertoire.setState({ songs: [...songs().filter((x) => x.id !== s.id), s] });
  queue('songs', s);
}
export async function addSong(o: Partial<Song> = {}): Promise<Song> {
  await loadRepertoire();
  const s = createSong({ ...o, title: o.title?.trim() || 'เพลงใหม่' });
  putSong(s);
  return s;
}
export function updateSong(id: Id, patch: Partial<Song>): void {
  const s = findSong(id);
  if (!s) return;
  const next = { ...s, ...patch, updatedAt: Date.now() };
  useRepertoire.setState({ songs: songs().map((x) => (x.id === id ? next : x)) });
  queue('songs', next);
}
export async function copySong(id: Id): Promise<Song | null> {
  const s = findSong(id);
  if (!s) return null;
  const now = Date.now();
  // the copy gets a project of its own when it is opened for the first time
  const next: Song = {
    ...structuredClone(s),
    id: uid(),
    title: uniqueName(
      `${s.title} สำเนา`,
      songs().map((x) => x.title),
    ),
    projectId: undefined,
    addedAt: now,
    updatedAt: now,
  };
  putSong(next);
  return next;
}
export async function removeSong(id: Id): Promise<void> {
  const s = findSong(id);
  if (!s) return;
  pending.delete(id);
  const affected = setlists().filter((l) => l.items.some((i) => i.songId === id));
  useRepertoire.setState({ songs: songs().filter((x) => x.id !== id) });
  for (const l of affected) updateSetlist(l.id, { items: l.items.filter((i) => i.songId !== id) });
  await (await storage()).songs.remove(id);
  const wait = 8000;
  const purge = setTimeout(() => void purgeAssets(s.files.map((f) => f.assetId)), wait);
  toast('info', affected.length ? `ลบ “${s.title}” ออกจากคลังและ ${affected.length} เซตลิสต์แล้ว` : `ลบ “${s.title}” แล้ว`, {
    ms: wait,
    action: {
      label: 'เลิกทำ',
      run: () => {
        clearTimeout(purge);
        putSong(s);
        for (const l of affected) updateSetlist(l.id, { items: l.items });
      },
    },
  });
}

/* ---- setlists ---- */

function putSetlist(l: Setlist): void {
  useRepertoire.setState({ setlists: [...setlists().filter((x) => x.id !== l.id), l] });
  queue('setlists', l);
}
const freeName = (base: string): string =>
  uniqueName(
    base,
    setlists().map((x) => x.name),
  );
export async function addSetlist(o: Partial<Setlist> = {}): Promise<Setlist> {
  await loadRepertoire();
  const l = createSetlist({ ...o, name: freeName(o.name?.trim() || 'เซตลิสต์ใหม่') });
  putSetlist(l);
  return l;
}
export function updateSetlist(id: Id, patch: Partial<Setlist>): void {
  const l = findSetlist(id);
  if (!l) return;
  const next = { ...l, ...patch, updatedAt: Date.now() };
  useRepertoire.setState({ setlists: setlists().map((x) => (x.id === id ? next : x)) });
  queue('setlists', next);
}
export function copySetlist(id: Id): Setlist | null {
  const l = findSetlist(id);
  if (!l) return null;
  const now = Date.now();
  const next: Setlist = {
    ...structuredClone(l),
    id: uid(),
    name: freeName(`${l.name} สำเนา`),
    items: l.items.map((i) => ({ ...i, id: uid() })),
    createdAt: now,
    updatedAt: now,
  };
  putSetlist(next);
  return next;
}
export async function removeSetlist(id: Id): Promise<void> {
  const l = findSetlist(id);
  if (!l) return;
  pending.delete(id);
  useRepertoire.setState({ setlists: setlists().filter((x) => x.id !== id) });
  await (await storage()).setlists.remove(id);
  toast('info', `ลบเซตลิสต์ “${l.name}” แล้ว เพลงยังอยู่ในคลัง`, { ms: 8000, action: { label: 'เลิกทำ', run: () => putSetlist(l) } });
}
export function addToSetlist(id: Id, songIds: Id[], at?: number): void {
  const l = findSetlist(id);
  if (!l || !songIds.length) return;
  const items = [...l.items];
  items.splice(at ?? items.length, 0, ...songIds.map((s) => createItem(s)));
  updateSetlist(id, { items });
}
export function removeFromSetlist(id: Id, item: Id): void {
  const l = findSetlist(id);
  const i = l?.items.findIndex((x) => x.id === item) ?? -1;
  if (!l || i < 0) return;
  const gone = l.items[i];
  updateSetlist(id, { items: l.items.filter((x) => x.id !== item) });
  toast('info', `เอา “${findSong(gone.songId)?.title ?? 'เพลง'}” ออกจากเซตลิสต์แล้ว`, {
    action: {
      label: 'เลิกทำ',
      run: () => {
        const now = findSetlist(id);
        if (now) updateSetlist(id, { items: [...now.items.slice(0, i), gone, ...now.items.slice(i)] });
      },
    },
  });
}
export const setItemNote = (id: Id, item: Id, note: string): void => {
  const l = findSetlist(id);
  if (l) updateSetlist(id, { items: l.items.map((x) => (x.id === item ? { ...x, note } : x)) });
};
