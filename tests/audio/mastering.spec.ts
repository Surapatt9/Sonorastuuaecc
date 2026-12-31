import { expect, test } from '@playwright/test';
import type { ChainSettings } from '../../src/model/mastering';
import type { Harness } from './harness';

/** Mastering in a real browser: the audio thread, the background worker, and both against each other. */
declare const H: Harness;
/** a short song of the app itself, mixed by its own exporter */
declare const mix: () => Promise<{ l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> }>;
/** sound through the node on the audio thread */
declare const through: (
  s: { l: Float32Array; r: Float32Array },
  chain: ChainSettings,
  o?: { mastered?: boolean; gains?: [number, number] },
) => Promise<{ l: Float32Array; r: Float32Array }>;

let server: { url: string; close: () => void };
test.beforeAll(async () => {
  server = await (await import('../../scripts/harness.mjs')).startHarness();
});
test.afterAll(() => server.close());
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto(server.url);
  await page.evaluate(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.mix = async () => {
      const s = H.STARTERS.find((x) => x.id === 'band')!;
      const p = s.build(H.createProject({ bpm: s.bpm }));
      p.master.effects = [];
      const r = await H.renderProject({
        project: p,
        from: 0,
        to: 16,
        tail: false,
        sampleRate: 48000,
        loadBuffer: () => Promise.reject(new Error('missing')),
      });
      return { l: r.channels[0], r: r.channels[1] };
    };
    g.through = async (
      s: { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> },
      chain: ChainSettings,
      o: { mastered?: boolean; gains?: [number, number] } = {},
    ) => {
      const ctx = new OfflineAudioContext(2, s.l.length, 48000);
      if (!(await H.loadWorklet(ctx, 'master'))) throw new Error('no worklet');
      const b = ctx.createBuffer(2, s.l.length, 48000);
      b.copyToChannel(s.l, 0);
      b.copyToChannel(s.r, 1);
      const src = ctx.createBufferSource();
      src.buffer = b;
      const [original, result] = o.gains ?? [1, 1];
      const unit = new H.MasterNode(ctx, { chain, mastered: o.mastered ?? true, original, result, warm: true, meter: false });
      src.connect(unit.node).connect(ctx.destination);
      src.start();
      const out = await ctx.startRendering();
      return { l: out.getChannelData(0), r: out.getChannelData(1) };
    };
  });
});

test('the audio thread and the file renderer give the same samples', async ({ page }) => {
  const worst = await page.evaluate(async () => {
    const src = await mix();
    const report = H.analyze(src.l, src.r, 48000);
    const out: Record<string, number> = {};
    for (const preset of ['fire', 'tape', 'spatial'] as const) {
      const { chain } = H.resolve({ ...H.defaultSettings(), preset, intensity: 80 }, report, null);
      const live = await through(src, chain);
      const c = new H.MasterChain(48000);
      c.set(chain);
      const l = src.l.slice();
      const r = src.r.slice();
      c.run(l, r, 0, l.length);
      let e = 0;
      for (let i = 0; i < l.length; i++) e = Math.max(e, Math.abs(l[i] - live.l[i]), Math.abs(r[i] - live.r[i]));
      out[preset] = e;
    }
    return out;
  });
  for (const [preset, e] of Object.entries(worst)) expect(e, preset).toBeLessThan(1e-6);
});

test('the original comes through untouched, with the same delay and the gain it was given', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const src = await mix();
    const report = H.analyze(src.l, src.r, 48000);
    const { chain } = H.resolve(H.defaultSettings(), report, null);
    const c = new H.MasterChain(48000);
    const out = await through(src, chain, { mastered: false });
    let e = 0;
    for (let i = c.latency; i < src.l.length; i++) e = Math.max(e, Math.abs(out.l[i] - src.l[i - c.latency]));
    const half = await through(src, chain, { mastered: false, gains: [0.5, 1] });
    let q = 0;
    for (let i = c.latency; i < src.l.length; i++) q = Math.max(q, Math.abs(half.l[i] - src.l[i - c.latency] * 0.5));
    return { e, q, latency: c.latency };
  });
  expect(r.e).toBeLessThan(1e-7);
  expect(r.q).toBeLessThan(1e-7);
  expect(r.latency / 48000).toBeLessThan(0.008);
});

test('eight presets give eight different masters, none of them clips, and the forecast of the excerpt holds', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    const src = await mix();
    const bench = await H.MasterBench.start();
    const before = await bench.open(src.l.slice(), src.r.slice(), 48000);
    const out = [];
    for (const preset of H.PRESET_ORDER)
      for (const intensity of [50, 100]) {
        const a = H.resolve({ ...H.defaultSettings(), preset, intensity }, before, null);
        const goal = a.aim === null ? null : { aim: a.aim, most: a.most };
        const guess = await bench.estimate(a.chain, goal);
        const m = await bench.render({ l: src.l.slice(), r: src.r.slice(), sr: 48000, chain: a.chain, goal });
        out.push({ preset, intensity, aim: a.aim!, guess: guess!.lufs, strain: guess!.strain, most: a.most, ...m.report });
      }
    bench.close();
    return { before, out };
  });
  for (const m of r.out) {
    const name = `${m.preset} ${m.intensity}`;
    expect(m.truePeak, `${name}: true peak`).toBeLessThanOrEqual(-0.99);
    expect(m.clipped, `${name}: clipped`).toBe(0);
    expect(Math.abs(m.guess - m.lufs), `${name}: forecast`).toBeLessThan(0.6);
    // it gets there, or stops where the limiter would start to be heard
    if (m.strain < m.most - 0.5) expect(Math.abs(m.lufs - m.aim), `${name}: loudness`).toBeLessThan(0.4);
    expect(m.lufs, `${name}: not above its goal`).toBeLessThan(m.aim + 0.4);
  }
  // every pair differs clearly in tone, in width, in dynamics or in loudness
  const at = r.out.filter((m) => m.intensity === 50);
  for (const a of at)
    for (const b of at) {
      if (a.preset >= b.preset) continue;
      const mean = (s: number[]): number => s.slice(4, 29).reduce((n, v) => n + v, 0) / 25;
      const tone = Math.max(
        ...a.spectrum.slice(4, 29).map((v, i) => Math.abs(v - mean(a.spectrum) - (b.spectrum[i + 4] - mean(b.spectrum)))),
      );
      const apart = tone + Math.abs(a.width - b.width) / 4 + Math.abs(a.dr - b.dr) + Math.abs(a.lufs - b.lufs);
      expect(apart, `${a.preset} and ${b.preset}`).toBeGreaterThan(2);
    }
  // more intensity is louder and leaves less movement
  for (const a of at) {
    const heavy = r.out.find((m) => m.preset === a.preset && m.intensity === 100)!;
    expect(heavy.lufs, `${a.preset}: louder`).toBeGreaterThan(a.lufs);
    expect(heavy.dr, `${a.preset}: denser`).toBeLessThan(a.dr + 0.5);
  }
});

test('on the master bus of the studio it sounds like the file, and going on or off leaves neither a gap nor a click', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const SR = 48000;
    type Song = ReturnType<Harness['createProject']>;
    /** the mixer of the studio with a finished sound in place of the tracks; `plan` says from when which song counts */
    const bus = async (s: { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> }, plan: [number, Song][]) => {
      const ctx = new OfflineAudioContext(2, s.l.length, SR);
      await H.MixGraph.prepare(ctx);
      await H.loadWorklet(ctx, 'master');
      const g = new H.MixGraph(ctx, true);
      g.sync(plan[0][1]);
      const b = ctx.createBuffer(2, s.l.length, SR);
      b.copyToChannel(s.l, 0);
      b.copyToChannel(s.r, 1);
      const src = ctx.createBufferSource();
      src.buffer = b;
      src.connect(g.masterInput);
      src.start();
      const on = [g.mastered];
      for (const [t, p] of plan.slice(1))
        void ctx.suspend(t).then(() => {
          g.sync(p);
          on.push(g.mastered);
          void ctx.resume();
        });
      const late = g.latency;
      const out = await ctx.startRendering();
      return { l: out.getChannelData(0), r: out.getChannelData(1), late, on };
    };
    const base = H.createProject({ bpm: 120 });
    base.master = { ...base.master, effects: [], volume: 0 };
    const song = (chain: ChainSettings, on = true): Song => {
      const settings = H.defaultSettings();
      return {
        ...base,
        mastering: { ...H.newMastering(), on, settings, applied: { settings, chain, mix: '', before: report, after: report, at: 0 } },
      };
    };
    const src = await mix();
    const report = H.analyze(src.l, src.r, SR);
    const { chain } = H.resolve({ ...H.defaultSettings(), preset: 'fire', intensity: 70 }, report, null);

    // the same samples as the file, once the way in has faded
    const live = await bus(src, [[0, song(chain)]]);
    const file = await through(src, chain);
    let apart = 0;
    for (let i = SR / 2; i < file.l.length; i++) apart = Math.max(apart, Math.abs(file.l[i] - live.l[i]), Math.abs(file.r[i] - live.r[i]));

    // the studio knows by how much the sound comes later
    const open = await bus(src, [[0, song(H.openChain())]]);
    const d = Math.round(open.late * SR);
    let shifted = 0;
    for (let i = SR / 2; i < src.l.length; i++) shifted = Math.max(shifted, Math.abs(open.l[i] - src.l[i - d]));

    // switched off it is the mix again, to the last bit
    const off = await bus(src, [[0, song(chain, false)]]);
    let changed = 0;
    for (let i = 0; i < src.l.length; i++) changed = Math.max(changed, Math.abs(off.l[i] - src.l[i]));

    // a soft chord shows every jump: on, a new preset, off
    const n = SR * 6;
    const chord = { l: new Float32Array(n), r: new Float32Array(n) };
    for (let i = 0; i < n; i++) {
      const at = (hz: number, p: number): number => 0.08 * Math.sin((2 * Math.PI * hz * i) / SR + p);
      chord.l[i] = at(110, 0) + at(277.2, 1) + at(440, 2);
      chord.r[i] = at(110, 0) + at(329.6, 2) + at(554.4, 0.5);
    }
    const heard = H.analyze(chord.l, chord.r, SR);
    const a = H.resolve({ ...H.defaultSettings(), preset: 'natural' }, heard, null).chain;
    const b = H.resolve({ ...H.defaultSettings(), preset: 'cinematic', intensity: 90 }, heard, null).chain;
    const turns = await bus(chord, [
      [0, song(a, false)],
      [1.5, song(a)],
      [3, song(b)],
      [4.5, song(b, false)],
    ]);
    // switched to and fro faster than it can fade
    const nervous = await bus(chord, [
      [0, song(a, false)],
      [1, song(a)],
      [1.01, song(a, false)],
      [1.02, song(a)],
      [1.03, song(a, false)],
      [3, song(a)],
      [3.01, song(a, false)],
      [3.02, song(a)],
    ]);
    let back = 0;
    for (let i = SR * 2; i < SR * 2.9; i++) back = Math.max(back, Math.abs(nervous.l[i] - chord.l[i]));
    /** the sharpest bend of the wave from one sample to the next, and the quietest hundredth of a second */
    const look = (x: Float32Array, at: number, seconds: number) => {
      const from = Math.round(at * SR);
      const to = from + Math.round(seconds * SR);
      let bend = 0;
      for (let i = from; i < to; i++) bend = Math.max(bend, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]));
      let low = Infinity;
      const w = SR / 50;
      for (let i = from; i + w <= to; i += w / 2) {
        let e = 0;
        for (let k = 0; k < w; k++) e += x[i + k] * x[i + k];
        low = Math.min(low, Math.sqrt(e / w));
      }
      return { bend, low };
    };
    return {
      apart,
      shifted,
      late: open.late,
      changed,
      none: off.late,
      on: turns.on,
      plain: look(turns.l, 0.5, 0.9),
      turns: [1.4, 2.9, 4.4].map((t) => look(turns.l, t, 0.5)),
      steady: [2.4, 3.9].map((t) => look(turns.l, t, 0.5)),
      back,
      stays: look(nervous.l, 3.5, 2),
    };
  });
  expect(r.apart, 'like the file').toBeLessThan(1e-5);
  expect(r.shifted, 'as late as it says').toBeLessThan(1e-5);
  expect(r.late).toBeGreaterThan(0);
  expect(r.late).toBeLessThan(0.008);
  expect(r.changed, 'the mix itself').toBeLessThan(1e-7);
  expect(r.none).toBe(0);
  expect(r.on).toEqual([false, true, true, false]);
  const calm = Math.max(r.plain.bend, ...r.steady.map((x) => x.bend));
  const quiet = Math.min(r.plain.low, ...r.steady.map((x) => x.low));
  r.turns.forEach((t, i) => {
    expect(t.bend, `turn ${i + 1}: no click`).toBeLessThan(calm * 2 + 0.002);
    expect(t.low, `turn ${i + 1}: no gap`).toBeGreaterThan(quiet * 0.4);
  });
  expect(r.back, 'off after a change of mind').toBeLessThan(1e-6);
  expect(r.stays.low, 'on after a change of mind').toBeGreaterThan(quiet * 0.8);
  expect(r.stays.bend).toBeLessThan(calm * 2 + 0.002);
});

test('exported files keep the loudness and the ceiling they were given, and other programs read them', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    const src = await mix();
    const settings = { ...H.defaultSettings(), preset: 'punch' as const, intensity: 60 };
    const base = { sampleRate: 48000, bitDepth: 24 as const, kbps: 320, mono: false };
    const copy = (gain = 1) => [src.l.map((v) => v * gain), src.r.map((v) => v * gain)];
    const read = async (data: ArrayBuffer, rate: number) => {
      const b = await new OfflineAudioContext(2, 1, rate).decodeAudioData(data.slice(0));
      const l = b.getChannelData(0);
      return {
        l,
        seconds: b.duration,
        report: H.analyze(l, b.numberOfChannels > 1 ? b.getChannelData(1) : l, rate),
        channels: b.numberOfChannels,
      };
    };
    const out = [];
    for (const [name, o] of Object.entries({
      wav: { format: 'wav', targetRate: 48000, target: { lufs: -14, peak: -1 } },
      flac: { format: 'flac', targetRate: 44100, bitDepth: 16, target: { lufs: -16, peak: -1 } },
      mp3: { format: 'mp3', targetRate: 48000, target: { lufs: -14, peak: -2 } },
      mono: { format: 'flac', targetRate: 48000, mono: true, target: { lufs: -16, peak: -1 } },
    } as const)) {
      const made = H.encodeAudio({ ...base, channels: copy(), normalize: 'target', master: { settings, reference: null }, ...o });
      const back = await read(made.data, o.targetRate);
      out.push({
        name,
        goal: o.target,
        said: made.report,
        is: back.report,
        seconds: back.seconds,
        channels: back.channels,
        mime: made.mime,
      });
    }
    // a mix that is far too loud: made as it is, it says so; with the guard nothing is cut off, and it keeps its loudness
    const hot = H.encodeAudio({ ...base, channels: copy(6), format: 'wav', targetRate: 48000, normalize: 'none' });
    const kept = H.encodeAudio({ ...base, channels: copy(6), format: 'wav', targetRate: 48000, normalize: 'none', guard: -1 });
    // a mix below the ceiling comes out of the guard as it went in; FLAC and WAV hold the same samples
    const wav = await read(
      H.encodeAudio({ ...base, channels: copy(0.5), format: 'wav', targetRate: 48000, normalize: 'none', guard: -1 }).data,
      48000,
    );
    const flac = await read(
      H.encodeAudio({ ...base, channels: copy(0.5), format: 'flac', targetRate: 48000, normalize: 'none' }).data,
      48000,
    );
    let step = 0;
    let differ = 0;
    for (let i = 0; i < src.l.length; i++) {
      step = Math.max(step, Math.abs(flac.l[i] - src.l[i] * 0.5));
      differ = Math.max(differ, Math.abs(flac.l[i] - wav.l[i]));
    }
    return { out, seconds: src.l.length / 48000, hot: hot.report, kept: (await read(kept.data, 48000)).report, step, differ };
  });
  for (const f of r.out) {
    expect(f.is.lufs, `${f.name}: loudness`).toBeGreaterThan(f.goal.lufs - 0.5);
    expect(f.is.lufs, `${f.name}: loudness`).toBeLessThan(f.goal.lufs + (f.name === 'mono' ? 3.2 : 0.5));
    // a lossy format draws the wave a little differently
    expect(f.is.truePeak, `${f.name}: true peak`).toBeLessThan(f.goal.peak + (f.name === 'mp3' ? 1 : 0.05));
    expect(f.said.truePeak, `${f.name}: what it says`).toBeLessThanOrEqual(f.goal.peak + 0.02);
    expect(f.is.clipped, `${f.name}: clipped`).toBe(0);
    expect(Math.abs(f.seconds - r.seconds), `${f.name}: length`).toBeLessThan(0.06);
    expect(f.channels).toBe(f.name === 'mono' ? 1 : 2);
  }
  expect(r.out.map((f) => f.mime)).toEqual(['audio/wav', 'audio/flac', 'audio/mpeg', 'audio/flac']);
  expect(r.hot.truePeak).toBeGreaterThan(0.5);
  expect(r.kept.truePeak).toBeLessThanOrEqual(-0.95);
  expect(r.kept.clipped).toBe(0);
  expect(r.step, '24 bit').toBeLessThan(1.5 / 2 ** 23);
  expect(r.differ).toBe(0);
});
