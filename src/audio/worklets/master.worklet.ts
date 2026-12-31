import type { ChainSettings } from '@/model/mastering';
import { MasterChain, type Reductions } from '../master/chain';

export type MasterMessage =
  | { type: 'chain'; chain: ChainSettings; jump?: boolean }
  /** what is heard, and how loud each of the two is */
  | { type: 'side'; mastered: boolean; original: number; result: number }
  | { type: 'dispose' };
export interface MasterReport {
  reductions: Reductions;
}
export interface MasterSetup {
  chain: ChainSettings;
  mastered: boolean;
  /** gains of the original and of the result */
  original?: number;
  result?: number;
  /** keep working while the original is heard, so that switching over is seamless */
  warm: boolean;
  meter: boolean;
}

/** The mastering chain on the audio thread. The original runs along with the same delay, so both can be compared. */
class MasterProcessor extends AudioWorkletProcessor {
  private readonly chain: MasterChain;
  private readonly warm: boolean;
  private readonly meter: boolean;
  private readonly dl: Float32Array;
  private readonly dr: Float32Array;
  private readonly mask: number;
  private at = 0;
  /** 0 is the original, 1 the result */
  private mix: number;
  private goal: number;
  private original = 1;
  private result = 1;
  private goalOriginal = 1;
  private goalResult = 1;
  /** samples until the chain has caught up after a rest */
  private wait = 0;
  private resting = false;
  private frames = 0;
  private alive = true;
  private l = new Float32Array(128);
  private r = new Float32Array(128);

  constructor(options: AudioWorkletNodeOptions) {
    super(options);
    const o = options.processorOptions as MasterSetup;
    this.chain = new MasterChain(sampleRate);
    this.chain.set(o.chain, true);
    this.warm = o.warm;
    this.meter = o.meter;
    this.mix = this.goal = o.mastered ? 1 : 0;
    this.original = this.goalOriginal = o.original ?? 1;
    this.result = this.goalResult = o.result ?? 1;
    const size = 2 ** Math.ceil(Math.log2(this.chain.latency + 256));
    this.mask = size - 1;
    this.dl = new Float32Array(size);
    this.dr = new Float32Array(size);
    this.port.onmessage = (e: MessageEvent<MasterMessage>) => {
      const m = e.data;
      if (m.type === 'chain') this.chain.set(m.chain, m.jump);
      else if (m.type === 'side') {
        this.goal = m.mastered ? 1 : 0;
        this.goalOriginal = m.original;
        this.goalResult = m.result;
      } else this.alive = false;
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const input = inputs[0];
    const [ol, or] = outputs[0];
    const n = ol.length;
    if (this.l.length < n) {
      this.l = new Float32Array(n);
      this.r = new Float32Array(n);
    }
    const { l, r, dl, dr, mask } = this;
    if (input[0]) {
      l.set(input[0]);
      r.set(input[1] ?? input[0]);
    } else {
      l.fill(0, 0, n);
      r.fill(0, 0, n);
    }
    const from = this.at - this.chain.latency;
    for (let i = 0; i < n; i++) {
      dl[(this.at + i) & mask] = l[i];
      dr[(this.at + i) & mask] = r[i];
    }
    this.at += n;
    const needed = this.warm || this.goal > 0 || this.mix > 0;
    if (needed) {
      if (this.resting) {
        this.resting = false;
        // what was left in the chain is old: let it pass before anything is heard of it
        this.wait = this.chain.latency + 1024;
      }
      this.chain.run(l, r, 0, n);
    } else this.resting = true;
    const step = 1 / (0.012 * sampleRate);
    const pull = 1 - Math.exp(-n / (0.02 * sampleRate));
    const o0 = this.original;
    const r0 = this.result;
    this.original += (this.goalOriginal - o0) * pull;
    this.result += (this.goalResult - r0) * pull;
    const od = (this.original - o0) / n;
    const rd = (this.result - r0) / n;
    let { mix } = this;
    const { goal } = this;
    const hold = this.wait > 0 && goal > 0;
    this.wait = Math.max(0, this.wait - n);
    for (let i = 0; i < n; i++) {
      if (mix !== goal && !hold) mix = goal > mix ? Math.min(1, mix + step) : Math.max(0, mix - step);
      const k = (from + i) & mask;
      const a = (o0 + od * i) * (1 - mix);
      const b = (r0 + rd * i) * mix;
      ol[i] = dl[k] * a + (b ? l[i] * b : 0);
      if (or) or[i] = dr[k] * a + (b ? r[i] * b : 0);
    }
    this.mix = mix;
    if (this.meter) {
      this.frames += n;
      if (this.frames > sampleRate / 30) {
        this.frames = 0;
        this.port.postMessage({ reductions: this.chain.takeReductions() } satisfies MasterReport);
      }
    }
    return this.alive;
  }
}

registerProcessor('sonora-master', MasterProcessor);
