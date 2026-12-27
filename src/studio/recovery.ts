import type { Clip, Id } from '@/model/types';
import { addRecording } from '@/model/recording';
import { storage, type JournalSession } from '@/storage';
import { edit, findTrack } from '@/store/project';
import { toast } from '@/store/toasts';
import { setUi } from '@/store/ui';
import { addTrack } from './actions/tracks';
import { assetManager } from './assets';
import { getEngine } from './engine';
import { recoverAudio } from './recording';
import { flushSave, newProject, openProject } from './session';

export async function dropRecording(s: JournalSession): Promise<void> {
  await (await storage()).journal.remove(s.id);
}

/** put a recording that was cut off back where it was being made; returns the project to open */
export async function restoreRecording(s: JournalSession): Promise<Id | null> {
  try {
    await getEngine().catch(() => null);
    const r = await recoverAudio(s);
    if (!r) {
      await dropRecording(s);
      toast('warning', 'ไม่มีเสียงที่กู้คืนได้ในรายการนี้');
      return null;
    }
    let id = s.projectId;
    if ((await openProject(id)) !== 'ok') {
      id = await newProject({ name: `กู้คืนจาก ${s.projectName}`, bpm: s.bpm });
      await openProject(id);
    }
    const name = `${s.trackName} (กู้คืน)`;
    const meta = await assetManager.addBuffer(r.buffer, { name, kind: 'recording', projectId: id });
    let track = findTrack(s.trackId);
    if (track?.type !== 'audio') track = addTrack({ type: 'audio', name: s.trackName }) ?? undefined;
    if (!track) return null;
    const target = track.id;
    let made: Clip | null = null;
    edit('กู้คืนเสียงที่อัด', (d) => {
      const t = d.tracks.find((x) => x.id === target);
      if (!t) return;
      const x = addRecording(
        t.clips as Clip[],
        [{ start: s.beat, offset: r.offset, duration: r.buffer.duration - r.offset }],
        meta.id,
        name,
        d.bpm,
      );
      if (x) {
        t.clips = x.clips;
        made = x.clip;
      }
    });
    await flushSave();
    await dropRecording(s);
    setUi({ track: target, clips: made ? [(made as Clip).id] : [] });
    toast('success', `กู้คืนเสียงของแทร็ก “${s.trackName}” แล้ว`);
    return id;
  } catch {
    toast('error', 'กู้คืนไม่สำเร็จ เสียงยังเก็บอยู่ ลองอีกครั้ง');
    return null;
  }
}
