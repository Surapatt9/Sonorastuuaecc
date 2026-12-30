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

test.describe('drum kits', () => {
  test('everything that can be put on a set sounds, about as loud as the set, and is in the export even after it was taken off', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const r = await page.evaluate(async () => {
      const level = async (id: string, gear: Record<string, boolean>, ids: string[]) => {
        const p = H.createProject({ name: 'x' });
        p.bpm = 60;
        const t = H.createTrack([], { type: 'drum', presetId: id });
        t.instrument!.gear = gear;
        const notes = ids.map((g, i) => ({ id: H.uid(), pitch: H.gearPad(id, g)!.note, start: i * 5, duration: 0.2, velocity: 110 }));
        t.clips = [{ id: H.uid(), kind: 'midi', name: 'a', start: 0, length: ids.length * 5, offset: 0, loop: null, notes }];
        p.tracks = [t];
        const [l, rr] = (
          await H.renderProject({
            project: p,
            from: 0,
            to: ids.length * 5,
            tail: false,
            sampleRate: 48000,
            loadBuffer: async () => null as never,
          })
        ).channels;
        return ids.map((_, i) => {
          let m = 0;
          for (let k = i * 240000; k < (i + 1) * 240000 - 200; k++) m = Math.max(m, Math.abs(l[k]), Math.abs(rr[k]));
          return 20 * Math.log10(m + 1e-9);
        });
      };
      const all = H.GEAR.map((g) => g.id);
      const on = (ids: string[], v = true) => Object.fromEntries(ids.map((g) => [g, v]));
      return {
        ids: all,
        studio: await level('kit-studio', on(all), all),
        jazz: await level('kit-jazz', on(all), all),
        kick: (await level('kit-studio', {}, ['kick', 'crash']))[0],
        off: await level('kit-studio', on(all, false), all),
        never: await level('kit-studio', {}, ['taiko']),
        perc: await level('kit-perc', on(['crash', 'ride']), ['crash', 'ride']),
      };
    });
    console.log(r.ids.map((id, i) => `${id} ${(r.studio[i] - r.kick).toFixed(1)}`).join(', '));
    r.ids.forEach((id, i) => {
      expect(r.studio[i] - r.kick, id).toBeGreaterThan(-24);
      expect(r.studio[i] - r.kick, id).toBeLessThan(3);
      expect(r.jazz[i], id).toBeGreaterThan(-60);
      expect(Math.abs(r.off[i] - r.studio[i]), `${id} taken off`).toBeLessThan(0.5);
    });
    expect(r.never[0]).toBeLessThan(-90);
    for (const x of r.perc) expect(x).toBeGreaterThan(-40);
  });
  test('all 22 pieces of every kit sound, and no two of a kit sound the same', async ({ page }) => {
    test.setTimeout(90_000);
    const r = await page.evaluate(async () => {
      const out: { id: string; quiet: string[]; hot: string[]; same: string[]; dull: string[] }[] = [];
      for (const id of H.DRUM_SETS) {
        const pads = H.KITS[H.getPreset(id).source!].pads;
        const gap = 1.2;
        const ctx = new OfflineAudioContext(2, 48000 * gap * pads.length, 48000);
        await H.loadWorklet(ctx, 'effects');
        const inst = H.createInstrument(ctx, H.instrumentFromPreset(id), false);
        await inst.ready;
        inst.output.connect(ctx.destination);
        pads.forEach((p, i) => inst.play(p.note, 110, i * gap, 0.1));
        const l = (await ctx.startRendering()).getChannelData(0);
        // level of 27 bands, a third of an octave each, in 4 stretches of time
        const fft = new H.Fft(4096);
        const print = (from: number) =>
          [0, 2400, 7000, 24000].flatMap((a) => {
            const re = new Float64Array(4096);
            const im = new Float64Array(4096);
            for (let i = 0; i < 4096; i++) re[i] = l[from + a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 4096));
            fft.forward(re as never, im as never);
            const band = new Array<number>(27).fill(1e-7);
            for (let k = 3; k < 2048; k++) {
              const b = Math.floor(3 * Math.log2((k * 48000) / 4096 / 34));
              if (b >= 0 && b < 27) band[b] += re[k] ** 2 + im[k] ** 2;
            }
            return band.map((x) => 10 * Math.log10(x));
          });
        const prints = pads.map((_, i) => print(Math.round(i * gap * 48000)));
        const peaks = pads.map((_, i) => {
          let m = 0;
          for (let k = Math.round(i * gap * 48000); k < (i + 1) * gap * 48000 - 100; k++) m = Math.max(m, Math.abs(l[k]));
          return m;
        });
        const same: string[] = [];
        pads.forEach((a, i) =>
          pads.slice(i + 1).forEach((b, j) => {
            const heard = prints[i].map((v, k) => [v, prints[i + 1 + j][k]]).filter(([v, w]) => Math.max(v, w) > -35);
            const d = heard.reduce((s, [v, w]) => s + Math.abs(v - w), 0) / heard.length;
            if (d < 2) same.push(`${a.name}/${b.name} ${d.toFixed(1)}`);
          }),
        );
        // a cymbal is brighter than a drum
        const sum = (v: number[], a: number, b: number) => 10 * Math.log10(v.slice(a, b).reduce((s, x) => s + 10 ** (x / 10), 0));
        const dull = pads
          .map((p, i) => ({ p, b: sum(prints[i], 18, 27) - sum(prints[i], 0, 9) }))
          .filter(({ p, b }) => /^(crash|splash|china|stack|sizzle|ride)/.test(p.piece ?? '') && b < 0)
          .map((x) => `${x.p.name} ${x.b.toFixed(0)}`);
        out.push({
          id,
          quiet: pads.filter((_, i) => peaks[i] < 0.03).map((p) => p.name),
          hot: pads.filter((_, i) => peaks[i] > 1.2).map((p) => p.name),
          same,
          dull,
        });
      }
      return out;
    });
    expect(r).toHaveLength(9);
    for (const k of r) expect(k).toEqual({ id: k.id, quiet: [], hot: [], same: [], dull: [] });
  });

  test('a cymbal taken from another kit sounds as it does there', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const hit = async (kit: string, note: number, from?: string) => {
        const ctx = new OfflineAudioContext(2, 48000 * 2, 48000);
        await H.loadWorklet(ctx, 'effects');
        const inst = H.createInstrument(ctx, { ...H.instrumentFromPreset(kit), pads: from ? { [note]: { from } } : {} } as never, false);
        await inst.ready;
        inst.output.connect(ctx.destination);
        inst.play(note, 110, 0.1, 0.1);
        return (await ctx.startRendering()).getChannelData(0);
      };
      const diff = (a: Float32Array, b: Float32Array) => 20 * Math.log10(rms(a.map((v, i) => v - b[i])) / rms(b) + 1e-9);
      const own = await hit('kit-studio', 49);
      const rock = await hit('kit-909', 49);
      const guest = await hit('kit-studio', 49, 'kit-909:49');
      return { same: diff(guest, rock), other: diff(guest, own) };
    });
    // the same recording; only the master settings of the two kits may set them apart
    expect(r.same).toBeLessThan(-6);
    expect(r.other).toBeGreaterThan(-3);
  });

  test('the channel of a drum really equalises, pans, compresses, sends to the room, mutes and solos', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const hit = async (pads: Record<number, object>, velocities = [110], notes = [38]) => {
        const ctx = new OfflineAudioContext(2, 48000 * 3, 48000);
        await H.loadWorklet(ctx, 'effects');
        const inst = H.createInstrument(ctx, { ...H.instrumentFromPreset('kit-studio'), pads } as never, false);
        await inst.ready;
        inst.output.connect(ctx.destination);
        velocities.forEach((v, i) => notes.forEach((n) => inst.play(n, v, 0.1 + i * 0.6, 0.1)));
        const a = await ctx.startRendering();
        const [x, y] = [a.getChannelData(0), a.getChannelData(1)];
        return {
          l: 20 * Math.log10(rms(x, 4800, 24000) + 1e-9),
          r: 20 * Math.log10(rms(y, 4800, 24000) + 1e-9),
          second: 20 * Math.log10(rms(x, 33600, 52000) + 1e-9),
          low: at(x, 190, 4800, 9000),
          high: at(x, 9000, 4800, 9000),
          tail: 20 * Math.log10(rms(x, 52800, 72000) + 1e-9),
        };
      };
      return {
        plain: await hit({}),
        neutral: await hit({ 38: { high: 0.0001 } }),
        high: await hit({ 38: { high: 12 } }),
        low: await hit({ 38: { low: -12 } }),
        left: await hit({ 38: { pan: -1, high: 0.0001 } }),
        softer: await hit({ 38: { gain: -12, high: 0.0001 } }),
        room: await hit({ 38: { reverb: 100 } }),
        dyn: await hit({}, [127, 45]),
        comp: await hit({ 38: { comp: 100 } }, [127, 45]),
        mute: await hit({ 38: { mute: true } }),
        other: await hit({ 36: { solo: true } }),
        solo: await hit({ 38: { solo: true } }, [110], [38, 49]),
      };
    });
    expect(Math.abs(r.neutral.l - r.plain.l)).toBeLessThan(0.2);
    expect(r.high.high - r.plain.high).toBeGreaterThan(8);
    expect(Math.abs(r.high.low - r.plain.low)).toBeLessThan(1.5);
    expect(r.low.low - r.plain.low).toBeLessThan(-3);
    expect(r.left.l - r.left.r).toBeGreaterThan(30);
    expect(r.softer.l - r.plain.l).toBeCloseTo(-12, 0);
    expect(r.room.tail - r.plain.tail).toBeGreaterThan(15);
    expect(r.dyn.l - r.dyn.second - (r.comp.l - r.comp.second)).toBeGreaterThan(4);
    expect(r.mute.l).toBeLessThan(-100);
    expect(r.other.l).toBeLessThan(-100);
    expect(Math.abs(r.solo.l - r.plain.l)).toBeLessThan(0.3);
  });
});

test('every control of the glass keys changes the sound the way its name says, and notes are in tune', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const play = async (id: string, params: object, o: { velocity?: number; len?: number; pitch?: number; sounds?: number } = {}) => {
      const ctx = new OfflineAudioContext(2, 48000 * 5, 48000);
      await H.loadWorklet(ctx, 'effects');
      const s = H.instrumentFromPreset(id);
      const plain = {
        attack: 0,
        decay: 1500,
        sustain: 100,
        release: 200,
        brightness: 50,
        resonance: 0,
        reverb: 0,
        chorus: 0,
        tremolo: 0,
        width: 100,
      };
      const inst = H.createInstrument(ctx, { ...s, params: { ...s.params, ...plain, ...params } } as never);
      await inst.ready;
      inst.output.connect(ctx.destination);
      inst.play(o.pitch ?? 72, o.velocity ?? 100, 0, o.len ?? 2);
      const a = await ctx.startRendering();
      const [x, y] = [a.getChannelData(0), a.getChannelData(1)];
      const db = (a: number, b: number) => 20 * Math.log10(rms(x, a * 48000, b * 48000) + 1e-9);
      const side = x.map((v, i) => v - y[i]);
      const mid = x.map((v, i) => v + y[i]);
      const hz = 440 * 2 ** (((o.sounds ?? o.pitch ?? 72) - 69) / 12);
      return {
        start: db(0, 0.02),
        early: db(0.05, 0.15),
        second: db(1, 1.2),
        after: db(2.5, 2.8),
        late: db(3.2, 4),
        side: 20 * Math.log10((rms(side, 0, 48000) + 1e-9) / (rms(mid, 0, 48000) + 1e-9)),
        high: at(x, hz * 6.06, 480, 9000) - at(x, hz, 480, 9000),
        own: at(x, hz),
        off: Math.max(at(x, hz * 1.03), at(x, hz * 0.97)),
      };
    };
    const id = 'crystal-keys';
    const pitches: Record<string, number> = {};
    for (const p of H.PRESETS.filter((q) => q.category === 'glass' && q.id !== 'fairy-keys' && q.id !== 'cinematic-crystal')) {
      const a = await play(p.id, {}, { pitch: 79 });
      pitches[p.id] = a.own - a.off;
    }
    return {
      plain: await play(id, {}),
      attack: await play(id, { attack: 400 }),
      decay: await play(id, { sustain: 20, decay: 300 }),
      slow: await play(id, { sustain: 20, decay: 6000 }),
      release: await play(id, { release: 4000 }),
      bright: await play(id, { brightness: 90 }),
      dull: await play(id, { brightness: 10 }),
      resonance: await play(id, { resonance: 100 }),
      reverb: await play(id, { reverb: 80, space: 3 }),
      chorus: await play(id, { chorus: 100, width: 100 }),
      narrow: await play(id, { width: 0 }),
      wide: await play(id, { width: 150 }),
      soft: await play(id, {}, { velocity: 40 }),
      even: await play(id, { dynamics: 0 }, { velocity: 40 }),
      evenLoud: await play(id, { dynamics: 0 }),
      up: await play(id, { transpose: 12 }, { pitch: 60, sounds: 72 }),
      pitches,
    };
  });
  expect(r.attack.start - r.plain.start).toBeLessThan(-15);
  expect(r.decay.second - r.plain.second).toBeLessThan(-10);
  expect(r.slow.second - r.decay.second).toBeGreaterThan(5);
  expect(r.release.after - r.plain.after).toBeGreaterThan(20);
  expect(r.bright.high - r.plain.high).toBeGreaterThan(3);
  expect(r.dull.high - r.plain.high).toBeLessThan(-6);
  expect(r.resonance.late - r.plain.late).toBeGreaterThan(20);
  expect(r.reverb.late - r.plain.late).toBeGreaterThan(20);
  expect(Math.abs(r.chorus.side - r.plain.side)).toBeGreaterThan(0.5);
  expect(r.narrow.side).toBeLessThan(-60);
  expect(r.wide.side).toBeGreaterThan(r.plain.side + 2);
  expect(r.soft.early - r.plain.early).toBeLessThan(-8);
  expect(r.soft.high).toBeLessThan(r.plain.high - 3);
  expect(Math.abs(r.even.early - r.evenLoud.early)).toBeLessThan(0.5);
  expect(Math.abs(r.up.own - r.plain.own)).toBeLessThan(4);
  for (const [id, clear] of Object.entries(r.pitches)) expect(clear, id).toBeGreaterThan(15);
});

test('strings: sustain damps them, glide slides from the note before, chords stay in tune, and a slide of the finger bends', async ({
  page,
}) => {
  const r = await page.evaluate(async () => {
    const play = async (id: string, params: object, list: [pitch: number, at: number, len: number][], bend?: [st: number, at: number]) => {
      const ctx = new OfflineAudioContext(1, 48000 * 3, 48000);
      await H.loadWorklet(ctx, 'effects');
      const s = H.instrumentFromPreset(id);
      const inst = H.createInstrument(ctx, { ...s, params: { ...s.params, vibrato: 0, ...params } } as never);
      await inst.ready;
      inst.output.connect(ctx.destination);
      for (const [pitch, start, len] of list) inst.play(pitch, 100, start, len);
      if (bend) inst.bend?.(bend[0], bend[1]);
      return (await ctx.startRendering()).getChannelData(0);
    };
    const hz = (p: number) => 440 * 2 ** ((p - 69) / 12);
    const db = (d: Float32Array, a: number, b: number) => 20 * Math.log10(rms(d, a * 48000, b * 48000) + 1e-9);
    const out: Record<string, { natural: number; damped: number; start: number }> = {};
    for (const id of ['finger-bass', 'steel-guitar', 'jazz-guitar']) {
      const a = await play(id, { sustain: 100 }, [[48, 0, 2.5]]);
      const b = await play(id, { sustain: 15 }, [[48, 0, 2.5]]);
      out[id] = { start: db(b, 0, 0.06) - db(a, 0, 0.06), natural: db(a, 1.2, 1.5), damped: db(b, 1.2, 1.5) };
    }
    const two: [number, number, number][] = [
      [48, 0, 0.6],
      [55, 0.59, 2],
    ];
    const plain = await play('fretless-bass', { glide: 0 }, two);
    const slid = await play('fretless-bass', { glide: 400 }, two);
    const near = (d: Float32Array, p: number, t: number) => at(d, hz(p), t * 48000, 7200);
    const chord = await play('steel-guitar', { glide: 400 }, [
      [48, 0, 2],
      [55, 0.01, 2],
      [64, 0.02, 2],
    ]);
    const bent = await play('finger-bass', {}, [[48, 0, 2.5]], [4, 1]);
    return {
      out,
      // a third of the way into the slide it has not arrived yet, afterwards it has
      plainEarly: near(plain, 55, 0.62),
      slidEarly: near(slid, 55, 0.62),
      slidLate: near(slid, 55, 1.2) - near(slid, 48, 1.2),
      chord: Math.min(near(chord, 55, 0.1), near(chord, 64, 0.1)) - near(chord, 48, 0.1),
      before: near(bent, 48, 0.5) - near(bent, 52, 0.5),
      after: near(bent, 52, 1.5) - near(bent, 48, 1.5),
    };
  });
  for (const [id, x] of Object.entries(r.out)) {
    expect(Math.abs(x.start), `${id}: the pluck stays`).toBeLessThan(2.5);
    expect(x.natural - x.damped, `${id}: damped`).toBeGreaterThan(8);
  }
  expect(r.plainEarly - r.slidEarly, 'still on the way').toBeGreaterThan(6);
  expect(r.slidLate, 'arrived').toBeGreaterThan(15);
  expect(r.chord, 'every note of a chord is there from the start').toBeGreaterThan(-20);
  expect(r.before).toBeGreaterThan(15);
  expect(r.after).toBeGreaterThan(15);
});
