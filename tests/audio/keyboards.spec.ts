import { expect, test } from '@playwright/test';
import type { Harness } from './harness';
import { closest, listen } from './listen';

/** The Keyboard Sound Library: every sound is a sound of its own, and every control of its panel is heard. */
declare const H: Harness;
test.describe.configure({ mode: 'parallel' });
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
});

test('ทุกเสียงในคลังเสียงคีย์บอร์ดดังจริง จบเอง และต่างกันทุกคู่', async ({ page }) => {
  test.setTimeout(180_000);
  const [ids, named] = await page.evaluate(() => [H.KEYBOARD_SOUNDS, H.KEYBOARD_LIBRARY.flatMap((c) => c.sounds)]);
  expect(named).toHaveLength(49);
  const heard = await listen(page, ids, [{ at: 0.02, note: 0, len: 1.6 }], 17, 0.25);
  for (const h of heard) {
    expect(h.finite && h.peak > 0.03 && h.peak < 1, `${h.id} ${h.peak}`).toBe(true);
    expect(h.tail, `${h.id} ยังดังค้าง`).toBeLessThan(0.02);
  }
  const c = closest(heard.filter((h) => named.includes(h.id)));
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 3));
});

/** what a note sounds like with one control all the way down and all the way up */
interface Look {
  /** dB in the first 60 ms, and 0.5, 1 and 1.5 s after the strike */
  start: number;
  at05: number;
  at10: number;
  at15: number;
  /** dB 0.3 s after the key was let go */
  after: number;
  /** centre of the spectrum over the first second, Hz */
  centre: number;
  /** what is different left and right, in dB below the rest */
  side: number;
  /** a loud note over a soft one, dB */
  touch: number;
  samples: number[];
}
const FACES = [
  ['studio-grand', 'เสียงอัดจริงแบบโมโน'],
  ['concert-grand', 'เสียงอัดจริงแบบสเตอริโอ'],
  ['jazz-organ', 'เสียงอัดจริงที่วนต่อเนื่อง'],
  ['emotional-piano', 'เสียงซ้อนหลายชั้น'],
  ['celesta', 'เสียงแก้วและโลหะ'],
  ['drawbar-organ', 'ซินธ์'],
  ['analog-keys', 'Pro Synth ที่มี Unison'],
  ['pro-digital-keys', 'Pro Synth ที่ไม่มี Unison'],
] as const;
for (const [id, kind] of FACES)
  test(`ปุ่มปรับเสียงทั้ง 13 ปุ่มเปลี่ยนเสียงจริงตามชื่อ: ${kind} (${id})`, async ({ page }) => {
    const looks = await page.evaluate(async (id) => {
      const SR = 44100;
      const p = H.getPreset(id);
      const note = p.home + 12;
      const take = async (set: (s: ReturnType<typeof H.instrumentFromPreset>) => void, velocity = 100) => {
        const ctx = new OfflineAudioContext(2, SR * 2.6, SR);
        await H.loadWorklet(ctx, 'effects');
        await H.loadWorklet(ctx, 'synth');
        const state = H.instrumentFromPreset(id);
        // the rooms of the sound itself would hide what the other controls do
        state.fx = [];
        for (const k of ['reverb', 'chorus']) if (k in state.params) state.params[k] = 0;
        if (p.engine === 'crystal' || p.engine === 'sampler') state.params.resonance = 0;
        set(state);
        const unit = new H.InstrumentUnit(ctx, false, state, 120, () => {});
        await unit.instrument.ready;
        unit.output.connect(ctx.destination);
        unit.instrument.play(note, velocity, 0.01, 1.7);
        unit.instrument.commit?.();
        const a = await ctx.startRendering();
        return [a.getChannelData(0), a.getChannelData(1)];
      };
      const db = (x: Float32Array[], from: number, len: number): number => {
        let sum = 1e-12;
        for (const c of x) for (let i = Math.round(from * SR); i < Math.round((from + len) * SR); i++) sum += c[i] * c[i];
        return 10 * Math.log10(sum / (len * SR));
      };
      const look = async (set: Parameters<typeof take>[0]): Promise<Look> => {
        const x = await take(set);
        const soft = await take(set, 40);
        let over = 0;
        let all = 1e-12;
        let side = 1e-12;
        let mid = 1e-12;
        const N = 8192;
        const fft = new H.Fft(N);
        const re = new Float64Array(N);
        const im = new Float64Array(N);
        for (let w = 0; w < 5; w++) {
          const from = Math.round((0.02 + w * 0.18) * SR);
          for (let i = 0; i < N; i++) {
            re[i] = (x[0][from + i] + x[1][from + i]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
            im[i] = 0;
          }
          fft.forward(re, im);
          for (let k = 1; k < N / 2; k++) {
            const e = Math.sqrt(re[k] ** 2 + im[k] ** 2);
            over += (e * k * SR) / N;
            all += e;
          }
        }
        for (let i = 0; i < 1.5 * SR; i++) {
          side += (x[0][i] - x[1][i]) ** 2;
          mid += (x[0][i] + x[1][i]) ** 2;
        }
        return {
          start: db(x, 0.01, 0.06),
          at05: db(x, 0.45, 0.1),
          at10: db(x, 0.95, 0.1),
          at15: db(x, 1.5, 0.1),
          after: db(x, 2.0, 0.1),
          centre: over / all,
          side: 10 * Math.log10(side / mid),
          touch: db(x, 0.02, 0.3) - db(soft, 0.02, 0.3),
          samples: Array.from(x[0].subarray(0, 2.4 * SR)).filter((_, i) => i % 3 === 0),
        };
      };
      const out: Record<string, { low: Look; high: Look }> = {};
      for (const c of H.KEY_CONTROLS) {
        const target = H.controlTarget(p, c.id);
        const put = (v: 'low' | 'high') => (s: ReturnType<typeof H.instrumentFromPreset>) => {
          if ('fx' in target) {
            s.fx = v === 'high' ? [H.createEffect(target.fx, { mix: 60 })] : [];
            return;
          }
          const d = H.ENGINE_PARAMS[p.engine].find((x) => x.key === target.param);
          if (d?.kind !== 'number') throw new Error(`${id} has no ${target.param}`);
          // a decay needs somewhere to fall to
          if (c.id === 'decay') s.params.sustain = 25;
          const long = c.id === 'attack' || c.id === 'decay' || c.id === 'release';
          s.params[target.param] = v === 'low' ? d.min : long ? Math.min(d.max, 3000) : d.max;
        };
        out[c.id] = { low: await look(put('low')), high: await look(put('high')) };
      }
      return out;
    }, id);
    const apart = (k: string): number => {
      const { low, high } = looks[k];
      let d = 0;
      let e = 1e-12;
      low.samples.forEach((v, i) => {
        d += (v - high.samples[i]) ** 2;
        e += v * v;
      });
      return 10 * Math.log10(d / e);
    };
    const { attack, decay, sustain, sustainLevel, release, brightness, tone, width, velocity } = looks;
    console.log(
      `${id}: attack ${(attack.low.start - attack.high.start).toFixed(0)} · decay ${(decay.high.at05 - decay.low.at05).toFixed(0)} · sustain ${(sustain.high.at15 - sustain.low.at15).toFixed(0)} · level ${(sustainLevel.high.at15 - sustainLevel.low.at15).toFixed(0)} · release ${(release.high.after - release.low.after).toFixed(0)} dB · brightness ×${(brightness.high.centre / brightness.low.centre).toFixed(1)} · tone ×${(tone.high.centre / tone.low.centre).toFixed(1)} · width ${(width.high.side - width.low.side).toFixed(0)} dB · touch ${(velocity.high.touch - velocity.low.touch).toFixed(0)} dB · resonance ${apart('resonance').toFixed(0)} · reverb ${apart('reverb').toFixed(0)} · chorus ${apart('chorus').toFixed(0)} · delay ${apart('delay').toFixed(0)} dB`,
    );
    expect(attack.low.start - attack.high.start, 'attack').toBeGreaterThan(10);
    expect(decay.high.at05 - decay.low.at05, 'decay').toBeGreaterThan(4);
    expect(sustain.high.at15 - sustain.low.at15, 'sustain').toBeGreaterThan(20);
    expect(sustainLevel.high.at15 - sustainLevel.low.at15, 'sustain level').toBeGreaterThan(10);
    expect(release.high.after - release.low.after, 'release').toBeGreaterThan(20);
    expect(brightness.high.centre / brightness.low.centre, 'brightness').toBeGreaterThan(1.25);
    expect(tone.high.centre / tone.low.centre, 'tone').toBeGreaterThan(1.25);
    expect(width.high.side - width.low.side, 'width').toBeGreaterThan(6);
    expect(velocity.high.touch - velocity.low.touch, 'velocity').toBeGreaterThan(8);
    for (const k of ['resonance', 'reverb', 'chorus', 'delay']) expect(apart(k), k).toBeGreaterThan(-26);
  });

test('น้ำหนักมือเปลี่ยนชุดที่อัดไว้จริง ไม่ใช่แค่ดังเบา', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const SR = 44100;
    const take = async (id: string, velocity: number) => {
      if (H.getPreset(id).id !== id) throw new Error(`no sound ${id}`);
      const ctx = new OfflineAudioContext(1, SR, SR);
      const state = H.instrumentFromPreset(id);
      state.fx = [];
      // with an even touch only the choice of the recording is left
      state.params = { ...state.params, dynamics: 0 };
      const unit = new H.InstrumentUnit(ctx, false, state, 120, () => {});
      await H.loadWorklet(ctx, 'effects');
      await unit.instrument.ready;
      unit.output.connect(ctx.destination);
      unit.instrument.play(64, velocity, 0.01, 0.9);
      return (await ctx.startRendering()).getChannelData(0);
    };
    /** how much of `b` cannot be had by making `a` louder or softer, 0…1 */
    const apart = (a: Float32Array, b: Float32Array): number => {
      let ab = 0;
      let aa = 1e-12;
      let bb = 1e-12;
      for (let i = 0; i < a.length; i++) {
        ab += a[i] * b[i];
        aa += a[i] * a[i];
        bb += b[i] * b[i];
      }
      return 1 - (ab * ab) / (aa * bb);
    };
    const out: { id: string; within: number; between: number[] }[] = [];
    for (const [id, layers] of [
      ['concert-grand', [40, 90, 120]],
      ['studio-grand', [40, 90, 120]],
      ['suitcase-rhodes', [30, 70, 110]],
      ['dx-electric-piano', [40, 90, 120]],
      ['wurlitzer-piano', [40, 90, 120]],
      ['bright-grand', [60, 110]],
    ] as const) {
      const x: Float32Array[] = [];
      for (const v of layers) x.push(await take(id, v));
      out.push({ id, within: apart(x[0], await take(id, layers[0] + 5)), between: x.slice(1).map((y, i) => apart(x[i], y)) });
    }
    return out;
  });
  console.log(r.map((x) => `${x.id} ${x.within.toExponential(0)} | ${x.between.map((b) => b.toFixed(3)).join(' ')}`).join(' · '));
  for (const x of r) {
    expect(x.within, `${x.id}: ในชั้นเดียวกัน`).toBeLessThan(1e-5);
    // a softly struck tine is nearly a sine, whichever recording it comes from
    for (const b of x.between) expect(b, `${x.id}: ข้ามชั้น`).toBeGreaterThan(0.005);
  }
});

test('เสียงที่ไม่ได้ใช้ถูกคืนหน่วยความจำ เสียงที่ใช้อยู่ยังอยู่ และไม่ดาวน์โหลดซ้ำเมื่อยังเก็บไว้', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (q) => {
    if (q.url().includes('/samples/')) asked.push(q.url().split('/samples/')[1]);
  });
  const r = await page.evaluate(async () => {
    const ctx = new AudioContext();
    const open = async (id: string) => {
      const i = H.createInstrument(ctx, H.instrumentFromPreset(id));
      await i.ready;
      return i;
    };
    const has = (id: string): boolean => H.sharedKeys().includes(`samples:${id}`);
    H.setRoom(0);
    const [a, a2, b] = [await open('concert-grand'), await open('concert-grand'), await open('jazz-organ')];
    const all = [has('concert-grand'), has('jazz-organ')];
    a.dispose();
    b.dispose();
    const one = [has('concert-grand'), has('jazz-organ'), H.sampleState('concert-grand'), H.sampleState('jazz-organ')];
    const voice = a2.play(60, 100, ctx.currentTime, 0.2);
    const none = (a2.dispose(), [has('concert-grand'), H.sampleState('concert-grand')]);
    // with some room they stay, and the one that was used last stays longest
    H.setRoom(1e9);
    for (const id of ['jazz-organ', 'rock-organ', 'fm-piano']) (await open(id)).dispose();
    const kept = H.sharedKeys().filter((k) => k.startsWith('samples:'));
    (await open('jazz-organ')).dispose();
    H.setRoom(30e6);
    const left = H.sharedKeys().filter((k) => k.startsWith('samples:'));
    await ctx.close();
    return { all, one, played: !!voice, none, kept, left };
  });
  expect(r.all).toEqual([true, true]);
  expect(r.one).toEqual([true, false, 'ready', 'idle']);
  expect(r.played).toBe(true);
  expect(r.none).toEqual([false, 'idle']);
  expect(r.kept).toEqual(['samples:jazz-organ', 'samples:rock-organ', 'samples:fm-piano']);
  expect(r.left.at(-1), 'ที่ใช้ล่าสุดยังอยู่').toBe('samples:jazz-organ');
  expect(r.left.length).toBeLessThan(3);
  expect(asked.filter((f) => f.startsWith('concert-grand'))).toHaveLength(1);
  expect(
    asked.filter((f) => f.startsWith('jazz-organ')),
    'โหลดใหม่เฉพาะหลังถูกคืน',
  ).toHaveLength(2);
});
