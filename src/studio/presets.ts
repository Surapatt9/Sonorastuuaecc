import { useMemo } from 'react';
import { create } from 'zustand';
import { uid } from '@/model/id';
import { uniqueName } from '@/model/project';
import type { Id, InstrumentState } from '@/model/types';
import { PRESET_KIND_NAMES, type AnyPreset, type PresetData, type PresetKind, type UserPreset } from '@/model/userPresets';
import { isQuotaError, storage } from '@/storage';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';

/** Everything the user saved to use again: sounds, kits, clicks, beats and templates. It belongs to no song, so every song can use it. */
export const usePresets = create<{ list: AnyPreset[] | null }>(() => ({ list: null }));
let loading: Promise<void> | null = null;
export function loadPresets(): Promise<void> {
  loading ??= storage()
    .then((s) => s.presets.list())
    .then((list) => usePresets.setState({ list }))
    .catch(() => {
      loading = null;
      usePresets.setState({ list: [] });
      toast('error', 'อ่านพรีเซ็ตที่บันทึกไว้ไม่สำเร็จ ลองโหลดหน้านี้ใหม่');
    });
  return loading;
}
const by = (a: AnyPreset, b: AnyPreset): number => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'th');
/** presets of one kind, favourites first */
export function useUserPresets<K extends PresetKind>(kind: K): UserPreset<K>[] {
  const list = usePresets((s) => s.list);
  return useMemo(() => (list ?? []).filter((p) => p.kind === kind).sort(by) as unknown as UserPreset<K>[], [list, kind]);
}
const now = (): AnyPreset[] => usePresets.getState().list ?? [];

/** a sound is saved, not the chords that were played with it */
function bare<K extends PresetKind>(kind: K, data: PresetData[K]): PresetData[K] {
  const copy = structuredClone(data);
  if (kind !== 'sound') return copy;
  const s = copy as InstrumentState;
  if (s.pad?.calm) Object.assign(s.params, s.pad.calm);
  delete s.pad;
  return copy;
}
async function store(p: AnyPreset): Promise<boolean> {
  try {
    await (await storage()).presets.put(p);
  } catch (e) {
    toast('error', isQuotaError(e) ? 'พื้นที่เก็บข้อมูลเต็ม บันทึกพรีเซ็ตไม่ได้' : 'บันทึกพรีเซ็ตไม่สำเร็จ ลองอีกครั้ง');
    return false;
  }
  usePresets.setState({ list: [...now().filter((x) => x.id !== p.id), p] });
  return true;
}
export async function savePreset<K extends PresetKind>(kind: K, name: string, category: string, data: PresetData[K]): Promise<Id | null> {
  await loadPresets();
  const at = Date.now();
  const p = {
    id: uid(),
    kind,
    name: uniqueName(
      name.trim() || PRESET_KIND_NAMES[kind],
      now()
        .filter((x) => x.kind === kind)
        .map((x) => x.name),
    ),
    category: category.trim(),
    favorite: false,
    createdAt: at,
    updatedAt: at,
    data: bare(kind, data),
  } as unknown as AnyPreset;
  if (!(await store(p))) return null;
  toast('success', `บันทึก “${p.name}” แล้ว ใช้ได้กับทุกเพลง`);
  return p.id;
}
export async function updatePreset(
  id: Id,
  patch: Partial<Pick<AnyPreset, 'name' | 'category' | 'favorite'>> & { data?: unknown },
): Promise<void> {
  const p = now().find((x) => x.id === id);
  if (!p) return;
  const clean = patch.data ? { ...patch, data: bare(p.kind, patch.data as PresetData[PresetKind]) } : patch;
  await store({ ...p, ...(structuredClone(clean) as object), updatedAt: Date.now() } as AnyPreset);
}
export async function copyPreset(id: Id): Promise<void> {
  const p = now().find((x) => x.id === id);
  if (p) await savePreset(p.kind, `${p.name} สำเนา`, p.category, p.data);
}
export async function removePreset(id: Id): Promise<void> {
  const p = now().find((x) => x.id === id);
  if (!p) return;
  try {
    await (await storage()).presets.remove(id);
  } catch {
    toast('error', 'ลบพรีเซ็ตไม่สำเร็จ ลองอีกครั้ง');
    return;
  }
  usePresets.setState({ list: now().filter((x) => x.id !== id) });
  toast('info', `ลบ “${p.name}” แล้ว`, { ms: 8000, action: { label: 'เลิกทำ', run: () => void store(p) } });
}

/* stars on the sounds that come with the app */
export const useFavorite = (id: string): boolean => useSettings((s) => s.favorites.includes(id));
export function toggleFavorite(id: string): void {
  const { favorites } = useSettings.getState();
  setSettings({ favorites: favorites.includes(id) ? favorites.filter((x) => x !== id) : [...favorites, id] });
}
