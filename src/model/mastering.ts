import { assetIdsOf } from './clips';
import type { Id, Params, Project } from './types';

/**
 * Mastering as part of the song document. What is stored are settings only: the mix and its recordings are never changed,
 * and a master that was rendered is a file of its own.
 */

/** the way of the sound, first to last */
export const STAGES = [
  'input',
  'cut',
  'eq',
  'multiband',
  'dynamics',
  'saturation',
  'imager',
  'exciter',
  'limiter',
  'truepeak',
  'output',
] as const;
export type StageId = (typeof STAGES)[number];
/** these six may change places; the gain and the filters stay in front of them and the limiter behind */
export const MIDDLE = ['eq', 'multiband', 'dynamics', 'saturation', 'imager', 'exciter'] as const;
export type MiddleStage = (typeof MIDDLE)[number];

export type MasterPresetId = 'universal' | 'fire' | 'clarity' | 'tape' | 'natural' | 'spatial' | 'cinematic' | 'punch';
export type EqPresetId = 'flat' | 'warm' | 'bright' | 'vocal' | 'bass' | 'balanced' | 'airy' | 'smooth' | 'custom';
/** a loudness to aim at instead of the one of the preset */
export type LoudnessTargetId =
  'spotify' | 'apple' | 'youtube' | 'tidal' | 'amazon' | 'deezer' | 'soundcloud' | 'podcast' | 'broadcast' | 'club';

export interface EqBand {
  kind: 'lowshelf' | 'bell' | 'highshelf';
  on: boolean;
  freq: number;
  /** dB */
  gain: number;
  q: number;
}

/** Everything the chain needs to know, as numbers: the same for the speakers, for exports and for a rendered file. */
export interface ChainSettings {
  order: MiddleStage[];
  on: Record<StageId, boolean>;
  values: Record<StageId, Params>;
  /** gains in dB of the tone filters, which carry the sound of the preset and of the reference */
  tone: number[];
  bands: EqBand[];
}

/** what was changed by hand on one stage; everything else follows the preset and its intensity */
export interface StageEdit {
  on?: boolean;
  params?: Params;
}

/** What somebody chose. `resolve` turns it into ChainSettings for one particular mix. */
export interface MasterSettings {
  preset: MasterPresetId;
  /** 0–100: light, normal, heavy */
  intensity: number;
  eq: { preset: EqPresetId; bands: EqBand[] };
  stages: Partial<Record<StageId, StageEdit>>;
  /** undefined: the usual order */
  order?: MiddleStage[];
  /** follow the reference, and how far in % */
  match: { on: boolean; amount: number };
  target: LoudnessTargetId | null;
}

/** Everything that was measured on a piece of music. */
export interface SoundReport {
  seconds: number;
  /** integrated loudness, LUFS */
  lufs: number;
  /** loudest three seconds, LUFS */
  shortMax: number;
  /** loudness range, LU */
  lra: number;
  /** dBTP and dBFS */
  truePeak: number;
  peak: number;
  /** samples in a row at full scale: places where the sound was cut off */
  clipped: number;
  /** dynamic range: from the loudest fifth to the peaks, dB */
  dr: number;
  /** energy of the sides against the middle, %; 0 is mono */
  width: number;
  /** −1 … 1 */
  correlation: number;
  /** level of each third of an octave from 20 Hz to 20 kHz, dB */
  spectrum: number[];
  /** width of each third of an octave, % */
  sides: number[];
  /** share of the energy below 200 Hz, up to 4 kHz and above, dB */
  low: number;
  mid: number;
  high: number;
}

/** the bottom of the scale, stored for silence in place of −∞, which a project file cannot hold */
export const SILENCE_LUFS = -70;
export const isSilent = (r: Pick<SoundReport, 'lufs'>): boolean => !(r.lufs > SILENCE_LUFS);

export interface MasterReference {
  assetId: Id;
  name: string;
  report: SoundReport;
}

/** the settings a song carries on its master bus */
export interface AppliedMaster {
  settings: MasterSettings;
  chain: ChainSettings;
  /** the mix they were made for (see `mixKey`), what was measured on it, and what came out */
  mix: string;
  before: SoundReport;
  after: SoundReport;
  at: number;
}

/** a master that was written to a file */
export interface RenderedMaster {
  assetId: Id;
  name: string;
  settings: MasterSettings;
  before: SoundReport;
  after: SoundReport;
  at: number;
}

export interface Mastering {
  /** switched off, the song sounds like its mix */
  on: boolean;
  /** what the page shows; kept at once, so that nothing gets lost */
  settings: MasterSettings;
  applied: AppliedMaster | null;
  reference: MasterReference | null;
  masters: RenderedMaster[];
}

export const EQ_BANDS: EqBand[] = [
  { kind: 'lowshelf', on: true, freq: 90, gain: 0, q: 0.71 },
  { kind: 'bell', on: true, freq: 250, gain: 0, q: 1 },
  { kind: 'bell', on: true, freq: 800, gain: 0, q: 1 },
  { kind: 'bell', on: true, freq: 2500, gain: 0, q: 1 },
  { kind: 'bell', on: true, freq: 6000, gain: 0, q: 1 },
  { kind: 'highshelf', on: true, freq: 11000, gain: 0, q: 0.71 },
];
export const flatBands = (): EqBand[] => EQ_BANDS.map((b) => ({ ...b }));

export const defaultSettings = (): MasterSettings => ({
  preset: 'universal',
  intensity: 50,
  eq: { preset: 'flat', bands: flatBands() },
  stages: {},
  match: { on: false, amount: 70 },
  target: null,
});
export const newMastering = (): Mastering => ({ on: true, settings: defaultSettings(), applied: null, reference: null, masters: [] });

/** changes whenever something changes that can be heard in the mix; names and colours do not count */
export function mixKey(p: Pick<Project, 'bpm' | 'timeSignature' | 'tracks' | 'master'>): string {
  const known = keys.get(p.tracks);
  if (known && known.master === p.master && known.metre === p.timeSignature && known.bpm === p.bpm) return known.key;
  const text = JSON.stringify([p.bpm, p.timeSignature, p.tracks, p.master], (k, v: unknown) =>
    k === 'name' || k === 'color' ? undefined : v,
  );
  // two hashes of 32 bits, so that two different mixes practically never look alike
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x85ebca6b) + 0x27d4eb2f;
  }
  const key = (a >>> 0).toString(36) + (b >>> 0).toString(36);
  keys.set(p.tracks, { master: p.master, metre: p.timeSignature, bpm: p.bpm, key });
  return key;
}
const keys = new WeakMap<object, { master: object; metre: object; bpm: number; key: string }>();

/** the settings that sound on the master bus right now */
export const activeMaster = (p: Pick<Project, 'mastering'>): AppliedMaster | null => (p.mastering?.on ? p.mastering.applied : null);

/** files that belong to the mastering of a song. The studio plays none of them, so they are not loaded with it. */
export function masterFiles(p: Pick<Project, 'mastering'>): Id[] {
  const m = p.mastering;
  return m ? [...(m.reference ? [m.reference.assetId] : []), ...m.masters.map((x) => x.assetId)] : [];
}
/** every file that has to stay in this browser for the song: its clips and what belongs to its mastering */
export const filesOf = (p: Pick<Project, 'tracks' | 'mastering'>): Set<Id> => new Set([...assetIdsOf(p), ...masterFiles(p)]);
/** the same mastering with its files under other names */
export function renameMasterFiles(m: Mastering, to: (id: Id) => Id): Mastering {
  return {
    ...m,
    reference: m.reference && { ...m.reference, assetId: to(m.reference.assetId) },
    masters: m.masters.map((x) => ({ ...x, assetId: to(x.assetId) })),
  };
}

/** a stored mastering with everything in place that a later version added */
export function repairMastering(m: Partial<Mastering> | undefined): Mastering | undefined {
  if (!m || typeof m !== 'object') return undefined;
  const base = newMastering();
  const s = { ...base.settings, ...m.settings };
  return {
    ...base,
    ...m,
    settings: { ...s, eq: { ...base.settings.eq, ...s.eq }, match: { ...base.settings.match, ...s.match }, stages: s.stages ?? {} },
    masters: m.masters ?? [],
  };
}
