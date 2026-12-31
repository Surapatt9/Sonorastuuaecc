import { DecodeError } from '@/audio/assets/assetManager';
import { PRESETS } from '@/audio/instruments/presets';
import { targetOf } from '@/audio/automation/targets';
import { insertBeats } from '@/model/automation';
import { uid } from '@/model/id';
import { clipFromNotes, curvePoints, readMidi, type ImportedMidi, type MidiCurve } from '@/model/midiFile';
import { createTrack } from '@/model/project';
import { barLength } from '@/model/time';
import type { AssetMeta, AutoLane, Id, Track } from '@/model/types';
import { getSample, sampleBuffer, sampleKey, type SampleDef } from '@/library/samples';
import { isQuotaError, storage } from '@/storage';
import { edit, getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { useUi } from '@/store/ui';
import { addClips, newAudioClip } from './actions/clips';
import { addTrack } from './actions/tracks';
import { assetManager } from './assets';
import { getEngine } from './engine';
import { refreshFiles } from './library';
import { position } from './transport';

export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.ogg,.oga,.opus,.m4a,.aac,.flac,.webm';
export const IMPORT_ACCEPT = `${AUDIO_ACCEPT},.mid,.midi`;
const isMidi = (f: File): boolean => /\.midi?$/i.test(f.name) || f.type === 'audio/midi';
const ext = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toUpperCase() ?? 'ไฟล์นี้';

export const warnType = (name: string): void => {
  toast('error', `เบราว์เซอร์นี้เปิดไฟล์ ${ext(name)} “${name}” ไม่ได้ แปลงเป็น WAV หรือ MP3 แล้วลองใหม่`);
};

/** read audio files into the project's library; reports files this browser cannot play */
export async function importAudio(files: File[]): Promise<AssetMeta[]> {
  // decode at the rate the engine plays at
  await getEngine().catch(() => null);
  const out: AssetMeta[] = [];
  for (const f of files) {
    try {
      out.push(await assetManager.addFile(f, f.name, getProject()?.id ?? null));
    } catch (e) {
      if (e instanceof DecodeError) warnType(f.name);
      else toast('error', isQuotaError(e) ? 'พื้นที่เก็บข้อมูลเต็ม ลบไฟล์เสียงที่ไม่ใช้แล้วลองใหม่' : `นำเข้า “${f.name}” ไม่สำเร็จ`);
    }
  }
  if (out.length) void refreshFiles();
  return out;
}

export interface DropPlace {
  trackId: Id | null;
  beat: number;
}

/** put audio on the timeline: onto the given audio track, or onto a new one */
export function placeAsset(
  a: Pick<AssetMeta, 'id' | 'name' | 'duration'>,
  at?: DropPlace,
  extra: { beats?: number; loop?: boolean } = {},
): void {
  const p = getProject();
  if (!p) return;
  const place = at ?? { trackId: useUi.getState().track, beat: position() };
  let track: Track | null | undefined = p.tracks.find((t) => t.id === place.trackId && t.type === 'audio');
  if (!track) track = addTrack({ type: 'audio', name: a.name.replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, 28) });
  if (!track) return;
  const clip = newAudioClip(Math.max(0, place.beat), a);
  if (extra.beats) clip.duration = (extra.beats * 60) / p.bpm;
  // loops can be pulled out to any length straight away
  if (extra.loop) clip.loop = { start: 0, length: Math.min(clip.duration, a.duration) };
  addClips(track.id, [clip], 'วางเสียงลง Timeline');
}

/** files dropped on the timeline or picked in a dialog; several audio files go below each other */
export async function importFiles(files: File[], at?: DropPlace): Promise<number> {
  if (!files.length || !getProject()) return 0;
  const place = at ?? { trackId: useUi.getState().track, beat: position() };
  const audio = files.filter((f) => !isMidi(f));
  let n = 0;
  for (const f of files.filter(isMidi)) if (await importMidi(f, place.beat)) n++;
  const metas = await importAudio(audio);
  metas.forEach((m, i) => placeAsset(m, { trackId: i === 0 ? place.trackId : null, beat: place.beat }));
  n += metas.length;
  if (n) toast('success', n > 1 ? `นำเข้าแล้ว ${n} ไฟล์` : `นำเข้า “${files[0].name}” แล้ว`);
  return n;
}

/** bends and controllers of a MIDI file, as far as the sound of the track has something for them to move */
function lanesOf(t: Track, curves: ImportedMidi['tracks'][number]['curves'], at: number): AutoLane[] | undefined {
  const lanes = (Object.entries(curves) as [MidiCurve, AutoLane['points']][]).flatMap(([k, points]): AutoLane[] => {
    const target = k === 'cutoff' || k === 'resonance' ? `inst:${k}` : k;
    const def = targetOf(t, target)?.def;
    return def ? [{ id: uid(), target, enabled: true, points: curvePoints(k, points, def) }] : [];
  });
  return lanes.length ? insertBeats(lanes, 0, at) : undefined;
}
/** notes of a MIDI file as new tracks; also used for the MIDI files of a song */
export function addMidi(m: ImportedMidi, beat: number, adopt: boolean): void {
  edit('นำเข้า MIDI', (d) => {
    // a MIDI file opened in an empty song sets its tempo, metre and key
    if (adopt) {
      if (m.bpm) d.bpm = m.bpm;
      if (m.timeSignature) d.timeSignature = m.timeSignature;
      if (m.key) d.key = m.key;
    }
    for (const x of m.tracks) {
      const preset = x.drum
        ? 'kit-studio'
        : (
            PRESETS.find((q) => q.engine !== 'drum' && q.program === x.program) ??
            PRESETS.find((q) => q.engine !== 'drum' && q.program >> 3 === x.program >> 3)
          )?.id;
      const clip = clipFromNotes(x.notes, barLength(d.timeSignature), x.name);
      clip.start = beat;
      const t = createTrack(d.tracks as Track[], { type: x.drum ? 'drum' : 'instrument', presetId: preset, name: x.name, clips: [clip] });
      const automation = lanesOf(t, x.curves, beat);
      d.tracks.push(automation ? { ...t, automation } : t);
    }
  });
}

async function importMidi(f: File, beat: number): Promise<boolean> {
  try {
    const m = readMidi(await f.arrayBuffer());
    const p = getProject();
    if (!p) return false;
    if (!m.tracks.length) {
      toast('warning', `“${f.name}” ไม่มีโน้ต`);
      return false;
    }
    const bar = barLength(p.timeSignature);
    const at = Math.floor(beat / bar) * bar;
    const empty = p.tracks.every((t) => !t.clips.length);
    addMidi(m, at, empty);
    return true;
  } catch {
    toast('error', `อ่านไฟล์ MIDI “${f.name}” ไม่ได้`);
    return false;
  }
}

/** library samples become ordinary audio files of the project; adding one twice stores it once */
export async function addSample(s: SampleDef, at?: DropPlace): Promise<void> {
  const p = getProject();
  if (!p) return;
  const ctx = { bpm: p.bpm, key: p.key, timeSignature: p.timeSignature };
  const id = sampleKey(s, ctx);
  try {
    await getEngine().catch(() => null);
    const known = await (await storage()).assets.meta(id).catch(() => null);
    const meta =
      known ?? (await assetManager.addBuffer(await sampleBuffer(s, ctx), { id, name: s.name, kind: 'library', projectId: p.id }));
    if (known) await assetManager.load(id);
    placeAsset(meta, at, { beats: s.beats, loop: s.loop });
    void refreshFiles();
  } catch {
    toast('error', `สร้างเสียง “${s.name}” ไม่สำเร็จ ลองอีกครั้ง`);
  }
}
export const addSampleById = (id: string, at?: DropPlace): Promise<void> => {
  const s = getSample(id);
  return s ? addSample(s, at) : Promise.resolve();
};
