import { renderProject } from '@/audio/render/renderProject';
import { songEnd } from '@/model/clips';
import { createTrack } from '@/model/project';
import { barLength } from '@/model/time';
import type { Id, Track } from '@/model/types';
import { edit, findTrack, getProject } from '@/store/project';
import { dismiss, toast } from '@/store/toasts';
import { setUi } from '@/store/ui';
import { newAudioClip } from './actions/clips';
import { assetManager } from './assets';
import { getEngine } from './engine';

/** turn a track with its instrument and effects into an audio track, and mute the original */
export async function bounceTrack(id: Id): Promise<void> {
  const p = getProject();
  const t = findTrack(id);
  if (!p || !t) return;
  if (!t.clips.length && t.type !== 'instrument' && t.type !== 'drum') {
    toast('info', 'แทร็กนี้ยังไม่มีคลิป');
    return;
  }
  const note = toast('info', `กำลังแปลง “${t.name}” เป็นเสียง…`, { ms: 0 });
  try {
    await getEngine();
    const bar = barLength(p.timeSignature);
    const to = Math.max(
      bar,
      Math.ceil(
        songEnd({ bpm: p.bpm, tracks: p.tracks.filter((x) => x.id === id || (x.midiOut?.type === 'track' && x.midiOut.trackId === id)) }) /
          bar -
          1e-6,
      ) * bar,
    );
    const r = await renderProject({
      project: p,
      from: 0,
      to,
      tail: true,
      sampleRate: assetManager.sampleRate,
      soloTrack: id,
      loadBuffer: (a) => assetManager.load(a),
    });
    const buffer = new AudioBuffer({ length: r.channels[0].length, numberOfChannels: 2, sampleRate: r.sampleRate });
    r.channels.forEach((c, i) => buffer.copyToChannel(c, i));
    const name = `${t.name} (เสียง)`;
    const meta = await assetManager.addBuffer(buffer, { name, kind: 'render', projectId: p.id });
    let made: Track | null = null;
    edit('แปลงแทร็กเป็นเสียง', (d) => {
      const i = d.tracks.findIndex((x) => x.id === id);
      if (i < 0) return;
      const n = createTrack(d.tracks as Track[], { type: 'audio', name, color: t.color, clips: [newAudioClip(0, meta)] });
      made = n;
      d.tracks[i].mute = true;
      d.tracks[i].solo = false;
      d.tracks.splice(i + 1, 0, n);
    });
    if (made) setUi({ track: (made as Track).id, clips: [] });
    dismiss(note);
    toast('success', `แปลง “${t.name}” เป็นเสียงแล้ว แทร็กเดิมถูก Mute ไว้`);
  } catch {
    dismiss(note);
    toast('error', 'แปลงแทร็กเป็นเสียงไม่สำเร็จ ลองอีกครั้ง');
  }
}
