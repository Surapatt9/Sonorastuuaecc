import { createEffect } from '@/audio/effects/defs';
import { getPreset, instrumentFromPreset, type InstrumentCategory } from '@/audio/instruments/presets';
import { uid } from './id';
import { liveInfo } from './live';
import { repairMastering } from './mastering';
import {
  PROJECT_VERSION,
  TRACK_COLORS,
  type AudioInputConfig,
  type Clip,
  type LiveKind,
  type MusicalKey,
  type Project,
  type TimeSignature,
  type Track,
  type TrackType,
} from './types';

export interface NewProject {
  name?: string;
  bpm?: number;
  timeSignature?: TimeSignature;
  key?: MusicalKey;
}

export function createProject(o: NewProject = {}): Project {
  const now = Date.now();
  return {
    id: uid(),
    version: PROJECT_VERSION,
    name: o.name?.trim() || 'เพลงใหม่',
    createdAt: now,
    updatedAt: now,
    bpm: o.bpm ?? 120,
    timeSignature: o.timeSignature ?? { beats: 4, unit: 4 },
    key: o.key ?? { tonic: 0, mode: 'major' },
    loop: { enabled: false, start: 0, end: 16 },
    markers: [],
    tracks: [],
    master: { volume: 0, effects: [createEffect('limiter', { gain: 0, ceiling: -1, release: 80 })] },
  };
}

/** the least used colour, so neighbouring tracks are easy to tell apart */
export function nextColor(tracks: Pick<Track, 'color'>[]): string {
  const used = TRACK_COLORS.map((c) => tracks.filter((t) => t.color === c).length);
  const start = (tracks.length * 5) % TRACK_COLORS.length;
  let best = start;
  for (let i = 0; i < TRACK_COLORS.length; i++) {
    const k = (start + i) % TRACK_COLORS.length;
    if (used[k] < used[best]) best = k;
  }
  return TRACK_COLORS[best];
}
/** the colour of each family of instruments, one of TRACK_COLORS; the same hues are in globals.css */
const FAMILY_COLOR: Record<InstrumentCategory, string> = {
  keys: '#62b0ee',
  glass: '#3dbfd0',
  drums: '#e79a55',
  bass: '#6fc47c',
  guitar: '#d3ac3d',
  synth: '#b590ee',
  pro: '#d986d3',
  pad: '#ee8a7c',
  strings: '#ea82a8',
  more: '#a9ba4f',
};
const LIVE_FAMILY: Record<LiveKind, InstrumentCategory | null> = {
  voice: null,
  guitar: 'guitar',
  bass: 'bass',
  ukulele: 'guitar',
  violin: 'strings',
  strings: 'strings',
  drums: 'drums',
  keys: 'keys',
  synth: 'synth',
};
/** a new track has the colour of its family, or another one when a track of the song has that already */
function trackColor(tracks: Track[], type: TrackType, presetId?: string, live?: LiveKind): string {
  const family = live ? LIVE_FAMILY[live] : presetId && type !== 'midi' ? getPreset(presetId).category : null;
  const own = family ? FAMILY_COLOR[family] : type === 'audio' ? '#8f9ff5' : null;
  return own && !tracks.some((t) => t.color === own) ? own : nextColor(tracks);
}
export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let i = 2;
  while (taken.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

export interface NewTrack {
  type: TrackType;
  presetId?: string;
  name?: string;
  color?: string;
  clips?: Clip[];
  /** on an audio track: what will be recorded */
  live?: LiveKind;
  input?: AudioInputConfig;
}
export function createTrack(tracks: Track[], o: NewTrack): Track {
  const presetId = o.type === 'audio' ? undefined : (o.presetId ?? (o.type === 'drum' ? 'kit-studio' : 'grand-piano'));
  const base =
    o.name ?? liveInfo(o.live)?.label ?? (presetId && o.type !== 'midi' ? getPreset(presetId).name : o.type === 'midi' ? 'MIDI' : 'Audio');
  return {
    id: uid(),
    type: o.type,
    name: uniqueName(
      base,
      tracks.map((t) => t.name),
    ),
    color: o.color ?? trackColor(tracks, o.type, presetId, o.live),
    volume: 0,
    pan: 0,
    mute: false,
    solo: false,
    clips: o.clips ?? [],
    effects: [],
    instrument: presetId ? instrumentFromPreset(presetId) : undefined,
    input: o.type === 'audio' ? { ...(o.input ?? { deviceId: '', channel: 'mono-1' }) } : undefined,
    ...(o.live && { live: o.live }),
    midiOut: o.type === 'midi' ? { type: 'internal' } : undefined,
  };
}

/** bring documents written by older versions up to date, and refuse things that are not a project */
export function migrate(raw: unknown): Project {
  const p = raw as Partial<Project> | null;
  if (!p || typeof p !== 'object' || !Array.isArray(p.tracks) || typeof p.bpm !== 'number') throw new Error('not a SONORA project');
  if ((p.version ?? 0) > PROJECT_VERSION) throw new Error('newer version');
  const base = createProject();
  return {
    ...base,
    ...p,
    id: p.id ?? base.id,
    version: PROJECT_VERSION,
    loop: { ...base.loop, ...p.loop },
    markers: p.markers ?? [],
    master: p.master ?? base.master,
    tracks: p.tracks.map((t) => ({ ...t, clips: t.clips ?? [], effects: t.effects ?? [] })),
    mastering: repairMastering(p.mastering),
  };
}
