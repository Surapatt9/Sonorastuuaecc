import { expect, test } from '@playwright/test';
import type { Harness } from './harness';
import { closest, listen } from './listen';

/** Synth pads: every one has a sound of its own, holds a chord without a gap, and fades when it is let go. */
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

test('Synth Pad ทั้ง 48 เสียงดังจริงและต่างกันทุกคู่', async ({ page }) => {
  test.setTimeout(180_000);
  const ids = await page.evaluate(() => H.PAD_SOUNDS);
  expect(ids).toHaveLength(48);
  const chord = [0, 4, 7].map((note) => ({ at: 0.02, note, len: 4.2 }));
  const heard = await listen(page, ids, chord, 18, 0.48);
  for (const h of heard) {
    expect(h.finite && h.peak > 0.05 && h.peak < 1, `${h.id} ${h.peak}`).toBe(true);
    expect(h.tail, `${h.id} ยังดังค้าง`).toBeLessThan(0.02);
  }
  const c = closest(heard);
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 2.5));
});

for (const part of [0, 1, 2])
  test(`คอร์ดค้าง 9 วินาทีไม่ขาดตอน และจางลงเองตามค่า Release ส่วนที่ ${part + 1} จาก 3`, async ({ page }) => {
    test.setTimeout(150_000);
    const rows = await page.evaluate(async (part) => {
      const SR = 32000;
      const HOLD = 9;
      const out = [];
      for (const id of H.PAD_SOUNDS.filter((_, i) => i % 3 === part)) {
        const state = H.instrumentFromPreset(id);
        // rooms and echoes would hide a gap
        state.fx = [];
        const release = Number(state.params.release) / 1000;
        const ctx = new OfflineAudioContext(2, SR * (HOLD + 3), SR);
        await H.loadWorklet(ctx, 'effects');
        await H.loadWorklet(ctx, 'synth');
        const unit = new H.InstrumentUnit(ctx, false, state, 100, () => {});
        await unit.instrument.ready;
        unit.output.connect(ctx.destination);
        for (const n of [48, 55, 60, 64, 71]) unit.instrument.play(n, 92, 0, HOLD);
        unit.instrument.commit?.();
        const a = await ctx.startRendering();
        const x = [a.getChannelData(0), a.getChannelData(1)];
        const db = (from: number, len: number): number => {
          let sum = 1e-12;
          for (const c of x) for (let i = Math.round(from * SR); i < Math.round((from + len) * SR); i++) sum += c[i] * c[i];
          return 10 * Math.log10(sum / (len * SR * 2));
        };
        const held = Array.from({ length: 28 }, (_, i) => db(3.4 + i * 0.2, 0.2));
        out.push({
          id,
          release,
          low: Math.min(...held),
          high: Math.max(...held),
          at: db(HOLD - 0.4, 0.4),
          soon: db(HOLD + 0.02, 0.08),
          end: db(HOLD + 2.8, 0.2),
        });
      }
      return out;
    }, part);
    for (const r of rows) {
      const bell = r.id === 'pad-bell';
      expect(r.high, `${r.id} เบาเกินไป`).toBeGreaterThan(-42);
      expect(r.high - r.low, `${r.id} เสียงขาดช่วงขณะกดค้าง`).toBeLessThan(bell ? 10 : 12);
      // let go: it neither stops at once nor stays
      expect(r.at - r.soon, `${r.id} ตัดเสียงทันที`).toBeLessThan(9);
      expect(r.at - r.end, `${r.id} ไม่จางลง (release ${r.release})`).toBeGreaterThan(Math.min(24, 14 / r.release + 6));
    }
    console.log(
      rows.map((r) => `${r.id} ${(r.high - r.low).toFixed(1)}/${(r.at - r.soon).toFixed(1)}/${(r.at - r.end).toFixed(0)}`).join('  '),
    );
  });

/** the knobs of the sound panel, all the way down and all the way up */
const KNOBS = ['attack', 'decay', 'sustain', 'release', 'cutoff', 'resonance', 'detune', 'width', 'level'] as const;
for (const part of [0, 1, 2])
  test(`ปุ่มปรับเสียงทั้ง 9 ปุ่มเปลี่ยนเสียงจริงในทุก Pad ส่วนที่ ${part + 1} จาก 3`, async ({ page }) => {
    test.setTimeout(240_000);
    const rows = await page.evaluate(
      async ([part, knobs]) => {
        const SR = 32000;
        const take = async (id: string, set: Record<string, number>) => {
          const p = H.getPreset(id);
          const state = H.instrumentFromPreset(id);
          state.fx = [];
          Object.assign(state.params, { attack: 5, release: 300 }, set);
          const ctx = new OfflineAudioContext(2, SR * 2.4, SR);
          await H.loadWorklet(ctx, 'effects');
          await H.loadWorklet(ctx, 'synth');
          const unit = new H.InstrumentUnit(ctx, false, state, 100, () => {});
          await unit.instrument.ready;
          unit.output.connect(ctx.destination);
          unit.instrument.play(p.home + 12, 100, 0.01, 1.6);
          unit.instrument.commit?.();
          const a = await ctx.startRendering();
          const x = [a.getChannelData(0), a.getChannelData(1)];
          const db = (from: number, len: number, f = (l: number, r: number) => (l * l + r * r) / 2): number => {
            let sum = 1e-12;
            for (let i = Math.round(from * SR); i < Math.round((from + len) * SR); i++) sum += f(x[0][i], x[1][i]);
            return 10 * Math.log10(sum / (len * SR));
          };
          const N = 8192;
          const fft = new H.Fft(N);
          const re = new Float64Array(N);
          const im = new Float64Array(N);
          const mag = new Float64Array(N / 2);
          for (let w = 0; w < 4; w++) {
            for (let i = 0; i < N; i++) {
              const at = Math.round((0.1 + w * 0.3) * SR) + i;
              re[i] = (x[0][at] + x[1][at]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
              im[i] = 0;
            }
            fft.forward(re, im);
            for (let k = 1; k < N / 2; k++) mag[k] += re[k] ** 2 + im[k] ** 2;
          }
          let over = 0;
          let all = 1e-12;
          mag.forEach((e, k) => {
            over += (Math.sqrt(e) * k * SR) / N;
            all += Math.sqrt(e);
          });
          return {
            start: db(0.01, 0.1),
            late: db(1.2, 0.4),
            after: db(2, 0.2),
            all: db(0.05, 1.5),
            centre: over / all,
            side: db(0.05, 1.5, (l, r) => ((l - r) / 2) ** 2) - db(0.05, 1.5, (l, r) => ((l + r) / 2) ** 2),
            mag: Array.from(mag, (e) => 10 * Math.log10(e + 1e-9)),
          };
        };
        /** how far two spectra are apart where there is something to hear, dB */
        const apart = (a: number[], b: number[], deep = 45): number => {
          const top = Math.max(...a, ...b);
          let d = 0;
          let n = 0;
          a.forEach((v, i) => {
            if (Math.max(v, b[i]) < top - deep) return;
            d += Math.abs(v - b[i]);
            n++;
          });
          return d / n;
        };
        const ends: Record<string, [number, number]> = {
          attack: [1, 3000],
          decay: [5, 4000],
          sustain: [0, 100],
          release: [5, 4000],
          cutoff: [150, 14000],
          resonance: [0, 90],
          detune: [0, 300],
          width: [0, 100],
          level: [-18, 6],
        };
        const out = [];
        for (const id of H.PAD_SOUNDS.filter((_, i) => i % 3 === part)) {
          const r: Record<string, number> = {};
          for (const k of knobs) {
            const t = k === 'width' ? H.controlTarget(H.getPreset(id), 'width') : { param: k };
            if (!('param' in t)) throw new Error(`${id} ${k}`);
            const more: Record<string, number> = k === 'decay' ? { sustain: 10 } : k === 'sustain' ? { decay: 200 } : {};
            const [low, high] = [await take(id, { ...more, [t.param]: ends[k][0] }), await take(id, { ...more, [t.param]: ends[k][1] })];
            r[k] = {
              attack: low.start - high.start,
              decay: high.all - low.all,
              sustain: high.late - low.late,
              release: high.after - low.after,
              cutoff: high.centre / low.centre,
              resonance: apart(low.mag, high.mag),
              detune: apart(low.mag, high.mag, 25),
              width: high.side - low.side,
              level: high.all - low.all,
            }[k];
          }
          out.push({ id, r });
        }
        return out;
      },
      [part, KNOBS] as const,
    );
    console.log(rows.map(({ id, r }) => `${id} ${KNOBS.map((k) => `${k} ${r[k].toFixed(1)}`).join(' ')}`).join('\n'));
    const least = { attack: 8, decay: 3, sustain: 8, release: 10, cutoff: 1.25, resonance: 1.5, detune: 1.5, width: 3, level: 20 };
    for (const { id, r } of rows) for (const k of KNOBS) expect.soft(r[k], `${id}: ${k}`).toBeGreaterThan(least[k]);
  });

test('เอฟเฟกต์ทั้งสิบของ Pad เปลี่ยนเสียงจริง และทุกปุ่มของเอฟเฟกต์ใหม่มีผล', async ({ page }) => {
  test.setTimeout(120_000);
  const r = await page.evaluate(async () => {
    const SR = 44100;
    const LEN = 4;
    const take = async (fx: ReturnType<typeof H.createEffect>[]) => {
      const state = H.instrumentFromPreset('pad-warm-analog');
      state.fx = fx;
      const ctx = new OfflineAudioContext(2, SR * LEN, SR);
      await H.loadWorklet(ctx, 'effects');
      await H.loadWorklet(ctx, 'synth');
      const unit = new H.InstrumentUnit(ctx, false, state, 100, () => {});
      await unit.instrument.ready;
      unit.output.connect(ctx.destination);
      for (const n of [55, 60, 64]) unit.instrument.play(n, 100, 0.01, 2.2);
      unit.instrument.commit?.();
      return (await ctx.startRendering()).getChannelData(0);
    };
    /** what is different, in dB below the sound itself; shifted copies count as different */
    const apart = (a: Float32Array, b: Float32Array): number => {
      let d = 0;
      let e = 1e-12;
      a.forEach((v, i) => {
        d += (v - b[i]) ** 2;
        e += v * v;
      });
      return 10 * Math.log10(d / e + 1e-12);
    };
    const dry = await take([]);
    const same = apart(dry, await take([]));
    const slots = [];
    for (const s of H.PAD_FX) {
      const on = H.createEffect(s.type, s.params);
      const wet = await take([on]);
      slots.push({ name: s.name, id: s.id, on: apart(dry, wet), off: apart(dry, await take([{ ...on, enabled: false }])) });
    }
    const [room, hall] = H.PAD_FX.filter((s) => s.type === 'reverb');
    const rooms = apart(await take([H.createEffect('reverb', room.params)]), await take([H.createEffect('reverb', hall.params)]));
    const knobs = [];
    for (const type of ['shimmer', 'ensemble', 'motion', 'lowpass', 'highpass'] as const)
      for (const d of H.EFFECTS[type].params) {
        if (d.kind !== 'number') continue;
        // a wobble is only heard where it moves something
        const base = type === 'motion' ? { volume: 60, pan: 60, filter: 60 } : { cutoff: 700, mix: 60 };
        const own = Object.fromEntries(Object.entries(base).filter(([k]) => H.EFFECTS[type].params.some((p) => p.key === k)));
        const [low, high] = [d.min, d.max].map((v) => take([H.createEffect(type, { ...own, [d.key]: v })]));
        knobs.push({ name: `${type}.${d.key}`, d: apart(await high, await low) });
      }
    return { same, slots, rooms, knobs };
  });
  console.log(
    r.same.toFixed(0),
    r.slots.map((s) => `${s.name} ${s.on.toFixed(1)}/${s.off.toFixed(0)}`).join(' · '),
    r.rooms.toFixed(1),
    r.knobs.map((k) => `${k.name} ${k.d.toFixed(1)}`).join(' · '),
  );
  expect(r.slots).toHaveLength(10);
  for (const s of r.slots) {
    expect.soft(s.on, `${s.name} ไม่เปลี่ยนเสียง`).toBeGreaterThan(-25);
    expect.soft(s.off, `${s.name} ปิดแล้วยังมีผล`).toBeLessThan(-40);
  }
  expect(r.rooms, 'Reverb กับ Hall Reverb').toBeGreaterThan(-15);
  for (const k of r.knobs) expect.soft(k.d, k.name).toBeGreaterThan(-30);
});
