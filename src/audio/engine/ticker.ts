import { assetUrl } from '../assets/url';

/** start a worker from its file, or from a blob on hosts that refuse the file */
export async function startWorker(file: string): Promise<Worker | null> {
  if (typeof Worker === 'undefined') return null;
  const url = assetUrl(`workers/${file}.js`);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const blob = URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
    try {
      return new Worker(blob);
    } catch {
      return new Worker(url);
    } finally {
      setTimeout(() => URL.revokeObjectURL(blob), 10_000);
    }
  } catch {
    try {
      return new Worker(url);
    } catch {
      return null;
    }
  }
}

/** calls back every few milliseconds, also while the tab is in the background */
export class Ticker {
  private worker: Worker | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  constructor(
    private readonly tick: () => void,
    private readonly ms = 25,
  ) {
    void startWorker('ticker').then((w) => {
      if (!w) return;
      w.onmessage = () => {
        if (this.running) this.tick();
      };
      this.worker = w;
      if (this.running) {
        clearInterval(this.timer);
        this.timer = undefined;
        w.postMessage(this.ms);
      }
    });
  }
  start(): void {
    if (this.running) return;
    this.running = true;
    if (this.worker) this.worker.postMessage(this.ms);
    else this.timer = setInterval(() => this.tick(), this.ms);
  }
  stop(): void {
    this.running = false;
    clearInterval(this.timer);
    this.timer = undefined;
    this.worker?.postMessage(0);
  }
}
