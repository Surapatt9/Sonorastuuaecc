import { expect, test } from '@playwright/test';
import type { Harness } from './harness';

declare const H: Harness;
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
    g.rms = (d: Float32Array, a = 0, b = d.length) => {
      let e = 0;
      for (let i = a; i < b; i++) e += d[i] * d[i];
      return Math.sqrt(e / (b - a));
    };
    g.tone = (list: [hz: number, amp: number][], sec: number, from = 0) => {
      const b = new AudioBuffer({ length: Math.round(sec * 48000), numberOfChannels: 1, sampleRate: 48000 });
      const d = b.getChannelData(0);
      for (let i = Math.round(from * 48000); i < d.length; i++)
        for (const [hz, amp] of list) d[i] += amp * Math.sin((2 * Math.PI * hz * i) / 48000);
      return b;
    };
    /** level of one frequency in dB */
    g.at = (d: Float32Array, hz: number, a = 24000, n = 24000) => {
      let re = 0;
      let im = 0;
      for (let i = 0; i < n; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
        re += d[a + i] * w * Math.cos((2 * Math.PI * hz * i) / 48000);
        im += d[a + i] * w * Math.sin((2 * Math.PI * hz * i) / 48000);
      }
      return 20 * Math.log10((Math.hypot(re, im) * 4) / n + 1e-9);
    };
    g.fx = async (type: Parameters<Harness['createEffect']>[0], params: object, input: AudioBuffer, sec: number) => {
      const ctx = new OfflineAudioContext(2, Math.round(sec * 48000), 48000);
      await H.loadWorklet(ctx, 'effects');
      const e = H.createEffect(type, params as Record<string, number>);
      const n = H.createEffectNode(ctx, type, e.params, 120, false);
      const s = ctx.createBufferSource();
      s.buffer = input;
      s.connect(n.input);
      n.output.connect(ctx.destination);
      s.start();
      const a = await ctx.startRendering();
      return { l: a.getChannelData(0), r: a.getChannelData(1), latency: n.latency };
    };
  });
});
declare const rms: (d: Float32Array, a?: number, b?: number) => number;
declare const tone: (list: [hz: number, amp: number][], sec: number, from?: number) => AudioBuffer;
declare const at: (d: Float32Array, hz: number, a?: number, n?: number) => number;
declare const fx: (
  type: string,
  params: object,
  input: AudioBuffer,
  sec: number,
) => Promise<{ l: Float32Array; r: Float32Array; latency: number }>;

test.describe('pitch shifter', () => {
  test('moves every note of a chord by the chosen amount and leaves nothing behind', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const chord: [number, number][] = [
        [261.63, 0.15],
        [329.63, 0.15],
        [392, 0.15],
      ];
      const out: Record<string, { hit: number; left: number }> = {};
      for (const [name, p, st] of [
        ['up', { semitones: 5, preserve: false }, 5],
        ['down', { semitones: -4, preserve: false }, -4],
        ['octave', { octave: 1, preserve: false }, 12],
        ['fine', { fine: 50, preserve: false }, 0.5],
        ['bend', { bend: 2.5, preserve: false }, 2.5],
      ] as [string, object, number][]) {
        const { l } = await fx('pitch', { ...p, quality: 'high' }, tone(chord, 1.2), 1.2);
        const k = Math.pow(2, st / 12);
        out[name] = { hit: Math.min(...chord.map(([f]) => at(l, f * k))), left: Math.abs(st) > 1 ? at(l, st < 0 ? 392 : 261.63) : -99 };
      }
      return out;
    });
    for (const [name, x] of Object.entries(r)) {
      expect(x.hit, name).toBeGreaterThan(-18);
      expect(x.hit, name).toBeLessThan(-15);
      expect(x.left, name).toBeLessThan(-45);
    }
  });
  test('wet/dry keeps both in time, and without a shift the sound is untouched', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const src = tone([[440, 0.2]], 1, 0.1);
      const none = await fx('pitch', {}, src, 1.2);
      const d = src.getChannelData(0);
      const late = Math.round(none.latency * 48000);
      let worst = 0;
      for (let i = 6000; i < 40000; i++) worst = Math.max(worst, Math.abs(none.l[i + late] - d[i]));
      const half = await fx('pitch', { octave: 1, mix: 50, preserve: false }, src, 1.2);
      const dry = await fx('pitch', { octave: 1, mix: 0 }, src, 1.2);
      return { worst, late, low: at(half.l, 440), high: at(half.l, 880), dry: at(dry.l, 440), wetGone: at(dry.l, 880) };
    });
    expect(r.late).toBe(2048);
    expect(r.worst).toBeLessThan(1e-4);
    expect(Math.abs(r.low - r.high)).toBeLessThan(1);
    expect(r.dry).toBeCloseTo(-14, 0);
    expect(r.wetGone).toBeLessThan(-80);
  });
  test('formant shift changes the colour but not the note', async ({ page }) => {
    const r = await page.evaluate(async () => {
      // a voice-like sound: harmonics of 150 Hz with a hump at 700 Hz
      const voice: [number, number][] = Array.from({ length: 24 }, (_, i) => {
        const f = 150 * (i + 1);
        return [f, 0.12 / (1 + Math.pow((f - 700) / 160, 2)) + 0.001];
      });
      const centre = (d: Float32Array, f0: number) => {
        let a = 0;
        let b = 0;
        for (let f = f0; f < 3000; f += f0) {
          const p = Math.pow(10, at(d, f) / 10);
          a += p * f;
          b += p;
        }
        return a / b;
      };
      const src = tone(voice, 1.2);
      const k = Math.pow(2, 5 / 12);
      const plain = await fx('pitch', { formant: 5 }, src, 1.2);
      const kept = await fx('pitch', { semitones: 5 }, src, 1.2);
      const moved = await fx('pitch', { semitones: 5, preserve: false }, src, 1.2);
      return {
        src: centre(src.getChannelData(0), 150),
        plain: centre(plain.l, 150),
        kept: centre(kept.l, 150 * k),
        moved: centre(moved.l, 150 * k),
        note: at(plain.l, 750) - at(plain.l, 750 * k * 0.98),
      };
    });
    expect(r.plain / r.src).toBeGreaterThan(1.15);
    expect(r.note).toBeGreaterThan(15);
    expect(Math.abs(r.kept / r.src - 1)).toBeLessThan(0.1);
    expect(r.moved / r.src).toBeGreaterThan(1.22);
  });
});

test.describe('harmonizer', () => {
  test('sings the right notes of the chosen key', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
      const sing = (m: number) =>
        tone(
          [1, 2, 3, 4].map((h) => [hz(m) * h, 0.16 / h]),
          1.4,
        );
      const levels = async (m: number, p: object, notes: number[]) => {
        const { l } = await fx('harmony', { quality: 'high', ...p, dry: -60 }, sing(m), 1.4);
        return notes.map((x) => at(l, hz(x), 36000));
      };
      const one = { voices: '1', h1Pan: 0, h1Level: 0 };
      return {
        // E in C major: the third above is G, not G sharp
        major: await levels(64, { ...one, key: '0', scale: 'major', h1Interval: 'thirdUp' }, [67, 68]),
        // E in E major: now it is G sharp
        sharp: await levels(64, { ...one, key: '4', scale: 'major', h1Interval: 'thirdUp' }, [68, 67]),
        minor: await levels(69, { ...one, key: '9', scale: 'minor', h1Interval: 'thirdUp' }, [72, 73]),
        fifthDown: await levels(67, { ...one, key: '0', scale: 'major', h1Interval: 'fifthDown' }, [60, 61]),
        octave: await levels(60, { ...one, h1Interval: 'octUp' }, [72, 71]),
        custom: await levels(60, { ...one, h1Interval: 'custom', h1Custom: 6 }, [66, 67]),
      };
    });
    for (const [name, [hit, miss]] of Object.entries(r)) {
      expect(hit, name).toBeGreaterThan(-26);
      expect(hit - miss, name).toBeGreaterThan(20);
    }
  });
  test('follows a melody and mixes each voice on its own', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
      const b = new AudioBuffer({ length: 48000 * 2, numberOfChannels: 1, sampleRate: 48000 });
      const d = b.getChannelData(0);
      let ph = 0;
      for (let i = 0; i < d.length; i++) {
        ph += hz(i < 48000 ? 60 : 62) / 48000;
        for (const h of [1, 2, 3]) d[i] += (0.15 / h) * Math.sin(2 * Math.PI * ph * h);
      }
      const { l, r } = await fx(
        'harmony',
        { quality: 'high', voices: '2', h1Interval: 'thirdUp', h1Pan: -100, h1Level: 0, h2Interval: 'octDown', h2Pan: 100, h2Level: -12 },
        b,
        2,
      );
      return {
        // C → E, then D → F
        first: at(l, hz(64), 20000, 20000),
        second: at(l, hz(65), 68000, 20000),
        wrong: at(l, hz(66), 68000, 20000),
        dry: at(l, hz(60), 20000, 20000),
        other: at(r, hz(64), 20000, 20000),
        low: at(r, hz(48), 20000, 20000),
      };
    });
    expect(r.first).toBeGreaterThan(-20);
    expect(r.second).toBeGreaterThan(-20);
    expect(r.second - r.wrong).toBeGreaterThan(20);
    expect(r.dry).toBeGreaterThan(-18);
    expect(r.other).toBeLessThan(-50);
    expect(r.low).toBeLessThan(-22);
    expect(r.low).toBeGreaterThan(-36);
  });
});

test('a track with a pitch effect stays in time with the others, live settings and exports alike', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const click = new AudioBuffer({ length: 4800, numberOfChannels: 1, sampleRate: 48000 });
    for (let i = 0; i < 200; i++) click.getChannelData(0)[i] = 0.5 * Math.sin((2 * Math.PI * 1500 * i) / 48000) * (1 - i / 200);
    const clip = (id: string) => ({
      id,
      kind: 'audio' as const,
      name: id,
      start: 1,
      assetId: 'click',
      offset: 0,
      duration: 0.1,
      loop: null,
      gain: 0,
      fadeIn: 0,
      fadeOut: 0,
    });
    const p = H.createProject({ bpm: 120 });
    p.master.effects = [];
    const a = H.createTrack([], { type: 'audio', clips: [clip('a')] });
    const b = H.createTrack([a], { type: 'audio', clips: [clip('b')] });
    a.effects = [H.createEffect('pitch', { quality: 'high' })];
    a.pan = -1;
    b.pan = 1;
    const c = H.createTrack([a, b], { type: 'drum', presetId: 'kit-808' });
    p.tracks = [a, b];
    const start = (d: Float32Array) => d.findIndex((v) => Math.abs(v) > 0.02) / 48000;
    const run = async (q: typeof p) =>
      (await H.renderProject({ project: q, from: 0, to: 4, tail: false, sampleRate: 48000, loadBuffer: async () => click })).channels;
    const [l, right] = await run(p);
    const beat = (track: typeof c) => ({
      ...track,
      clips: [
        {
          id: 'n',
          kind: 'midi' as const,
          name: 'n',
          start: 0,
          length: 4,
          offset: 0,
          loop: null,
          notes: [{ id: 'x', pitch: 75, start: 1, duration: 0.25, velocity: 120 }],
        },
      ],
    });
    const alone = await run({ ...p, tracks: [beat(c)] });
    const both = await run({ ...p, tracks: [{ ...a, clips: [] }, beat(c)] });
    return { l: start(l), r: start(right), alone: start(alone[0]), both: start(both[0]), length: l.length };
  });
  expect(r.length).toBe(96000);
  expect(r.l).toBeCloseTo(0.5, 2);
  expect(Math.abs(r.l - r.r)).toBeLessThan(0.002);
  expect(Math.abs(r.alone - r.both)).toBeLessThan(0.0005);
});
