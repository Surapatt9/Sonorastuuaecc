import { create } from 'zustand';
import { assetIdsOf } from '@/model/clips';
import type { AssetMeta, Id } from '@/model/types';
import { storage } from '@/storage';
import { getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { assetManager } from './assets';

/** every audio file kept in this browser */
export const useFiles = create<{ list: AssetMeta[] | null }>(() => ({ list: null }));
export async function refreshFiles(): Promise<void> {
  try {
    // MIDI files of the song library are kept next to the sounds, but cannot be placed as one
    const list = (await (await storage()).assets.list()).filter((a) => a.mime !== 'audio/midi');
    useFiles.setState({ list: list.sort((a, b) => b.createdAt - a.createdAt) });
  } catch {
    useFiles.setState((s) => ({ list: s.list ?? [] }));
  }
}

/** delete a file unless a song still needs it */
export async function removeFile(a: AssetMeta): Promise<void> {
  const open = getProject();
  const s = await storage();
  const used =
    (open && assetIdsOf(open).has(a.id) ? open.name : null) ??
    (await s.projects.list()).find((p) => p.assets.includes(a.id) && p.id !== open?.id)?.name;
  const song = (await s.songs.list()).find((x) => x.files.some((f) => f.assetId === a.id))?.title;
  if (!used && song) {
    toast('warning', `“${a.name}” เป็นไฟล์อ้างอิงของ “${song}” ในคลังเพลง เอาออกจากเพลงนั้นก่อน`);
    return;
  }
  if (used) {
    toast('warning', `“${a.name}” ใช้อยู่ในเพลง “${used}” ลบคลิปที่ใช้ไฟล์นี้ก่อน`);
    return;
  }
  const data = await s.assets.data(a.id);
  await s.assets.remove(a.id);
  assetManager.forget(a.id);
  await refreshFiles();
  toast('info', `ลบ “${a.name}” แล้ว`, {
    ms: 8000,
    action: {
      label: 'เลิกทำ',
      run: () => {
        if (data) void s.assets.put(a, data).then(refreshFiles);
      },
    },
  });
}
export async function renameFile(id: Id, name: string): Promise<void> {
  const s = await storage();
  const m = await s.assets.meta(id);
  if (m) {
    await s.assets.update({ ...m, name });
    await refreshFiles();
  }
}

/** files that no song uses: left over from deleted clips and songs */
export async function unusedFiles(): Promise<AssetMeta[]> {
  const s = await storage();
  const used = new Set((await s.projects.list()).flatMap((p) => p.assets));
  for (const x of await s.songs.list()) for (const f of x.files) used.add(f.assetId);
  const open = getProject();
  if (open) for (const id of assetIdsOf(open)) used.add(id);
  return (await s.assets.list()).filter((a) => !used.has(a.id));
}
export async function removeUnused(): Promise<number> {
  const s = await storage();
  const list = await unusedFiles();
  for (const a of list) {
    await s.assets.remove(a.id);
    assetManager.forget(a.id);
  }
  await refreshFiles();
  return list.length;
}

export const formatBytes = (n: number): string =>
  n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`;
