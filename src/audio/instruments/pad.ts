import { b, n } from '@/model/params';
import type { PadStack, PadState, Params } from '@/model/types';
import { write } from '../automate';
import type { Layer } from './layered';
import { ProInstrument } from './pro';
import { SamplerInstrument } from './sampler';
import { joined, type Instrument, type Voice } from './types';

const RAMP = 0.02;
/** a pad may be stacked on two others */
export const MAX_LAYERS = 2;
const amount = (percent: number): number => (percent / 100) ** 1.6;

interface Under {
  layer: Layer;
  inst: SamplerInstrument;
  filter: BiquadFilterNode;
}
interface Stacked {
  key: string;
  octave: number;
  inst: Instrument;
  gain: GainNode;
}

/**
 * A synth pad: the polyphonic synth of the studio, where the sound asks for it with recordings under it (strings, voices,
 * a piano), and on request up to two more pads on top. All of them are played as one instrument.
 */
export class PadInstrument implements Instrument {
  readonly output: GainNode;
  readonly ready: Promise<void>;
  private readonly main: ProInstrument;
  private readonly under: Under[];
  /** how loud the recordings are, behind their filters */
  private readonly bed: GainNode;
  private readonly trim: GainNode;
  private stacked: Stacked[] = [];
  private p: Params = {};
  private bpm = 120;
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    layers: Layer[],
    trimDb: number,
    /** the settings the layers were made for */
    private readonly base: Params,
    private readonly make: (presetId: string) => Instrument,
  ) {
    this.output = ctx.createGain();
    this.trim = ctx.createGain();
    this.main = new ProInstrument(ctx, trimDb);
    this.main.output.connect(this.trim).connect(this.output);
    this.bed = ctx.createGain();
    this.bed.connect(this.main.input);
    this.under = layers.map((layer) => {
      const inst = new SamplerInstrument(ctx, layer.source, { trimDb: layer.db });
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      inst.output.connect(filter).connect(this.bed);
      return { layer, inst, filter };
    });
    this.ready = Promise.all([this.main, ...this.under.map((x) => x.inst)].map((x) => x.ready)).then(() => {});
    this.ready.catch(() => {});
  }
  private get all(): Instrument[] {
    return [this.main, ...this.under.map((x) => x.inst), ...this.stacked.map((x) => x.inst)];
  }
  get activeVoices(): number {
    return this.all.reduce((sum, x) => sum + x.activeVoices, 0);
  }

  private glide(a: AudioParam, v: number): void {
    const t = this.ctx.currentTime;
    if (t === 0) a.value = v;
    else a.setTargetAtTime(v, t, RAMP);
  }
  /**
   * Recordings have no filter envelope of their own, so theirs is a little more open than the one of the synth, and comes
   * down to where the notes are when its peak is to be heard.
   */
  private open(hz: number, resonance: number): number {
    const peak = resonance / 100;
    return Math.min(this.ctx.sampleRate * 0.45, hz * (2.2 - 1.6 * peak) + 400 * (1 - peak));
  }
  private loud(): number {
    return amount(n(this.p, 'layer')) * 10 ** (n(this.p, 'level') / 20);
  }

  setParams(p: Params, _pads?: Record<string, PadState>, _gear?: Record<string, boolean>, stack?: PadStack): void {
    this.p = p;
    const ratio = (key: string, d: number): number => n(p, key, d) / Math.max(1, n(this.base, key, d));
    // what is spread behind the synth follows the width as well
    this.main.setParams({ ...p, wide: n(p, 'wide') * Math.min(1, ratio('width', 70)) });
    this.glide(this.bed.gain, this.loud());
    this.under.forEach(({ layer, inst, filter }, i) => {
      const own = layer.params ?? {};
      this.glide(filter.frequency, this.open(n(p, 'cutoff', 8000), n(p, 'resonance', 10)));
      this.glide(filter.Q, (n(p, 'resonance', 10) / 100) * 14);
      inst.setParams({
        ...own,
        // some are struck, however slowly the pad comes in; only an attack slower than that softens the hammer
        attack: Math.max(2, Math.min(2000, n(p, 'attack') - (b(own, 'strike') ? n(this.base, 'attack') : 0))),
        decay: Math.max(10, Math.min(200, ratio('decay', 300) * 100)),
        release: Math.min(4000, n(p, 'release', 250) * 1.1),
        sustain: Math.min(100, n(own, 'sustain', 100) * ratio('sustain', 100)),
        dynamics: n(p, 'dynamics', 70),
        width: n(own, 'width', 100) * ratio('width', 70),
        // in tune with the synth as they were made; more detune than that pulls them apart, one up and the next one down
        transpose: n(p, 'transpose') + (layer.transpose ?? 0) + (i % 2 ? -1 : 1) * Math.max(0, n(p, 'detune', 100) - 100) * 0.0007,
        hold: n(p, 'hold', 100),
      });
    });
    this.pile(stack);
  }
  private pile(stack: PadStack | undefined): void {
    const want = stack?.on ? stack.layers.slice(0, MAX_LAYERS) : [];
    const old = this.stacked;
    this.stacked = want.map((l, i) => {
      const key = `${i}|${l.presetId}`;
      let x = old.find((s) => s.key === key);
      if (!x) {
        const inst = this.make(l.presetId);
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        inst.output.connect(gain).connect(this.output);
        inst.setTempo?.(this.bpm);
        x = { key, octave: l.octave, inst, gain };
      }
      x.octave = l.octave;
      this.glide(x.gain.gain, amount(l.level) * 10 ** (n(this.p, 'level') / 20));
      return x;
    });
    // several pads together are about as loud as one
    this.glide(this.trim.gain, 1 / Math.sqrt(1 + want.reduce((sum, l) => sum + amount(l.level) ** 2 * 0.6, 0)));
    for (const x of old) if (!this.stacked.includes(x)) this.drop(x);
  }
  private drop(x: Stacked): void {
    const t = this.ctx.currentTime;
    x.inst.cancelFrom(t);
    x.gain.gain.cancelScheduledValues(t);
    x.gain.gain.setTargetAtTime(0, t, 0.25);
    const end = (): void => {
      x.inst.dispose();
      x.gain.disconnect();
    };
    if (this.disposed || t === 0) end();
    else setTimeout(end, 1600);
  }
  setTempo(bpm: number): void {
    this.bpm = bpm;
    this.main.setTempo(bpm);
    for (const x of this.stacked) x.inst.setTempo?.(bpm);
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    const up = n(this.p, 'transpose');
    return joined(pitch, [
      this.main.play(pitch, velocity, when, duration),
      ...(n(this.p, 'layer') > 0 ? this.under.map((x) => x.inst.play(pitch, velocity, when, duration)) : []),
      ...this.stacked.map((x) => {
        const at = pitch + up + x.octave * 12;
        return at < 0 || at > 127 ? null : x.inst.play(at, velocity, when, duration);
      }),
    ]);
  }
  bend(semitones: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    for (const x of this.all) x.bend?.(semitones, at, slot, jump);
  }
  wheel(value: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    for (const x of this.all) x.wheel?.(value, at, slot, jump);
  }
  param(key: string, value: number, at: number, jump = false): void {
    if (key === 'layer') {
      write(this.bed.gain, amount(value) * 10 ** (n(this.p, 'level') / 20), at, jump);
      return;
    }
    this.main.param(key, value, at, jump);
    if (key === 'level') write(this.bed.gain, amount(n(this.p, 'layer')) * 10 ** (value / 20), at, jump);
    else if (key === 'cutoff')
      for (const x of this.under) write(x.filter.frequency, this.open(value, n(this.p, 'resonance', 10)), at, jump);
    else if (key === 'resonance')
      for (const x of this.under) {
        write(x.filter.Q, (value / 100) * 14, at, jump);
        write(x.filter.frequency, this.open(n(this.p, 'cutoff', 8000), value), at, jump);
      }
  }
  cancelControl(at: number): void {
    this.bed.gain.cancelScheduledValues(at);
    for (const x of this.under) for (const a of [x.filter.frequency, x.filter.Q]) a.cancelScheduledValues(at);
    for (const x of this.all) x.cancelControl?.(at);
  }
  commit(): void {
    for (const x of this.all) x.commit?.();
  }
  stopAll(t: number): void {
    for (const x of this.all) x.stopAll(t);
  }
  cancelFrom(t: number): void {
    for (const x of this.all) x.cancelFrom(t);
  }
  dispose(): void {
    this.disposed = true;
    for (const x of this.all) x.dispose();
    this.stacked.forEach((x) => x.gain.disconnect());
    this.under.forEach((x) => x.filter.disconnect());
    [this.bed, this.trim, this.output].forEach((x) => x.disconnect());
  }
}
