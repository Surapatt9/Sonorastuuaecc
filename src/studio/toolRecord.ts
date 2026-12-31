import { getPreset } from '@/audio/instruments/presets';
import { uid } from '@/model/id';
import { createTrack } from '@/model/project';
import { barLength } from '@/model/time';
import type { Id, InstrumentState, MidiClip, Track } from '@/model/types';
import { edit, getProject, useProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';
import { addClips, newMidiClip } from './actions/clips';
import { setLoop } from './actions/project';
import { tempoNow } from './metronome';
import { startRecording, stopRecording, useRecording } from './recording';
import { go } from './route';
import { newProject, openProject } from './session';
import { ensureLiveTrack, isOwn } from './live';
import { trackFor, useFree, type SourceKind } from './sources';
import { play, seek } from './transport';

/** Playing needs no song, keeping it does: the first recording creates one at the tempo and in the key that were set. */
export async function ensureSong(name = 'เพลงใหม่'): Promise<boolean> {
  if (getProject()) return true;
  const { bpm, ts } = tempoNow();
  try {
    const id = await newProject({ name, bpm, timeSignature: ts, key: useSettings.getState().freeKey });
    return (await openProject(id)) === 'ok';
  } catch {
    toast('error', 'สร้างเพลงใหม่ไม่สำเร็จ พื้นที่เก็บข้อมูลของเบราว์เซอร์อาจเต็ม');
    return false;
  }
}
/** a new track with the sound exactly as it is set in the tool */
export function addToolTrack(kind: SourceKind, from?: InstrumentState): Track | null {
  const p = getProject();
  if (!p) return null;
  const state = structuredClone(from ?? useFree.getState()[kind]);
  const t = createTrack(p.tracks, {
    type: kind === 'drums' ? 'drum' : 'instrument',
    presetId: state.presetId,
    name: state.label ?? getPreset(state.presetId).name,
  });
  t.instrument = state;
  edit('เพิ่มแทร็ก', (d) => {
    d.tracks.push(t);
  });
  setUi({ track: t.id, effectsOf: t.id });
  return t;
}
/** the track a tool plays, made on the spot if the song has none */
export async function ensureTrack(kind: SourceKind): Promise<Track | null> {
  if (!(await ensureSong())) return null;
  const t = trackFor(kind, getProject(), useUi.getState().track) ?? addToolTrack(kind);
  if (t && useUi.getState().track !== t.id) setUi({ track: t.id, effectsOf: t.id });
  return t;
}

/** the record button of a tool */
export async function toggleToolRecord(kind: SourceKind | null): Promise<void> {
  const { status } = useRecording.getState();
  if (status === 'recording') {
    await stopRecording();
    return;
  }
  if (status !== 'idle') return;
  if (kind) {
    const t = await (isOwn(kind) ? ensureLiveTrack(kind) : ensureTrack(kind));
    if (!t) return;
    // only this instrument, whatever was armed in the studio
    setUi({ armed: useUi.getState().armed.includes(t.id) ? useUi.getState().armed : [] });
  } else if (!getProject()) return;
  await startRecording();
}

/** the newest clip of a track, for "edit what I just played" */
export const lastClip = (t: Track | null | undefined): MidiClip | null => {
  const list = (t?.clips ?? []).filter((c): c is MidiClip => c.kind === 'midi');
  const editing = useUi.getState().editing;
  return list.find((c) => c.id === editing) ?? list[list.length - 1] ?? null;
};
export function openInStudio(t: Track | null, view?: 'piano' | 'steps'): void {
  const p = getProject();
  if (!p) return;
  const c = lastClip(t);
  if (t) setUi({ track: t.id, effectsOf: t.id });
  if (view && c) setUi({ clips: [c.id], editing: c.id, panel: 'editor', midiView: view });
  go({ page: 'studio', id: p.id });
}

/* ---- drum patterns ---- */

/** an empty beat on the drum track, ready for the step sequencer */
export async function newPattern(
  bars: number,
  notes: Omit<MidiClip['notes'][number], 'id'>[] = [],
  o: { name?: string; swing?: number; length?: number } = {},
): Promise<MidiClip | null> {
  const t = await ensureTrack('drums');
  const p = getProject();
  if (!t || !p) return null;
  const length = o.length ?? bars * barLength(p.timeSignature);
  // after what is there already, on a bar line
  const bar = barLength(p.timeSignature);
  const end = Math.max(0, ...t.clips.map((c) => c.start + (c.kind === 'midi' ? c.length : 0)));
  const start = Math.max(0, Math.ceil(end / bar - 1e-6)) * bar;
  const clip: MidiClip = {
    ...newMidiClip(
      start,
      length,
      o.name ?? `Pattern ${t.clips.length + 1}`,
      notes.map((n) => ({ ...n, id: uid() })),
    ),
    ...(o.swing ? { swing: o.swing } : {}),
    loop: { start: 0, length },
  };
  addClips(t.id, [clip], 'สร้าง Pattern');
  return clip;
}
/** go round and round over one clip */
export async function loopClip(id: Id): Promise<void> {
  const c = useProject
    .getState()
    .project?.tracks.flatMap((t) => t.clips)
    .find((x) => x.id === id);
  if (c?.kind !== 'midi') return;
  setLoop(c.start, c.start + (c.loop?.length ?? c.length));
  await seek(c.start);
  await play();
}
