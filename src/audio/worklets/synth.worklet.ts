import { PolySynth, type SynthEvent } from '../dsp/polysynth';

export type SynthMessage =
  | { type: 'set'; values: number[] }
  | { type: 'events'; list: SynthEvent[] }
  | { type: 'cancelNotes'; time: number }
  | { type: 'cancelControl'; time: number }
  | { type: 'dispose' };
export interface SynthOptions {
  values: number[];
  /** offline rendering starts before any message could arrive, so a whole song travels with the constructor */
  events: SynthEvent[];
  live: boolean;
}

/** SONORA PRO SYNTH on the audio thread. */
class SynthProcessor extends AudioWorkletProcessor {
  private readonly synth = new PolySynth(sampleRate);
  private readonly live: boolean;
  private alive = true;
  private shown = 0;

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const o = options.processorOptions as SynthOptions;
    this.live = o.live;
    this.synth.set(o.values);
    this.synth.load(o.events);
    this.port.onmessage = (e: MessageEvent<SynthMessage>) => {
      const m = e.data;
      if (m.type === 'set') this.synth.set(m.values);
      else if (m.type === 'events') for (const x of m.list) this.synth.push(x);
      else if (m.type === 'cancelNotes') this.synth.cancelNotes(m.time);
      else if (m.type === 'cancelControl') this.synth.cancelControl(m.time);
      else this.alive = false;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [l, r] = outputs[0];
    this.synth.render(l, r ?? l, currentFrame, l.length);
    if (this.live) {
      const n = this.synth.active;
      if (n !== this.shown) this.port.postMessage((this.shown = n));
    }
    return this.alive;
  }
}

registerProcessor('sonora-synth', SynthProcessor);
