import { n } from '@/model/params';
import type { Params } from '@/model/types';
import { write } from '../automate';
import { SamplerInstrument, type SamplerOptions } from './sampler';
import { RAMP } from './toneStage';
import type { Instrument, Voice } from './types';

/** a second recording that is played together with the main one */
export interface Layer {
  source: string;
  /** loudness when the layer is turned all the way up */
  db: number;
  /** semitones above the note that is played */
  transpose?: number;
  /** its own attack, release, tone and so on. Release follows the sound's own when that is turned */
  params?: Params;
}
const amount = (percent: number): number => (percent / 100) ** 1.6;

/**
 * A piano with strings or voices under it: several samplers that are played as one. The layers go through the tone stage of
 * the first, so tone, drive, width and every other control act on the whole sound, and `layer` says how much of them there is.
 */
export class LayeredInstrument implements Instrument {
  readonly ready: Promise<void>;
  private readonly main: SamplerInstrument;
  private readonly under: { layer: Layer; inst: SamplerInstrument }[];
  private readonly level: GainNode;

  constructor(
    private readonly ctx: BaseAudioContext,
    source: string,
    layers: Layer[],
    opt: SamplerOptions,
    /** the settings the layers were made for */
    private readonly base: Params,
  ) {
    this.main = new SamplerInstrument(ctx, source, opt);
    this.level = ctx.createGain();
    this.level.connect(this.main.input);
    this.under = layers.map((layer) => {
      const inst = new SamplerInstrument(ctx, layer.source, { trimDb: layer.db });
      inst.output.connect(this.level);
      return { layer, inst };
    });
    this.ready = Promise.all(this.all.map((x) => x.ready)).then(() => {});
    this.ready.catch(() => {});
  }
  private get all(): SamplerInstrument[] {
    return [this.main, ...this.under.map((x) => x.inst)];
  }
  get output(): AudioNode {
    return this.main.output;
  }
  get activeVoices(): number {
    return this.all.reduce((sum, x) => sum + x.activeVoices, 0);
  }

  setParams(p: Params): void {
    this.main.setParams(p);
    const t = this.ctx.currentTime;
    const v = amount(n(p, 'layer'));
    if (t === 0) this.level.gain.value = v;
    else this.level.gain.setTargetAtTime(v, t, RAMP);
    for (const { layer, inst } of this.under) {
      const own = layer.params ?? {};
      inst.setParams({
        dynamics: n(p, 'dynamics', 100),
        ...own,
        attack: Math.max(n(own, 'attack'), n(p, 'attack')),
        release: (n(own, 'release', 250) * n(p, 'release', 250)) / n(this.base, 'release', 250),
        transpose: n(p, 'transpose') + (layer.transpose ?? 0),
        ...Object.fromEntries(['hold', 'sustain', 'decay', 'glide', 'lfoRate'].map((k) => [k, p[k]])),
      });
    }
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    const voices = this.all.map((x) => x.play(pitch, velocity, when, duration)).filter((v): v is Voice => !!v);
    if (voices.length < 2) return voices[0] ?? null;
    return {
      pitch,
      startAt: voices[0].startAt,
      get endAt() {
        return Math.max(...voices.map((v) => v.endAt));
      },
      release: (t) => voices.forEach((v) => v.release(t)),
      kill: (t) => voices.forEach((v) => v.kill(t)),
    };
  }

  bend(semitones: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    for (const x of this.all) x.bend(semitones, at, slot, jump);
  }
  wheel(value: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    for (const x of this.all) x.wheel(value, at, slot, jump);
  }
  param(key: string, value: number, at: number, jump: boolean): void {
    if (key === 'layer') write(this.level.gain, amount(value), at, jump);
    else this.main.param(key, value, at, jump);
    if (key === 'lfoRate') for (const x of this.under) x.inst.param(key, value, at, jump);
  }
  cancelControl(at: number): void {
    this.level.gain.cancelScheduledValues(at);
    for (const x of this.all) x.cancelControl(at);
  }
  stopAll(t: number): void {
    for (const x of this.all) x.stopAll(t);
  }
  cancelFrom(t: number): void {
    for (const x of this.all) x.cancelFrom(t);
  }
  dispose(): void {
    for (const x of this.all) x.dispose();
    this.level.disconnect();
  }
}
