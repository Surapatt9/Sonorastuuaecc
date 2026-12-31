import { describe, expect, it } from 'vitest';
import { analyze } from '@/audio/master/analyze';
import { MasterChain, openChain } from '@/audio/master/chain';
import { advise, METRICS, nearestPreset } from '@/audio/master/match';
import { EQ_PRESETS, eqBands, MASTER_PRESETS, PRESET_ORDER } from '@/audio/master/presets';
import { complete, master } from '@/audio/master/process';
import { bandCurve, cutCurve, remainder, resolve } from '@/audio/master/resolve';
import { STAGE_DEFS } from '@/audio/master/stages';
import { LOUDNESS_TARGETS } from '@/audio/master/targets';
import { encodeFlac } from '@/audio/dsp/flac';
import { encodeAudio, type EncodeJob } from '@/audio/render/encode';
import {
  activeMaster,
  defaultSettings,
  filesOf,
  flatBands,
  isSilent,
  MIDDLE,
  mixKey,
  newMastering,
  renameMasterFiles,
  STAGES,
  type ChainSettings,
  type MasterSettings,
} from '@/model/mastering';
import { n } from '@/model/params';
import { createProject, createTrack, migrate } from '@/model/project';

const SR = 48000;
type Pair = { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> };
const make = (sec: number, f: (t: number, i: number) => [number, number]): Pair => {
  const l = new Float32Array(Math.round(sec * SR));
  const r = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) [l[i], r[i]] = f(i / SR, i);
  return { l, r };
};
const sine = (hz: number, sec: number, amp = 0.25): Pair =>
  make(sec, (t) => {
    const v = amp * Math.sin(2 * Math.PI * hz * t);
    return [v, v];
  });
/** drums, bass and two chords that lie apart: something with peaks, with a tone and with a width */
const song = (gain = 1, sec = 8): Pair => {
  let seed = 7;
  const noise = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x3fffffff - 1;
  };
  const tone = (f: number, t: number): number => Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t);
  return make(sec, (t) => {
    const beat = (t * 2) % 1;
    const kick = 0.6 * Math.exp(-beat * 9) * Math.sin(2 * Math.PI * 55 * (beat / 2) + 6 * Math.exp(-beat * 30));
    const hat = 0.12 * Math.exp(-((t * 4) % 1) * 14) * noise();
    const bass = 0.16 * tone(t % 4 < 2 ? 55 : 65.4, t);
    const a = 0.05 * (tone(220, t) + tone(277.2, t) + tone(1320, t) * 0.3);
    const b = 0.05 * (tone(329.6, t) + tone(440, t) + tone(2640, t) * 0.2);
    // the second half is quieter, so that there is a range of loudness
    const part = t < sec / 2 ? 1 : 0.4;
    return [gain * part * (kick + bass + hat + a * 1.5 + b * 0.5), gain * part * (kick + bass + hat * 0.7 + a * 0.5 + b * 1.5)];
  });
};
const rms = (x: Float32Array, from = 0): number => {
  let e = 0;
  for (let i = from; i < x.length; i++) e += x[i] * x[i];
  return Math.sqrt(e / (x.length - from));
};
const db = (g: number): number => 20 * Math.log10(g);
const run = (s: Pair, chain: ChainSettings): Pair => {
  const c = new MasterChain(SR);
  c.set(chain);
  const out = { l: s.l.slice(), r: s.r.slice() };
  c.run(out.l, out.r, 0, out.l.length);
  return out;
};
const alone = (id: (typeof STAGES)[number], change: (c: ChainSettings) => void): ChainSettings => {
  const c = openChain();
  for (const s of STAGES) c.on[s] = s === id;
  change(c);
  return c;
};
const SONG = song();
const REPORT = analyze(SONG.l, SONG.r, SR);
const settings = (o: Partial<MasterSettings> = {}): MasterSettings => ({ ...defaultSettings(), ...o });

describe('what is measured', () => {
  it('knows loudness, true peak, range and width of sounds whose values are known', () => {
    // a tone of 1 kHz on both sides at −23 dBFS is −23 LUFS, by definition of the scale
    const t = sine(997, 6, 10 ** (-23 / 20));
    const a = analyze(t.l, t.r, SR);
    expect(a.lufs).toBeCloseTo(-23, 1);
    expect(a.truePeak).toBeCloseTo(-23, 1);
    expect(a.width).toBeCloseTo(0, 3);
    // sampled beside its tops: the samples say −3 dB, the sound between them reaches 0
    const q = make(2, (_, i) => {
      const v = Math.sin((Math.PI / 2) * i + Math.PI / 4);
      return [v, v];
    });
    const b = analyze(q.l, q.r, SR);
    expect(b.peak).toBeCloseTo(-3.01, 1);
    expect(Math.abs(b.truePeak)).toBeLessThan(0.2);
    // ten LU between the two halves
    const two = make(40, (time) => {
      const v = (time < 20 ? 0.1 : 0.1 * 10 ** (-10 / 20)) * Math.sin(2 * Math.PI * 997 * time);
      return [v, v];
    });
    expect(Math.abs(analyze(two.l, two.r, SR).lra - 10)).toBeLessThan(0.3);
    // only one side: as much in the sides as in the middle
    const left = make(2, (time) => [0.3 * Math.sin(2 * Math.PI * 440 * time), 0]);
    expect(analyze(left.l, left.r, SR).width).toBeCloseTo(100, 0);
  });
  it('counts places where the sound was cut off, and finds nothing in silence', () => {
    const hard = make(1, (t) => {
      const v = Math.max(-1, Math.min(1, 1.6 * Math.sin(2 * Math.PI * 100 * t)));
      return [v, v];
    });
    expect(analyze(hard.l, hard.r, SR).clipped).toBeGreaterThan(50);
    expect(REPORT.clipped).toBe(0);
    const none = analyze(new Float32Array(SR), new Float32Array(SR), SR);
    expect(isSilent(none)).toBe(true);
    expect(isSilent(REPORT)).toBe(false);
    // a report can be stored and read again without losing a number
    expect(JSON.parse(JSON.stringify(none))).toEqual(none);
  });
});

describe('the chain', () => {
  it('gives back what goes in when nothing is set', () => {
    const c = new MasterChain(SR);
    c.set(openChain());
    const out = { l: SONG.l.slice(0, SR), r: SONG.r.slice(0, SR) };
    c.run(out.l, out.r, 0, SR);
    let e = 0;
    for (let i = c.latency; i < SR; i++) e = Math.max(e, Math.abs(out.l[i] - SONG.l[i - c.latency]));
    expect(e).toBeLessThan(1e-6);
  });
  it('every kind of EQ band and both filters change a tone by what their curve shows', () => {
    const bands = flatBands();
    bands[0].gain = 6;
    bands[2] = { ...bands[2], freq: 1000, gain: -8, q: 2 };
    bands[5].gain = 5;
    for (const hz of [40, 90, 250, 700, 1000, 1500, 6000, 12000, 16000]) {
      const x = sine(hz, 0.5, 0.1);
      const eq = run(
        x,
        alone('eq', (c) => (c.bands = bands)),
      );
      expect(db(rms(eq.l, SR / 4) / rms(x.l, SR / 4)), `${hz} Hz`).toBeCloseTo(bandCurve(bands, [hz])[0], 1);
      const p = { low: 120, high: 8000 };
      const cut = run(
        x,
        alone('cut', (c) => (c.values.cut = p)),
      );
      const want = cutCurve(p, [hz])[0];
      expect(Math.abs(db(rms(cut.l, SR / 4) / rms(x.l, SR / 4)) - want), `cut ${hz} Hz`).toBeLessThan(0.15);
    }
    // a band that is switched off does nothing
    expect(bandCurve([{ ...bands[2], on: false }], [1000])[0]).toBe(0);
  });
  it('the four bands add up to the whole again, and each turns down only its own part', () => {
    const flat = alone('multiband', (c) => {
      for (const i of [1, 2, 3, 4]) c.values.multiband[`r${i}`] = 1;
    });
    for (const hz of [60, 120, 400, 900, 2500, 5500, 10000]) {
      const x = sine(hz, 0.5, 0.2);
      expect(Math.abs(db(rms(run(x, flat).l, SR / 4) / rms(x.l, SR / 4))), `${hz} Hz`).toBeLessThan(0.1);
    }
    const low = alone('multiband', (c) => {
      for (const i of [1, 2, 3, 4]) Object.assign(c.values.multiband, { [`t${i}`]: i === 1 ? -40 : 0, [`r${i}`]: 4 });
    });
    const bass = sine(50, 1, 0.2);
    const lead = sine(2000, 1, 0.2);
    expect(db(rms(run(bass, low).l, SR / 2) / rms(bass.l, SR / 2))).toBeLessThan(-10);
    expect(Math.abs(db(rms(run(lead, low).l, SR / 2) / rms(lead.l, SR / 2)))).toBeLessThan(0.3);
  });
  it('the limiter holds its ceiling between the samples too, however hard it is pushed', () => {
    for (const drive of [6, 14, 24]) {
      const out = run(
        song(1, 3),
        alone('limiter', (c) => {
          c.on.truepeak = true;
          c.values.limiter.drive = drive;
          c.values.truepeak.ceiling = -1;
        }),
      );
      const a = analyze(out.l, out.r, SR);
      expect(a.truePeak, `${drive} dB`).toBeLessThanOrEqual(-0.95);
      expect(a.clipped).toBe(0);
    }
  });
  it('saturation adds overtones, the imager widens above the bass and the exciter adds air', () => {
    const at = (s: Pair, hz: number): number => {
      let re = 0;
      let im = 0;
      for (let i = SR / 2; i < SR; i++) {
        re += s.l[i] * Math.cos((2 * Math.PI * hz * i) / SR);
        im += s.l[i] * Math.sin((2 * Math.PI * hz * i) / SR);
      }
      return db((2 * Math.hypot(re, im)) / (SR / 2) + 1e-9);
    };
    const x = sine(500, 1, 0.3);
    const warm = run(
      x,
      alone('saturation', (c) => Object.assign(c.values.saturation, { type: 'tube', drive: 9, mix: 100 })),
    );
    expect(Math.max(at(warm, 1000), at(warm, 1500))).toBeGreaterThan(-40);
    expect(Math.max(at(x, 1000), at(x, 1500))).toBeLessThan(-90);
    const wide = run(
      SONG,
      alone('imager', (c) => Object.assign(c.values.imager, { width: 160 })),
    );
    expect(analyze(wide.l, wide.r, SR).width).toBeGreaterThan(REPORT.width * 1.3);
    const air = run(
      SONG,
      alone('exciter', (c) => Object.assign(c.values.exciter, { amount: 80 })),
    );
    expect(analyze(air.l, air.r, SR).high).toBeGreaterThan(REPORT.high + 0.5);
  });
  it('the order of the six in the middle can be changed and is heard', () => {
    const { chain } = resolve(settings({ preset: 'fire', intensity: 100 }), REPORT, null);
    const other = { ...chain, order: [...MIDDLE].reverse() };
    const [a, b] = [run(SONG, chain), run(SONG, other)];
    let d = 0;
    for (let i = 0; i < a.l.length; i++) d = Math.max(d, Math.abs(a.l[i] - b.l[i]));
    expect(d).toBeGreaterThan(0.001);
  });
});

describe('presets and intensity', () => {
  it('there are eight, each with numbers of its own', () => {
    expect(PRESET_ORDER).toHaveLength(8);
    const seen = PRESET_ORDER.map((preset) => {
      const { chain, aim } = resolve(settings({ preset }), REPORT, null);
      return JSON.stringify([chain.values, chain.tone, aim]);
    });
    expect(new Set(seen).size).toBe(8);
    for (const id of PRESET_ORDER) expect(MASTER_PRESETS[id].name).toBeTruthy();
  });
  it('more intensity is louder and denser, and never clips', () => {
    for (const preset of ['universal', 'fire', 'punch'] as const) {
      const out = [0, 50, 100].map((intensity) => {
        const { chain, aim, most } = resolve(settings({ preset, intensity }), REPORT, null);
        const s = { l: SONG.l.slice(), r: SONG.r.slice() };
        return complete(master(s, SR, chain, { aim: aim!, most })).report;
      });
      expect(out[1].lufs, preset).toBeGreaterThan(out[0].lufs);
      expect(out[2].lufs, preset).toBeGreaterThan(out[1].lufs);
      expect(out[2].dr, preset).toBeLessThan(out[0].dr);
      for (const r of out) {
        expect(r.truePeak, preset).toBeLessThanOrEqual(-0.95);
        expect(r.clipped, preset).toBe(0);
      }
    }
  });
  it('a quiet and a loud mix of the same song end up alike', () => {
    const quiet = song(0.1);
    const report = analyze(quiet.l, quiet.r, SR);
    const a = resolve(settings(), REPORT, null);
    const b = resolve(settings(), report, null);
    expect(n(b.chain.values.input, 'gain') - n(a.chain.values.input, 'gain')).toBeCloseTo(20, 0);
    expect(n(b.chain.values.multiband, 't1')).toBeCloseTo(n(a.chain.values.multiband, 't1'), 0);
  });
  it('changes by hand win over the preset, and a loudness target replaces its goal', () => {
    const s = settings({ stages: { saturation: { on: false }, imager: { params: { width: 80 } } }, target: 'broadcast' });
    const { chain, aim } = resolve(s, REPORT, null);
    expect(chain.on.saturation).toBe(false);
    expect(chain.values.imager.width).toBe(80);
    expect(aim).toBe(-23);
    // a drive that was set by hand is not moved any more
    expect(resolve({ ...s, stages: { limiter: { params: { drive: 3 } } } }, REPORT, null).aim).toBeNull();
    for (const t of LOUDNESS_TARGETS) expect(t.lufs).toBeLessThan(-8);
  });
  it('every EQ preset sets the bands differently', () => {
    const all = EQ_PRESETS.filter((x) => x.id !== 'custom').map((x) => JSON.stringify([eqBands(x.id, REPORT), x.low]));
    expect(new Set(all).size).toBe(all.length);
    for (const id of ['warm', 'bright', 'vocal', 'bass', 'balanced', 'airy', 'smooth', 'custom'])
      expect(EQ_PRESETS.map((x) => x.id)).toContain(id);
    const low = (id: 'bass' | 'bright'): number => bandCurve(eqBands(id, REPORT), [60])[0];
    expect(low('bass')).toBeGreaterThan(3);
    expect(bandCurve(eqBands('bright', REPORT), [10000])[0]).toBeGreaterThan(low('bright') + 2);
  });
});

describe('reference matching', () => {
  // the same song, much brighter, louder and wider
  const bright = run(
    SONG,
    alone('eq', (c) => {
      c.bands = flatBands();
      c.bands[5] = { ...c.bands[5], freq: 5000, gain: 6 };
    }),
  );
  const ref = analyze(bright.l, bright.r, SR);
  const out = (amount: number, rounds = 1): ReturnType<typeof analyze> => {
    const s = settings({ match: { on: amount > 0, amount } });
    let trim: number[] = [];
    for (let round = 1; ; round++) {
      const { chain, aim, most } = resolve(s, REPORT, ref, 0, trim);
      const r = complete(master({ l: SONG.l.slice(), r: SONG.r.slice() }, SR, chain, { aim: aim!, most })).report;
      if (round >= rounds) return r;
      const change = r.spectrum.map((v, i) => v - REPORT.spectrum[i]);
      trim = remainder(s, REPORT, ref, change).map((v, i) => v + (trim[i] ?? 0));
    }
  };
  it('brings the tone nearer to the reference, the further it is turned up, and nearer still by listening to itself', () => {
    const gap = (r: { high: number }): number => Math.abs(r.high - ref.high);
    const [off, half, full, twice] = [out(0), out(50), out(100), out(100, 3)];
    expect(gap(half)).toBeLessThan(gap(off));
    expect(gap(full)).toBeLessThan(gap(half));
    expect(gap(twice)).toBeLessThan(gap(full));
    expect(gap(twice)).toBeLessThan(gap(off) * 0.6);
    expect(Math.abs(twice.lufs - ref.lufs)).toBeLessThan(0.5);
  });
  it('says what it would do, in all nine measured values', () => {
    const list = advise(settings(), REPORT, ref);
    expect(list.map((x) => x.id)).toContain('preset');
    expect(list.map((x) => x.id)).toContain('tone');
    expect(PRESET_ORDER).toContain(nearestPreset(settings(), REPORT, ref));
    expect(METRICS.map((m) => m.id)).toEqual(['lufs', 'truePeak', 'lra', 'dr', 'width', 'low', 'mid', 'high']);
    expect(ref.spectrum).toHaveLength(31);
  });
});

describe('files', () => {
  const job = (o: Partial<EncodeJob>): EncodeJob => ({
    channels: [SONG.l, SONG.r],
    sampleRate: SR,
    format: 'wav',
    targetRate: SR,
    bitDepth: 24,
    kbps: 320,
    mono: false,
    normalize: 'none',
    ...o,
  });
  it('a mastered export is the song through the chain, loud enough and below its ceiling', () => {
    const e = encodeAudio(job({ master: { settings: settings({ preset: 'punch', intensity: 60 }), reference: null } }));
    expect(e.report.truePeak).toBeLessThanOrEqual(-0.95);
    expect(e.report.lufs).toBeGreaterThan(REPORT.lufs + 2);
    expect(e.seconds).toBeCloseTo(8, 2);
    const mono = encodeAudio(job({ master: { settings: settings(), reference: null }, mono: true }));
    expect(mono.report.width).toBeCloseTo(0, 3);
  });
  it('a loudness target is met, and the guard keeps a hot mix from clipping', () => {
    const e = encodeAudio(job({ normalize: 'target', target: { lufs: -16, peak: -1 } }));
    expect(Math.abs(e.report.lufs + 16)).toBeLessThan(0.4);
    expect(e.report.truePeak).toBeLessThanOrEqual(-0.95);
    const hot = song(3);
    const plain = encodeAudio(job({ channels: [hot.l, hot.r] }));
    expect(plain.report.truePeak).toBeGreaterThan(0);
    expect(plain.report.clipped).toBeGreaterThan(0);
    const safe = encodeAudio(job({ channels: [hot.l, hot.r], guard: -1 }));
    expect(safe.report.truePeak).toBeLessThanOrEqual(-0.95);
    expect(safe.report.clipped).toBe(0);
  });
  it('FLAC says what is in it and is smaller than WAV', () => {
    const d = new DataView(encodeFlac([SONG.l, SONG.r], SR, 24, { TITLE: 'ทดสอบ' }));
    expect(d.getUint32(0)).toBe(0x664c6143);
    const info = d.getUint32(18);
    expect(info >>> 12).toBe(SR);
    expect(((info >>> 9) & 7) + 1).toBe(2);
    expect(((info >>> 4) & 31) + 1).toBe(24);
    expect((info & 15) * 2 ** 32 + d.getUint32(22)).toBe(SONG.l.length);
    expect(d.byteLength).toBeLessThan(SONG.l.length * 6 * 0.8);
  });
});

describe('mastering in the song document', () => {
  const p = createProject({ name: 'เพลง' });
  p.tracks.push(createTrack(p.tracks, { type: 'midi', presetId: 'grand-piano' }));
  it('the fingerprint of a mix follows what is heard, not names and colours', () => {
    const key = mixKey(p);
    const [t] = p.tracks;
    expect(mixKey({ ...p, tracks: [{ ...t, name: 'อื่น', color: '#fff' }] } as typeof p)).toBe(key);
    expect(mixKey({ ...p, tracks: [{ ...t, volume: t.volume - 3 }] })).not.toBe(key);
    expect(mixKey({ ...p, bpm: p.bpm + 1 })).not.toBe(key);
    expect(mixKey({ ...p, master: { ...p.master, volume: -2 } })).not.toBe(key);
  });
  it('keeps reference and masters with the song, and moves them to new names', () => {
    const m = newMastering();
    m.reference = { assetId: 'ref', name: 'อ้างอิง', report: REPORT };
    m.masters = [{ assetId: 'one', name: 'Master', settings: defaultSettings(), before: REPORT, after: REPORT, at: 1 }];
    expect([...filesOf({ ...p, mastering: m })].sort()).toEqual(['one', 'ref']);
    const moved = renameMasterFiles(m, (id) => `new-${id}`);
    expect([moved.reference!.assetId, moved.masters[0].assetId]).toEqual(['new-ref', 'new-one']);
    expect(filesOf(p).size).toBe(0);
  });
  it('songs from before open as they were, and a mastering with missing parts is completed', () => {
    const old = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
    expect(migrate(old).mastering).toBeUndefined();
    const part = migrate({ ...old, mastering: { on: true, settings: { preset: 'fire', intensity: 80 } } });
    expect(part.mastering?.settings).toMatchObject({ preset: 'fire', intensity: 80, match: { on: false }, target: null });
    expect(part.mastering?.settings.eq.bands).toHaveLength(6);
    expect(part.mastering?.masters).toEqual([]);
    expect(activeMaster(part)).toBeNull();
  });
  it('every stage can be set, and says what it does', () => {
    expect(STAGES).toHaveLength(11);
    for (const id of STAGES) {
      expect(STAGE_DEFS[id].name).toBeTruthy();
      expect(STAGE_DEFS[id].params.length, id).toBeGreaterThan(0);
    }
  });
});
