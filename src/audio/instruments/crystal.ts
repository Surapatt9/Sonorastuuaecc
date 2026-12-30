import { n } from '@/model/params';
import type { Params } from '@/model/types';
import { write } from '../automate';
import { ringTime, strike, strikeWide } from '../dsp/modal';
import { createEffectNode, type EffectNode } from '../effects/nodes';
import { unplug } from '../unplug';
import { CRYSTAL_TONES, type CrystalTone } from './crystalTones';
import { Envelope } from './envelope';
import { Finish } from './finish';
import { holdTime } from '../dsp/hold';
import { PitchBus } from './pitchBus';
import { rack, RACK_TAIL, resonanceSend } from './resonator';
import { borrowSamples, type SampleSet } from './sampleBank';
import { bytesOf, shared, type Shared } from './shared';
import { ToneStage } from './toneStage';
import { velocityGain, VoicePool, type Instrument, type Voice } from './types';

const RATE = 44100;
const STEP = 6;
const FIRST = 36;
const LAST = 108;
const LONGEST = 7;

interface Ringing {
  root: number;
  body: AudioBuffer;
  spark: AudioBuffer | null;
}
/** lets the page draw between two notes of the calculation; timers would be slowed down in a hidden tab */
const breathe = (): Promise<void> =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
const hzOf = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

async function ring(t: CrystalTone): Promise<Ringing[]> {
  const out: Ringing[] = [];
  for (let root = FIRST; root <= LAST; root += STEP) {
    const hz = hzOf(root);
    const stretch = 2 ** ((-(root - 72) / 12) * t.keyDecay);
    const make = (modes: CrystalTone['body'], wide: boolean): AudioBuffer => {
      const sec = ringTime(modes, hz, RATE, stretch, LONGEST);
      const data = wide ? strikeWide(modes, hz, RATE, sec, stretch, t.beat) : [strike(modes, hz, RATE, sec, stretch)];
      const b = new AudioBuffer({ length: data[0].length, numberOfChannels: data.length, sampleRate: RATE });
      data.forEach((d, c) => b.copyToChannel(d, c));
      return b;
    };
    // the highest keys have no room left for the upper modes
    out.push({ root, body: make(t.body, true), spark: t.spark[0][0] * hz < RATE * 0.45 ? make(t.spark, false) : null });
    await breathe();
  }
  return out;
}
const ringOf = (t: CrystalTone): Shared<Ringing[]> =>
  shared(`glass:${t.id}`, { make: () => ring(t), bytes: (all) => all.reduce((sum, r) => sum + bytesOf(r.body) + bytesOf(r.spark), 0) });
const reverbParams = (space: number): Params => ({
  space: space > 5 ? 'cathedral' : 'hall',
  decay: space,
  predelay: 14,
  damping: 28,
  lowCut: 220,
  highCut: 15000,
  width: 100,
  mix: 100,
});
const CHORUS: Params = { rate: 0.55, depth: 46, delay: 13, feedback: 0, width: 100, mix: 100 };
const sendOf = (percent: number, most: number): number => (percent / 100) ** 1.5 * most;
const REVERB = 1.1;
const CHORUS_SEND = 0.8;

/**
 * Glass, crystal and metal keys. A note is a recorded strike (where there is one), the modes of the body it hits and the
 * sparkle of the strike, each at a level that follows velocity and brightness. All keys share a rack of glasses that rings
 * along, a chorus, a reverb and a stereo width control.
 */
export class CrystalInstrument implements Instrument {
  readonly output: AudioNode;
  readonly ready: Promise<void>;
  private readonly tone: CrystalTone;
  private readonly stage: ToneStage;
  private readonly pool: VoicePool;
  private readonly lfo: OscillatorNode;
  private readonly pitch: PitchBus;
  private readonly mix: GainNode;
  /** left → left, left → right, right → left, right → right */
  private readonly cross: GainNode[];
  private readonly split: ChannelSplitterNode;
  private readonly merge: ChannelMergerNode;
  private readonly sends: Record<'resonance' | 'chorus' | 'reverb', GainNode>;
  private readonly finish: Finish;
  private readonly giveBack: (() => void)[];
  private glasses: ConvolverNode | null = null;
  private chorus: EffectNode | null = null;
  private reverb: EffectNode | null = null;
  private set: SampleSet | null = null;
  private notes: Ringing[] = [];
  private p: Params = {};
  private disposed = false;

  constructor(
    private readonly ctx: BaseAudioContext,
    toneId: string,
    trimDb: number,
  ) {
    this.tone = CRYSTAL_TONES.get(toneId) ?? CRYSTAL_TONES.get('celesta')!;
    this.stage = new ToneStage(ctx, trimDb, false);
    this.pool = new VoicePool(ctx, 32);
    this.lfo = ctx.createOscillator();
    this.lfo.start();
    this.pitch = new PitchBus(ctx, this.lfo, (st) => Math.pow(2, st / 12) - 1);
    this.mix = ctx.createGain();
    this.mix.channelCount = 2;
    this.mix.channelCountMode = 'explicit';
    this.finish = new Finish(ctx, false);
    this.output = this.finish.output;
    const send = (): GainNode => {
      const g = ctx.createGain();
      g.gain.value = 0;
      return g;
    };
    this.sends = { resonance: send(), chorus: send(), reverb: send() };
    this.stage.output.connect(this.mix);
    this.split = ctx.createChannelSplitter(2);
    this.merge = ctx.createChannelMerger(2);
    this.cross = [0, 1, 2, 3].map(() => ctx.createGain());
    this.mix.connect(this.split);
    this.cross.forEach((g, i) => {
      this.split.connect(g, i >> 1);
      g.connect(this.merge, 0, i & 1);
    });
    this.merge.connect(this.finish.input);
    const glass = ringOf(this.tone);
    const strike = this.tone.sample ? borrowSamples(this.tone.sample.set, ctx) : null;
    this.giveBack = [glass.borrow(ctx), ...(strike ? [strike.giveBack] : [])];
    this.ready = Promise.all([glass.value, strike?.samples ?? null]).then(([r, s]) => {
      this.notes = r;
      this.set = s;
    });
    this.ready.catch(() => {});
  }

  get activeVoices(): number {
    return this.pool.size;
  }

  /** the shared rooms are only built once they are heard */
  private open(key: 'resonance' | 'chorus' | 'reverb'): void {
    const { ctx, sends } = this;
    if (key === 'resonance' && !this.glasses) {
      this.glasses = ctx.createConvolver();
      this.glasses.normalize = false;
      this.glasses.buffer = rack(ctx.sampleRate);
      this.stage.output.connect(sends.resonance).connect(this.glasses).connect(this.mix);
    } else if (key === 'chorus' && !this.chorus) {
      this.chorus = createEffectNode(ctx, 'chorus', CHORUS, 120, false);
      this.stage.output.connect(sends.chorus).connect(this.chorus.input);
      this.chorus.output.connect(this.mix);
    } else if (key === 'reverb' && !this.reverb) {
      this.reverb = createEffectNode(ctx, 'reverb', reverbParams(n(this.p, 'space', 2.6)), 120, false);
      this.stage.output.connect(sends.reverb);
      // what rings along and the chorus are in the same room
      sends.resonance.connect(sends.reverb);
      sends.reverb.connect(this.reverb.input);
      this.reverb.output.connect(this.mix);
    }
  }
  private static level(key: string, v: number): number {
    return key === 'resonance' ? resonanceSend(v) : sendOf(v, key === 'chorus' ? CHORUS_SEND : REVERB);
  }
  private static sides(width: number): [same: number, other: number] {
    const w = width / 100;
    return [(1 + w) / 2, (1 - w) / 2];
  }

  setParams(p: Params): void {
    const before = this.p;
    this.p = p;
    this.stage.set({ ...p, tone: n(p, 'brightness', 50) });
    const t = this.ctx.currentTime;
    const to = (a: AudioParam, v: number): void => {
      if (t === 0) a.value = v;
      else a.setTargetAtTime(v, t, 0.015);
    };
    to(this.lfo.frequency, n(p, 'lfoRate', 5));
    for (const key of ['resonance', 'chorus', 'reverb'] as const) {
      if (n(p, key)) this.open(key);
      to(this.sends[key].gain, CrystalInstrument.level(key, n(p, key)));
    }
    if (this.reverb && n(before, 'space', 2.6) !== n(p, 'space', 2.6)) this.reverb.set(reverbParams(n(p, 'space', 2.6)), 120);
    const [same, other] = CrystalInstrument.sides(n(p, 'width', 100));
    this.cross.forEach((g, i) => to(g.gain, i === 0 || i === 3 ? same : other));
    this.finish.set({ tilt: n(p, 'tone', 50) });
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    if (this.disposed || !this.notes.length) return null;
    const { ctx, p, tone } = this;
    const key = Math.max(0, Math.min(127, pitch + n(p, 'transpose')));
    const r = this.notes[Math.max(0, Math.min(this.notes.length - 1, Math.round((key - FIRST) / STEP)))];
    const at = Math.max(when, ctx.currentTime);
    const dyn = n(p, 'dynamics', 100) / 100;
    const hard = 1 - (1 - velocity / 127) * Math.min(1, dyn);
    const bright = n(p, 'brightness', 50) / 100;
    const amp = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-0.55, Math.min(0.55, (key - 72) / 44));
    // a held note that is told not to ring for ever
    const hold = n(p, 'hold', 100) / 100;
    const fall = hold < 1 ? ctx.createGain() : null;
    if (fall) {
      fall.gain.setValueAtTime(1, at);
      fall.gain.setTargetAtTime(0, at + n(p, 'attack') / 1000, holdTime(hold));
      amp.connect(fall).connect(pan);
    } else amp.connect(pan);
    pan.connect(this.stage.input);
    const peak = velocityGain(velocity, dyn);
    const env = new Envelope(
      amp.gain,
      at,
      Math.max(0.0008, n(p, 'attack') / 1000),
      n(p, 'decay', 1500) / 1000,
      (peak * n(p, 'sustain', 100)) / 100,
      peak,
    );
    const parts: { src: AudioBufferSourceNode; gain: GainNode; rate: number; end: number }[] = [];
    const add = (buffer: AudioBuffer, rate: number, level: number, from = 0, length?: number): void => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = level;
      src.connect(gain).connect(amp);
      if (length === undefined) src.start(at);
      else src.start(at, from, length);
      parts.push({ src, gain, rate, end: at + (length ?? buffer.duration) / rate });
    };
    const rate = 2 ** ((key - r.root) / 12);
    add(r.body, rate, 0.5);
    // a harder strike and a brighter setting wake the upper modes
    if (r.spark && bright > 0.01) add(r.spark, rate, 0.9 * (0.15 + 0.85 * hard ** 1.6) * bright * 2);
    if (this.set && tone.sample) {
      const v = Math.min(velocity, tone.sample.velocity ?? 127);
      const z = this.set.zones.find((x) => key >= x.lo && key <= x.hi && v >= x.vlo && v <= x.vhi);
      if (z)
        add(this.set.buffer, 2 ** ((key - z.root) / 12 - z.tune / 1200), z.gain * 1.6 * 10 ** (tone.sample.db / 20), z.start, z.duration);
    }
    const natural = Math.max(...parts.map((x) => x.end));

    const follow: GainNode[] = [];
    const unfollow = this.pitch.add(
      () => {
        for (const x of parts) {
          const g = ctx.createGain();
          g.gain.value = x.rate;
          this.pitch.output.connect(g).connect(x.src.playbackRate);
          follow.push(g);
        }
      },
      () => {
        for (const g of follow) {
          unplug(this.pitch.output, g);
          g.disconnect();
        }
      },
    );
    let left = parts.length;
    for (const x of parts)
      x.src.onended = () => {
        x.src.disconnect();
        x.gain.disconnect();
        if (--left) return;
        unfollow();
        amp.disconnect();
        fall?.disconnect();
        pan.disconnect();
      };
    let stopped = false;
    const finish = (t: number, seconds: number): void => {
      env.release(t, seconds);
      voice.endAt = Math.min(natural, Math.max(t, at) + seconds * 1.4);
      for (const x of parts) x.src.stop(voice.endAt);
      stopped = true;
    };
    const release = Math.max(0.02, n(p, 'release', 900) / 1000);
    const voice: Voice = {
      pitch,
      startAt: at,
      endAt: natural,
      release: (t) => {
        if (!stopped) finish(t, release);
      },
      kill: (t) => {
        if (voice.endAt > t) finish(Math.max(t, ctx.currentTime), 0.03);
      },
    };
    if (duration !== null) voice.release(at + Math.max(0.03, duration));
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
    if (key === 'resonance' || key === 'chorus' || key === 'reverb') {
      if (value) this.open(key);
      write(this.sends[key].gain, CrystalInstrument.level(key, value), at, jump);
    } else if (key === 'width') {
      const [same, other] = CrystalInstrument.sides(value);
      this.cross.forEach((g, i) => write(g.gain, i === 0 || i === 3 ? same : other, at, jump));
    } else if (key === 'tone') this.finish.param('tilt', value, at, jump);
    else this.stage.param(key === 'brightness' ? 'tone' : key, value, at, jump);
    if (key === 'lfoRate') write(this.lfo.frequency, value, at, jump);
  }
  cancelControl(at: number): void {
    this.stage.cancel(at);
    this.finish.cancel(at);
    this.pitch.cancel(at);
    for (const a of [this.lfo.frequency, ...Object.values(this.sends).map((g) => g.gain), ...this.cross.map((g) => g.gain)])
      a.cancelScheduledValues(at);
  }
  stopAll(t: number): void {
    this.pool.stopAll(t);
  }
  cancelFrom(t: number): void {
    this.pool.cancelFrom(t);
  }
  dispose(): void {
    this.disposed = true;
    this.pool.stopAll(this.ctx.currentTime);
    this.pitch.dispose();
    this.lfo.stop();
    this.lfo.disconnect();
    this.stage.dispose();
    this.finish.dispose();
    this.giveBack.forEach((f) => f());
    this.chorus?.dispose();
    this.reverb?.dispose();
    this.glasses?.disconnect();
    for (const x of [...Object.values(this.sends), this.mix, this.split, ...this.cross, this.merge]) x.disconnect();
  }
}
/** seconds the shared rooms ring on after the last note */
export const crystalTail = (p: Params): number => (n(p, 'resonance') ? RACK_TAIL : 0) + (n(p, 'reverb') ? n(p, 'space', 2.6) : 0);
