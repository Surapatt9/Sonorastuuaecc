/** anything that can be recorded: an input, or an instrument after its effects */
export interface Source {
  readonly channels: number;
  readonly output: AudioNode;
}

export const LIVE_BUCKET = 512;

/** Records one source as raw PCM. Blocks arrive about twelve times a second with the exact frame they begin at. */
export class Capture {
  readonly channels: number;
  /** context frame of the first sample kept */
  firstFrame = -1;
  frames = 0;
  clipped = 0;
  /** min/max pairs of what has been recorded so far, for the growing waveform */
  readonly live: number[] = [];
  onBlock: ((data: Float32Array[]) => void) | null = null;
  private blocks: Float32Array[][] = [];
  private readonly node: AudioWorkletNode;
  private readonly sink: GainNode;
  private finish: (() => void) | null = null;
  private done = false;

  constructor(
    private readonly ctx: AudioContext,
    strip: Source,
  ) {
    this.channels = strip.channels;
    this.node = new AudioWorkletNode(ctx, 'sonora-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: this.channels,
      channelCountMode: 'explicit',
      processorOptions: { channels: this.channels },
    });
    // a silent connection to the output keeps every browser processing the node
    this.sink = ctx.createGain();
    this.sink.gain.value = 0;
    strip.output.connect(this.node);
    this.node.connect(this.sink).connect(ctx.destination);
    this.node.port.onmessage = (e: MessageEvent<{ type: 'data'; frame: number; data: Float32Array[] } | { type: 'done' }>) => {
      if (e.data.type === 'data') this.take(e.data.frame, e.data.data);
      else {
        this.done = true;
        this.finish?.();
      }
    };
  }
  start(): void {
    this.node.port.postMessage({ type: 'start' });
  }

  /** blocks that ended before this frame are count-in noise and are not kept */
  keepFrom = 0;
  private take(frame: number, data: Float32Array[]): void {
    const n = data[0].length;
    if (frame + n <= this.keepFrom && !this.blocks.length) return;
    if (this.firstFrame < 0) this.firstFrame = frame;
    this.blocks.push(data);
    this.frames += n;
    const d = data[0];
    for (let i = 0; i < n; i += LIVE_BUCKET) {
      let lo = 0;
      let hi = 0;
      const e = Math.min(n, i + LIVE_BUCKET);
      for (let j = i; j < e; j++) {
        const v = d[j];
        if (v < lo) lo = v;
        else if (v > hi) hi = v;
      }
      if (hi >= 0.999 || lo <= -0.999) this.clipped++;
      this.live.push(lo, hi);
    }
    this.onBlock?.(data);
  }

  /** keep listening until `time`: sound reaches the recorder later than the music it follows */
  async stop(time: number): Promise<void> {
    if (!this.done) {
      const wait = new Promise<void>((r) => {
        this.finish = r;
      });
      this.node.port.postMessage({ type: 'stop', time });
      // a context that was suspended or lost its device never answers
      await Promise.race([wait, new Promise((r) => setTimeout(r, Math.max(0, time - this.ctx.currentTime) * 1000 + 900))]);
    }
    this.node.port.onmessage = null;
    this.node.disconnect();
    this.sink.disconnect();
  }

  toBuffer(): AudioBuffer | null {
    return joinBlocks(this.blocks, this.channels, this.ctx.sampleRate);
  }
}

export function joinBlocks(blocks: Float32Array[][], channels: number, sampleRate: number): AudioBuffer | null {
  const total = blocks.reduce((n, b) => n + (b[0]?.length ?? 0), 0);
  if (!total) return null;
  const buffer = new AudioBuffer({ length: total, numberOfChannels: channels, sampleRate });
  for (let c = 0; c < channels; c++) {
    const out = buffer.getChannelData(c);
    let o = 0;
    for (const b of blocks) {
      out.set(b[c] ?? b[0], o);
      o += b[0].length;
    }
  }
  return buffer;
}
