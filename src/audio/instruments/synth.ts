import type { Params } from '@/model/types';
import { b, n, s } from '@/model/params';
import { write } from '../automate';
import { holdTime } from '../dsp/hold';
import { unplug } from '../unplug';
import { Envelope } from './envelope';
import { Finish } from './finish';
import { PitchBus } from './pitchBus';
import { ToneStage } from './toneStage';
import { velocityGain, VoicePool, type Instrument, type Voice } from './types';

const hz = (pitch: number): number => 440 * Math.pow(2, (pitch - 69) / 12);

/** harmonic recipes for waves the browser has no name for */
const HARMONICS: Record<string, number[]> = {
  organ: [0, 0.8, 1, 0.55, 0.7, 0, 0.35, 0, 0.45, 0, 0, 0, 0.12, 0, 0, 0, 0.2],
  hollow: [0, 1, 0, 0.42, 0, 0.12, 0, 0.05, 0, 0.02],
  glass: [0, 1, 0.12, 0, 0.3, 0, 0, 0.16, 0, 0, 0, 0.07, 0, 0.04],
  vocal: [0, 0.6, 1, 0.75, 0.3, 0.12, 0.2, 0.28, 0.16, 0.05, 0.03],
};
const waves = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
function wave(ctx: BaseAudioContext, name: string): PeriodicWave | null {
  let m = waves.get(ctx);
  if (!m) waves.set(ctx, (m = new Map()));
  let w = m.get(name);
  if (!w) {
    let imag: Float32Array<ArrayBuffer>;
    if (name === 'pulse') {
      imag = new Float32Array(64);
      for (let k = 1; k < 64; k++) imag[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.22);
    } else if (HARMONICS[name]) imag = Float32Array.from(HARMONICS[name]);
    else return null;
    w = ctx.createPeriodicWave(new Float32Array(imag.length), imag);
    m.set(name, w);
  }
  return w;
}

const noises = new WeakMap<BaseAudioContext, AudioBuffer>();
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let nb = noises.get(ctx);
  if (!nb) {
    nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nb.getChannelData(0);
    let x = 0x1234567;
    for (let i = 0; i < d.length; i++) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      d[i] = ((x >>> 0) / 4294967296) * 2 - 1;
    }
    noises.set(ctx, nb);
  }
  return nb;
}

/** Two detunable oscillators with unison, sub, noise and FM into a resonant filter; two envelopes and one LFO. */
export class SynthInstrument implements Instrument {
  readonly ready = Promise.resolve();
  private readonly stage: ToneStage;
  private readonly finish: Finish;
  private readonly pool: VoicePool;
  private readonly lfo: OscillatorNode;
  private readonly lfoFilter: GainNode;
  private readonly lfoPitch: GainNode;
  private readonly pitch: PitchBus;
  /** what every voice adds to its cutoff: the LFO, and automation as a distance in cents from the knob */
  private readonly filterBus: GainNode;
  private readonly cutShift: ConstantSourceNode;
  /** the same for resonance; only connected once it is automated */
  private readonly resShift: ConstantSourceNode;
  private resonant = false;
  private readonly filters = new Set<BiquadFilterNode>();
  private p: Params = {};
  private last: { voice: Voice; pitch: number } | null = null;
  private vibrato = false;
  /** the pitch of every voice that exists now, and whether the vibrato moves it */
  private readonly pitches = new Set<{ params: AudioParam[]; wired: boolean }>();

  constructor(
    private readonly ctx: BaseAudioContext,
    trimDb: number,
  ) {
    this.stage = new ToneStage(ctx, trimDb, false);
    this.finish = new Finish(ctx, true);
    this.stage.output.connect(this.finish.input);
    this.pool = new VoicePool(ctx, 20);
    this.lfo = ctx.createOscillator();
    this.lfoFilter = ctx.createGain();
    this.lfoPitch = ctx.createGain();
    this.lfoFilter.gain.value = 0;
    this.lfoPitch.gain.value = 0;
    this.filterBus = ctx.createGain();
    this.lfo.connect(this.lfoFilter).connect(this.filterBus);
    this.lfo.connect(this.lfoPitch);
    this.lfo.start();
    this.pitch = new PitchBus(ctx, this.lfo, (st) => st * 100);
    this.cutShift = ctx.createConstantSource();
    this.cutShift.offset.value = 0;
    this.cutShift.connect(this.filterBus);
    this.cutShift.start();
    this.resShift = ctx.createConstantSource();
    this.resShift.offset.value = 0;
    this.resShift.start();
  }

  get output(): AudioNode {
    return this.finish.output;
  }
  get activeVoices(): number {
    return this.pool.size;
  }

  setParams(p: Params): void {
    this.p = p;
    this.stage.set(p);
    // unison copies stand apart by themselves, a single one is spread out here
    this.finish.set({ width: n(p, 'unison', 1) > 1 ? 0 : n(p, 'width') });
    const t = this.ctx.currentTime;
    this.lfo.frequency.setValueAtTime(n(p, 'lfoRate', 5), t);
    this.lfoFilter.gain.setTargetAtTime(n(p, 'lfoFilter') * 24, t, 0.02);
    this.lfoPitch.gain.setTargetAtTime(n(p, 'vibrato') * 0.5, t, 0.02);
    this.vibrato = n(p, 'vibrato') > 0;
    if (this.vibrato) for (const x of this.pitches) this.wire(x);
  }
  /** an oscillator whose pitch is moved from outside costs four times as much, so it is only done while there is a vibrato */
  private wire(x: { params: AudioParam[]; wired: boolean }): void {
    if (x.wired) return;
    x.wired = true;
    for (const d of x.params) this.lfoPitch.connect(d);
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    const { ctx, p } = this;
    const at = Math.max(when, ctx.currentTime);
    const nodes: AudioNode[] = [];
    const sources: AudioScheduledSourceNode[] = [];
    const note = pitch + n(p, 'transpose');
    const vel = velocityGain(velocity, n(p, 'dynamics', 100) / 100);
    const mono = b(p, 'mono');
    const glide = n(p, 'glide') / 1000;

    const filter = ctx.createBiquadFilter();
    filter.type = s(p, 'filterType', 'lowpass') as BiquadFilterType;
    const track = (note - 60) * 100 * (n(p, 'keytrack', 40) / 100);
    filter.frequency.value = Math.min(ctx.sampleRate * 0.45, n(p, 'cutoff', 4000));
    filter.Q.value = filter.type === 'lowpass' || filter.type === 'highpass' ? n(p, 'resonance') * 0.24 : 0.5 + n(p, 'resonance') * 0.12;
    const amp = ctx.createGain();
    nodes.push(filter, amp);
    const hold = n(p, 'hold', 100) / 100;
    if (hold < 1) {
      // a held note that is told not to ring for ever
      const fall = ctx.createGain();
      fall.gain.setValueAtTime(1, at);
      fall.gain.setTargetAtTime(0, at + n(p, 'attack', 2) / 1000, holdTime(hold));
      filter.connect(fall).connect(amp).connect(this.stage.input);
      nodes.push(fall);
    } else filter.connect(amp).connect(this.stage.input);
    this.filterBus.connect(filter.detune);
    this.filters.add(filter);
    if (this.resonant) this.resShift.connect(filter.Q);
    // slow sweeps, as pads have them, sound the same when the filter follows a few hundred times a second
    if (n(p, 'fAttack', 1) >= 40 && n(p, 'fDecay', 300) >= 400)
      for (const a of [filter.detune, filter.frequency, filter.Q, filter.gain]) a.automationRate = 'k-rate';

    const envAmt = n(p, 'envAmount') * 48 * (0.55 + 0.45 * (velocity / 127));
    const fenv = new Envelope(
      filter.detune,
      at,
      Math.max(0.001, n(p, 'fAttack', 1) / 1000),
      n(p, 'fDecay', 300) / 1000,
      track + envAmt * (n(p, 'fSustain') / 100),
      track + envAmt,
      track,
    );
    const env = new Envelope(
      amp.gain,
      at,
      Math.max(0.0015, n(p, 'attack', 2) / 1000),
      n(p, 'decay', 300) / 1000,
      vel * (n(p, 'sustain', 70) / 100),
      vel,
    );
    const releaseTime = Math.max(0.02, n(p, 'release', 200) / 1000);

    const prev = mono ? this.last : null;
    const legato = prev && prev.voice.endAt > at - 0.02 ? prev : null;
    const detunables: AudioParam[] = [];
    const punch = n(p, 'punch');
    const slide = (param: AudioParam, f: number) => {
      param.setValueAtTime(f, at);
      if (legato && glide > 0.002) {
        param.setValueAtTime(f * Math.pow(2, (legato.pitch - pitch) / 12), at);
        param.setTargetAtTime(f, at, glide / 3);
      }
    };

    const unison = Math.max(1, Math.round(n(p, 'unison', 1)));
    const spread = n(p, 'spread');
    const width = n(p, 'width') / 100;
    const fm = n(p, 'fmAmount') / 100;
    let mod: GainNode | null = null;
    if (fm > 0.003) {
      const m = ctx.createOscillator();
      mod = ctx.createGain();
      const fmHz = hz(note) * n(p, 'fmRatio', 2);
      slide(m.frequency, fmHz);
      const depth = fmHz * fm * 5 * (0.35 + 0.65 * (velocity / 127));
      mod.gain.setValueAtTime(depth, at);
      mod.gain.setTargetAtTime(depth * (n(p, 'fmSustain', 20) / 100), at, Math.max(0.005, n(p, 'fmDecay', 400) / 3000));
      m.connect(mod);
      sources.push(m);
      nodes.push(mod);
    }

    const bus = (level: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(filter);
      nodes.push(g);
      return g;
    };
    const osc = (name: string, semis: number, cents: number, out: GainNode, pan: number, useFm: boolean) => {
      const o = ctx.createOscillator();
      const w = wave(ctx, name);
      if (w) o.setPeriodicWave(w);
      else o.type = name as OscillatorType;
      slide(o.frequency, hz(note + semis));
      o.detune.value = cents;
      // a vibrato is slow enough to be followed a few hundred times a second
      if (punch <= 0.5) o.detune.automationRate = 'k-rate';
      detunables.push(o.detune);
      if (useFm && mod) mod.connect(o.frequency);
      if (Math.abs(pan) > 0.01) {
        const sp = ctx.createStereoPanner();
        sp.pan.value = pan;
        o.connect(sp).connect(out);
        nodes.push(sp);
      } else o.connect(out);
      sources.push(o);
    };
    const norm = 0.32 / Math.sqrt(unison);
    const l1 = n(p, 'osc1Level', 100) / 100;
    const l2 = n(p, 'osc2Level') / 100;
    const bus1 = l1 > 0.001 ? bus(l1 * norm) : null;
    const bus2 = l2 > 0.001 ? bus(l2 * norm) : null;
    for (let u = 0; u < unison; u++) {
      const x = unison === 1 ? 0 : (u / (unison - 1)) * 2 - 1;
      if (bus1) osc(s(p, 'osc1Wave', 'sawtooth'), n(p, 'osc1Octave') * 12, x * spread, bus1, x * width, true);
      if (bus2)
        osc(
          s(p, 'osc2Wave', 'sawtooth'),
          n(p, 'osc2Octave') * 12 + n(p, 'osc2Semi'),
          -x * spread * 0.8 + n(p, 'osc2Detune'),
          bus2,
          -x * width,
          false,
        );
    }
    const sub = n(p, 'subLevel') / 100;
    if (sub > 0.001) osc('sine', -12, 0, bus(sub * 0.42), 0, false);
    const noise = n(p, 'noiseLevel') / 100;
    if (noise > 0.001) {
      const nz = ctx.createBufferSource();
      nz.buffer = noiseBuffer(ctx);
      nz.loop = true;
      nz.connect(bus(noise * 0.2));
      sources.push(nz);
    }
    // a falling pitch at the start gives basses and leads their punch
    if (punch > 0.5)
      for (const d of detunables) {
        const base = d.value;
        d.setValueAtTime(base + punch * 24, at);
        d.setTargetAtTime(base, at, 0.028);
      }

    const unfollow = this.pitch.add(
      () => detunables.forEach((d) => this.pitch.output.connect(d)),
      () => detunables.forEach((d) => unplug(this.pitch.output, d)),
    );
    const pitched = { params: detunables, wired: false };
    this.pitches.add(pitched);
    if (this.vibrato) this.wire(pitched);

    for (const x of sources) x.start(at);
    let left = sources.length;
    const done = () => {
      if (--left > 0) return;
      unplug(this.filterBus, filter.detune);
      this.filters.delete(filter);
      if (this.resonant) unplug(this.resShift, filter.Q);
      unfollow();
      this.pitches.delete(pitched);
      if (pitched.wired) for (const d of detunables) unplug(this.lfoPitch, d);
      for (const x of [...sources, ...nodes]) x.disconnect();
    };
    for (const x of sources) x.onended = done;

    let released = false;
    const finish = (t: number, seconds: number) => {
      env.release(t, seconds);
      if (seconds > 0.05) fenv.release(t, seconds * 1.4);
      voice.endAt = Math.max(t, at) + seconds * 1.4;
      for (const x of sources) x.stop(voice.endAt);
      released = true;
    };
    const voice: Voice = {
      pitch,
      startAt: at,
      endAt: Infinity,
      release: (t) => {
        if (!released) finish(t, releaseTime);
      },
      kill: (t) => {
        if (voice.endAt > t) finish(Math.max(t, ctx.currentTime), 0.03);
      },
    };
    if (prev && prev.voice.endAt > at) prev.voice.kill(at);
    if (duration !== null) voice.release(at + Math.max(0.02, duration));
    if (mono) this.last = { voice, pitch };
    this.pool.add(voice);
    return voice;
  }

  bend(semitones: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    this.pitch.bend(semitones, at, slot, jump);
  }
  wheel(value: number, at: number, slot: 0 | 1 = 0, jump = false): void {
    this.pitch.wheel(value, at, slot, jump);
  }
  param(key: string, value: number, at: number, jump: boolean): void {
    const { p } = this;
    if (key === 'cutoff') write(this.cutShift.offset, 1200 * Math.log2(Math.max(20, value) / n(p, 'cutoff', 4000)), at, jump);
    else if (key === 'resonance') {
      if (!this.resonant) {
        this.resonant = true;
        for (const f of this.filters) this.resShift.connect(f.Q);
      }
      write(this.resShift.offset, (value - n(p, 'resonance')) * (s(p, 'filterType', 'lowpass') === 'bandpass' ? 0.12 : 0.24), at, jump);
    } else if (key === 'width') {
      if (n(p, 'unison', 1) <= 1) this.finish.param('width', value, at, jump);
    } else if (key === 'lfoFilter') write(this.lfoFilter.gain, value * 24, at, jump);
    else if (key === 'lfoRate') write(this.lfo.frequency, value, at, jump);
    this.stage.param(key, value, at, jump);
  }
  cancelControl(at: number): void {
    this.stage.cancel(at);
    this.finish.cancel(at);
    this.pitch.cancel(at);
    for (const a of [this.cutShift.offset, this.resShift.offset, this.lfoFilter.gain, this.lfo.frequency]) a.cancelScheduledValues(at);
  }

  stopAll(t: number): void {
    this.pool.stopAll(t);
    this.last = null;
  }
  cancelFrom(t: number): void {
    this.pool.cancelFrom(t);
  }
  dispose(): void {
    this.pool.stopAll(this.ctx.currentTime);
    this.pitch.dispose();
    for (const x of [this.lfo, this.cutShift, this.resShift]) x.stop();
    for (const x of [this.lfo, this.lfoFilter, this.lfoPitch, this.filterBus, this.cutShift, this.resShift]) x.disconnect();
    this.stage.dispose();
    this.finish.dispose();
  }
}
