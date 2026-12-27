import { encode } from '@/audio/render/encodeClient';
import { renderProject } from '@/audio/render/renderProject';
import { uid } from '@/model/id';
import { writeMidi } from '@/model/midiFile';
import type { Id, MidiClip, Track } from '@/model/types';
import type { PatternData } from '@/model/userPresets';
import { getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { updateClips } from './actions/clips';
import { assetManager } from './assets';
import { getEngine } from './engine';
import { midiInfo } from './exporter';
import { safeName, saveFile, saveProblem } from './files';

/** the part of a clip that repeats, as a pattern that belongs to no song */
export function patternOf(c: MidiClip, grid?: string): PatternData {
  const from = c.loop ? c.loop.start : c.offset;
  const length = c.loop ? c.loop.length : c.length;
  return {
    length,
    swing: c.swing ?? 0,
    grid,
    notes: c.notes
      .filter((n) => n.start >= from - 1e-6 && n.start < from + length - 1e-6)
      .map(({ pitch, start, duration, velocity }) => ({ pitch, start: Math.max(0, start - from), duration, velocity })),
  };
}
export function applyPattern(id: Id, d: PatternData, name: string): void {
  updateClips(
    [id],
    (c) =>
      c.kind === 'midi'
        ? {
            ...c,
            swing: d.swing,
            offset: 0,
            notes: d.notes.map((n) => ({ ...n, id: uid() })),
            loop: { start: 0, length: d.length },
            length: Math.max(c.length, d.length),
          }
        : c,
    `ใช้แพตเทิร์น ${name}`,
  );
}

/** one pass of a pattern on its own, with the sound and the effects of its track */
export async function exportPattern(track: Track, c: MidiClip, format: 'midi' | 'wav' | 'mp3'): Promise<void> {
  const song = getProject();
  if (!song) return;
  const from = c.loop ? c.loop.start : c.offset;
  const length = c.loop ? c.loop.length : c.length;
  const only: Track = { ...track, mute: false, solo: false, clips: [{ ...c, start: 0, offset: from, length, loop: null }] };
  delete only.automation;
  const p = { ...song, tracks: [only], markers: [] };
  const name = safeName(`${song.name} ${c.name}`);
  try {
    let blob: Blob;
    if (format === 'midi')
      blob = new Blob([writeMidi(p, { from: 0, to: length, describe: midiInfo(p) }) as Uint8Array<ArrayBuffer>], { type: 'audio/midi' });
    else {
      toast('info', 'กำลังสร้างไฟล์เสียงของแพตเทิร์น…');
      await getEngine().catch(() => null);
      const rate = assetManager.sampleRate;
      const r = await renderProject({
        project: p,
        from: 0,
        to: length,
        tail: true,
        sampleRate: rate,
        loadBuffer: (id) => assetManager.load(id),
      });
      const e = await encode({
        channels: r.channels,
        sampleRate: rate,
        format,
        targetRate: 44100,
        bitDepth: 24,
        kbps: 320,
        mono: false,
        normalize: 'peak',
        tags: { title: c.name, bpm: p.bpm },
      });
      blob = new Blob([e.data], { type: e.mime });
    }
    const saved = await saveFile(blob, `${name}.${format === 'midi' ? 'mid' : format}`);
    const problem = saveProblem(saved);
    if (saved.ok) toast('success', `บันทึก ${saved.name} แล้ว`);
    else if (problem) toast('error', problem);
  } catch {
    toast('error', 'ส่งออกแพตเทิร์นไม่สำเร็จ ลองอีกครั้ง');
  }
}
