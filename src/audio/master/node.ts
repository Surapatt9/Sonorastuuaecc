import type { ChainSettings } from '@/model/mastering';
import { hasWorklets } from '../worklets/load';
import type { MasterMessage, MasterReport, MasterSetup } from '../worklets/master.worklet';
import type { Reductions } from './chain';
import { Exciter, Saturation } from './units';
import { MasterLimiter } from './limiter';

/** samples by which the chain makes the sound late at this rate */
export const masterLatency = (sr: number): number => Saturation.LATENCY + Exciter.LATENCY + new MasterLimiter(sr).latency;

/** The mastering chain as a node that can be put into any audio graph. */
export class MasterNode {
  readonly node: AudioWorkletNode;
  /** seconds */
  readonly latency: number;
  /** called about thirty times a second while sound runs through it */
  onmeter: ((r: Reductions) => void) | null = null;

  /** the module `master` has to be loaded for this context */
  constructor(ctx: BaseAudioContext, setup: MasterSetup) {
    this.node = new AudioWorkletNode(ctx, 'sonora-master', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      processorOptions: setup,
    });
    this.latency = masterLatency(ctx.sampleRate) / ctx.sampleRate;
    this.node.port.onmessage = (e: MessageEvent<MasterReport>) => this.onmeter?.(e.data.reductions);
  }
  static ready(ctx: BaseAudioContext): boolean {
    return hasWorklets(ctx, 'master');
  }
  private send(m: MasterMessage): void {
    this.node.port.postMessage(m);
  }
  set(chain: ChainSettings, jump = false): void {
    this.send({ type: 'chain', chain, jump });
  }
  /** `original` and `result` are gains: with them both can be made equally loud */
  side(mastered: boolean, original = 1, result = 1): void {
    this.send({ type: 'side', mastered, original, result });
  }
  dispose(): void {
    this.send({ type: 'dispose' });
    this.node.disconnect();
  }
}
