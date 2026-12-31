import { create } from 'zustand';
import { assetIdsOf } from '@/model/clips';
import { filesOf } from '@/model/mastering';
import { uid } from '@/model/id';
import { createProject, migrate, uniqueName, type NewProject } from '@/model/project';
import type { Id, Project } from '@/model/types';
import { isQuotaError, keepStorage, storage, type ProjectSummary } from '@/storage';
import { getProject, loadProject, useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { resetUi, setUi } from '@/store/ui';
import { assetManager } from './assets';
import { engineNow } from './engine';
import { beforePermission, returnToMicrophone, stopRecording, useRecording } from './recording';

/* ---- list of projects for the dashboard ---- */

interface Library {
  list: ProjectSummary[] | null;
  volatile: boolean;
}
export const useProjects = create<Library>(() => ({ list: null, volatile: false }));
export async function refreshProjects(): Promise<void> {
  const s = await storage();
  try {
    useProjects.setState({ list: await s.projects.list(), volatile: s.kind === 'memory' });
  } catch {
    useProjects.setState({ list: [] });
    toast('error', 'อ่านรายการโปรเจกต์ไม่สำเร็จ ลองโหลดหน้านี้ใหม่');
  }
}

/* ---- autosave ---- */

const DELAY = 700;
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | null = null;
let complained = false;

async function saveNow(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  if (running) await running;
  const p = getProject();
  if (!p || useProject.getState().save === 'saved') return;
  useProject.setState({ save: 'saving' });
  running = (async () => {
    try {
      await (await storage()).projects.put(p);
      complained = false;
      if (getProject() === p) useProject.setState({ save: 'saved' });
      else {
        useProject.setState({ save: 'dirty' });
        schedule();
      }
      keepStorage();
    } catch (e) {
      useProject.setState({ save: 'error' });
      if (!complained) {
        complained = true;
        toast('error', isQuotaError(e) ? 'พื้นที่เก็บข้อมูลเต็ม บันทึกโปรเจกต์ไม่ได้ ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่' : 'บันทึกโปรเจกต์ไม่สำเร็จ', {
          action: {
            label: 'ลองอีกครั้ง',
            run: () => {
              useProject.setState({ save: 'dirty' });
              void saveNow();
            },
          },
          ms: 0,
        });
      }
    } finally {
      running = null;
    }
  })();
  await running;
}
function schedule(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void saveNow(), DELAY);
}
/** write pending changes now, e.g. before leaving a page */
export const flushSave = (): Promise<void> => saveNow();
/** asked for with the menu or Ctrl S: says how it went, also when nothing was left to save */
export async function saveByHand(): Promise<void> {
  complained = false;
  await saveNow();
  if (useProject.getState().save === 'error') return;
  if ((await storage()).kind === 'memory') toast('warning', 'เบราว์เซอร์นี้ไม่ยอมให้เก็บข้อมูล ดาวน์โหลดไฟล์โปรเจกต์ไว้ก่อนปิดหน้านี้');
  else toast('success', 'บันทึกโปรเจกต์แล้ว', { ms: 1800 });
}

let started = false;
export function startAutosave(): void {
  if (started) return;
  started = true;
  beforePermission(saveNow);
  useProject.subscribe((s, prev) => {
    if (s.project && s.project !== prev.project && s.save === 'dirty') schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void saveNow();
  });
  window.addEventListener('pagehide', () => void saveNow());
  window.addEventListener('beforeunload', (e) => {
    const r = useRecording.getState().status;
    if (r === 'recording' || r === 'saving') {
      e.preventDefault();
    }
  });
}

/* ---- opening and closing ---- */

let release: (() => void) | null = null;
/** warn when the same song is open in two tabs, where the last one to save would win */
function lock(id: Id): void {
  release?.();
  release = null;
  if (!navigator.locks) return;
  void navigator.locks
    .request(`sonora-${id}`, { ifAvailable: true }, (l) => {
      if (!l) {
        toast('warning', 'โปรเจกต์นี้เปิดอยู่ในอีกแท็บหนึ่ง แก้ไขทีละแท็บเพื่อไม่ให้บันทึกทับกัน', { ms: 9000 });
        return undefined;
      }
      return new Promise<void>((r) => {
        release = r;
      });
    })
    .catch(() => {});
}

export async function openProject(id: Id): Promise<'ok' | 'missing' | 'error'> {
  if (getProject()?.id === id) return 'ok';
  await closeProject();
  try {
    const raw = await (await storage()).projects.get(id);
    if (!raw) return 'missing';
    const p = migrate(raw);
    resetUi();
    loadProject(p);
    lock(id);
    remember(id);
    setUi({ track: p.tracks[0]?.id ?? null, effectsOf: p.tracks[0]?.id ?? null });
    returnToMicrophone(p);
    for (const a of assetIdsOf(p)) void assetManager.load(a).catch(() => {});
    return 'ok';
  } catch {
    return 'error';
  }
}
export async function closeProject(): Promise<void> {
  if (!getProject()) return;
  await stopRecording();
  engineNow()?.transport.stop(0);
  await saveNow();
  release?.();
  release = null;
  loadProject(null);
  resetUi();
  remember(null);
}
/** the pages around the studio have no song in their address: this tab remembers which one was open */
const OPEN = 'sonora.open';
function remember(id: Id | null): void {
  try {
    if (id) sessionStorage.setItem(OPEN, id);
    else sessionStorage.removeItem(OPEN);
  } catch {
    /* blocked: a reload starts without a song */
  }
}
export async function reopenProject(): Promise<void> {
  let id: string | null = null;
  try {
    id = sessionStorage.getItem(OPEN);
  } catch {
    /* blocked */
  }
  if (id && !getProject()) await openProject(id);
}

export async function newProject(o: NewProject = {}, build?: (p: Project) => Project): Promise<Id> {
  const taken = (useProjects.getState().list ?? []).map((p) => p.name);
  let p = createProject({ ...o, name: uniqueName(o.name?.trim() || 'เพลงใหม่', taken) });
  if (build) p = build(p);
  await (await storage()).projects.put(p);
  await refreshProjects();
  return p.id;
}

/* ---- managing projects ---- */

export async function renameProject(id: Id, name: string): Promise<void> {
  const s = await storage();
  const p = getProject()?.id === id ? getProject() : await s.projects.get(id);
  if (!p || !name.trim()) return;
  await s.projects.put({ ...p, name: name.trim(), updatedAt: Date.now() });
  await refreshProjects();
}
export async function duplicateProject(id: Id): Promise<void> {
  const s = await storage();
  const p = await s.projects.get(id);
  if (!p) return;
  const now = Date.now();
  await s.projects.put({
    ...p,
    id: uid(),
    // the song in the database stays linked to the original
    songId: undefined,
    songFiles: undefined,
    name: uniqueName(
      `${p.name} สำเนา`,
      (useProjects.getState().list ?? []).map((x) => x.name),
    ),
    createdAt: now,
    updatedAt: now,
  });
  await refreshProjects();
}
/** Remove a project; its audio files go a little later, so that the deletion can be taken back. */
export async function deleteProject(id: Id): Promise<void> {
  const s = await storage();
  const p = await s.projects.get(id);
  if (!p) return;
  await s.projects.remove(id);
  await refreshProjects();
  const wait = 8000;
  const purge = setTimeout(() => void purgeAssets([...filesOf(p)]), wait);
  toast('info', `ลบ “${p.name}” แล้ว`, {
    ms: wait,
    action: {
      label: 'เลิกทำ',
      run: () => {
        clearTimeout(purge);
        void s.projects.put(p).then(refreshProjects);
      },
    },
  });
}
/** delete files that no project and no song uses any more */
export async function purgeAssets(ids: Id[]): Promise<void> {
  const s = await storage();
  const [projects, songs] = await Promise.all([s.projects.list(), s.songs.list()]);
  const used = new Set([...projects.flatMap((p) => p.assets ?? []), ...songs.flatMap((x) => x.files.map((f) => f.assetId))]);
  const open = getProject();
  if (open) for (const a of filesOf(open)) used.add(a);
  for (const id of ids)
    if (!used.has(id)) {
      await s.assets.remove(id);
      assetManager.forget(id);
    }
}
