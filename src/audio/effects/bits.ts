import { n, s } from '@/model/params';
import type { Params } from '@/model/types';
import { buildImpulse, type Space } from './impulse';

/** A running effect. `set` may be called at any time and never clicks. */
export interface EffectNode {
  readonly input: AudioNode;
  readonly output: AudioNode;
  /** seconds the effect delays the signal; a quality setting may change it */
  readonly latency: number;
  /** false when this browser cannot run the effect and the signal passes through untouched */
  readonly available: boolean;
  set(p: Params, bpm: number): void;
  /** one step of an automation curve, for the controls listed in AUTOMATABLE */
  param?(key: string, value: number, at: number, jump: boolean): void;
  /** current gain reduction in dB (≤ 0) for dynamics effects */
  reduction?(): number;
  dispose(): void;
}

const TAU = 0.012;
/** jump on a context that has not started, glide on a running one */
export const glide = (ctx: BaseAudioContext, a: AudioParam, v: number, tau = TAU): void => {
  if (ctx.currentTime === 0) a.value = v;
  else a.setTargetAtTime(v, ctx.currentTime, tau);
};
/** dry stays at full level up to half-way, so adding an effect does not make the track quieter */
export const mixGains = (percent: number): { dry: number; wet: number } => {
  const m = Math.min(1, Math.max(0, percent / 100));
  return { dry: m <= 0.5 ? 1 : 2 * (1 - m), wet: m <= 0.5 ? Math.pow(2 * m, 1.25) : 1 };
};
export const stereo = (g: GainNode): GainNode => {
  g.channelCount = 2;
  g.channelCountMode = 'explicit';
  return g;
};

/** Q of the cut filters, in dB as the Web Audio API wants it: a Butterworth slope */
export const CUT_Q = -3.0103;
const impulses = new Map<string, AudioBuffer>();
/** the echo of a room; made once for every setting of it */
export function impulse(ctx: BaseAudioContext, p: Params): { key: string; buffer: AudioBuffer } {
  const space = s(p, 'space', 'hall') as Space;
  const decay = Math.round(n(p, 'decay', 1.8) * 50) / 50;
  const damping = Math.round(n(p, 'damping', 45) / 2) * 2;
  const key = `${ctx.sampleRate}|${space}|${decay}|${damping}`;
  let buffer = impulses.get(key);
  if (!buffer) {
    const [l, r] = buildImpulse(ctx.sampleRate, space, decay, damping);
    buffer = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: ctx.sampleRate });
    buffer.copyToChannel(l, 0);
    buffer.copyToChannel(r, 1);
    impulses.set(key, buffer);
    if (impulses.size > 12) impulses.delete(impulses.keys().next().value!);
  }
  return { key, buffer };
}
