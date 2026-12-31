import { MIDDLE, STAGES, type ChainSettings, type MiddleStage, type StageId } from '@/model/mastering';
import { defaults, n } from '@/model/params';
import type { Params } from '@/model/types';
import { MasterLimiter, type LimiterSettings } from './limiter';
import { OPEN_HIGH, OPEN_LOW, STAGE_DEFS } from './stages';
import { TONE } from './tone';
import { BLOCK, Cut, Dynamics, Equalizer, Exciter, Imager, Multiband, Saturation, toGain } from './units';

/** a chain that lets everything through */
export function openChain(): ChainSettings {
  const each = <T>(f: (id: StageId) => T): Record<StageId, T> => Object.fromEntries(STAGES.map((id) => [id, f(id)])) as Record<StageId, T>;
  return {
    order: [...MIDDLE],
    on: each(() => false),
    values: each((id): Params => defaults(STAGE_DEFS[id].params)),
    tone: TONE.map(() => 0),
    bands: [],
  };
}

/** how the limiter is set in a chain; `drive` can be tried out with another value */
export const limiterOf = (s: ChainSettings, drive = n(s.values.limiter, 'drive')): LimiterSettings => ({
  limit: s.on.limiter,
  drive,
  release: n(s.values.limiter, 'release', 70),
  protect: s.on.truepeak,
  ceiling: s.on.truepeak ? n(s.values.truepeak, 'ceiling', -1) : 0,
});

/** gain reduction in dB since the last look: four bands, the bus compressor, the limiter, and what true peaks added */
export type Reductions = [number, number, number, number, number, number, number];

/**
 * The whole mastering chain. It runs sample for sample the same on the audio thread, where it is heard while settings are
 * moved, and in the background worker that writes files.
 */
export class MasterChain {
  /** samples between what goes in and what comes out, whatever is switched on */
  readonly latency: number;
  private readonly low: Cut;
  private readonly high: Cut;
  private readonly eq: Equalizer;
  private readonly multiband: Multiband;
  private readonly dynamics: Dynamics;
  private readonly saturation: Saturation;
  private readonly imager: Imager;
  private readonly exciter: Exciter;
  private readonly limiter: MasterLimiter;
  private readonly middle: Record<MiddleStage, { run(l: Float64Array, r: Float64Array, count: number): void }>;
  private order: readonly MiddleStage[] = MIDDLE;
  private wanted: readonly MiddleStage[] = MIDDLE;
  /** goes down to 0 and up again when two processors change places */
  private dip = 1;
  private inGain = 1;
  private goalIn = 1;
  private outGain = 1;
  private goalOut = 1;
  private fresh = true;
  private readonly bl = new Float64Array(BLOCK);
  private readonly br = new Float64Array(BLOCK);

  constructor(readonly sr: number) {
    this.low = new Cut('highpass', sr);
    this.high = new Cut('lowpass', sr);
    this.eq = new Equalizer([...TONE.map((t) => t.kind), 'lowshelf', 'bell', 'bell', 'bell', 'bell', 'highshelf'], sr);
    this.multiband = new Multiband(sr);
    this.dynamics = new Dynamics(sr);
    this.saturation = new Saturation(sr);
    this.imager = new Imager(sr);
    this.exciter = new Exciter(sr);
    this.limiter = new MasterLimiter(sr);
    this.middle = {
      eq: this.eq,
      multiband: this.multiband,
      dynamics: this.dynamics,
      saturation: this.saturation,
      imager: this.imager,
      exciter: this.exciter,
    };
    this.latency = Saturation.LATENCY + Exciter.LATENCY + this.limiter.latency;
  }

  /** The first settings are there at once, later ones are reached smoothly unless `jump` says otherwise. */
  set(s: ChainSettings, jump = this.fresh): void {
    this.fresh = false;
    const v = s.values;
    this.goalIn = s.on.input ? toGain(n(v.input, 'gain')) : 1;
    this.goalOut = s.on.output ? toGain(n(v.output, 'gain')) : 1;
    const low = n(v.cut, 'low', 20);
    const high = n(v.cut, 'high', 20000);
    this.low.switch(s.on.cut && low > OPEN_LOW, jump);
    this.high.switch(s.on.cut && high < OPEN_HIGH, jump);
    this.low.set(low, jump);
    this.high.set(high, jump);
    this.eq.switch(s.on.eq, jump);
    TONE.forEach((t, i) => this.eq.set(i, t.freq, s.tone[i] ?? 0, t.q, jump));
    for (let i = 0; i < 6; i++) {
      const b = s.bands[i];
      if (b) this.eq.set(TONE.length + i, b.freq, b.on ? b.gain : 0, b.q, jump);
      else this.eq.set(TONE.length + i, 1000, 0, 1, jump);
    }
    this.multiband.switch(s.on.multiband, jump);
    this.multiband.set(v.multiband, jump);
    this.dynamics.switch(s.on.dynamics, jump);
    this.dynamics.set(v.dynamics);
    this.saturation.set(v.saturation, s.on.saturation, jump);
    this.imager.switch(s.on.imager, jump);
    this.imager.set(v.imager, jump);
    this.exciter.set(v.exciter, s.on.exciter, jump);
    this.limiter.set(limiterOf(s), jump);
    this.wanted = MIDDLE.every((id) => s.order.includes(id)) ? s.order.slice() : MIDDLE;
    if (jump) {
      this.order = this.wanted;
      this.dip = 1;
      this.inGain = this.goalIn;
      this.outGain = this.goalOut;
    }
  }

  /** `count` samples of each channel from `at` on, in place */
  run(l: Float32Array | Float64Array, r: Float32Array | Float64Array, at: number, count: number): void {
    const { bl, br } = this;
    for (let o = 0; o < count; o += BLOCK) {
      const n = Math.min(BLOCK, count - o);
      const p = at + o;
      for (let i = 0; i < n; i++) {
        bl[i] = l[p + i];
        br[i] = r[p + i];
      }
      this.front(bl, br, n);
      this.back(bl, br, n);
      for (let i = 0; i < n; i++) {
        l[p + i] = bl[i];
        r[p + i] = br[i];
      }
    }
  }

  /** everything in front of the limiter, for at most BLOCK samples; late by `latency` minus that of the limiter */
  front(l: Float64Array, r: Float64Array, count: number): void {
    let g = this.inGain;
    this.inGain = this.near(g, this.goalIn, count);
    const d = (this.inGain - g) / count;
    for (let i = 0; i < count; i++) {
      g += d;
      const x = l[i];
      const y = r[i];
      // a broken sample must not stay in the filters for ever
      l[i] = x - x === 0 ? x * g : 0;
      r[i] = y - y === 0 ? y * g : 0;
    }
    this.low.run(l, r, count);
    this.high.run(l, r, count);
    const moving = this.order !== this.wanted && this.order.some((id, i) => id !== this.wanted[i]);
    for (const id of this.order) this.middle[id].run(l, r, count);
    if (moving || this.dip < 1) {
      const step = (moving ? -1 : 1) / (0.008 * this.sr);
      let v = this.dip;
      for (let i = 0; i < count; i++) {
        v = Math.max(0, Math.min(1, v + step));
        l[i] *= v;
        r[i] *= v;
      }
      this.dip = v;
      if (moving && v === 0) this.order = this.wanted;
    }
  }

  /** the limiter and the last gain */
  back(l: Float64Array, r: Float64Array, count: number): void {
    this.limiter.run(l, r, count);
    let g = this.outGain;
    this.outGain = this.near(g, this.goalOut, count);
    if (g === 1 && this.outGain === 1) return;
    const d = (this.outGain - g) / count;
    for (let i = 0; i < count; i++) {
      g += d;
      l[i] *= g;
      r[i] *= g;
    }
  }

  private near(now: number, goal: number, count: number): number {
    return Math.abs(goal - now) < 1e-6 ? goal : now + (goal - now) * (1 - Math.exp(-count / (0.02 * this.sr)));
  }

  takeReductions(): Reductions {
    const { multiband: m, dynamics: d, limiter: x } = this;
    const out: Reductions = [m.reduction[0], m.reduction[1], m.reduction[2], m.reduction[3], d.reduction, x.reduction - x.extra, x.extra];
    m.reduction.fill(0);
    d.reduction = 0;
    x.reduction = 0;
    x.extra = 0;
    return out;
  }
}
