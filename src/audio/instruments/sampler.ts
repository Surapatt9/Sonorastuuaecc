import type { Params } from '@/model/types';
import { n } from '@/model/params';
import { write } from '../automate';
import { unplug } from '../unplug';
import { Envelope } from './envelope';
import { Finish } from './finish';
import { holdTime } from '../dsp/hold';
import { PitchBus } from './pitchBus';
import { borrowSamples, fadeOf, isStereo, type SampleSet, type Zone } from './sampleBank';
import { ToneStage } from './toneStage';
import { velocityGain, VoicePool, type Instrument, type Voice } from './types';

export interface SamplerOptions {
  trimDb: number;
  cabinet?: boolean;
}
/** a sound that never fades by itself falls this fast, in dB per second, when its Decay is set to one half */
const EVEN_FADE = 6;

/** Plays multi-sampled acoustic and electric instruments. */
export class SamplerInstrument implements Instrument {
  readonly ready: Promise<void>;
  private readonly stage: ToneStage;
  private readonly finish: Finish;
  private readonly pool: VoicePool;
  private readonly lfo: OscillatorNode;
  private readonly pitch: PitchBus;
  private readonly giveBack: () => void;
  private set: SampleSet | null = null;
  private p: Params = {};
  private disposed = false;
  /** the note played last, for sliding on from it */
  private last: { pitch: number; at: number; until: number } | null = null;

  constructor(
    private readonly ctx: BaseAudioContext,
    sampleId: string,
    opt: SamplerOptions,
  ) {
    this.stage = new ToneStage(ctx, opt.trimDb, !!opt.cabinet);
    this.finish = new Finish(ctx, !isStereo(sampleId));
    this.stage.output.connect(this.finish.input);
    this.pool = new VoicePool(ctx, 40);
    this.lfo = ctx.createOscillator();
    this.lfo.start();
    this.pitch = new PitchBus(ctx, this.lfo, (st) => Math.pow(2, st / 12) - 1);
    const { samples, giveBack } = borrowSamples(sampleId, ctx);
    this.giveBack = giveBack;
    this.ready = samples.then((s) => {
      this.set = s;
    });
    this.ready.catch(() => {});
  }

  get output(): AudioNode {
    return this.finish.output;
  }
  /** a second instrument that sounds together with this one can be led through the same tone stage */
  get input(): AudioNode {
    return this.stage.input;
  }
  get activeVoices(): number {
    return this.pool.size;
  }

  setParams(p: Params): void {
    this.p = p;
    this.stage.set(p);
    this.finish.set({
      brightness: n(p, 'brightness', 50),
      resonance: n(p, 'resonance'),
      width: typeof p.width === 'number' ? p.width : undefined,
      autopan: n(p, 'autopan'),
      rate: n(p, 'lfoRate', 5),
    });
    this.lfo.frequency.setValueAtTime(n(p, 'lfoRate', 5), this.ctx.currentTime);
  }

  private zone(pitch: number, velocity: number): Zone | null {
    if (!this.set) return null;
    let best: Zone | null = null;
    for (const z of this.set.zones)
      if (pitch >= z.lo && pitch <= z.hi && velocity >= z.vlo && velocity <= z.vhi) {
        best = z;
        break;
      }
    return best;
  }

  play(pitch: number, velocity: number, when: number, duration: number | null): Voice | null {
    const z = this.zone(pitch, velocity);
    if (!z || !this.set || this.disposed) return null;
    const { ctx, p } = this;
    const at = Math.max(when, ctx.currentTime);
    const rate = Math.pow(2, (pitch - z.root + n(p, 'transpose')) / 12 - z.tune / 1200);
    const src = ctx.createBufferSource();
    src.buffer = this.set.buffer;
    src.playbackRate.value = rate;
    const amp = ctx.createGain();
    const dyn = n(p, 'dynamics', 100) / 100;
    const peak = z.gain * velocityGain(velocity, dyn);
    const attack = n(p, 'attack') / 1000;
    const releaseTime = Math.max(0.02, n(p, 'release', 250) / 1000);
    let last: AudioNode = src;
    let lp: BiquadFilterNode | null = null;
    // softer playing is darker, as on the real instrument
    const soft = (1 - velocity / 127) * dyn;
    if (soft > 0.12) {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 0;
      lp.frequency.value = Math.min(18000, 18000 * Math.pow(0.11, soft) * Math.pow(2, (pitch - 60) / 48));
      src.connect(lp);
      last = lp;
    }
    last.connect(amp).connect(this.stage.input);
    // below 100% the string is damped: it falls sooner and to a lower level than the recording does by itself
    const level = n(p, 'sustain', 100) / 100;
    const decay = Math.max(0.05, n(p, 'decay', 100) / 100);
    const env = new Envelope(amp.gain, at, Math.max(0.0008, attack), (0.26 + 1.6 * level) * decay, peak * Math.pow(level, 1.5), peak);
    const glide = n(p, 'glide') / 1000;
    const from = this.last;
    // notes of a chord start together and do not slide into each other
    if (glide > 0.001 && from && from.pitch !== pitch && at - from.at > 0.03 && at - from.until < 0.06) {
      src.playbackRate.setValueAtTime(rate * Math.pow(2, (from.pitch - pitch) / 12), at);
      src.playbackRate.exponentialRampToValueAtTime(rate, at + glide);
    }
    const mine = { pitch, at, until: duration === null ? Infinity : at + duration };
    this.last = mine;

    let natural = at + z.duration / rate;
    if (z.loop) {
      src.loop = true;
      src.loopStart = z.loop.start;
      src.loopEnd = z.loop.end;
      src.start(at, z.start);
      natural = Infinity;
    } else src.start(at, z.start, z.duration);

    // a plucked string goes on fading while its loop repeats: a second gain keeps the envelope arithmetic simple
    let fade: GainNode | null = null;
    if (z.loop && z.decay) {
      fade = ctx.createGain();
      last.disconnect();
      last.connect(fade).connect(amp);
      const from = at + (z.loop.start - z.start) / rate;
      const tau = 8.686 / (z.decay * rate);
      fade.gain.setValueAtTime(1, from);
      fade.gain.setTargetAtTime(0, from, tau);
      natural = from + tau * 9;
    }

    // Decay and Sustain bend the way the recording fades by itself: `slope` is how much faster, in nepers a second
    let bent: GainNode | null = null;
    const hold = n(p, 'hold', 100) / 100;
    let slope = hold < 1 ? 1 / holdTime(hold) : 0;
    if (decay !== 1) {
      const own = fadeOf(this.set, z) * rate;
      slope += (((own || (decay < 1 ? EVEN_FADE : 0)) * Math.LN10) / 20) * (1 / decay - 1);
    }
    if (slope !== 0) {
      bent = ctx.createGain();
      const from = at + attack;
      // a fade ends at −100 dB; one that is stretched is never lifted by more than 24
      const until = slope > 0 ? from + 11.5 / slope : Math.min(natural, from - 2.76 / slope);
      bent.gain.setValueAtTime(1, from);
      if (until > from) bent.gain.exponentialRampToValueAtTime(Math.exp(-slope * (until - from)), until);
      const end = fade ?? last;
      end.disconnect();
      end.connect(bent).connect(amp);
      if (slope > 0) natural = Math.min(natural, until);
    }

    let vib: GainNode | null = null;
    const depth = n(p, 'vibrato') / 100;
    if (depth > 0.005) {
      vib = ctx.createGain();
      const d = rate * depth * 0.02;
      vib.gain.setValueAtTime(0, at);
      vib.gain.setValueAtTime(0, at + 0.18);
      vib.gain.linearRampToValueAtTime(d, at + 0.55);
      this.lfo.connect(vib).connect(src.playbackRate);
    }

    // the bus says by how much the speed changes; scaled by this voice's own speed that is the same interval for all
    let follow: GainNode | null = null;
    const unfollow = this.pitch.add(
      () => {
        follow = ctx.createGain();
        follow.gain.value = rate;
        this.pitch.output.connect(follow).connect(src.playbackRate);
      },
      () => {
        unplug(this.pitch.output, follow!);
        follow!.disconnect();
      },
    );

    const cleanup = () => {
      unfollow();
      src.disconnect();
      lp?.disconnect();
      fade?.disconnect();
      bent?.disconnect();
      amp.disconnect();
      if (vib) {
        unplug(this.lfo, vib);
        vib.disconnect();
      }
    };
    src.onended = cleanup;
    let stopped = false;
    const finish = (t: number, seconds: number) => {
      env.release(t, seconds);
      mine.until = Math.min(mine.until, Math.max(t, at));
      voice.endAt = Math.max(t, at) + seconds * 1.4;
      src.stop(voice.endAt);
      stopped = true;
    };
    const voice: Voice = {
      pitch,
      startAt: at,
      endAt: natural,
      release: (t) => {
        if (!stopped) finish(t, releaseTime);
      },
      kill: (t) => {
        if (voice.endAt > t) finish(Math.max(t, ctx.currentTime), 0.03);
      },
    };
    if (duration !== null) voice.release(at + Math.max(0.03, duration));
    else if (natural !== Infinity) src.stop(natural);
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
    this.stage.param(key, value, at, jump);
    if (key === 'brightness' || key === 'resonance' || key === 'width' || key === 'autopan') this.finish.param(key, value, at, jump);
    if (key === 'lfoRate') {
      write(this.lfo.frequency, value, at, jump);
      this.finish.param('rate', value, at, jump);
    }
  }
  cancelControl(at: number): void {
    this.stage.cancel(at);
    this.finish.cancel(at);
    this.pitch.cancel(at);
    this.lfo.frequency.cancelScheduledValues(at);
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
    this.giveBack();
  }
}
