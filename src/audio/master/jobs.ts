import type { ChainSettings, SoundReport } from '@/model/mastering';
import { encodeWav, type BitDepth } from '../dsp/wav';
import { estimate, excerpt, master, measure, type Estimate, type Goal, type Stereo } from './process';

/** The long calculations of mastering. They run in a background worker, or in slices on the page where there is none. */

export type Aim = Pick<Goal, 'aim' | 'most'>;
export type Order =
  /** measure a mix and keep a short excerpt of it for `estimate` */
  | { type: 'open'; id: number; l: Float32Array; r: Float32Array; sr: number }
  | { type: 'measure'; id: number; l: Float32Array; r: Float32Array; sr: number }
  /** a later one of these replaces those that are still waiting */
  | { type: 'estimate'; id: number; chain: ChainSettings; goal: Aim | null; tone?: boolean }
  | {
      type: 'render';
      id: number;
      l: Float32Array;
      r: Float32Array;
      sr: number;
      chain: ChainSettings;
      goal: Aim | null;
      /** also as a finished file */
      wav?: BitDepth;
      /** the samples are needed, not only what was measured */
      audio?: boolean;
    }
  | { type: 'cancel'; id: number };

export interface Rendered {
  chain: ChainSettings;
  report: SoundReport;
  l?: Float32Array<ArrayBuffer>;
  r?: Float32Array<ArrayBuffer>;
  wav?: ArrayBuffer;
}
export type Answer =
  | { type: 'progress'; id: number; fraction: number }
  | { type: 'done'; id: number; result: SoundReport | Estimate | Rendered }
  /** given up, or replaced by a later estimate */
  | { type: 'dropped'; id: number }
  | { type: 'error'; id: number; message: string };

const SLICE_MS = 40;

export class MasterJobs {
  private readonly dropped = new Set<number>();
  private latest = 0;
  private queue: Promise<void> = Promise.resolve();
  private piece: { audio: Stereo; sr: number; inside: number; whole: number; spectrum: number[] } | null = null;

  constructor(
    private readonly post: (a: Answer, transfer?: Transferable[]) => void,
    /** lets waiting messages in */
    private readonly breathe: () => Promise<void>,
  ) {}

  take(o: Order): void {
    if (o.type === 'cancel') {
      this.dropped.add(o.id);
      return;
    }
    if (o.type === 'estimate') this.latest = o.id;
    this.queue = this.queue.then(() => this.run(o));
  }

  private gone(o: Order): boolean {
    return this.dropped.has(o.id) || (o.type === 'estimate' && o.id !== this.latest);
  }

  private async run(o: Exclude<Order, { type: 'cancel' }>): Promise<void> {
    try {
      const done = this.gone(o) ? null : await this.work(o);
      if (!done) this.post({ type: 'dropped', id: o.id });
      else this.post({ type: 'done', id: o.id, result: done.result }, done.transfer);
    } catch (e) {
      this.post({ type: 'error', id: o.id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      this.dropped.delete(o.id);
    }
  }

  /** null: nobody waits for the result any more */
  private async drive<T>(o: Order, g: Generator<number, T, void>, from = 0, to = 1): Promise<{ value: T } | null> {
    let last = performance.now();
    for (;;) {
      const s = g.next();
      if (s.done) return { value: s.value };
      const now = performance.now();
      if (now - last < SLICE_MS) continue;
      this.post({ type: 'progress', id: o.id, fraction: from + (to - from) * Math.min(1, s.value) });
      await this.breathe();
      last = performance.now();
      if (this.gone(o)) return null;
    }
  }

  private async work(
    o: Exclude<Order, { type: 'cancel' }>,
  ): Promise<{ result: SoundReport | Estimate | Rendered; transfer?: Transferable[] } | null> {
    switch (o.type) {
      case 'measure': {
        const m = await this.drive(o, measure(o, o.sr));
        return m && { result: m.value.report };
      }
      case 'open': {
        const m = await this.drive(o, measure(o, o.sr), 0, 0.9);
        if (!m) return null;
        const audio = excerpt(o, o.sr, m.value.hops);
        const part = await this.drive(o, measure(audio, o.sr), 0.9, 1);
        if (!part) return null;
        const { lufs: inside, spectrum } = part.value.report;
        this.piece = { audio, sr: o.sr, inside, whole: m.value.report.lufs, spectrum };
        return { result: m.value.report };
      }
      case 'estimate': {
        const p = this.piece;
        if (!p) throw new Error('no song');
        const e = await this.drive(o, estimate(p.audio, p.sr, o.chain, o.goal, p.inside, p.whole, o.tone ? p.spectrum : undefined));
        return e && { result: e.value };
      }
      case 'render': {
        const m = await this.drive(o, master(o, o.sr, o.chain, o.goal));
        if (!m) return null;
        const result: Rendered = { chain: m.value.chain, report: m.value.report };
        const transfer: Transferable[] = [];
        if (o.wav) {
          result.wav = encodeWav([o.l, o.r], o.sr, o.wav);
          transfer.push(result.wav);
        }
        if (o.audio) {
          result.l = o.l as Float32Array<ArrayBuffer>;
          result.r = o.r as Float32Array<ArrayBuffer>;
          transfer.push(result.l.buffer, result.r.buffer);
        }
        return { result, transfer };
      }
    }
  }
}
