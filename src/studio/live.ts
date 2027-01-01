import { liveInfo } from '@/model/live';
import type { AudioInputConfig, Id, LiveKind, Project, Track } from '@/model/types';
import { uniqueName } from '@/model/project';
import { create } from 'zustand';
import { edit, getProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { addTrack } from './actions/tracks';
import { setMicrophone } from './recording';
import { focusSource, kindOf, trackFor, tracksOf, type SourceKind } from './sources';
import { addToolTrack, ensureSong } from './toolRecord';

/**
 * Every instrument can be played on the screen or recorded from outside, with a microphone or an interface. What comes from
 * outside goes to an audio track that knows what it holds; it is recorded like every other audio track.
 */
export type Way = 'virtual' | 'own';

/** what may stand in front of the microphone on the page of an instrument; the first one is meant if nothing was said */
export const LIVE_OF: Record<SourceKind, LiveKind[]> = {
  keys: ['keys'],
  glass: ['keys'],
  pad: ['synth'],
  synth: ['synth'],
  drums: ['drums'],
  bass: ['bass'],
  guitar: ['guitar', 'ukulele', 'violin', 'strings'],
};
const VIRTUAL: Partial<Record<LiveKind, SourceKind>> = {
  guitar: 'guitar',
  ukulele: 'guitar',
  bass: 'bass',
  drums: 'drums',
  keys: 'keys',
  synth: 'synth',
};
/** is there something on the screen that plays the same? */
export const isLiveWay = (live: LiveKind | undefined): boolean => !!live && !!VIRTUAL[live];

export const isOwn = (kind: SourceKind | null): boolean => !!kind && useSettings.getState().ownTake.includes(kind);
export const useOwn = (kind: SourceKind | null): boolean => useSettings((s) => !!kind && s.ownTake.includes(kind));
export function setWay(kind: SourceKind, way: Way): void {
  const rest = useSettings.getState().ownTake.filter((k) => k !== kind);
  setSettings({ ownTake: way === 'own' ? [...rest, kind] : rest });
}

/** what is chosen for the next recording while the song has no track for it yet */
export const useDraft = create<{
  live: Partial<Record<SourceKind, LiveKind>>;
  input: AudioInputConfig;
  /** hear oneself as soon as a microphone is opened */ hear: boolean;
}>(() => ({
  live: {},
  hear: false,
  input: { deviceId: '', channel: 'mono-1' },
}));

const last: Partial<Record<SourceKind, Id>> = {};
export const liveTracks = (kind: SourceKind, p: Project | null): Track[] =>
  p?.tracks.filter((t) => t.type === 'audio' && !!t.live && LIVE_OF[kind].includes(t.live)) ?? [];
/** the selected track if it fits, else the one that was used last, else the first */
export function liveTrackFor(kind: SourceKind, p: Project | null, selected: Id | null): Track | null {
  const list = liveTracks(kind, p);
  const now = list.find((t) => t.id === selected);
  if (now) last[kind] = now.id;
  return now ?? list.find((t) => t.id === last[kind]) ?? list[0] ?? null;
}
export function addLiveTrack(kind: SourceKind): Track | null {
  const { live, input } = useDraft.getState();
  const t = addTrack({ type: 'audio', live: live[kind] ?? LIVE_OF[kind][0], input });
  if (t) last[kind] = t.id;
  return t;
}
/** the track that is recorded from outside, made on the spot if the song has none */
export async function ensureLiveTrack(kind: SourceKind): Promise<Track | null> {
  if (!(await ensureSong())) return null;
  const t = liveTrackFor(kind, getProject(), useUi.getState().track) ?? addLiveTrack(kind);
  if (t && useUi.getState().track !== t.id) setUi({ track: t.id, effectsOf: t.id });
  return t;
}

/** another instrument in front of the same microphone; a name nobody chose goes along */
export function setLive(t: Track, live: LiveKind | undefined): void {
  const old = liveInfo(t.live)?.label ?? 'Audio';
  const given = t.name === old || new RegExp(`^${old} \\d+$`).test(t.name);
  edit('เปลี่ยนเครื่องที่อัด', (d) => {
    const x = d.tracks.find((k) => k.id === t.id);
    if (!x) return;
    if (live) x.live = live;
    else delete x.live;
    if (given)
      x.name = uniqueName(
        liveInfo(live)?.label ?? 'Audio',
        d.tracks.filter((k) => k !== x).map((k) => k.name),
      );
  });
}

/** in the studio: from a track to the one that holds the same instrument the other way, or a new one */
export function changeWay(t: Track, way: Way): void {
  const p = getProject();
  const kind = t.live ? VIRTUAL[t.live] : t.instrument && kindOf(t.instrument.presetId);
  if (!p || !kind || way === (t.type === 'audio' ? 'own' : 'virtual')) return;
  if (way === 'own') {
    const x = liveTrackFor(kind, p, null);
    if (x) setUi({ track: x.id, effectsOf: x.id });
    else addTrack({ type: 'audio', live: LIVE_OF[kind][0] });
    return;
  }
  const has = tracksOf(kind, p).some((x) => kindOf(x.instrument!.presetId) === kind);
  const x = has ? trackFor(kind, p, null) : null;
  if (x) setUi({ track: x.id, effectsOf: x.id });
  else addToolTrack(kind);
  focusSource(kind);
}

/* ---- the microphone of a tool ---- */

const armed = (id: Id): boolean => useUi.getState().armed.includes(id);
const monitoring = (id: Id): boolean => useUi.getState().monitoring.includes(id);
/** open or close the microphone of the track, or of the one that is made for the instrument */
export async function setLiveMic(at: { track?: Track | null; kind?: SourceKind }, open: boolean, hear: boolean): Promise<Id | null> {
  const t = at.kind ? await ensureLiveTrack(at.kind) : (at.track ?? null);
  if (t) setMicrophone(t.id, open, hear);
  return t?.id ?? null;
}
/** nobody looks at the instrument any more, so its microphone is closed */
export function closeLive(id: Id): void {
  if (armed(id) || monitoring(id))
    setUi({ armed: useUi.getState().armed.filter((x) => x !== id), monitoring: useUi.getState().monitoring.filter((x) => x !== id) });
}
