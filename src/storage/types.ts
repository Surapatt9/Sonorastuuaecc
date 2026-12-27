import type { Setlist, Song } from '@/model/songs';
import type { AssetMeta, Id, MusicalKey, Project, TimeSignature } from '@/model/types';
import type { AnyPreset } from '@/model/userPresets';

/** What the dashboard needs to show a project without opening it. */
export interface ProjectSummary {
  id: Id;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number;
  key: MusicalKey;
  timeSignature: TimeSignature;
  seconds: number;
  beats: number;
  tracks: { name: string; type: string; color: string; clips: [start: number, length: number][] }[];
  /** audio files the project needs, so shared files are never deleted by accident */
  assets: Id[];
}

export interface JournalSession {
  id: Id;
  projectId: Id;
  projectName: string;
  trackId: Id;
  trackName: string;
  startedAt: number;
  sampleRate: number;
  channels: number;
  /** song position of the first frame, and frames recorded ahead of it */
  beat: number;
  bpm: number;
  lead: number;
}

export interface ProjectRepository {
  list(): Promise<ProjectSummary[]>;
  get(id: Id): Promise<Project | null>;
  put(project: Project): Promise<void>;
  remove(id: Id): Promise<void>;
}
export interface AssetRepository {
  list(): Promise<AssetMeta[]>;
  meta(id: Id): Promise<AssetMeta | null>;
  data(id: Id): Promise<Blob | null>;
  put(meta: AssetMeta, data: Blob): Promise<void>;
  update(meta: AssetMeta): Promise<void>;
  remove(id: Id): Promise<void>;
}
/** Recordings in progress, written every second so that a crash costs at most the last moment. */
export interface JournalRepository {
  begin(session: JournalSession): Promise<void>;
  append(sessionId: Id, seq: number, channels: Float32Array[]): Promise<void>;
  sessions(): Promise<JournalSession[]>;
  read(sessionId: Id): Promise<Float32Array[][]>;
  remove(sessionId: Id): Promise<void>;
}

/** Small documents that are always read together */
export interface Collection<T extends { id: Id }> {
  list(): Promise<T[]>;
  put(item: T): Promise<void>;
  remove(id: Id): Promise<void>;
}

/**
 * Where projects live. The app only ever talks to this interface; a cloud backend can be added by implementing it, and
 * documents, assets and settings are already kept apart the way a database and an object store would want them.
 */
export interface StorageBackend {
  readonly kind: 'device' | 'memory' | 'cloud';
  readonly projects: ProjectRepository;
  readonly assets: AssetRepository;
  readonly journal: JournalRepository;
  readonly songs: Collection<Song>;
  readonly setlists: Collection<Setlist>;
  readonly presets: Collection<AnyPreset>;
  usage(): Promise<{ used: number; quota: number } | null>;
}
