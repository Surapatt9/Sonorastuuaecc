import type { ChainSettings, SoundReport } from '@/model/mastering';
import type { BitDepth } from '../dsp/wav';
import { startWorker } from '../engine/ticker';
import { MasterJobs, type Aim, type Answer, type Order, type Rendered } from './jobs';
import type { Estimate } from './process';

type Waiting = { ok: (v: unknown) => void; no: (e: Error) => void; progress?: (f: number) => void };
type Draft = Order extends infer O ? (O extends { id: number } ? Omit<O, 'id'> : never) : never;

/** The page's side of the background calculations. Closing it gives back all the memory they used. */
export class MasterBench {
  private readonly waiting = new Map<number, Waiting>();
  private count = 0;

  private constructor(
    private readonly send: (o: Order, transfer: Transferable[]) => void,
    private readonly end: () => void,
  ) {}

  static async start(): Promise<MasterBench> {
    const w = await startWorker('master');
    if (!w) {
      // no worker: the same work in short slices, so that the page stays alive
      const jobs = new MasterJobs(
        (a) => bench.hear(a),
        () => new Promise((r) => setTimeout(r)),
      );
      const bench: MasterBench = new MasterBench(
        (o) => jobs.take(o),
        () => {},
      );
      return bench;
    }
    const bench = new MasterBench(
      (o, t) => w.postMessage(o, t),
      () => w.terminate(),
    );
    w.onmessage = (e: MessageEvent<Answer>) => bench.hear(e.data);
    w.onerror = (e) => bench.fail(new Error(e.message || 'worker'));
    return bench;
  }

  private hear(a: Answer): void {
    const w = this.waiting.get(a.id);
    if (!w) return;
    if (a.type === 'progress') {
      w.progress?.(a.fraction);
      return;
    }
    this.waiting.delete(a.id);
    if (a.type === 'done') w.ok(a.result);
    else if (a.type === 'dropped') w.ok(null);
    else w.no(new Error(a.message));
  }
  private fail(e: Error): void {
    for (const w of this.waiting.values()) w.no(e);
    this.waiting.clear();
  }

  private ask<T>(o: Draft, transfer: Transferable[] = [], progress?: (f: number) => void, signal?: AbortSignal): Promise<T> {
    const id = ++this.count;
    return new Promise<T>((ok, no) => {
      if (signal?.aborted) {
        no(signal.reason as Error);
        return;
      }
      this.waiting.set(id, { ok: ok as (v: unknown) => void, no, progress });
      signal?.addEventListener(
        'abort',
        () => {
          if (!this.waiting.delete(id)) return;
          this.send({ type: 'cancel', id }, []);
          no(signal.reason as Error);
        },
        { once: true },
      );
      this.send({ ...o, id } as Order, transfer);
    });
  }

  /** the samples are handed over: pass copies of what is still needed here */
  open(
    l: Float32Array<ArrayBuffer>,
    r: Float32Array<ArrayBuffer>,
    sr: number,
    progress?: (f: number) => void,
    signal?: AbortSignal,
  ): Promise<SoundReport> {
    return this.ask({ type: 'open', l, r, sr }, [l.buffer, r.buffer], progress, signal);
  }
  measure(
    l: Float32Array<ArrayBuffer>,
    r: Float32Array<ArrayBuffer>,
    sr: number,
    progress?: (f: number) => void,
    signal?: AbortSignal,
  ): Promise<SoundReport> {
    return this.ask({ type: 'measure', l, r, sr }, [l.buffer, r.buffer], progress, signal);
  }
  /** null when a later estimate took its place */
  estimate(chain: ChainSettings, goal: Aim | null, tone = false): Promise<Estimate | null> {
    return this.ask({ type: 'estimate', chain, goal, tone });
  }
  render(
    o: {
      l: Float32Array<ArrayBuffer>;
      r: Float32Array<ArrayBuffer>;
      sr: number;
      chain: ChainSettings;
      goal: Aim | null;
      wav?: BitDepth;
      audio?: boolean;
    },
    progress?: (f: number) => void,
    signal?: AbortSignal,
  ): Promise<Rendered> {
    return this.ask({ type: 'render', ...o }, [o.l.buffer, o.r.buffer], progress, signal);
  }

  close(): void {
    this.end();
    this.fail(new DOMException('closed', 'AbortError') as unknown as Error);
  }
}

/** both sides of a buffer as copies that can be handed over; a mono file sounds from both */
export function sides(b: AudioBuffer | readonly Float32Array[]): { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> } {
  const ch = Array.isArray(b)
    ? (b as readonly Float32Array[])
    : Array.from({ length: (b as AudioBuffer).numberOfChannels }, (_, i) => (b as AudioBuffer).getChannelData(i));
  return { l: ch[0].slice(), r: (ch[1] ?? ch[0]).slice() };
}
