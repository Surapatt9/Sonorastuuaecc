import { b, n, s } from '@/model/params';
import type { Params } from '@/model/types';
import { write } from '../automate';
import { DELAY_DIVISIONS } from './defs';
import { CUT_Q, glide, impulse, mixGains, stereo, type EffectNode } from './bits';

/** The effects that were made for pads: filters, a string ensemble, slow movement, and a reverb that rises. */

/** height of the peak at the cutoff in dB, as the Web Audio API wants it */
const peak = (percent: number): number => CUT_Q + (percent / 100) * 21;

export function cutFilter(ctx: BaseAudioContext, type: 'lowpass' | 'highpass'): EffectNode {
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const [first, second] = [0, 1].map(() => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = CUT_Q;
    return f;
  });
  // both slopes are always there, so that choosing the other one is a fade and not a jump
  const soft = ctx.createGain();
  const steep = ctx.createGain();
  input.connect(first).connect(soft).connect(out);
  first.connect(second).connect(steep).connect(out);
  const top = ctx.sampleRate * 0.49;
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    set: (p) => {
      for (const f of [first, second]) glide(ctx, f.frequency, Math.min(top, n(p, 'cutoff', type === 'lowpass' ? 2600 : 220)));
      glide(ctx, first.Q, peak(n(p, 'resonance')));
      const two = s(p, 'slope', '12') === '24';
      glide(ctx, soft.gain, two ? 0 : 1);
      glide(ctx, steep.gain, two ? 1 : 0);
    },
    param: (key, v, at, jump) => {
      if (key === 'cutoff') for (const f of [first, second]) write(f.frequency, Math.min(top, v), at, jump);
      else if (key === 'resonance') write(first.Q, peak(v), at, jump);
    },
    dispose: () => [input, out, first, second, soft, steep].forEach((x) => x.disconnect()),
  };
}

/** a sine that begins `turn` of a circle later; all of them keep their distance when the rate is changed */
function sine(ctx: BaseAudioContext, turn: number): OscillatorNode {
  const o = ctx.createOscillator();
  const a = 2 * Math.PI * turn;
  o.setPeriodicWave(ctx.createPeriodicWave([0, Math.sin(a)], [0, Math.cos(a)], { disableNormalization: true }));
  o.start();
  return o;
}

/**
 * The ensemble of the string machines: three short delays that are swept by two waves each, a slow and a fast one, a
 * third of a circle apart. No two copies ever bend the same way at the same time.
 */
export function ensemble(ctx: BaseAudioContext): EffectNode {
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  input.connect(dry).connect(out);
  wet.connect(out);
  const lines = [0, 1, 2].map((i) => {
    const slow = sine(ctx, i / 3);
    const fast = sine(ctx, i / 3);
    fast.frequency.value = 6;
    const sweep = ctx.createGain();
    const shake = ctx.createGain();
    const d = ctx.createDelay(0.05);
    d.delayTime.value = 0.009;
    const pan = ctx.createStereoPanner();
    const level = ctx.createGain();
    level.gain.value = 0.62;
    slow.connect(sweep).connect(d.delayTime);
    fast.connect(shake).connect(d.delayTime);
    input.connect(d).connect(level).connect(pan).connect(wet);
    return { slow, fast, sweep, shake, d, pan, level };
  });
  const range = (depth: number, rate: number): number => (depth / 100) * Math.min(0.005, 0.0026 / Math.max(0.3, rate));
  let now: Params = {};
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    set: (p) => {
      now = p;
      const { dry: d, wet: w } = mixGains(n(p, 'mix', 60));
      const rate = n(p, 'rate', 0.6);
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      lines.forEach((x, i) => {
        glide(ctx, x.slow.frequency, rate, 0.05);
        glide(ctx, x.sweep.gain, range(n(p, 'depth', 55), rate), 0.05);
        glide(ctx, x.shake.gain, (n(p, 'shake', 40) / 100) * 0.00035, 0.05);
        glide(ctx, x.pan.pan, ((i - 1) * n(p, 'width', 90)) / 100);
      });
    },
    param: (key, v, at, jump) => {
      now = { ...now, [key]: v };
      if (key === 'mix') {
        const g = mixGains(v);
        write(dry.gain, g.dry, at, jump);
        write(wet.gain, g.wet, at, jump);
      }
      lines.forEach((x, i) => {
        if (key === 'rate') write(x.slow.frequency, v, at, jump);
        if (key === 'rate' || key === 'depth') write(x.sweep.gain, range(n(now, 'depth', 55), n(now, 'rate', 0.6)), at, jump);
        if (key === 'shake') write(x.shake.gain, (v / 100) * 0.00035, at, jump);
        if (key === 'width') write(x.pan.pan, ((i - 1) * v) / 100, at, jump);
      });
    },
    dispose: () => {
      for (const x of lines) {
        x.slow.stop();
        x.fast.stop();
      }
      [input, out, dry, wet, ...lines.flatMap((x) => Object.values(x))].forEach((x) => x.disconnect());
    },
  };
}

/** octaves the filter closes at the far end of a wave with everything turned up */
const CLOSE = 4800;
/** loudness, place and brightness that move like waves, on their own or with the song */
export function motion(ctx: BaseAudioContext): EffectNode {
  const input = stereo(ctx.createGain());
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = CUT_Q;
  filter.frequency.value = Math.min(20000, ctx.sampleRate * 0.45);
  const amp = ctx.createGain();
  const pan = ctx.createStereoPanner();
  input.connect(filter).connect(amp).connect(pan);
  // left and right follow a quarter behind, which makes the sound walk in a circle
  const wave = sine(ctx, 0.25);
  const side = sine(ctx, 0);
  const toAmp = ctx.createGain();
  const toPan = ctx.createGain();
  const toFilter = ctx.createGain();
  wave.connect(toAmp).connect(amp.gain);
  wave.connect(toFilter).connect(filter.detune);
  side.connect(toPan).connect(pan.pan);
  let now: Params = {};
  const depths = (p: Params): { volume: number; pan: number; filter: number } => {
    const all = n(p, 'depth', 100) / 1e4;
    return { volume: n(p, 'volume', 30) * all, pan: n(p, 'pan', 35) * all, filter: n(p, 'filter', 25) * all };
  };
  const apply = (p: Params, to: (a: AudioParam, v: number) => void): void => {
    const d = depths(p);
    to(amp.gain, 1 - d.volume / 2);
    to(toAmp.gain, d.volume / 2);
    to(toPan.gain, d.pan);
    to(filter.detune, (-CLOSE * d.filter) / 2);
    to(toFilter.gain, (CLOSE * d.filter) / 2);
  };
  return {
    input,
    output: pan,
    latency: 0,
    available: true,
    set: (p, bpm) => {
      now = p;
      const beats = DELAY_DIVISIONS.find(([v]) => v === s(p, 'division', '1/1'))?.[2] || 4;
      const hz = b(p, 'sync') ? bpm / 60 / beats : n(p, 'rate', 0.25);
      for (const o of [wave, side]) glide(ctx, o.frequency, hz, 0.05);
      apply(p, (a, v) => glide(ctx, a, v, 0.03));
    },
    param: (key, v, at, jump) => {
      now = { ...now, [key]: v };
      if (key === 'rate') {
        if (!b(now, 'sync')) for (const o of [wave, side]) write(o.frequency, v, at, jump);
      } else apply(now, (a, x) => write(a, x, at, jump));
    },
    dispose: () => {
      wave.stop();
      side.stop();
      [input, filter, amp, pan, wave, side, toAmp, toPan, toFilter].forEach((x) => x.disconnect());
    },
  };
}

/**
 * A hall whose echo is lifted by an octave and sent through a second, longer room. One room after the other instead of a
 * loop: it blooms the same way and can never run away.
 */
export function shimmer(ctx: BaseAudioContext, shifter: (first: Params) => EffectNode): EffectNode {
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const pre = ctx.createDelay(0.25);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.Q.value = CUT_Q;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = CUT_Q;
  const plain = ctx.createGain();
  const high = ctx.createGain();
  const lift = (p: Params): Params => ({ semitones: Number(s(p, 'interval', '12')), preserve: false, mix: 100, quality: 'balanced' });
  const up = shifter(lift({}));
  input.connect(dry).connect(out);
  input.connect(pre).connect(hp);
  plain.connect(lp);
  plain.connect(up.input);
  high.connect(lp);
  lp.connect(wet).connect(out);
  type Rooms = { key: string; hall: ConvolverNode; far: ConvolverNode; hallGain: GainNode; farGain: GainNode };
  let rooms: Rooms | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = 0;
  let gone = false;
  const build = (p: Params): void => {
    if (gone) return;
    const decay = n(p, 'decay', 4.5);
    const a = impulse(ctx, { space: 'hall', decay: Math.max(0.8, decay * 0.7), damping: 40 });
    const z = impulse(ctx, { space: 'cathedral', decay, damping: 34 });
    const key = `${a.key}+${z.key}`;
    if (rooms?.key === key) return;
    const make = (buffer: AudioBuffer): ConvolverNode => {
      const c = ctx.createConvolver();
      c.normalize = false;
      c.buffer = buffer;
      return c;
    };
    const next: Rooms = { key, hall: make(a.buffer), far: make(z.buffer), hallGain: ctx.createGain(), farGain: ctx.createGain() };
    hp.connect(next.hall).connect(next.hallGain).connect(plain);
    up.output.connect(next.far).connect(next.farGain).connect(high);
    const old = rooms;
    rooms = next;
    last = Date.now();
    if (!old) return;
    const t = ctx.currentTime;
    for (const g of [next.hallGain.gain, next.farGain.gain]) {
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(1, t + 0.08);
    }
    for (const g of [old.hallGain.gain, old.farGain.gain]) {
      g.setValueAtTime(1, t);
      g.linearRampToValueAtTime(0, t + 0.08);
    }
    setTimeout(() => {
      if (!gone) {
        hp.disconnect(old.hall);
        up.output.disconnect(old.far);
      }
      [old.hall, old.far, old.hallGain, old.farGain].forEach((x) => x.disconnect());
    }, 200);
  };
  return {
    input,
    output: out,
    latency: 0,
    available: up.available,
    set: (p, bpm) => {
      const { dry: d, wet: w } = mixGains(n(p, 'mix', 34));
      const amount = n(p, 'amount', 60) / 100;
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      glide(ctx, high.gain, amount * 0.9);
      glide(ctx, pre.delayTime, n(p, 'predelay', 20) / 1000, 0.04);
      glide(ctx, hp.frequency, n(p, 'lowCut', 240));
      glide(ctx, lp.frequency, Math.min(ctx.sampleRate / 2, n(p, 'highCut', 9000)));
      up.set(lift(p), bpm);
      clearTimeout(timer);
      const wait = rooms ? Math.max(0, 160 - (Date.now() - last)) : 0;
      if (wait) timer = setTimeout(() => build(p), wait);
      else build(p);
    },
    param: (key, v, at, jump) => {
      if (key === 'mix') {
        const g = mixGains(v);
        write(dry.gain, g.dry, at, jump);
        write(wet.gain, g.wet, at, jump);
      } else if (key === 'amount') write(high.gain, (v / 100) * 0.9, at, jump);
      else if (key === 'lowCut') write(hp.frequency, v, at, jump);
      else if (key === 'highCut') write(lp.frequency, Math.min(ctx.sampleRate / 2, v), at, jump);
    },
    dispose: () => {
      gone = true;
      clearTimeout(timer);
      up.dispose();
      [input, out, dry, wet, pre, hp, lp, plain, high, rooms?.hall, rooms?.far, rooms?.hallGain, rooms?.farGain].forEach((x) =>
        x?.disconnect(),
      );
    },
  };
}
