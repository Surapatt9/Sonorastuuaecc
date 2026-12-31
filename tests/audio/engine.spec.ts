import { expect, test, type Page } from '@playwright/test';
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
  // helpers that run inside the page
  await page.evaluate(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.SR = 48000;
    g.db = (x: number) => 20 * Math.log10(x);
    g.rms = (d: Float32Array, a: number, b: number) => {
      let e = 0;
      for (let i = a; i < b; i++) e += d[i] * d[i];
      return Math.sqrt(e / (b - a));
    };
    g.sine = (hz: number, sec: number, amp: number) => {
      const b = new AudioBuffer({ length: Math.round(sec * 48000), numberOfChannels: 1, sampleRate: 48000 });
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / 48000);
      return b;
    };
    g.clickAt = (sec: number, times: number[], amp = 0.5) => {
      const b = new AudioBuffer({ length: Math.round(sec * 48000), numberOfChannels: 1, sampleRate: 48000 });
      for (const t of times) b.getChannelData(0)[Math.round(t * 48000)] = amp;
      return b;
    };
    // push a buffer through one effect
    g.fx = async (
      type: Parameters<Harness['createEffect']>[0],
      params: Record<string, number | string | boolean>,
      input: AudioBuffer,
      sec: number,
      bpm = 120,
    ) => {
      const ctx = new OfflineAudioContext(2, Math.round(sec * 48000), 48000);
      await H.loadWorklet(ctx, 'effects');
      const e = H.createEffect(type, params);
      const n = H.createEffectNode(ctx, type, e.params, bpm, false);
      const s = ctx.createBufferSource();
      s.buffer = input;
      s.connect(n.input as AudioNode);
      (n.output as AudioNode).connect(ctx.destination);
      s.start();
      const a = await ctx.startRendering();
      return [a.getChannelData(0), a.getChannelData(Math.min(1, a.numberOfChannels - 1))];
    };
  });
});

declare const db: (x: number) => number;
declare const rms: (d: Float32Array, a: number, b: number) => number;
declare const sine: (hz: number, sec: number, amp: number) => AudioBuffer;
declare const clickAt: (sec: number, times: number[], amp?: number) => AudioBuffer;
declare const fx: (type: string, params: object, input: AudioBuffer, sec: number, bpm?: number) => Promise<Float32Array[]>;

test.describe('effects', () => {
  test('EQ boosts and cuts exactly where it says', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const gain = async (hz: number, p: object) => {
        const [l] = await fx('eq', p, sine(hz, 1, 0.1), 1);
        return db(rms(l, 24000, 47000) / (0.1 / Math.SQRT2));
      };
      return {
        flat: await gain(1000, {}),
        mid: await gain(1000, { mid1Freq: 1000, mid1Gain: 12, mid1Q: 1 }),
        low: await gain(50, { lowCut: 400 }),
        lowKept: await gain(4000, { lowCut: 400 }),
        high: await gain(12000, { highCut: 3000 }),
        shelf: await gain(15500, { highFreq: 4000, highGain: -12 }),
      };
    });
    expect(Math.abs(r.flat)).toBeLessThan(0.05);
    expect(r.mid).toBeCloseTo(12, 0);
    expect(r.low).toBeLessThan(-30);
    expect(Math.abs(r.lowKept)).toBeLessThan(0.3);
    expect(r.high).toBeLessThan(-20);
    expect(r.shelf).toBeLessThan(-10);
  });
  test('compressor, gate and limiter run on the audio thread', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const lv = (l: Float32Array) => db(rms(l, 30000, 47000) * Math.SQRT2);
      const [c] = await fx('compressor', { threshold: -20, ratio: 4, knee: 0, attack: 1, release: 50, makeup: 0 }, sine(500, 1, 1), 1);
      const [g] = await fx('gate', { threshold: -30, range: -60, release: 20, hold: 5 }, sine(500, 1, 0.005), 1);
      const [l] = await fx('limiter', { gain: 12, ceiling: -1 }, sine(500, 1, 0.9), 1);
      return { c: lv(c), g: lv(g), peak: db(l.reduce((m, v) => Math.max(m, Math.abs(v)), 0)) };
    });
    // a sine rides the detector around its peak, so a little less reduction than the static curve is right
    expect(r.c).toBeGreaterThan(-15.5);
    expect(r.c).toBeLessThan(-12.5);
    expect(r.g).toBeLessThan(-95);
    expect(r.peak).toBeLessThanOrEqual(-0.99);
    expect(r.peak).toBeGreaterThan(-1.6);
  });
  test('delay repeats in time with the song, ping-pong alternates sides', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const at = (d: Float32Array, t: number) => {
        let m = 0;
        let k = 0;
        const c = Math.round(t * 48000);
        for (let i = c - 300; i < c + 300; i++)
          if (Math.abs(d[i]) > m) {
            m = Math.abs(d[i]);
            k = i;
          }
        return { m: rms(d, c - 300, c + 300), t: k / 48000 };
      };
      const open = { feedback: 50, lowCut: 20, highCut: 18000, mix: 50 };
      const [l] = await fx('delay', { ...open, division: '1/4' }, clickAt(0.1, [0.01]), 2.2, 100);
      const [pl, pr] = await fx('delay', { ...open, division: '1/8', pingpong: true }, clickAt(0.1, [0.01]), 2, 120);
      return { a: at(l, 0.61), b: at(l, 1.21), ping: [at(pl, 0.26).m, at(pr, 0.26).m, at(pl, 0.51).m, at(pr, 0.51).m] };
    });
    expect(r.a.t).toBeCloseTo(0.61, 3);
    expect(r.b.t).toBeCloseTo(1.21, 3);
    expect(r.b.m / r.a.m).toBeGreaterThan(0.42);
    expect(r.b.m / r.a.m).toBeLessThan(0.51);
    expect(r.ping[0]).toBeGreaterThan(r.ping[1] * 20);
    expect(r.ping[3]).toBeGreaterThan(r.ping[2] * 20);
  });
  test('reverb decays in the time on the dial and keeps its level', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const t60 = async (space: string, decay: number) => {
        const [l] = await fx(
          'reverb',
          { space, decay, damping: 0, predelay: 0, lowCut: 20, highCut: 20000, mix: 100 },
          clickAt(0.05, [0.001], 1),
          decay * 1.3 + 0.4,
        );
        // Schroeder integration between −5 and −25 dB
        const e = new Float64Array(l.length);
        let s = 0;
        for (let i = l.length - 1; i >= 0; i--) {
          s += l[i] * l[i];
          e[i] = s;
        }
        const find = (d: number) => {
          const x = e[0] * 10 ** (d / 10);
          let i = 0;
          while (e[i] > x) i++;
          return i / 48000;
        };
        return { t: (find(-25) - find(-5)) * 3, level: db(Math.sqrt(e[0])) };
      };
      return { room: await t60('room', 0.8), hall: await t60('hall', 2.4), plate: await t60('plate', 1.5) };
    });
    expect(r.room.t).toBeGreaterThan(0.55);
    expect(r.room.t).toBeLessThan(1);
    expect(r.hall.t).toBeGreaterThan(1.9);
    expect(r.hall.t).toBeLessThan(2.9);
    expect(r.plate.t).toBeCloseTo(1.5, 0);
    expect(Math.abs(r.room.level - r.hall.level)).toBeLessThan(2);
  });
  test('distortion adds harmonics and stays about as loud; its dry path stays in phase', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const bin = (d: Float32Array, hz: number) => {
        let a = 0;
        let b = 0;
        for (let i = 12000; i < 36000; i++) {
          a += d[i] * Math.cos((2 * Math.PI * hz * i) / 48000);
          b += d[i] * Math.sin((2 * Math.PI * hz * i) / 48000);
        }
        return Math.hypot(a, b) / 12000;
      };
      const out: Record<string, number[]> = {};
      for (const mode of ['soft', 'tube', 'hard', 'fuzz', 'crush']) {
        const [l] = await fx('distortion', { mode, drive: 60, tone: 20000 }, sine(400, 1, 0.18), 1);
        out[mode] = [db(rms(l, 12000, 36000) / (0.18 / Math.SQRT2)), bin(l, 1200) / bin(l, 400)];
      }
      const [half] = await fx('distortion', { mode: 'soft', drive: 0, tone: 20000, mix: 50 }, sine(9000, 1, 0.1), 1);
      return { out, half: db(rms(half, 12000, 36000) / (0.1 / Math.SQRT2)) };
    });
    for (const [mode, [level, h3]] of Object.entries(r.out)) {
      expect(Math.abs(level), mode).toBeLessThan(4);
      expect(h3, mode).toBeGreaterThan(0.004);
    }
    expect(Math.abs(r.half)).toBeLessThan(1);
  });
  test('chorus and every factory preset produce sane sound', async ({ page }) => {
    const bad = await page.evaluate(async () => {
      const out: string[] = [];
      for (const [type, def] of Object.entries(H.EFFECTS))
        for (const p of def.presets) {
          // what a high pass takes away is not a fault: it gets a note from above its corner
          const [l, r] = await fx(type, p.params, sine(type === 'highpass' ? 2000 : 330, 1, 0.3), 1);
          const lv = db((rms(l, 20000, 47000) + rms(r, 20000, 47000)) / 2 / (0.3 / Math.SQRT2));
          if (!Number.isFinite(lv) || lv > 16 || lv < -16) out.push(`${type} ${p.name} ${lv.toFixed(1)}`);
        }
      return out;
    });
    expect(bad).toEqual([]);
  });
});

test.describe('rendering a song', () => {
  const build = (page: Page, f: string) =>
    page.evaluate(
      async (src) => (await (new Function('H', `return (async () => { ${src} })()`) as (h: Harness) => Promise<unknown>)(H)) as never,
      f,
    );
  const common = `
    const SR = 48000; const p = H.createProject({ bpm: 90 }); p.master.effects = [];
    const onsets = (d, th) => { const o = []; let quiet = 9999; for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > th) { if (quiet > 2400) o.push(i / SR); quiet = 0; } else quiet++; } return o; };
    const midi = (start, length, notes, x = {}) => ({ kind: 'midi', id: H.uid(), name: 'c', start, length, offset: 0, loop: null, notes: notes.map(([s, pitch, d = 0.25, v = 110]) => ({ id: H.uid(), pitch, start: s, duration: d, velocity: v })), ...x });
    const audio = (start, duration, x = {}) => ({ kind: 'audio', id: H.uid(), name: 'a', assetId: 'click', start, offset: 0, duration, loop: null, gain: 0, fadeIn: 0, fadeOut: 0, ...x });
    const buffers = { click: clickAt(1, [0.1], 0.5), tone: sine(440, 4, 0.25), wide: null };
    const render = (from, to, o = {}) => H.renderProject({ project: p, from, to, tail: false, sampleRate: SR, loadBuffer: async (id) => buffers[id], ...o });
    const peakAt = (d) => { let m = 0, k = 0; for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > m) { m = Math.abs(d[i]); k = i; } return [k, m]; };`;

  // a trace that goes through every effect grows with each one, so those made for pads have a turn of their own
  for (const pads of [false, true])
    test(`the same song gives the same sound every time, live nodes and all${pads ? ', with the effects for pads' : ''}`, async ({
      page,
    }) => {
      const r = await page.evaluate(async (pads) => {
        const out: { name: string; db: number }[] = [];
        const songs = H.STARTERS.map((s) => s.build(H.createProject({ name: s.name, bpm: 112 })));
        const types = Object.values(H.EFFECTS).filter(
          (e) => ['lowpass', 'highpass', 'shimmer', 'ensemble', 'motion'].includes(e.type) === pads,
        );
        for (const p of [...songs, H.demoSong(H.createProject({ name: 'demo' }))]) {
          // all of them at once on top of what the song uses already
          for (const t of p.tracks.slice(0, 1)) t.effects = [...t.effects, ...types.map((e) => H.createEffect(e.type))];
          const end = Math.max(8, ...p.tracks.flatMap((t) => t.clips.map((c) => c.start + 8)));
          const go = () =>
            H.renderProject({
              project: p,
              from: end - 8,
              to: end,
              tail: false,
              sampleRate: 44100,
              loadBuffer: () => Promise.reject(new Error('no audio')),
            });
          const [a, b, c] = [await go(), await go(), await go()];
          let off = 0;
          a.channels.forEach((x, k) =>
            x.forEach((v, i) => (off = Math.max(off, Math.abs(v - b.channels[k][i]), Math.abs(v - c.channels[k][i])))),
          );
          out.push({ name: p.name, db: 20 * Math.log10(Math.max(1e-9, off)) });
        }
        return out;
      }, pads);
      expect(r.length).toBeGreaterThan(4);
      // adding up floats in another order leaves a trace far below anything that can be heard, even after all that distortion
      for (const x of r) expect(x.db, x.name).toBeLessThan(-60);
    });
  test('drums land on the beat across loops, bars and scheduling chunks', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const t = H.createTrack([], { type: 'drum', presetId: 'kit-909' });
      t.clips = [midi(0, 16, [[0, 36], [1, 36], [2, 36], [3, 36]], { loop: { start: 0, length: 4 } })]; p.tracks = [t];
      const a = await render(0, 16); return { on: onsets(a.channels[0], 0.02), len: a.channels[0].length / SR };`,
    )) as { on: number[]; len: number };
    expect(r.len).toBeCloseTo((16 * 60) / 90, 4);
    expect(r.on).toHaveLength(16);
    r.on.forEach((t, i) => expect(Math.abs(t - (i * 60) / 90)).toBeLessThan(0.0015));
  });
  test('audio clips are placed to the sample, and stay aligned next to a track with a limiter', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const a = H.createTrack([], { type: 'audio' }); a.clips = [audio(3, 0.5)];
      const b = H.createTrack([a], { type: 'audio' }); b.clips = [audio(3, 0.5)]; b.effects = [H.createEffect('limiter', { ceiling: 0 })];
      p.tracks = [a]; const one = peakAt((await render(0, 6)).channels[0]); p.tracks = [a, b]; const two = peakAt((await render(0, 6)).channels[0]);
      return { one, two, want: Math.round((3 * 60 / 90 + 0.1) * SR) };`,
    )) as { one: number[]; two: number[]; want: number };
    expect(r.one[0]).toBe(r.want);
    expect(r.two[0]).toBe(r.want);
    expect(r.two[1]).toBeCloseTo(r.one[1] * 2, 3);
  });
  test('fader, pan, mute, solo, clip gain and fades do what they show', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const t = H.createTrack([], { type: 'audio' }); const u = H.createTrack([t], { type: 'audio' }); const lv = (a) => a.channels.map((c) => db(rms(c, 24000, 60000) * Math.SQRT2 / 0.25));
      t.clips = [audio(0, 4, { assetId: 'tone' })]; p.tracks = [t, u]; const out = {};
      out.unity = lv(await render(0, 3)); t.volume = -6; out.minus6 = lv(await render(0, 3)); t.volume = 0; t.pan = -1; out.left = lv(await render(0, 3)); t.pan = 0;
      t.mute = true; out.mute = lv(await render(0, 3)); t.mute = false; u.solo = true; out.solo = lv(await render(0, 3)); u.solo = false; t.clips[0].gain = 6; out.gain = lv(await render(0, 3)); t.clips[0].gain = 0;
      t.clips[0].fadeIn = 1; t.clips[0].fadeOut = 1; const f = (await render(0, 6)).channels[0]; const e = (s) => rms(f, Math.round(s * SR) - 600, Math.round(s * SR) + 600) * Math.SQRT2 / 0.25; out.fade = [e(0.5), e(2), e(3.5)];
      return out;`,
    )) as Record<string, number[]>;
    expect(r.unity[0]).toBeCloseTo(0, 1);
    expect(r.unity[1]).toBeCloseTo(0, 1);
    expect(r.minus6[0]).toBeCloseTo(-6, 1);
    expect(r.left[1]).toBeLessThan(-60);
    expect(r.left[0]).toBeGreaterThan(2);
    expect(r.mute[0]).toBeLessThan(-90);
    expect(r.solo[0]).toBeLessThan(-90);
    expect(r.gain[0]).toBeCloseTo(6, 1);
    expect(r.fade[0]).toBeCloseTo(0.5, 1);
    expect(r.fade[1]).toBeCloseTo(1, 1);
    expect(r.fade[2]).toBeCloseTo(0.5, 1);
  });
  test('a cut in the middle of a wave does not click, and a loop is seamless', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const t = H.createTrack([], { type: 'audio' }); p.tracks = [t];
      const jump = (d, a, b) => { let m = 0; for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs(d[i] - 2 * d[i - 1] + d[i - 2] || 0)); return m; };
      t.clips = [audio(0, 1.2345, { assetId: 'tone', offset: 0.7771 })]; const cut = (await render(0, 6)).channels[0];
      t.clips = [audio(0, 3.9, { assetId: 'tone', loop: { start: 0, length: 0.5 } })]; const loop = (await render(0, 6)).channels[0];
      const [k] = [Math.round(1.2345 * SR)]; const w = 2 * Math.PI * 440 / SR; return { edge: jump(cut, k - 400, k + 400), start: jump(cut, 2, 400), loop: jump(loop, 1000, 180000), natural: 0.25 * w * w };`,
    )) as Record<string, number>;
    expect(r.edge).toBeLessThan(0.01);
    expect(r.start).toBeLessThan(0.02);
    expect(r.loop).toBeLessThan(r.natural * 1.5);
  });
  test('sending notes to another track, stems and tails', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const inst = H.createTrack([], { type: 'instrument', presetId: 'grand-piano' }); const m = H.createTrack([inst], { type: 'midi' }); m.midiOut = { type: 'track', trackId: inst.id }; m.clips = [midi(0, 4, [[0, 60, 2]])];
      const d = H.createTrack([inst, m], { type: 'drum' }); d.clips = [midi(0, 4, [[0, 36]])]; p.tracks = [inst, m, d];
      const all = await render(0, 4); const stem = await render(0, 4, { soloTrack: inst.id }); inst.effects = [H.createEffect('reverb', { decay: 3, mix: 40 })]; const tail = await render(0, 4, { tail: true });
      m.mute = true; const muted = await render(0, 4, { soloTrack: inst.id });
      const e = (x) => rms(x.channels[0], 0, 48000); return { all: e(all), stem: e(stem), muted: e(muted), tail: tail.channels[0].length / SR };`,
    )) as Record<string, number>;
    expect(r.stem).toBeGreaterThan(0.005);
    expect(r.all).toBeGreaterThan(r.stem);
    expect(r.muted).toBeLessThan(1e-5);
    expect(r.tail).toBeGreaterThan(3.2);
    expect(r.tail).toBeLessThan(9);
  });
  test('browsers without step-by-step rendering get the same result', async ({ page }) => {
    const r = (await build(
      page,
      `${common}
      const t = H.createTrack([], { type: 'instrument', presetId: 'finger-bass' }); t.clips = [midi(0, 8, [[0, 40, 1], [1.5, 43, 1], [3, 45, 2], [6, 40, 1]])]; p.tracks = [t];
      const a = (await render(0, 8)).channels[0]; const s = OfflineAudioContext.prototype.suspend; OfflineAudioContext.prototype.suspend = undefined; const b = (await render(0, 8)).channels[0]; OfflineAudioContext.prototype.suspend = s;
      let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m;`,
    )) as number;
    expect(r).toBeLessThan(1e-3);
  });
});
