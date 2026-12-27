import { startWorker } from '../engine/ticker';
import type { EncodeJob, EncodeResult, Progress } from './encode';

type Message =
  | { type: 'progress'; fraction: number; stage: Parameters<Progress>[1] }
  | { type: 'done'; result: EncodeResult }
  | { type: 'error'; message: string };

/** convert and compress in the background so the interface stays responsive */
export async function encode(job: EncodeJob, progress: Progress = () => {}, signal?: AbortSignal): Promise<EncodeResult> {
  const w = await startWorker('encode');
  signal?.throwIfAborted();
  if (!w) return (await import('./encode')).encodeAudio(job, progress);
  return new Promise<EncodeResult>((ok, no) => {
    const end = (): void => w.terminate();
    signal?.addEventListener(
      'abort',
      () => {
        end();
        no(signal.reason as Error);
      },
      { once: true },
    );
    w.onmessage = (e: MessageEvent<Message>) => {
      if (e.data.type === 'progress') progress(e.data.fraction, e.data.stage);
      else if (e.data.type === 'done') {
        end();
        ok(e.data.result);
      } else {
        end();
        no(new Error(e.data.message));
      }
    };
    w.onerror = (e) => {
      end();
      no(new Error(e.message || 'worker'));
    };
    w.postMessage(
      job,
      job.channels.map((c) => c.buffer as ArrayBuffer),
    );
  });
}
