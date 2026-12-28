import type { MetronomeSetup, SetlistTemplate, SongTemplate } from './songs';
import type { ArpState, EffectType, Id, InstrumentState, Note, Params, TimeSignature } from './types';

/** A drum or note pattern without a place in a song. */
export interface PatternData {
  /** beats */
  length: number;
  swing: number;
  /** grid it was written on, so that it opens the way it was made */
  grid?: string;
  notes: Omit<Note, 'id'>[];
}
/** one effect without its place in a rack */
export interface EffectSetup {
  type: EffectType;
  enabled: boolean;
  params: Params;
}
export interface PresetData {
  /** keyboards, samplers and the pro synth: the full instrument */
  sound: InstrumentState;
  /** a drum kit with its pad settings */
  drumkit: InstrumentState;
  metronome: MetronomeSetup & { bpm?: number; ts?: TimeSignature };
  pattern: PatternData;
  /** one effect with its settings */
  effect: EffectSetup;
  /** a whole rack, in order */
  chain: { effects: EffectSetup[] };
  song: SongTemplate;
  setlist: SetlistTemplate;
}
export type PresetKind = keyof PresetData;

/** Something the user saved for later; it holds the actual settings, not a reference to where they came from. */
export interface UserPreset<K extends PresetKind = PresetKind> {
  id: Id;
  kind: K;
  name: string;
  category: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  data: PresetData[K];
}
export type AnyPreset = { [K in PresetKind]: UserPreset<K> }[PresetKind];

export const PRESET_KIND_NAMES: Record<PresetKind, string> = {
  sound: 'เสียงเครื่องดนตรี',
  drumkit: 'ชุดกลอง',
  metronome: 'Metronome',
  pattern: 'Drum Pattern',
  effect: 'Effect Preset',
  chain: 'Effect Chain',
  song: 'Song Template',
  setlist: 'Setlist Template',
};

export const DEFAULT_ARP: ArpState = {
  enabled: false,
  mode: 'up',
  sync: true,
  division: '1/16',
  hz: 8,
  octaves: 1,
  gate: 60,
  swing: 0,
  hold: false,
};
