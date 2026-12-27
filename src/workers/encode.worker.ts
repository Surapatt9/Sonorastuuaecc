import { encodeAudio, type EncodeJob } from '../audio/render/encode';

declare function postMessage(message: unknown, transfer?: Transferable[]): void;

onmessage = (e: MessageEvent<EncodeJob>) => {
  try {
    let last = 0;
    const result = encodeAudio(e.data, (fraction, stage) => {
      const now = Date.now();
      if (now - last > 60 || fraction === 1) {
        last = now;
        postMessage({ type: 'progress', fraction, stage });
      }
    });
    postMessage({ type: 'done', result }, [result.data]);
  } catch (err) {
    postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
