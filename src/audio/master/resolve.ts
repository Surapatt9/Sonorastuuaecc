import { MIDDLE, STAGES, type ChainSettings, type EqBand, type MasterSettings, type SoundReport, type StageId } from '@/model/mastering';
import { defaults, n } from '@/model/params';
import type { Params } from '@/model/types';
import { newCoefs, responseDb, setCoefs } from './filters';
import { MASTER_PRESETS, RECORDS, towards, type Three } from './presets';
import { OPEN_HIGH, OPEN_LOW, STAGE_DEFS } from './stages';
import { targetById } from './targets';
import { fitTone, shapeOf, THIRDS, toneCurve } from './tone';

/** the level all presets were made for */
export const NOMINAL = -18;

export interface Resolved {
  chain: ChainSettings;
  /** loudness to reach, LUFS; null when the limiter was set by hand */
  aim: number | null;
  /** most the limiter may take away from the peaks, dB */
  most: number;
}

/** the value between light, normal and heavy */
export function blend(v: Three, intensity: number): number {
  const i = Math.max(0, Math.min(100, intensity)) / 50;
  return i <= 1 ? v[0] + (v[1] - v[0]) * i : v[1] + (v[2] - v[1]) * (i - 1);
}
const pow = (db: number): number => 10 ** (db / 10);
const dB = (p: number): number => 10 * Math.log10(Math.max(1e-14, p));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const r1 = (v: number): number => Math.round(v * 10) / 10;

/** weighting of BS.1770 at each third of an octave: how much a change there changes the loudness */
const K = (() => {
  const c = newCoefs();
  return THIRDS.map((f) => {
    const shelf = responseDb(setCoefs(c, 'highshelf', 48000, 1500, 4, 0.7), 48000, f);
    return shelf + responseDb(setCoefs(c, 'highpass', 48000, 38, 0, 0.5), 48000, f);
  });
})();
const loudness = (spectrum: readonly number[]): number => dB(spectrum.reduce((s, v, i) => s + pow(v + K[i]), 0));

/** what the equaliser stage and the two filters do to each third of an octave */
export function eqCurve(chain: Pick<ChainSettings, 'on' | 'values' | 'tone' | 'bands'>, freqs: readonly number[] = THIRDS): number[] {
  const out = freqs.map(() => 0);
  const add = (v: readonly number[]): void => v.forEach((x, i) => (out[i] += x));
  if (chain.on.cut) add(cutCurve(chain.values.cut, freqs));
  if (chain.on.eq) {
    add(toneCurve(chain.tone, freqs));
    add(bandCurve(chain.bands, freqs));
  }
  return out;
}
export function cutCurve(p: Params, freqs: readonly number[]): number[] {
  const low = n(p, 'low', 20);
  const high = n(p, 'high', 20000);
  const a = low > OPEN_LOW ? shapeOf('highpass', low, 0, Math.SQRT1_2, freqs) : null;
  const b = high < OPEN_HIGH ? shapeOf('lowpass', high, 0, Math.SQRT1_2, freqs) : null;
  return freqs.map((_, i) => (a ? a[i] : 0) + (b ? b[i] : 0));
}
export function bandCurve(bands: readonly EqBand[], freqs: readonly number[]): number[] {
  const out = freqs.map(() => 0);
  for (const b of bands) if (b.on && b.gain) shapeOf(b.kind, b.freq, b.gain, b.q, freqs).forEach((v, i) => (out[i] += v));
  return out;
}

/** the tone of the preset, led towards the usual spectrum, and towards the reference as far as that is wanted */
export function wantedTone(s: MasterSettings, src: SoundReport, ref: SoundReport | null): number[] {
  const p = MASTER_PRESETS[s.preset];
  const k = blend([0.4, 1, 1.55], s.intensity);
  const own = THIRDS.map(() => 0);
  for (const [kind, freq, gain, q] of p.tone) shapeOf(kind, freq, gain, q).forEach((v, i) => (own[i] += v * k));
  const balance = p.balance * blend([0.5, 1, 1.25], s.intensity);
  towards(src.spectrum, RECORDS, 4).forEach((v, i) => (own[i] += v * balance));
  if (!ref) return own;
  const a = s.match.amount / 100;
  const other = towards(src.spectrum, ref.spectrum, 8);
  return own.map((v, i) => v * (1 - a) + other[i] * a);
}

/**
 * Compressors and limiter move the tone as well. `change` is what the whole chain really did to each third of an octave;
 * what is still missing between that and the wanted tone comes back as gains for the tone filters.
 */
export function remainder(s: MasterSettings, src: SoundReport, ref: SoundReport, change: readonly number[]): number[] {
  const a = s.match.amount / 100;
  // what lies under the high-pass filter is not wanted back
  const gap = towards(change, wantedTone(s, src, ref), 6).map((v, i) => (THIRDS[i] < 38 ? 0 : v * a));
  return fitTone(gap, 5);
}

/**
 * Turns a preset, its intensity, changes made by hand and the reference into numbers for one particular mix. Thresholds
 * follow the level that the mix really has in each band, so a preset does the same to a quiet and to a loud song.
 * `push` is what measuring the result showed to be missing at the limiter, `trim` what it showed to be missing in the
 * tone on the way to the reference (see `remainder`).
 */
export function resolve(
  s: MasterSettings,
  src: SoundReport,
  reference: SoundReport | null,
  push = 0,
  trim: readonly number[] = [],
): Resolved {
  const p = MASTER_PRESETS[s.preset];
  const i = s.intensity;
  const k = blend([0.45, 1, 1.5], i);
  const ref = s.match.on ? reference : null;
  const a = ref ? s.match.amount / 100 : 0;
  const values = Object.fromEntries(STAGES.map((id) => [id, defaults(STAGE_DEFS[id].params)])) as Record<StageId, Params>;
  const on = Object.fromEntries(STAGES.map((id) => [id, true])) as Record<StageId, boolean>;
  const edited = (id: StageId): void => {
    const e = s.stages[id];
    if (e?.params) Object.assign(values[id], e.params);
    if (e?.on !== undefined) on[id] = e.on;
  };
  const order = s.order && MIDDLE.every((id) => s.order!.includes(id)) ? [...s.order] : [...MIDDLE];

  // 1. every mix enters at the same level
  values.input.gain = r1(clamp(NOMINAL - src.lufs, -24, 24));
  edited('input');
  const gain = on.input ? n(values.input, 'gain') : 0;

  // 2. and 3. filters and tone
  values.cut.low = Math.round(blend(p.cut.low, i));
  if (p.cut.high) values.cut.high = Math.round(blend(p.cut.high, i));
  edited('cut');
  edited('eq');
  const amount = n(values.eq, 'amount', 100) / 100;
  const tone = fitTone(wantedTone(s, src, ref).map((v) => v * amount)).map((v, q) =>
    ref && trim[q] ? Math.round(clamp(v + trim[q] * amount, -9, 9) * 100) / 100 : v,
  );
  const chain: ChainSettings = { order, on, values, tone, bands: s.eq.bands.map((b) => ({ ...b })) };
  const curve = eqCurve(chain);
  // what the compressors will hear, if the equaliser is still in front of them
  const heard = (id: 'multiband' | 'dynamics'): number[] => {
    const eq = order.indexOf('eq') < order.indexOf(id) ? curve : on.cut ? cutCurve(values.cut, THIRDS) : THIRDS.map(() => 0);
    return src.spectrum.map((v, q) => v + eq[q] + gain);
  };

  // 4. one compressor per band
  const m = p.multiband;
  on.multiband = !!m;
  if (m) {
    values.multiband.attack = m.attack;
    values.multiband.release = m.release;
    const e = s.stages.multiband?.params ?? {};
    const x = [0, n(e, 'x1', 120), n(e, 'x2', 900), n(e, 'x3', 5500), 1e6];
    const spectrum = heard('multiband');
    // a reference with less movement asks for more control, one with more movement for less
    const firm = ref ? clamp((src.dr - ref.dr) / 6, -0.7, 1) * a : 0;
    for (let b = 0; b < 4; b++) {
      const level = dB(spectrum.reduce((sum, v, q) => sum + (THIRDS[q] >= x[b] && THIRDS[q] < x[b + 1] ? pow(v) : 0), 0));
      values.multiband[`t${b + 1}`] = r1(clamp(level + m.over[b] + 3 - 3 * k - 2 * firm, -60, 0));
      values.multiband[`r${b + 1}`] = r1(clamp(1 + (m.ratio[b] - 1) * k * (1 + firm), 1, 10));
      values.multiband[`g${b + 1}`] = r1((m.gain?.[b] ?? 0) * k);
    }
  }
  edited('multiband');

  // 5. attack and the whole mix
  const d = p.dynamics;
  const body = heard('dynamics');
  const level = dB(body.reduce((sum, v, q) => sum + pow(v - 10 * Math.log10(1 + (100 / THIRDS[q]) ** 2)), 0));
  const firm = ref ? clamp((src.dr - ref.dr) / 6, -0.7, 1) * a : 0;
  Object.assign(values.dynamics, {
    transient: Math.round(d.transient * blend([0.45, 1, 1.4], i)),
    threshold: r1(clamp(level + d.over + 3 - 3 * k - 2 * firm, -50, 0)),
    ratio: r1(clamp(1 + (d.ratio - 1) * blend([0.6, 1, 1.3], i) * (1 + firm), 1, 10)),
    attack: d.attack,
    release: d.release,
    makeup: r1((d.makeup ?? 0) * k),
    mix: Math.round(d.mix ? blend([d.mix * 0.6, d.mix, Math.min(100, d.mix * 1.15)], i) : 100),
  });
  edited('dynamics');

  // 6. harmonics
  on.saturation = !!p.saturation;
  if (p.saturation)
    Object.assign(values.saturation, {
      type: p.saturation.type,
      drive: r1(blend(p.saturation.drive, i)),
      mix: Math.round(blend(p.saturation.mix, i)),
    });
  edited('saturation');

  // 7. the stereo image; a mix that is wide already is not pulled apart any further
  const w = p.imager;
  on.imager = !!w;
  if (w) {
    const calm = clamp((90 - src.width) / 50, 0, 1);
    Object.assign(values.imager, {
      width: Math.round(100 + (blend(w.width, i) - 100) * calm),
      high: Math.round(100 + (w.high - 100) * calm * Math.min(1.2, k)),
      mono: w.mono,
      spread: Math.round((w.spread ?? 0) * calm * k),
      space: r1((w.space ?? 0) * k),
      decay: w.decay ?? 1.2,
    });
  }
  if (ref && src.width > 1) {
    on.imager = true;
    const there = clamp((100 * Math.max(1, ref.width)) / src.width, 40, 180);
    values.imager.width = Math.round(n(values.imager, 'width', 100) * (1 - a) + there * a);
    values.imager.high = Math.round(n(values.imager, 'high', 100) * (1 - a) + 100 * a);
  }
  edited('imager');

  // 8. sparkle
  on.exciter = !!p.exciter;
  if (p.exciter) Object.assign(values.exciter, { amount: Math.round(blend(p.exciter.amount, i)), freq: p.exciter.freq });
  edited('exciter');

  // 9. to 11. loudness
  const target = targetById(s.target);
  // mastering never makes a mix quieter unless somebody asks for it
  let aim: number | null = target ? target.lufs : Math.max(blend(p.loud, i), Math.min(src.lufs, -9));
  if (ref && !target) aim = aim * (1 - a) + clamp(ref.lufs, -20, -8) * a;
  aim = Math.round(aim * 10) / 10;
  values.truepeak.ceiling = target?.peak ?? -1;
  edited('truepeak');
  const changed = loudness(src.spectrum.map((v, q) => v + curve[q])) - loudness(src.spectrum);
  const before = src.lufs + gain + changed;
  values.limiter.release = p.release;
  values.limiter.drive = r1(clamp(aim - before + push, -12, 24));
  edited('limiter');
  edited('output');
  if (!on.limiter || s.stages.limiter?.params?.drive !== undefined) aim = null;
  return { chain, aim, most: blend(p.most, i) + (target && target.lufs > -11 ? 2 : 0) };
}
