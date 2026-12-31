/**
 * Project document model.
 *
 * Musical time is stored in beats (1 beat = one quarter note) and audio time in seconds, so tempo can change at any
 * moment without touching recorded material. The document holds no audio: clips point at assets by id.
 */
import type { Mastering } from './mastering';

export const PROJECT_VERSION = 2;

export type Id = string;
export type TrackType = 'audio' | 'midi' | 'instrument' | 'drum';
export type Mode = 'major' | 'minor';

export interface TimeSignature {
  beats: number;
  unit: number;
}
export interface MusicalKey {
  tonic: number;
  mode: Mode;
}

export interface Note {
  id: Id;
  /** MIDI pitch 0–127 */
  pitch: number;
  /** beats from the start of the clip's content */
  start: number;
  duration: number;
  /** 1–127 */
  velocity: number;
}

/** Region of the content that repeats while the clip is longer than it. */
export interface LoopRegion {
  start: number;
  length: number;
}

interface ClipBase {
  id: Id;
  name: string;
  /** beats from the start of the song */
  start: number;
  muted?: boolean;
}

export interface MidiClip extends ClipBase {
  kind: 'midi';
  /** visible length in beats */
  length: number;
  /** beats into the content where the clip starts */
  offset: number;
  loop: LoopRegion | null;
  notes: Note[];
  /** 0–100 % : delays every second 16th */
  swing?: number;
}

export interface Take {
  id: Id;
  name: string;
  assetId: Id;
  start: number;
  offset: number;
  duration: number;
}

export interface AudioClip extends ClipBase {
  kind: 'audio';
  assetId: Id;
  /** seconds into the asset where the clip starts */
  offset: number;
  /** visible length in seconds */
  duration: number;
  loop: LoopRegion | null;
  /** dB */
  gain: number;
  fadeIn: number;
  fadeOut: number;
  /** every recording pass that landed here; nothing is ever overwritten */
  takes?: Take[];
  activeTake?: Id;
}

export type Clip = MidiClip | AudioClip;

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

export type EffectType =
  | 'pitch'
  | 'harmony'
  | 'eq'
  | 'lowpass'
  | 'highpass'
  | 'compressor'
  | 'reverb'
  | 'shimmer'
  | 'delay'
  | 'chorus'
  | 'ensemble'
  | 'motion'
  | 'phaser'
  | 'flanger'
  | 'distortion'
  | 'gate'
  | 'limiter';

export interface EffectInstance {
  id: Id;
  type: EffectType;
  enabled: boolean;
  params: Params;
}

export interface PadState {
  gain?: number;
  pan?: number;
  tune?: number;
  decay?: number;
  mute?: boolean;
  solo?: boolean;
  /** the sound of another kit in this place, as `kit:note` */
  from?: string;
  /** equaliser of the piece, dB */
  low?: number;
  mid?: number;
  high?: number;
  /** 0–100: how hard the compressor of the piece works */
  comp?: number;
  /** 0–100: how much of the piece is sent into the room of the kit */
  reverb?: number;
}

export type ArpMode = 'up' | 'down' | 'updown' | 'random' | 'played';
export interface ArpState {
  enabled: boolean;
  mode: ArpMode;
  /** follow the song's tempo with `division`, or run freely at `hz` */
  sync: boolean;
  division: string;
  hz: number;
  octaves: number;
  /** % of a step that a note sounds */
  gate: number;
  /** % */
  swing: number;
  /** keep playing after the keys are let go, until the next chord */
  hold: boolean;
}

/** a pad under another pad */
export interface PadLayer {
  presetId: string;
  /** 0–100 */
  level: number;
  /** octaves above or below what is played */
  octave: number;
}
export interface PadStack {
  on: boolean;
  layers: PadLayer[];
}
export type PadMode = 'sustain' | 'slow' | 'rhythm' | 'arp' | 'layer';
export interface PadStep {
  /** semitones above the tonic of the key, 0–11, so that a progression moves along when the key is changed */
  root: number;
  /** as written behind the name of the chord: '', 'm', 'maj7' … */
  quality: string;
  bars: number;
}
/** what the accompaniment plays, and how */
export interface PadPlay {
  mode: PadMode;
  steps: PadStep[];
  /** bar of the song the first chord falls on, counted from 1 */
  from: number;
  /** where a slow change waits for */
  change: 'beat' | 'bar';
  pattern: string;
  division: string;
  order: 'up' | 'down' | 'updown' | 'random';
  octaves: number;
  voicing: 'smooth' | 'root' | 'open';
  /** the root an octave below the chord */
  bass: boolean;
  octave: number;
  /** attack and release of the sound before a fast mode made them short */
  calm?: { attack: number; release: number };
}

export interface InstrumentState {
  presetId: string;
  params: Params;
  /** drum kits only: per-pad overrides, keyed by MIDI note */
  pads?: Record<string, PadState>;
  /** drum kits only: cymbals and percussion put on the set (`true`) or taken away (`false`), by the name of the piece */
  gear?: Record<string, boolean>;
  /** effects that belong to the sound itself; undefined means "as the preset has them" */
  fx?: EffectInstance[];
  arp?: ArpState;
  /** pads only: more pads that sound together with this one */
  stack?: PadStack;
  /** pads only: how it accompanies a song. It belongs to the player, not to the sound */
  pad?: PadPlay;
  /** name of the user's own preset this sound was loaded from */
  label?: string;
}

/** A value drawn along the song. Points are sorted by beat. */
export interface AutoPoint {
  beat: number;
  /** in the unit of the control it moves */
  value: number;
  /** shape of the way to the next point: 0 straight, −1 … 1 bent, 'hold' jumps at the next point */
  curve: number | 'hold';
}
export interface AutoLane {
  id: Id;
  /** 'volume' | 'pan' | 'pitch' | 'mod' | 'expression' | 'inst:<key>' | 'ifx:<effect>:<key>' | 'fx:<effect>:<key>' */
  target: string;
  points: AutoPoint[];
  enabled: boolean;
}

export type MidiOutput =
  { type: 'internal' } | { type: 'track'; trackId: Id } | { type: 'device'; deviceId: string; deviceName: string; channel: number };

export type InputChannel = 'mono-1' | 'mono-2' | 'stereo';
export interface AudioInputConfig {
  deviceId: string;
  deviceLabel?: string;
  channel: InputChannel;
  /** dB, applied before recording */ gain?: number;
}

/** an instrument, or a voice, that is recorded from outside */
export type LiveKind = 'voice' | 'guitar' | 'bass' | 'ukulele' | 'violin' | 'strings' | 'drums' | 'keys' | 'synth';
export interface Track {
  id: Id;
  type: TrackType;
  name: string;
  color: string;
  /** dB, SILENCE_DB and below is silence */
  volume: number;
  /** -1 (left) … 1 (right) */
  pan: number;
  mute: boolean;
  solo: boolean;
  clips: Clip[];
  effects: EffectInstance[];
  automation?: AutoLane[];
  instrument?: InstrumentState;
  input?: AudioInputConfig;
  /** what is recorded on an audio track */
  live?: LiveKind;
  /** audio track that holds what was played on this instrument track */
  playedOn?: Id;
  midiOut?: MidiOutput;
}

export interface MasterChannel {
  volume: number;
  effects: EffectInstance[];
}

export interface SongLoop {
  enabled: boolean;
  start: number;
  end: number;
}
export interface Marker {
  id: Id;
  beat: number;
  name: string;
}

export interface Project {
  id: Id;
  version: number;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  timeSignature: TimeSignature;
  key: MusicalKey;
  loop: SongLoop;
  markers: Marker[];
  tracks: Track[];
  master: MasterChannel;
  /** entry of the song database this project belongs to */
  songId?: Id;
  /** files of that song which have been brought into this project */
  songFiles?: Id[];
  /** the last step of the song; undefined until its mastering page is opened */
  mastering?: Mastering;
}

export type AssetKind = 'recording' | 'import' | 'render' | 'library';

/** Describes one audio file. The bytes live in a separate store. */
export interface AssetMeta {
  id: Id;
  name: string;
  kind: AssetKind;
  mime: string;
  sampleRate: number;
  channels: number;
  duration: number;
  bytes: number;
  createdAt: number;
  /** project the file was first added to */
  projectId: Id | null;
}

export const SILENCE_DB = -60;
export const MIN_BPM = 20;
export const MAX_BPM = 300;
export const TRACK_COLORS = [
  '#ee8a7c',
  '#e79a55',
  '#d3ac3d',
  '#a9ba4f',
  '#6fc47c',
  '#3fc7a8',
  '#3dbfd0',
  '#62b0ee',
  '#8f9ff5',
  '#b590ee',
  '#d986d3',
  '#ea82a8',
] as const;
