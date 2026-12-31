import { uid } from '@/model/id';
import type { AssetKind, AssetMeta, Id } from '@/model/types';
import { storage } from '@/storage';
import { computePeaks, type Peaks } from '../dsp/peaks';
import { encodeWav } from '../dsp/wav';

interface Entry {
  meta?: AssetMeta;
  buffer?: AudioBuffer;
  loading?: Promise<AudioBuffer>;
  peaks?: Peaks;
  failed?: boolean;
}
const pause = (): Promise<void> => new Promise((r) => setTimeout(r));

export class DecodeError extends Error {}

/** Decoded audio of the open project, shared by playback, waveforms and exports. */
export class AssetManager {
  private entries = new Map<Id, Entry>();
  private listeners = new Set<(id: Id) => void>();
  /** files are decoded to the rate the engine runs at, so playback never has to convert */
  sampleRate = 48000;

  on(l: (id: Id) => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private changed(id: Id): void {
    this.listeners.forEach((l) => l(id));
  }
  private entry(id: Id): Entry {
    let e = this.entries.get(id);
    if (!e) this.entries.set(id, (e = {}));
    return e;
  }

  buffer(id: Id): AudioBuffer | null {
    return this.entries.get(id)?.buffer ?? null;
  }
  peaks(id: Id): Peaks | null {
    return this.entries.get(id)?.peaks ?? null;
  }
  meta(id: Id): AssetMeta | null {
    return this.entries.get(id)?.meta ?? null;
  }
  missing(id: Id): boolean {
    return !!this.entries.get(id)?.failed;
  }

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return new OfflineAudioContext(1, 1, this.sampleRate).decodeAudioData(data).catch(() => {
      throw new DecodeError('decode');
    });
  }

  load(id: Id): Promise<AudioBuffer> {
    const e = this.entry(id);
    if (e.buffer) return Promise.resolve(e.buffer);
    e.loading ??= (async () => {
      const { assets } = await storage();
      const [meta, blob] = await Promise.all([assets.meta(id), assets.data(id)]);
      if (!meta || !blob) throw new Error('missing');
      e.meta = meta;
      const buffer = await this.decode(await blob.arrayBuffer());
      this.attach(id, buffer);
      return buffer;
    })().catch((err: unknown) => {
      e.loading = undefined;
      e.failed = true;
      this.changed(id);
      throw err;
    });
    return e.loading;
  }

  private attach(id: Id, buffer: AudioBuffer): void {
    const e = this.entry(id);
    e.buffer = buffer;
    e.loading = undefined;
    e.failed = false;
    this.changed(id);
    const ch = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    void computePeaks(ch, buffer.sampleRate, pause).then((p) => {
      e.peaks = p;
      this.changed(id);
    });
  }

  /** store audio that was recorded or rendered here, as lossless 24-bit WAV */
  async addBuffer(buffer: AudioBuffer, o: { name: string; kind: AssetKind; projectId: Id | null; id?: Id }): Promise<AssetMeta> {
    const ch = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const blob = new Blob([encodeWav(ch, buffer.sampleRate, 24)], { type: 'audio/wav' });
    const meta: AssetMeta = {
      id: o.id ?? uid(),
      name: o.name,
      kind: o.kind,
      mime: 'audio/wav',
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      duration: buffer.duration,
      bytes: blob.size,
      createdAt: Date.now(),
      projectId: o.projectId,
    };
    this.entry(meta.id).meta = meta;
    this.attach(meta.id, buffer);
    await (await storage()).assets.put(meta, blob);
    return meta;
  }

  /** store a finished file that was made here, without keeping its sound in memory */
  async addBlob(
    blob: Blob,
    o: { name: string; kind: AssetKind; projectId: Id | null; sampleRate: number; channels: number; duration: number },
  ): Promise<AssetMeta> {
    const meta: AssetMeta = { ...o, id: uid(), mime: blob.type, bytes: blob.size, createdAt: Date.now() };
    await (await storage()).assets.put(meta, blob);
    this.entry(meta.id).meta = meta;
    return meta;
  }

  /** store a file as it is; it is decoded only to check that this browser can play it */
  async addFile(file: Blob, name: string, projectId: Id | null): Promise<AssetMeta> {
    const buffer = await this.decode(await file.arrayBuffer());
    const meta: AssetMeta = {
      id: uid(),
      name,
      kind: 'import',
      mime: file.type || 'audio/*',
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
      duration: buffer.duration,
      bytes: file.size,
      createdAt: Date.now(),
      projectId,
    };
    this.entry(meta.id).meta = meta;
    this.attach(meta.id, buffer);
    await (await storage()).assets.put(meta, file);
    return meta;
  }

  /** drop decoded audio that the open project does not use */
  keepOnly(ids: Set<Id>): void {
    for (const [id, e] of this.entries) if (!ids.has(id) && e.buffer) this.entries.delete(id);
  }
  forget(id: Id): void {
    this.entries.delete(id);
  }
  get bytes(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.buffer) n += e.buffer.length * e.buffer.numberOfChannels * 4;
    return n;
  }
}
