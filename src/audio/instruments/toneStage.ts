import type { Params } from '@/model/types';
import { n } from '@/model/params';
import { dbToGain } from '@/model/time';
import { write } from '../automate';

export const RAMP = 0.015;

export function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const N = 2048;
  const c = new Float32Array(N);
  const k = 1 + amount * 24;
  const norm = Math.tanh(k);
  for (let i = 0; i < N; i++) {
    const x = (i / (N - 1)) * 2 - 1;
    const bias = 0.06 * amount;
    c[i] = (Math.tanh(k * (x + bias)) - Math.tanh(k * bias)) / norm;
  }
  return c;
}

/**
 * What sits between an instrument's voices and its track: body (low shelf), tone (tilt between dark and bright),
 * drive with an optional speaker cabinet, tremolo and output level.
 */
export class ToneStage {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly body: BiquadFilterNode;
  private readonly dark: BiquadFilterNode;
  private readonly bright: BiquadFilterNode;
  private readonly pre: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly post: GainNode;
  private readonly clean: GainNode;
  private readonly cab: BiquadFilterNode[] = [];
  private readonly trem: GainNode;
  private readonly tremDepth: GainNode;
  private readonly tremLfo: OscillatorNode;
  private drive = -1;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly trimDb: number,
    cabinet: boolean,
  ) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.body = ctx.createBiquadFilter();
    this.body.type = 'lowshelf';
    this.body.frequency.value = 180;
    this.dark = ctx.createBiquadFilter();
    this.dark.type = 'lowpass';
    this.dark.frequency.value = 20000;
    this.dark.Q.value = 0;
    this.bright = ctx.createBiquadFilter();
    this.bright.type = 'highshelf';
    this.bright.frequency.value = 3200;
    this.pre = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '2x';
    this.post = ctx.createGain();
    this.clean = ctx.createGain();
    this.trem = ctx.createGain();
    this.tremDepth = ctx.createGain();
    this.tremDepth.gain.value = 0;
    this.tremLfo = ctx.createOscillator();
    this.tremLfo.frequency.value = 5;
    this.tremLfo.connect(this.tremDepth).connect(this.trem.gain);
    this.tremLfo.start();

    this.input.connect(this.pre).connect(this.shaper);
    let tail: AudioNode = this.shaper;
    if (cabinet) {
      const mk = (type: BiquadFilterType, f: number, q: number, g = 0) => {
        const x = ctx.createBiquadFilter();
        x.type = type;
        x.frequency.value = f;
        x.Q.value = q;
        x.gain.value = g;
        this.cab.push(x);
        return x;
      };
      for (const x of [
        mk('highpass', 85, 0.7),
        mk('peaking', 420, 0.9, -3),
        mk('peaking', 2400, 1.1, 5),
        mk('lowpass', 4700, 0.9),
        mk('lowpass', 6200, 0.7),
      ]) {
        tail.connect(x);
        tail = x;
      }
    }
    tail.connect(this.post).connect(this.body);
    this.input.connect(this.clean).connect(this.body);
    this.body.connect(this.dark).connect(this.bright).connect(this.trem).connect(this.output);
  }

  set(p: Params): void {
    const t = this.ctx.currentTime;
    const glide = (a: AudioParam, v: number) => a.setTargetAtTime(v, t, RAMP);
    const set =
      t === 0
        ? (a: AudioParam, v: number) => {
            a.value = v;
          }
        : glide;
    set(this.output.gain, dbToGain(n(p, 'level') + this.trimDb));
    set(this.body.gain, n(p, 'body'));
    const tone = n(p, 'tone', 50);
    set(this.dark.frequency, tone >= 50 ? 20000 : 280 * Math.pow(20000 / 280, tone / 50));
    set(this.bright.gain, tone > 50 ? ((tone - 50) / 50) * 11 : 0);
    const trem = n(p, 'tremolo') / 100;
    set(this.trem.gain, 1 - trem * 0.45);
    set(this.tremDepth.gain, trem * 0.45);
    set(this.tremLfo.frequency, n(p, 'lfoRate', 5));
    const drive = n(p, 'drive') / 100;
    if (drive !== this.drive) {
      this.drive = drive;
      this.shaper.curve = driveCurve(drive);
      const on = drive > 0.001;
      set(this.pre.gain, on ? 1.6 : 0);
      set(this.post.gain, on ? 0.5 / (1 + drive * 1.6) : 0);
      set(this.clean.gain, on ? Math.max(0, 0.6 - drive * 4) : 1);
    }
  }

  /** one step of an automation curve */
  param(key: string, v: number, at: number, jump: boolean): void {
    if (key === 'level') write(this.output.gain, dbToGain(v + this.trimDb), at, jump);
    else if (key === 'body') write(this.body.gain, v, at, jump);
    else if (key === 'tone') {
      write(this.dark.frequency, v >= 50 ? 20000 : 280 * Math.pow(20000 / 280, v / 50), at, jump);
      write(this.bright.gain, v > 50 ? ((v - 50) / 50) * 11 : 0, at, jump);
    } else if (key === 'tremolo') {
      write(this.trem.gain, 1 - (v / 100) * 0.45, at, jump);
      write(this.tremDepth.gain, (v / 100) * 0.45, at, jump);
    } else if (key === 'lfoRate') write(this.tremLfo.frequency, v, at, jump);
  }
  /** everything `param` may have written ahead of time */
  cancel(at: number): void {
    for (const a of [
      this.output.gain,
      this.body.gain,
      this.dark.frequency,
      this.bright.gain,
      this.trem.gain,
      this.tremDepth.gain,
      this.tremLfo.frequency,
    ])
      a.cancelScheduledValues(at);
  }

  dispose(): void {
    this.tremLfo.stop();
    for (const x of [
      this.input,
      this.output,
      this.body,
      this.dark,
      this.bright,
      this.pre,
      this.shaper,
      this.post,
      this.clean,
      this.trem,
      this.tremDepth,
      this.tremLfo,
      ...this.cab,
    ])
      x.disconnect();
  }
}
