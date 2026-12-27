/**
 * Captures raw PCM on the audio thread. Every block carries the context frame it starts at, so the main thread can
 * line recordings up with the timeline to the sample.
 */
const BLOCK = 4096;

class RecorderProcessor extends AudioWorkletProcessor {
  private readonly channels: number;
  private block: Float32Array[];
  private fill = 0;
  private startFrame = 0;
  private recording = false;
  private stopAt = Infinity;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    this.channels = (options.processorOptions as { channels: number }).channels;
    this.block = this.alloc();
    this.port.onmessage = (e: MessageEvent<{ type: 'start' | 'stop'; time?: number }>) => {
      if (e.data.type === 'start') {
        this.recording = true;
        this.stopAt = Infinity;
        this.fill = 0;
      }
      // keep running until the requested moment: input arrives later than the music it answers to
      else this.stopAt = e.data.time === undefined ? currentFrame : Math.round(e.data.time * sampleRate);
    };
  }

  private alloc(): Float32Array[] {
    return Array.from({ length: this.channels }, () => new Float32Array(BLOCK));
  }

  private flush(): void {
    if (!this.fill) return;
    const data = this.fill === BLOCK ? this.block : this.block.map((c) => c.slice(0, this.fill));
    this.port.postMessage(
      { type: 'data', frame: this.startFrame, data },
      data.map((c) => c.buffer as ArrayBuffer),
    );
    this.block = this.alloc();
    this.fill = 0;
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.recording) return true;
    const input = inputs[0];
    const n = 128;
    if (this.fill === 0) this.startFrame = currentFrame;
    for (let c = 0; c < this.channels; c++) {
      const src = input[c] ?? input[0];
      if (src) this.block[c].set(src, this.fill);
    }
    this.fill += n;
    if (this.fill >= BLOCK) this.flush();
    if (currentFrame + n >= this.stopAt) {
      this.flush();
      this.recording = false;
      this.stopAt = Infinity;
      this.port.postMessage({ type: 'done' });
    }
    return true;
  }
}

registerProcessor('sonora-recorder', RecorderProcessor);
