import { create } from 'zustand';
import { uid } from '@/model/id';
import { readMidi } from '@/model/midiFile';
import type { NewProject } from '@/model/project';
import { keyShort } from '@/model/theory';
import { sectionsFromMarkers, sectionStarts, type Song, type SongFile } from '@/model/songs';
import type { AssetMeta, Id, Project } from '@/model/types';
import { storage } from '@/storage';
import { edit, getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { setBpm, setKey, setTimeSignature } from './actions/project';
import { engineNow } from './engine';
import { addMidi, importAudio, placeAsset } from './importer';
import { applyMetronome } from './metronome';
import { useRecording } from './recording';
import { flushSave, newProject, openProject, refreshProjects } from './session';
import { addSong, findSetlist, findSong, loadRepertoire, updateSong } from './songs';

/** Songs of the library and the projects in the studio. A project is only ever added to by a song, never replaced. */

const markersOf = (s: Song): Project['markers'] =>
  sectionStarts(s).map((beat, i) => ({ id: uid(), beat, name: s.sections[i].name || s.sections[i].kind }));

/** put reference tracks and MIDI files of a song on the timeline of its project */
export async function bringFiles(files: SongFile[]): Promise<number> {
  const { assets } = await storage();
  let n = 0;
  for (const f of files) {
    try {
      if (f.kind === 'midi') {
        const blob = await assets.data(f.assetId);
        if (!blob) throw new Error('missing');
        addMidi(readMidi(await blob.arrayBuffer()), 0, false);
      } else {
        const meta = await assets.meta(f.assetId);
        if (!meta) throw new Error('missing');
        placeAsset({ ...meta, name: f.name }, { trackId: null, beat: 0 });
      }
      n++;
    } catch {
      toast('error', `เปิดไฟล์ “${f.name}” ของเพลงนี้ไม่ได้ เพิ่มไฟล์ใหม่อีกครั้งที่หน้าเพลง`);
    }
  }
  edit(
    'นำไฟล์ของเพลงเข้าโปรเจกต์',
    (d) => {
      d.songFiles = [...new Set([...(d.songFiles ?? []), ...files.map((f) => f.id)])];
    },
    { history: false },
  );
  return n;
}

let queue: Promise<unknown> = Promise.resolve();
let wanted = 0;
/**
 * Open the project of a song with its tempo, key, metre, click and files. A project that exists is opened as it was left;
 * the first time there is none, and one is made. Returns the project, or null if nothing was opened.
 */
export function openSong(songId: Id): Promise<Id | null> {
  const mine = ++wanted;
  const run = async (): Promise<Id | null> => {
    // somebody who pages through a setlist only wants the last song they stopped at
    if (mine !== wanted) return null;
    await loadRepertoire();
    const song = findSong(songId);
    if (!song) return null;
    if (useRecording.getState().status !== 'idle') {
      toast('warning', 'กำลังบันทึกอยู่ หยุดบันทึกก่อนแล้วค่อยเปลี่ยนเพลง');
      return null;
    }
    await flushSave();
    if (song.projectId) {
      const r = await openProject(song.projectId);
      if (r === 'error') {
        toast('error', `เปิดโปรเจกต์ของ “${song.title}” ไม่สำเร็จ ลองอีกครั้ง`);
        return null;
      }
      if (r === 'ok') {
        const p = getProject()!;
        if (p.songId !== song.id) edit('เชื่อมกับคลังเพลง', (d) => void (d.songId = song.id), { history: false });
        // nothing has been played yet, so the values of the library can simply be taken over
        if (p.tracks.every((t) => !t.clips.length) && differs(p, song).length) applySongValues(false);
        ready(song);
        return song.projectId;
      }
    }
    const o: NewProject = { name: song.title, bpm: song.bpm, key: song.key, timeSignature: song.timeSignature };
    const id = await newProject(o, (p) => ({ ...p, songId: song.id, markers: markersOf(song) }));
    updateSong(song.id, { projectId: id });
    if ((await openProject(id)) !== 'ok') return null;
    if (song.files.length) await bringFiles(song.files);
    ready(song);
    await flushSave();
    return id;
  };
  const next = queue.then(run).catch(() => {
    toast('error', 'เปิดเพลงไม่สำเร็จ พื้นที่เก็บข้อมูลอาจเต็ม');
    return null;
  });
  queue = next;
  return next;
}
function ready(song: Song): void {
  if (song.metronome) applyMetronome(song.metronome);
  const e = engineNow();
  // a click that was left running takes the tempo of the new song
  if (e?.click.running) e.click.start(song.bpm, song.timeSignature);
}

export type Difference = 'bpm' | 'key' | 'ts' | 'files';
/** what the library says about a song that its project does not (yet) */
export function differs(p: Project, s: Song): Difference[] {
  const out: Difference[] = [];
  if (Math.abs(p.bpm - s.bpm) > 0.005) out.push('bpm');
  if (p.key.tonic !== s.key.tonic || p.key.mode !== s.key.mode) out.push('key');
  if (p.timeSignature.beats !== s.timeSignature.beats || p.timeSignature.unit !== s.timeSignature.unit) out.push('ts');
  if (s.files.some((f) => !p.songFiles?.includes(f.id))) out.push('files');
  return out;
}
/** tempo, key and metre of the library go into the open project */
export function applySongValues(tell = true): void {
  const p = getProject();
  const s = findSong(p?.songId);
  if (!p || !s) return;
  const moved = p.key.tonic !== s.key.tonic && p.tracks.some((t) => t.clips.some((c) => c.kind === 'midi'));
  setTimeSignature(s.timeSignature);
  setBpm(s.bpm);
  setKey(s.key, true);
  if (tell) toast('success', moved ? `ใช้ค่าจากคลังเพลงแล้ว ย้ายโน้ตไปคีย์ ${keyShort(s.key)} ให้ด้วย` : 'ใช้ค่าจากคลังเพลงแล้ว');
}
export function keepProjectValues(): void {
  const p = getProject();
  if (!p?.songId) return;
  updateSong(p.songId, { bpm: p.bpm, key: p.key, timeSignature: p.timeSignature });
  toast('success', 'อัปเดต BPM คีย์ และ Time Signature ในคลังเพลงแล้ว');
}

/** a project that was begun in the studio gets its entry in the library */
export async function songFromProject(id: Id): Promise<Song | null> {
  await loadRepertoire();
  const known = findSong(getProject()?.id === id ? getProject()?.songId : undefined);
  if (known?.projectId === id) return known;
  if (getProject()?.id === id) await flushSave();
  const s = await storage();
  const p = await s.projects.get(id);
  if (!p) return null;
  const old = findSong(p.songId);
  if (old) return old;
  const sum = (await s.projects.list()).find((x) => x.id === id);
  const song = await addSong({
    title: p.name,
    bpm: p.bpm,
    key: p.key,
    timeSignature: p.timeSignature,
    seconds: Math.round(sum?.seconds ?? 0),
    sections: sectionsFromMarkers(p.markers, sum?.beats ?? 0, p.timeSignature),
    projectId: id,
  });
  await tie(id, song.id);
  return song;
}
/** note in the project which song it belongs to */
async function tie(project: Id, song: Id | undefined): Promise<void> {
  if (getProject()?.id === project) {
    edit(
      'เชื่อมกับคลังเพลง',
      (d) => {
        d.songId = song;
        if (!song) delete d.songFiles;
      },
      { history: false },
    );
    await flushSave();
    return;
  }
  const s = await storage();
  const p = await s.projects.get(project);
  if (p) await s.projects.put({ ...p, songId: song, songFiles: song ? p.songFiles : undefined });
}
/** choose which project belongs to a song; the project itself is not changed */
export async function linkProject(songId: Id, projectId: Id | null): Promise<void> {
  const song = findSong(songId);
  if (!song || song.projectId === projectId) return;
  if (song.projectId) await tie(song.projectId, undefined);
  updateSong(songId, { projectId: projectId ?? undefined });
  if (projectId) await tie(projectId, songId);
  await refreshProjects();
}

/** reference recordings and MIDI files are stored with the song */
export async function attachFiles(songId: Id, files: File[]): Promise<void> {
  const isMidi = (f: File): boolean => /\.midi?$/i.test(f.name) || f.type === 'audio/midi';
  const add: SongFile[] = [];
  const entry = (m: AssetMeta, kind: SongFile['kind']): SongFile => ({ id: uid(), name: m.name, kind, assetId: m.id, bytes: m.bytes });
  for (const f of files.filter(isMidi)) {
    try {
      const data = await f.arrayBuffer();
      const midi = readMidi(data);
      const notes = midi.tracks.reduce((n, t) => n + t.notes.length, 0);
      if (!notes) {
        toast('warning', `“${f.name}” ไม่มีโน้ต`);
        continue;
      }
      const m: AssetMeta = {
        id: uid(),
        name: f.name,
        kind: 'import',
        mime: 'audio/midi',
        sampleRate: 0,
        channels: 0,
        duration: 0,
        bytes: f.size,
        createdAt: Date.now(),
        projectId: null,
      };
      await (await storage()).assets.put(m, new Blob([data], { type: 'audio/midi' }));
      add.push(entry(m, 'midi'));
      const song = findSong(songId);
      if (song && midi.bpm && Math.abs(midi.bpm - song.bpm) > 0.5)
        toast('info', `“${f.name}” ใช้ ${Math.round(midi.bpm)} BPM`, {
          ms: 9000,
          action: {
            label: 'ใช้กับเพลงนี้',
            run: () =>
              updateSong(songId, {
                bpm: Math.round(midi.bpm! * 100) / 100,
                ...(midi.timeSignature ? { timeSignature: midi.timeSignature } : {}),
                ...(midi.key ? { key: midi.key } : {}),
              }),
          },
        });
    } catch {
      toast('error', `อ่านไฟล์ MIDI “${f.name}” ไม่ได้`);
    }
  }
  add.push(...(await importAudio(files.filter((f) => !isMidi(f)))).map((m) => entry(m, 'audio')));
  const song = findSong(songId);
  if (song && add.length) updateSong(songId, { files: [...song.files, ...add] });
}

/* ---- playing through a setlist ---- */

interface Stage {
  list: Id | null;
  item: Id | null;
  busy: boolean;
  /** items that have been left behind */
  played: Id[];
}
const KEY = 'sonora.stage';
const EMPTY: Stage = { list: null, item: null, busy: false, played: [] };
function restore(): Stage {
  try {
    return { ...EMPTY, ...(JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Partial<Stage>), busy: false };
  } catch {
    return EMPTY;
  }
}
export const useStage = create<Stage>(() => (typeof window === 'undefined' ? EMPTY : restore()));
useStage.subscribe((s) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ list: s.list, item: s.item, played: s.played }));
  } catch {
    /* blocked */
  }
});

/** make a song of a setlist the current one and open its project */
export async function stageGo(list: Id, item: Id): Promise<Id | null> {
  const l = findSetlist(list);
  const it = l?.items.find((x) => x.id === item);
  if (!l || !it) return null;
  if (useRecording.getState().status !== 'idle') {
    toast('warning', 'กำลังบันทึกอยู่ หยุดบันทึกก่อนแล้วค่อยเปลี่ยนเพลง');
    return null;
  }
  const s = useStage.getState();
  const same = s.list === list;
  const played = same ? s.played.filter((x) => x !== item) : [];
  if (same && s.item && s.item !== item) played.push(s.item);
  useStage.setState({ list, item, played, busy: true });
  const id = await openSong(it.songId);
  if (useStage.getState().item === item) useStage.setState({ busy: false });
  return id;
}
export function stageStep(d: 1 | -1): Promise<Id | null> {
  const { list, item } = useStage.getState();
  const l = findSetlist(list);
  const i = l?.items.findIndex((x) => x.id === item) ?? -1;
  const next = l?.items[i + d];
  return l && next ? stageGo(l.id, next.id) : Promise.resolve(null);
}
