import { b, n, s } from '@/model/params';
import { dbToGain } from '@/model/time';
import type { EffectType, Params } from '@/model/types';
import { write } from '../automate';
import { unplug } from '../unplug';
import { Limiter } from '../dsp/dynamics';
import type { HarmonySettings, HarmonyValues } from '../dsp/harmony';
import { MOD_PARAMS, type ModValues } from '../dsp/modulation';
import { frameSize, MAX_SHIFT, type PitchValues } from '../dsp/pitch';
import { hasWorklets } from '../worklets/load';
import { delaySeconds } from './defs';
import { buildImpulse, type Space } from './impulse';
import { curveMakeup, distortionCurve } from './shapes';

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
const glide = (ctx: BaseAudioContext, a: AudioParam, v: number, tau = TAU): void => {
  if (ctx.currentTime === 0) a.value = v;
  else a.setTargetAtTime(v, ctx.currentTime, tau);
};
/** dry stays at full level up to half-way, so adding an effect does not make the track quieter */
export const mixGains = (percent: number): { dry: number; wet: number } => {
  const m = Math.min(1, Math.max(0, percent / 100));
  return { dry: m <= 0.5 ? 1 : 2 * (1 - m), wet: m <= 0.5 ? Math.pow(2 * m, 1.25) : 1 };
};
const stereo = (g: GainNode): GainNode => {
  g.channelCount = 2;
  g.channelCountMode = 'explicit';
  return g;
};

/** Q of the cut filters, in dB as the Web Audio API wants it: a Butterworth slope */
export const CUT_Q = -3.0103;
/** the six filters of the equaliser; the editor builds the same ones to draw the true response */
export function eqFilters(ctx: BaseAudioContext): BiquadFilterNode[] {
  return (['highpass', 'lowshelf', 'peaking', 'peaking', 'highshelf', 'lowpass'] as BiquadFilterType[]).map((type) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    return f;
  });
}
export function setEqFilters(ctx: BaseAudioContext, f: BiquadFilterNode[], p: Params, immediate = false): void {
  const set = immediate
    ? (a: AudioParam, v: number) => {
        a.value = v;
      }
    : (a: AudioParam, v: number) => glide(ctx, a, v);
  const nyquist = ctx.sampleRate / 2;
  const lc = n(p, 'lowCut', 20);
  const hc = n(p, 'highCut', 20000);
  set(f[0].frequency, lc <= 20.5 ? 2 : lc);
  set(f[0].Q, CUT_Q);
  set(f[1].frequency, n(p, 'lowFreq', 110));
  set(f[1].gain, n(p, 'lowGain'));
  set(f[2].frequency, n(p, 'mid1Freq', 400));
  set(f[2].gain, n(p, 'mid1Gain'));
  set(f[2].Q, n(p, 'mid1Q', 1));
  set(f[3].frequency, n(p, 'mid2Freq', 2500));
  set(f[3].gain, n(p, 'mid2Gain'));
  set(f[3].Q, n(p, 'mid2Q', 1));
  set(f[4].frequency, n(p, 'highFreq', 8000));
  set(f[4].gain, n(p, 'highGain'));
  set(f[5].frequency, hc >= 19900 ? nyquist : Math.min(nyquist, hc));
  set(f[5].Q, CUT_Q);
}

function eq(ctx: BaseAudioContext): EffectNode {
  const f = eqFilters(ctx);
  const out = ctx.createGain();
  for (let i = 1; i < f.length; i++) f[i - 1].connect(f[i]);
  f[5].connect(out);
  return {
    input: f[0],
    output: out,
    latency: 0,
    available: true,
    set: (p) => {
      setEqFilters(ctx, f, p);
      glide(ctx, out.gain, dbToGain(n(p, 'level'), -90));
    },
    param: (key, v, at, jump) => {
      const nyquist = ctx.sampleRate / 2;
      const to: Record<string, [AudioParam, number]> = {
        lowCut: [f[0].frequency, v <= 20.5 ? 2 : v],
        lowGain: [f[1].gain, v],
        mid1Freq: [f[2].frequency, v],
        mid1Gain: [f[2].gain, v],
        mid2Freq: [f[3].frequency, v],
        mid2Gain: [f[3].gain, v],
        highGain: [f[4].gain, v],
        highCut: [f[5].frequency, v >= 19900 ? nyquist : Math.min(nyquist, v)],
        level: [out.gain, dbToGain(v, -90)],
      };
      if (to[key]) write(...to[key], at, jump);
    },
    dispose: () => {
      f.forEach((x) => x.disconnect());
      out.disconnect();
    },
  };
}

function dynamics(ctx: BaseAudioContext, mode: 'compressor' | 'gate' | 'limiter', first: Params, meter: boolean): EffectNode {
  const numeric = (p: Params): Record<string, number> =>
    Object.fromEntries(Object.entries(p).filter((e): e is [string, number] => typeof e[1] === 'number'));
  if (hasWorklets(ctx)) {
    const node = new AudioWorkletNode(ctx, 'sonora-dynamics', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      processorOptions: { mode, params: numeric(first), meter },
    });
    let gr = 0;
    let at = 0;
    node.port.onmessage = (e: MessageEvent<number>) => {
      gr = e.data;
      at = performance.now();
    };
    return {
      input: node,
      output: node,
      latency: mode === 'limiter' ? (Math.max(16, Math.round(ctx.sampleRate * Limiter.LOOKAHEAD)) - 1) / ctx.sampleRate : 0,
      available: true,
      set: (p) => node.port.postMessage({ type: 'params', params: numeric(p) }),
      reduction: () => (performance.now() - at > 250 ? 0 : gr),
      dispose: () => {
        node.port.postMessage({ type: 'dispose' });
        node.port.onmessage = null;
        node.disconnect();
      },
    };
  }
  if (mode === 'gate') {
    const g = ctx.createGain();
    return { input: g, output: g, latency: 0, available: false, set: () => {}, dispose: () => g.disconnect() };
  }
  // browsers without AudioWorklet: the built-in compressor
  const c = ctx.createDynamicsCompressor();
  const pre = ctx.createGain();
  const post = ctx.createGain();
  const dry = ctx.createGain();
  const out = ctx.createGain();
  const input = ctx.createGain();
  input.connect(pre).connect(c).connect(post).connect(out);
  input.connect(dry).connect(out);
  return {
    input,
    output: out,
    latency: 0.006,
    available: true,
    set: (p) => {
      if (mode === 'limiter') {
        const ceil = n(p, 'ceiling', -1);
        glide(ctx, pre.gain, dbToGain(n(p, 'gain')));
        glide(ctx, c.threshold, ceil - 0.5);
        glide(ctx, c.ratio, 20);
        glide(ctx, c.knee, 0);
        glide(ctx, c.attack, 0.001);
        glide(ctx, c.release, n(p, 'release', 80) / 1000);
        // undo the automatic make-up gain of the built-in node
        glide(ctx, post.gain, dbToGain((ceil - 0.5) * 0.57));
        glide(ctx, dry.gain, 0);
      } else {
        const T = n(p, 'threshold', -20);
        const R = n(p, 'ratio', 3);
        const mix = n(p, 'mix', 100) / 100;
        glide(ctx, pre.gain, 1);
        glide(ctx, c.threshold, T);
        glide(ctx, c.ratio, R);
        glide(ctx, c.knee, n(p, 'knee', 6));
        glide(ctx, c.attack, n(p, 'attack', 10) / 1000);
        glide(ctx, c.release, Math.min(1, n(p, 'release', 130) / 1000));
        const auto = -T * (1 - 1 / R) * 0.6;
        glide(ctx, post.gain, dbToGain(n(p, 'makeup') - auto) * mix);
        glide(ctx, dry.gain, 1 - mix);
      }
    },
    reduction: () => c.reduction,
    dispose: () => [c, pre, post, dry, out, input].forEach((x) => x.disconnect()),
  };
}

const impulses = new Map<string, AudioBuffer>();
function impulse(ctx: BaseAudioContext, p: Params): { key: string; buffer: AudioBuffer } {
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

function reverb(ctx: BaseAudioContext): EffectNode {
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const pre = ctx.createDelay(0.25);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.Q.value = CUT_Q;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = CUT_Q;
  const wet = ctx.createGain();
  const cross = ctx.createGain();
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const direct = ctx.createGain();
  input.connect(dry).connect(out);
  input.connect(pre).connect(hp).connect(lp);
  // width: blend each side with the other
  wet.connect(direct).connect(out);
  wet.connect(split);
  split.connect(merge, 0, 1);
  split.connect(merge, 1, 0);
  merge.connect(cross).connect(out);
  let current: { key: string; conv: ConvolverNode; gain: GainNode } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSwap = 0;
  let disposed = false;
  const swap = (p: Params) => {
    if (disposed) return;
    const { key, buffer } = impulse(ctx, p);
    if (current?.key === key) return;
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.buffer = buffer;
    const gain = ctx.createGain();
    lp.connect(conv).connect(gain).connect(wet);
    const old = current;
    current = { key, conv, gain };
    lastSwap = Date.now();
    if (old) {
      const t = ctx.currentTime;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(1, t + 0.06);
      old.gain.gain.setValueAtTime(1, t);
      old.gain.gain.linearRampToValueAtTime(0, t + 0.06);
      setTimeout(() => {
        unplug(lp, old.conv);
        old.conv.disconnect();
        old.gain.disconnect();
      }, 200);
    }
  };
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    set: (p) => {
      const { dry: d, wet: w } = mixGains(n(p, 'mix', 18));
      const width = n(p, 'width', 100) / 100;
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      glide(ctx, direct.gain, 0.5 + width / 2);
      glide(ctx, cross.gain, 0.5 - width / 2);
      glide(ctx, pre.delayTime, n(p, 'predelay', 18) / 1000, 0.04);
      glide(ctx, hp.frequency, n(p, 'lowCut', 160));
      glide(ctx, lp.frequency, Math.min(ctx.sampleRate / 2, n(p, 'highCut', 12000)));
      clearTimeout(timer);
      // rebuilding a long room takes a few milliseconds: at most ~8 times a second while a knob moves
      const wait = current ? Math.max(0, 120 - (Date.now() - lastSwap)) : 0;
      if (wait) timer = setTimeout(() => swap(p), wait);
      else swap(p);
    },
    param: (key, v, at, jump) => {
      if (key === 'mix') {
        const g = mixGains(v);
        write(dry.gain, g.dry, at, jump);
        write(wet.gain, g.wet, at, jump);
      } else if (key === 'width') {
        write(direct.gain, 0.5 + v / 200, at, jump);
        write(cross.gain, 0.5 - v / 200, at, jump);
      } else if (key === 'predelay') write(pre.delayTime, v / 1000, at, jump);
      else if (key === 'lowCut') write(hp.frequency, v, at, jump);
      else if (key === 'highCut') write(lp.frequency, Math.min(ctx.sampleRate / 2, v), at, jump);
    },
    dispose: () => {
      disposed = true;
      clearTimeout(timer);
      [input, out, dry, pre, hp, lp, wet, cross, split, merge, direct, current?.conv, current?.gain].forEach((x) => x?.disconnect());
    },
  };
}

function delay(ctx: BaseAudioContext, first: Params, bpm: number): EffectNode {
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  if (hasWorklets(ctx)) {
    const read = (p: Params, tempo: number) => ({
      time: delaySeconds(p, tempo),
      feedback: n(p, 'feedback', 35) / 100,
      pingpong: b(p, 'pingpong') ? 1 : 0,
      lowCut: n(p, 'lowCut', 180),
      highCut: n(p, 'highCut', 6500),
    });
    const node = new AudioWorkletNode(ctx, 'sonora-delay', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit',
      processorOptions: { params: read(first, bpm) },
    });
    input.connect(dry).connect(out);
    input.connect(node).connect(wet).connect(out);
    return {
      input,
      output: out,
      latency: 0,
      available: true,
      set: (p, tempo) => {
        const { dry: d, wet: w } = mixGains(n(p, 'mix', 20));
        glide(ctx, dry.gain, d);
        glide(ctx, wet.gain, w);
        node.port.postMessage({ type: 'params', params: read(p, tempo) });
      },
      param: (key, v, at, jump) => {
        if (key === 'mix') {
          const g = mixGains(v);
          write(dry.gain, g.dry, at, jump);
          write(wet.gain, g.wet, at, jump);
        } else if (key === 'feedback') write(node.parameters.get('feedback')!, v / 100, at, jump);
      },
      dispose: () => {
        node.port.postMessage({ type: 'dispose' });
        [input, out, dry, wet, node].forEach((x) => x.disconnect());
      },
    };
  }
  // without AudioWorklet: the same echo from native nodes
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const g = (): GainNode => ctx.createGain();
  const mk = () => {
    const d = ctx.createDelay(5.1);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.Q.value = CUT_Q;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = CUT_Q;
    d.connect(hp).connect(lp);
    return { d, hp, lp };
  };
  const L = mk();
  const R = mk();
  const inLL = g();
  const inRR = g();
  const inRL = g();
  const selfL = g();
  const selfR = g();
  const lr = g();
  const rl = g();
  input.connect(dry).connect(out);
  input.connect(split);
  split.connect(inLL, 0);
  split.connect(inRR, 1);
  split.connect(inRL, 1);
  inLL.connect(L.d);
  inRL.connect(L.d);
  inRR.connect(R.d);
  L.lp.connect(selfL).connect(L.d);
  R.lp.connect(selfR).connect(R.d);
  L.lp.connect(lr).connect(R.d);
  R.lp.connect(rl).connect(L.d);
  L.lp.connect(merge, 0, 0);
  R.lp.connect(merge, 0, 1);
  merge.connect(wet).connect(out);
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    set: (p, bpm) => {
      const t = delaySeconds(p, bpm);
      const fb = Math.min(0.95, n(p, 'feedback', 35) / 100);
      const pp = b(p, 'pingpong');
      const { dry: d, wet: w } = mixGains(n(p, 'mix', 20));
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      glide(ctx, L.d.delayTime, t, 0.05);
      glide(ctx, R.d.delayTime, t, 0.05);
      glide(ctx, inLL.gain, pp ? 0.5 : 1);
      glide(ctx, inRL.gain, pp ? 0.5 : 0);
      glide(ctx, inRR.gain, pp ? 0 : 1);
      glide(ctx, selfL.gain, pp ? 0 : fb);
      glide(ctx, selfR.gain, pp ? 0 : fb);
      glide(ctx, lr.gain, pp ? Math.max(fb, 0.001) : 0);
      glide(ctx, rl.gain, pp ? fb : 0);
      for (const x of [L, R]) {
        glide(ctx, x.hp.frequency, n(p, 'lowCut', 180));
        glide(ctx, x.lp.frequency, Math.min(ctx.sampleRate / 2, n(p, 'highCut', 6500)));
      }
    },
    param: (key, v, at, jump) => {
      if (key !== 'mix') return;
      const g = mixGains(v);
      write(dry.gain, g.dry, at, jump);
      write(wet.gain, g.wet, at, jump);
    },
    dispose: () =>
      [input, out, dry, wet, split, merge, L.d, L.hp, L.lp, R.d, R.hp, R.lp, inLL, inRR, inRL, selfL, selfR, lr, rl].forEach((x) =>
        x.disconnect(),
      ),
  };
}

function chorus(ctx: BaseAudioContext): EffectNode {
  const input = ctx.createGain();
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  input.connect(dry).connect(out);
  wet.connect(out);
  const lfo = ctx.createOscillator();
  const phase = ctx.createDelay(4);
  lfo.start();
  lfo.connect(phase);
  const lines = [0, 1].map((i) => {
    const sum = ctx.createGain();
    const d = ctx.createDelay(0.08);
    const depth = ctx.createGain();
    const pan = ctx.createStereoPanner();
    const fb = ctx.createGain();
    const lv = ctx.createGain();
    lv.gain.value = 0.75;
    // two taps moving against each other: one follows the LFO, the other its inverse
    (i === 0 ? lfo : phase).connect(depth).connect(d.delayTime);
    // each line feeds back into itself only: with a shared loop the browser may start on either side, and the same song
    // would come out a little different every time
    input.connect(sum).connect(d);
    d.connect(fb).connect(sum);
    d.connect(lv).connect(pan).connect(wet);
    return { sum, d, depth, pan, fb, lv };
  });
  let now: Params = {};
  // depth sets how far the pitch bends rather than how far the delay moves, so it feels the same at any rate
  const swing = (p: Params): number =>
    Math.min((n(p, 'delay', 14) / 1000) * 0.92, (n(p, 'depth', 40) / 100) * Math.min(0.008, 0.0045 / Math.max(0.25, n(p, 'rate', 0.6))));
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    param: (key, v, at, jump) => {
      if (key === 'mix') {
        const g = mixGains(v);
        write(dry.gain, g.dry, at, jump);
        write(wet.gain, g.wet, at, jump);
        return;
      }
      now = { ...now, [key]: v };
      if (key === 'rate') {
        write(lfo.frequency, v, at, jump);
        write(phase.delayTime, Math.min(3.9, 0.25 / v), at, jump);
      }
      lines.forEach((x, i) => write(x.depth.gain, swing(now) * (i ? -1 : 1), at, jump));
    },
    set: (p) => {
      now = p;
      const rate = n(p, 'rate', 0.6);
      const base = n(p, 'delay', 14) / 1000;
      const width = n(p, 'width', 90) / 100;
      const sweep = swing(p);
      const { dry: d, wet: w } = mixGains(n(p, 'mix', 35));
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      glide(ctx, lfo.frequency, rate, 0.05);
      glide(ctx, phase.delayTime, Math.min(3.9, 0.25 / rate), 0.1);
      lines.forEach((x, i) => {
        glide(ctx, x.d.delayTime, base * (i ? 1.21 : 1), 0.05);
        glide(ctx, x.depth.gain, sweep * (i ? -1 : 1), 0.05);
        glide(ctx, x.pan.pan, width * (i ? 1 : -1));
        glide(ctx, x.fb.gain, (n(p, 'feedback') / 100) * 0.5);
      });
    },
    dispose: () => {
      lfo.stop();
      [input, out, dry, wet, lfo, phase, ...lines.flatMap((x) => [x.sum, x.d, x.depth, x.pan, x.fb, x.lv])].forEach((x) => x.disconnect());
    },
  };
}

function distortion(ctx: BaseAudioContext): EffectNode {
  const input = ctx.createGain();
  const out = ctx.createGain();
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.Q.value = CUT_Q;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = CUT_Q;
  const ws = ctx.createWaveShaper();
  ws.oversample = '4x';
  const wet = ctx.createGain();
  const dc = ctx.createBiquadFilter();
  dc.type = 'highpass';
  dc.frequency.value = 12;
  // oversampling delays the signal a little; the dry path runs through an equally delayed straight line so the two line up
  const down = ctx.createGain();
  down.gain.value = 0.125;
  const line = ctx.createWaveShaper();
  line.oversample = '4x';
  line.curve = new Float32Array([-1, 0, 1]);
  const up = ctx.createGain();
  up.gain.value = 8;
  const dry = ctx.createGain();
  input.connect(hp).connect(ws).connect(dc).connect(lp).connect(wet).connect(out);
  input.connect(down).connect(line).connect(up).connect(dry).connect(out);
  let shape = '';
  let makeup = 1;
  let now: Params = {};
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    param: (key, v, at, jump) => {
      if (key === 'tone') {
        write(lp.frequency, Math.min(ctx.sampleRate / 2, v), at, jump);
        return;
      }
      now = { ...now, [key]: v };
      const m = n(now, 'mix', 100) / 100;
      write(wet.gain, m * makeup * dbToGain(n(now, 'level'), -90), at, jump);
      write(dry.gain, 1 - m, at, jump);
    },
    set: (p) => {
      now = p;
      const mode = s(p, 'mode', 'tube');
      const drive = n(p, 'drive', 30) / 100;
      const key = `${mode}|${drive}`;
      if (key !== shape) {
        shape = key;
        const c = distortionCurve(mode, drive);
        ws.curve = null;
        ws.curve = c;
        makeup = curveMakeup(c);
      }
      const m = n(p, 'mix', 100) / 100;
      glide(ctx, hp.frequency, Math.max(5, n(p, 'lowCut', 20) <= 20.5 ? 5 : n(p, 'lowCut', 20)));
      glide(ctx, lp.frequency, Math.min(ctx.sampleRate / 2, n(p, 'tone', 9000)));
      glide(ctx, wet.gain, m * makeup * dbToGain(n(p, 'level'), -90));
      glide(ctx, dry.gain, 1 - m);
    },
    dispose: () => [input, out, hp, lp, ws, wet, dc, down, line, up, dry].forEach((x) => x.disconnect()),
  };
}

/** phaser and flanger differ in what sweeps, and share everything else */
function modulation(ctx: BaseAudioContext, mode: 'phaser' | 'flanger', first: Params): EffectNode {
  if (!hasWorklets(ctx)) {
    const g = ctx.createGain();
    return { input: g, output: g, latency: 0, available: false, set: () => {}, dispose: () => g.disconnect() };
  }
  const read = (p: Params): ModValues => ({
    rate: n(p, 'rate', 0.3),
    depth: n(p, 'depth', 60) / 100,
    feedback: n(p, 'feedback', 30) / 100,
    center: mode === 'phaser' ? n(p, 'center', 800) : n(p, 'delay', 2.4) / 1000,
    width: n(p, 'width', 60) / 100,
  });
  const stages = (p: Params): number => Number(s(p, 'stages', '6'));
  const input = stereo(ctx.createGain());
  const out = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  let count = stages(first);
  const node = new AudioWorkletNode(ctx, 'sonora-modulation', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'explicit',
    processorOptions: { mode, stages: count },
    parameterData: read(first),
  });
  input.connect(dry).connect(out);
  input.connect(node).connect(wet).connect(out);
  const mix = (v: number): [number, number] => {
    const g = mixGains(v);
    // the wet path is as loud as the dry one: hold the sum at the level of the untouched sound
    const k = 1 / Math.sqrt(g.dry * g.dry + g.wet * g.wet);
    return [g.dry * k, g.wet * k];
  };
  return {
    input,
    output: out,
    latency: 0,
    available: true,
    set: (p) => {
      const [d, w] = mix(n(p, 'mix', 50));
      glide(ctx, dry.gain, d);
      glide(ctx, wet.gain, w);
      const v = read(p);
      for (const k of MOD_PARAMS) glide(ctx, node.parameters.get(k)!, v[k], 0.03);
      if (stages(p) !== count) node.port.postMessage({ type: 'stages', stages: (count = stages(p)) });
    },
    param: (key, v, at, jump) => {
      if (key === 'mix') {
        const [d, w] = mix(v);
        write(dry.gain, d, at, jump);
        write(wet.gain, w, at, jump);
      } else if (key === 'rate' || key === 'center') write(node.parameters.get(key)!, v, at, jump);
      else if (key === 'delay') write(node.parameters.get('center')!, v / 1000, at, jump);
      else write(node.parameters.get(key)!, v / 100, at, jump);
    },
    dispose: () => {
      node.port.postMessage({ type: 'dispose' });
      [input, out, dry, wet, node].forEach((x) => x.disconnect());
    },
  };
}

/** the sound passes through untouched where the audio thread cannot be reached */
function bypass(ctx: BaseAudioContext): EffectNode {
  const g = ctx.createGain();
  return { input: g, output: g, latency: 0, available: false, set: () => {}, dispose: () => g.disconnect() };
}
/** pitch shifter and harmonizer: everything happens on the audio thread, including the dry signal, which has to wait */
function spectral(ctx: BaseAudioContext, mode: 'pitch' | 'harmony', first: Params): EffectNode {
  if (!hasWorklets(ctx)) return bypass(ctx);
  const values = (p: Params): Record<string, number> => (mode === 'pitch' ? pitchValues(p) : harmonyValues(p));
  let now = first;
  let size = frameSize(s(first, 'quality', 'balanced'), ctx.sampleRate);
  const setup = (p: Params) => ({ size, preserve: b(p, 'preserve', true), harmony: mode === 'harmony' ? harmonySettings(p) : null });
  const node = new AudioWorkletNode(ctx, mode === 'pitch' ? 'sonora-pitch' : 'sonora-harmony', {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [2],
    channelCount: 2,
    channelCountMode: 'explicit',
    processorOptions: setup(first),
    parameterData: values(first),
  });
  let sent = JSON.stringify(setup(first));
  return {
    input: node,
    output: node,
    get latency() {
      return size / ctx.sampleRate;
    },
    available: true,
    set: (p) => {
      now = p;
      size = frameSize(s(p, 'quality', 'balanced'), ctx.sampleRate);
      for (const [k, v] of Object.entries(values(p))) glide(ctx, node.parameters.get(k)!, v, 0.015);
      const next = setup(p);
      const text = JSON.stringify(next);
      if (text !== sent) node.port.postMessage({ type: 'setup', setup: next });
      sent = text;
    },
    param: (key, v, at, jump) => {
      const before = values(now);
      now = { ...now, [key]: v };
      const after = values(now);
      // a knob on the panel may stand for part of a value on the audio thread
      for (const k of Object.keys(after)) if (jump || after[k] !== before[k]) write(node.parameters.get(k)!, after[k], at, jump);
    },
    dispose: () => {
      node.port.postMessage({ type: 'dispose' });
      node.disconnect();
    },
  };
}
const pitchValues = (p: Params): PitchValues => ({
  shift: Math.min(MAX_SHIFT, Math.max(-MAX_SHIFT, n(p, 'octave') * 12 + n(p, 'semitones') + n(p, 'fine') / 100 + n(p, 'bend'))),
  formant: n(p, 'formant'),
  mix: n(p, 'mix', 100) / 100,
  level: dbToGain(n(p, 'level'), -90),
});
const harmonyValues = (p: Params): HarmonyValues => ({
  dry: dbToGain(n(p, 'dry'), -59.9),
  level1: dbToGain(n(p, 'h1Level', -6), -59.9),
  level2: dbToGain(n(p, 'h2Level', -6), -59.9),
  level3: dbToGain(n(p, 'h3Level', -6), -59.9),
  pan1: n(p, 'h1Pan') / 100,
  pan2: n(p, 'h2Pan') / 100,
  pan3: n(p, 'h3Pan') / 100,
});
const harmonySettings = (p: Params): HarmonySettings => ({
  tonic: Number(s(p, 'key', '0')),
  scale: s(p, 'scale', 'major'),
  preserve: b(p, 'preserve', true),
  glide: n(p, 'glide', 30) / 1000,
  voices: [1, 2, 3].map((i) => {
    const interval = s(p, `h${i}Interval`, 'off');
    return { interval, custom: n(p, `h${i}Custom`), cents: n(p, `h${i}Pitch`), on: i <= Number(s(p, 'voices', '2')) && interval !== 'off' };
  }),
});

export function createEffectNode(ctx: BaseAudioContext, type: EffectType, params: Params, bpm: number, meter: boolean): EffectNode {
  const node =
    type === 'eq'
      ? eq(ctx)
      : type === 'reverb'
        ? reverb(ctx)
        : type === 'delay'
          ? delay(ctx, params, bpm)
          : type === 'chorus'
            ? chorus(ctx)
            : type === 'distortion'
              ? distortion(ctx)
              : type === 'phaser' || type === 'flanger'
                ? modulation(ctx, type, params)
                : type === 'pitch' || type === 'harmony'
                  ? spectral(ctx, type, params)
                  : dynamics(ctx, type, params, meter);
  node.set(params, bpm);
  return node;
}
