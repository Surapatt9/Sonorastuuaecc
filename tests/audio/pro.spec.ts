import { expect, test } from '@playwright/test';
import type { AutoLane, EffectType, Params, Project } from '../../src/model/types';
import type { Harness } from './harness';

/** SONORA PRO SYNTH, the two new effects and automation, measured on audio rendered by the app's own exporter. */
declare const H: Harness;
/** a one-note song; everything a test wants to change is an option */
interface Song {
  preset: string;
  params?: Params;
  fx?: [EffectType, Params][];
  notes?: [pitch: number, start: number, len: number, velocity?: number][];
  lanes?: { target: string; points: [beat: number, value: number, curve?: number | 'hold'][] }[];
  effects?: [EffectType, Params][];
  bpm?: number;
  beats?: number;
  tail?: boolean;
}
declare const render: (s: Song | Song[]) => Promise<Float32Array[]>;
/** strength of one frequency in a stretch of audio, dB */
declare const tone: (d: Float32Array, hz: number, from: number, sec: number) => number;
declare const level: (d: Float32Array, from: number, sec: number) => number;
/** fundamental, by autocorrelation */
declare const pitchOf: (d: Float32Array, from: number, sec?: number) => number;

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
    const SR = 48000;
    g.render = async (list: Song | Song[]) => {
      const songs = Array.isArray(list) ? list : [list];
      const p: Project = H.createProject({ name: 't' });
      p.bpm = songs[0].bpm ?? 120;
      p.master.effects = [];
      for (const s of songs) {
        const preset = H.getPreset(s.preset);
        const t = H.createTrack(p.tracks, { type: preset.engine === 'drum' ? 'drum' : 'instrument', presetId: s.preset });
        t.instrument = {
          presetId: s.preset,
          params: { ...t.instrument!.params, ...s.params },
          ...(s.fx || preset.fx
            ? { fx: (s.fx ?? []).map(([type, params]) => ({ ...H.createEffect(type, params), id: `own-${type}` })) }
            : {}),
        };
        t.effects = (s.effects ?? []).map(([type, params]) => ({ ...H.createEffect(type, params), id: `fx-${type}` }));
        t.clips = [
          {
            kind: 'midi',
            id: H.uid(),
            name: 'c',
            start: 0,
            length: s.beats ?? 8,
            offset: 0,
            loop: null,
            notes: (s.notes ?? [[57, 0, 4]]).map(([pitch, start, duration, velocity = 100]) => ({
              id: H.uid(),
              pitch,
              start,
              duration,
              velocity,
            })),
          },
        ];
        t.automation = (s.lanes ?? []).map((l): AutoLane => ({
          id: H.uid(),
          target: l.target,
          enabled: true,
          points: l.points.map(([beat, value, curve = 0]) => ({ beat, value, curve })),
        }));
        p.tracks.push(t);
      }
      const out = await H.renderProject({
        project: p,
        from: 0,
        to: songs[0].beats ?? 8,
        tail: !!songs[0].tail,
        sampleRate: SR,
        loadBuffer: () => Promise.reject(new Error('none')),
      });
      return out.channels;
    };
    g.tone = (d: Float32Array, hz: number, from: number, sec: number) => {
      const a = Math.round(from * SR);
      const N = Math.round(sec * SR);
      const c = 2 * Math.cos((2 * Math.PI * hz) / SR);
      let s1 = 0;
      let s2 = 0;
      for (let i = 0; i < N; i++) {
        const s0 = d[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)) + c * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      return 10 * Math.log10((s1 * s1 + s2 * s2 - c * s1 * s2) / ((N / 4) * (N / 4)) + 1e-14);
    };
    g.level = (d: Float32Array, from: number, sec: number) => {
      let e = 0;
      const a = Math.round(from * SR);
      const N = Math.round(sec * SR);
      for (let i = a; i < a + N; i++) e += d[i] * d[i];
      return 10 * Math.log10(e / N + 1e-14);
    };
    g.pitchOf = (d: Float32Array, from: number, sec = 0.09) => {
      const a = Math.round(from * SR);
      const N = Math.round(sec * SR);
      const score = (lag: number) => {
        let xy = 0;
        let xx = 0;
        let yy = 0;
        for (let i = a; i < a + N - lag; i++) {
          xy += d[i] * d[i + lag];
          xx += d[i] * d[i];
          yy += d[i + lag] * d[i + lag];
        }
        return xy / Math.sqrt(xx * yy + 1e-12);
      };
      const s: number[] = [];
      const lo = 40;
      for (let lag = lo; lag < 1000; lag++) s.push(score(lag));
      const best = Math.max(...s);
      const i = s.findIndex((x, k) => x > best * 0.97 && x >= (s[k - 1] ?? 0) && x >= (s[k + 1] ?? 0));
      const [l, m, r] = [s[i - 1], s[i], s[i + 1]];
      return SR / (lo + i + (l - r) / (2 * (l - 2 * m + r)));
    };
  });
});

const PLAIN: Params = { osc1Wave: 'sawtooth', cutoff: 20000, resonance: 0, width: 0, attack: 1, sustain: 100, release: 20 };

test('ทุก Waveform ให้เสียงต่างกันตามทฤษฎี', async ({ page }) => {
  const h = await page.evaluate(async (PLAIN) => {
    const out: Record<string, number[]> = {};
    for (const w of ['sine', 'triangle', 'sawtooth', 'square', 'noise']) {
      const [l] = await render({ preset: 'pro-init', params: { ...PLAIN, osc1Wave: w }, beats: 4 });
      const f = w === 'noise' ? [330, 990, 2970, 8910] : [220, 440, 660, 880];
      const base = tone(l, f[0], 0.5, 0.5);
      out[w] = f.map((x) => tone(l, x, 0.5, 0.5) - base);
      out[w].push(base);
    }
    return out;
  }, PLAIN);
  expect(h.sine[1]).toBeLessThan(-60);
  expect(h.sawtooth[1]).toBeCloseTo(-6, 0);
  expect(h.sawtooth[2]).toBeCloseTo(-9.5, 0);
  expect(h.square[1]).toBeLessThan(-50);
  expect(h.square[2]).toBeCloseTo(-9.5, 0);
  expect(h.triangle[1]).toBeLessThan(-50);
  expect(h.triangle[2]).toBeCloseTo(-19, 0);
  // noise has something everywhere, but no note
  expect(Math.max(...h.noise.slice(0, 4)) - Math.min(...h.noise.slice(0, 4))).toBeLessThan(30);
  expect(h.noise[4]).toBeGreaterThan(-75);
});

test('Low Pass, High Pass และ Band Pass กรองย่านที่ควรกรอง และ Resonance ดันที่ Cutoff', async ({ page }) => {
  const r = await page.evaluate(async (PLAIN) => {
    const at = async (x: Params) => {
      const [l] = await render({ preset: 'pro-init', params: { ...PLAIN, keytrack: 0, ...x }, notes: [[33, 0, 4]], beats: 4 });
      return [55, 990, 7975].map((f) => tone(l, f, 0.5, 1));
    };
    const open = await at({});
    const diff = (a: number[]) => a.map((x, i) => x - open[i]);
    return {
      lp: diff(await at({ cutoff: 990 })),
      lp24: diff(await at({ cutoff: 990, slope: '24' })),
      hp: diff(await at({ cutoff: 990, filterType: 'highpass' })),
      bp: diff(await at({ cutoff: 990, filterType: 'bandpass', resonance: 40 })),
      peak: diff(await at({ cutoff: 990, resonance: 85 })),
    };
  }, PLAIN);
  expect(Math.abs(r.lp[0])).toBeLessThan(1);
  expect(r.lp[2]).toBeLessThan(-28);
  expect(r.lp24[2]).toBeLessThan(r.lp[2] - 20);
  expect(r.hp[0]).toBeLessThan(-35);
  expect(Math.abs(r.hp[2])).toBeLessThan(1.5);
  expect(r.bp[1]).toBeGreaterThan(r.bp[0] + 15);
  expect(r.bp[1]).toBeGreaterThan(r.bp[2] + 10);
  expect(r.peak[1]).toBeGreaterThan(r.lp[1] + 9);
});

test('ADSR ทำงานครบทั้งสี่ช่วง', async ({ page }) => {
  const r = await page.evaluate(async (PLAIN) => {
    const [l] = await render({
      preset: 'pro-init',
      params: { ...PLAIN, attack: 400, decay: 300, sustain: 30, release: 500 },
      notes: [[57, 0, 4]],
      beats: 8,
    });
    return { a1: level(l, 0.05, 0.05), a2: level(l, 0.36, 0.05), s: level(l, 1.7, 0.2), r1: level(l, 2.1, 0.05), r2: level(l, 2.9, 0.1) };
  }, PLAIN);
  expect(r.a2 - r.a1).toBeGreaterThan(6);
  expect(r.a2 - r.s).toBeGreaterThan(6);
  expect(r.a2 - r.s).toBeLessThan(14);
  expect(r.s - r.r1).toBeGreaterThan(1);
  expect(r.r2).toBeLessThan(r.s - 30);
});

test('LFO ขยับ Pitch, Volume, Filter และตรงกับ BPM เมื่อเปิด Sync', async ({ page }) => {
  const r = await page.evaluate(async (PLAIN) => {
    const pumps = async (bpm: number) => {
      const [l] = await render({
        preset: 'pro-init',
        bpm,
        params: { ...PLAIN, lfo1To: 'volume', lfo1Depth: 100, lfo1Sync: true, lfo1Div: '1/4' },
        notes: [[57, 0, 16]],
        beats: 16,
      });
      // loudness every 10 ms, then the strongest repeat
      const e: number[] = [];
      for (let t = 0; t < l.length / 48000 - 0.02; t += 0.01) e.push(Math.pow(10, level(l, t, 0.01) / 20));
      const mean = e.reduce((a, b) => a + b) / e.length;
      let best = 0;
      let lag = 0;
      for (let k = 20; k < 130; k++) {
        let s = 0;
        for (let i = 0; i + k < e.length; i++) s += (e[i] - mean) * (e[i + k] - mean);
        s /= e.length - k;
        if (s > best * 1.02) {
          best = s;
          lag = k;
        }
      }
      return lag * 0.01;
    };
    const wobble = async (to: string) => {
      const [l] = await render({
        preset: 'pro-init',
        params: { ...PLAIN, cutoff: to === 'filter' ? 800 : 20000, lfo1To: to, lfo1Depth: 60, lfo1Rate: 1 },
        notes: [[57, 0, 8]],
        beats: 8,
      });
      const at = [0.25, 0.75, 1.25, 1.75];
      return { pitch: at.map((t) => pitchOf(l, t - 0.03, 0.06)), high: at.map((t) => tone(l, 2200, t - 0.05, 0.1)) };
    };
    return { q120: await pumps(120), q90: await pumps(90), pitch: (await wobble('pitch')).pitch, filter: (await wobble('filter')).high };
  }, PLAIN);
  expect(r.q120).toBeCloseTo(0.5, 1);
  expect(r.q90).toBeCloseTo(0.667, 1);
  expect(r.pitch[0]).toBeGreaterThan(r.pitch[1] * 1.03);
  expect(r.pitch[2]).toBeCloseTo(r.pitch[0], 0);
  expect(r.filter[0] - r.filter[1]).toBeGreaterThan(8);
});

test('Unison กว้างสองข้าง และ Mono เล่นทีละเสียงพร้อมไถลโน้ต', async ({ page }) => {
  const r = await page.evaluate(async (PLAIN) => {
    const wide = await render({ preset: 'pro-init', params: { ...PLAIN, osc1Unison: 7, osc1Detune: 30, width: 100 }, beats: 4 });
    let lr = 0;
    let ll = 0;
    let rr = 0;
    for (let i = 24000; i < 90000; i++) {
      lr += wide[0][i] * wide[1][i];
      ll += wide[0][i] ** 2;
      rr += wide[1][i] ** 2;
    }
    const chord: [number, number, number][] = [
      [45, 0, 4],
      [57, 2, 2],
    ];
    const [mono] = await render({ preset: 'pro-init', params: { ...PLAIN, mode: 'mono', glide: 400 }, notes: chord, beats: 4 });
    return { corr: lr / Math.sqrt(ll * rr), before: pitchOf(mono, 0.6), mid: pitchOf(mono, 1.12, 0.06), after: pitchOf(mono, 1.8) };
  }, PLAIN);
  expect(r.corr).toBeLessThan(0.75);
  expect(r.before).toBeCloseTo(110, 0);
  expect(r.mid).toBeGreaterThan(116);
  expect(r.mid).toBeLessThan(212);
  expect(r.after).toBeCloseTo(220, 0);
});

test('Automation: Cutoff, Resonance, LFO Rate, Volume, Pitch, Reverb และ Delay เดินตามเส้นใน Export', async ({ page }) => {
  const r = await page.evaluate(async (PLAIN) => {
    const long: Song = { preset: 'pro-init', params: PLAIN, notes: [[45, 0, 8]], beats: 8 };
    const run = async (s: Partial<Song>) => (await render({ ...long, ...s }))[0];
    const cutoff = await run({
      lanes: [
        {
          target: 'inst:cutoff',
          points: [
            [0, 200],
            [8, 12000],
          ],
        },
      ],
    });
    const reso = await run({
      params: { ...PLAIN, cutoff: 880, keytrack: 0 },
      lanes: [
        {
          target: 'inst:resonance',
          points: [
            [0, 0],
            [4, 90, 'hold'],
          ],
        },
      ],
    });
    const volume = await run({
      lanes: [
        {
          target: 'volume',
          points: [
            [0, 0, 'hold'],
            [4, -20],
          ],
        },
      ],
    });
    const pitch = await run({
      lanes: [
        {
          target: 'pitch',
          points: [
            [0, 0],
            [2, 0],
            [4, 7],
          ],
        },
      ],
    });
    const lfo = await run({
      params: { ...PLAIN, lfo1To: 'volume', lfo1Depth: 100 },
      lanes: [
        {
          target: 'inst:lfo1Rate',
          points: [
            [0, 2, 'hold'],
            [4, 8],
          ],
        },
      ],
    });
    /** how often the loudness crosses its mean */
    const crossings = (d: Float32Array, from: number) => {
      const e: number[] = [];
      for (let t = from; t < from + 1.5; t += 0.01) e.push(Math.pow(10, level(d, t, 0.012) / 20));
      const m = e.reduce((a, b) => a + b) / e.length;
      return e.filter((x, i) => i > 0 && x > m !== e[i - 1] > m).length;
    };
    const short: Song = { preset: 'pro-init', params: PLAIN, beats: 8, notes: [0, 4].map((s) => [57, s, 0.5] as [number, number, number]) };
    const verb = await render({
      ...short,
      effects: [['reverb', { mix: 0, decay: 2 }]],
      lanes: [
        {
          target: 'fx:fx-reverb:mix',
          points: [
            [0, 0, 'hold'],
            [3.9, 80],
          ],
        },
      ],
    });
    const delay = await render({
      ...short,
      effects: [['delay', { mix: 0, division: '1/4' }]],
      lanes: [
        {
          target: 'fx:fx-delay:mix',
          points: [
            [0, 0, 'hold'],
            [3.9, 60],
          ],
        },
      ],
    });
    return {
      cutoff: [0.2, 1.2, 2.4, 3.6].map((t) => tone(cutoff, 3300, t, 0.1)),
      reso: [tone(reso, 880, 0.1, 0.3), tone(reso, 880, 3, 0.3)],
      volume: [level(volume, 1, 0.4), level(volume, 3, 0.4)],
      pitch: [pitchOf(pitch, 0.5), pitchOf(pitch, 1.46, 0.08), pitchOf(pitch, 3)],
      lfo: [crossings(lfo, 0.2), crossings(lfo, 2.2)],
      verb: [level(verb[0], 0.7, 0.3), level(verb[0], 2.7, 0.3)],
      delay: [level(delay[0], 0.5, 0.2), level(delay[0], 2.5, 0.2)],
    };
  }, PLAIN);
  for (let i = 1; i < 4; i++) expect(r.cutoff[i]).toBeGreaterThan(r.cutoff[i - 1] + 3);
  expect(r.reso[1] - r.reso[0]).toBeGreaterThan(10);
  expect(r.volume[0] - r.volume[1]).toBeCloseTo(20, 0);
  expect(r.pitch[0]).toBeCloseTo(110, 0);
  expect(r.pitch[1]).toBeGreaterThan(128);
  expect(r.pitch[1]).toBeLessThan(143);
  expect(r.pitch[2]).toBeCloseTo(164.8, 0);
  expect(r.lfo[0]).toBeGreaterThanOrEqual(5);
  expect(r.lfo[0]).toBeLessThanOrEqual(7);
  expect(r.lfo[1]).toBeGreaterThanOrEqual(22);
  expect(r.verb[0]).toBeLessThan(-80);
  expect(r.verb[1]).toBeGreaterThan(-50);
  expect(r.delay[0]).toBeLessThan(-80);
  expect(r.delay[1]).toBeGreaterThan(-40);
});

test('Pitch Bend และ Mod Wheel ทำงานกับเครื่องดนตรีทุกแบบ', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out: Record<string, number[]> = {};
    for (const preset of ['pro-init', 'saw-lead', 'cello', 'grand-piano']) {
      const [l] = await render({
        preset,
        params: preset === 'cello' ? { vibrato: 0 } : preset === 'saw-lead' ? { vibrato: 0, osc2Level: 0, unison: 1, spread: 0 } : {},
        notes: [[57, 0, 8]],
        beats: 8,
        lanes: [
          {
            target: 'pitch',
            points: [
              [0, 0, 'hold'],
              [3, 2],
            ],
          },
        ],
      });
      const [w] = await render({
        preset,
        params: preset === 'cello' || preset === 'saw-lead' ? { vibrato: 0 } : {},
        notes: [[57, 0, 8]],
        beats: 8,
        lanes: [
          {
            target: 'mod',
            points: [
              [0, 0, 'hold'],
              [3, 100],
            ],
          },
        ],
      });
      const spread = (from: number) => {
        const f = Array.from({ length: 12 }, (_, i) => pitchOf(w, from + i * 0.04, 0.05));
        return 1200 * Math.log2(Math.max(...f) / Math.min(...f));
      };
      out[preset] = [12 * Math.log2(pitchOf(l, 2.2) / pitchOf(l, 0.8)), spread(0.8), spread(2.2)];
    }
    return out;
  });
  for (const [id, [bend, still, moved]] of Object.entries(r)) {
    expect(bend, `${id} bend`).toBeCloseTo(2, 0);
    expect(Math.abs(bend - 2), `${id} bend`).toBeLessThan(0.15);
    expect(moved, `${id} mod wheel`).toBeGreaterThan(Math.max(20, still * 2));
  }
});

test('Phaser และ Flanger: Mix 0 เท่าเดิม, เปิดแล้วรอยบากเคลื่อน, เรนเดอร์ซ้ำได้ผลเดิม', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const run = async (type: 'phaser' | 'flanger', params: Params) => {
      const SR = 48000;
      const ctx = new OfflineAudioContext(2, SR * 4, SR);
      await H.loadWorklet(ctx, 'effects');
      const b = new AudioBuffer({ length: SR * 4, numberOfChannels: 1, sampleRate: SR });
      const d = b.getChannelData(0);
      let x = 1234567;
      for (let i = 0; i < d.length; i++) {
        x = (x * 1103515245 + 12345) & 0x7fffffff;
        d[i] = (x / 0x3fffffff - 1) * 0.25;
      }
      const e = H.createEffect(type, params);
      const n = H.createEffectNode(ctx, type, e.params, 120, false);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(n.input as AudioNode);
      (n.output as AudioNode).connect(ctx.destination);
      s.start();
      const a = await ctx.startRendering();
      return { dry: d, wet: a.getChannelData(0) };
    };
    const shape = (dry: Float32Array, wet: Float32Array, from: number) =>
      Array.from({ length: 24 }, (_, i) => {
        const f = 200 * Math.pow(2, i / 4);
        let a = 0;
        let b = 0;
        for (let k = 0; k < 4; k++) {
          a += Math.pow(10, tone(wet, f, from + k * 0.03, 0.03) / 10);
          b += Math.pow(10, tone(dry, f, from + k * 0.03, 0.03) / 10);
        }
        return 10 * Math.log10(a / b);
      });
    const out: Record<string, { same: number; notch: number; moves: number; again: number }> = {};
    for (const type of ['phaser', 'flanger'] as const) {
      const off = await run(type, { mix: 0 });
      let same = 0;
      for (let i = 0; i < off.dry.length; i++) same = Math.max(same, Math.abs(off.dry[i] - off.wet[i]));
      const on = await run(type, { mix: 50, depth: 90, rate: 0.25 });
      const on2 = await run(type, { mix: 50, depth: 90, rate: 0.25 });
      let again = 0;
      for (let i = 0; i < on.wet.length; i++) again = Math.max(again, Math.abs(on.wet[i] - on2.wet[i]));
      const [a, b] = [shape(on.dry, on.wet, 1), shape(on.dry, on.wet, 2.9)];
      out[type] = { same, again, notch: Math.min(...a), moves: a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length };
    }
    return out;
  });
  for (const [k, x] of Object.entries(r)) {
    expect(x.same, k).toBeLessThan(1e-4);
    expect(x.again, k).toBe(0);
    expect(x.notch, k).toBeLessThan(-6);
    expect(x.moves, k).toBeGreaterThan(2);
  }
});

test('Synth เล่นพร้อม Drum และ Piano แล้วรวมอยู่ใน Export เดียวกัน', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const parts: Song[] = [
      { preset: 'pro-supersaw', notes: [60, 64, 67].map((p) => [p, 0, 4] as [number, number, number]) },
      { preset: 'kit-pop', notes: [36, 42, 38, 42].map((p, i) => [p, i, 0.25] as [number, number, number]) },
      { preset: 'grand-piano', notes: [48, 55].map((p) => [p, 0, 4] as [number, number, number]) },
    ];
    const mix = await render(parts);
    const each = [];
    for (const p of parts) each.push(await render(p));
    let worst = 0;
    for (let i = 0; i < mix[0].length; i++) worst = Math.max(worst, Math.abs(mix[0][i] - each.reduce((s, x) => s + x[0][i], 0)));
    return { worst, levels: each.map((x) => level(x[0], 0, 2)), mix: level(mix[0], 0, 2) };
  });
  for (const l of r.levels) expect(l).toBeGreaterThan(-45);
  expect(r.worst).toBeLessThan(0.002);
  expect(r.mix).toBeGreaterThan(Math.max(...r.levels) - 3);
});
