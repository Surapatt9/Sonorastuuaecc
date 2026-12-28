import { expect, test, type Page } from '@playwright/test';
import type { Harness } from './harness';

/** The new sound collections: every sound plays, stops, and is measurably different from all the others. */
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
});

interface Heard {
  id: string;
  peak: number;
  tail: number;
  finite: boolean;
  /** loudness of 20 frequency bands in 10 stretches of time, dB below the loudest */
  picture: number[];
  /** the same note played a little softer, as a yardstick for “the same sound” */
  again: number[];
}
const listenIn = (
  page: Page,
  ids: string[],
  hits: { at: number; note: number; len: number }[],
  sec: number,
  stretch: number,
): Promise<Heard[]> =>
  page.evaluate(
    async ([ids, hits, sec, stretch]) => {
      const SR = 48000;
      const out: Heard[] = [];
      const take = async (id: string, velocity: number, sec: number) => {
        const ctx = new OfflineAudioContext(2, Math.ceil(SR * sec), SR);
        await H.loadWorklet(ctx, 'effects');
        await H.loadWorklet(ctx, 'synth');
        const p = H.getPreset(id);
        const unit = new H.InstrumentUnit(ctx, false, H.instrumentFromPreset(id), 120, () => {});
        await unit.instrument.ready;
        unit.output.connect(ctx.destination);
        for (const h of hits) unit.instrument.play(p.engine === 'drum' ? h.note : p.home + 12 + h.note, velocity, h.at, h.len);
        unit.instrument.commit?.();
        const a = await ctx.startRendering();
        return [a.getChannelData(0), a.getChannelData(1)];
      };
      const draw = ([l, r]: Float32Array[]): number[] => {
        const picture: number[] = [];
        const N = 2048;
        for (let k = 0; k < 10; k++) {
          const band = new Array<number>(20).fill(1e-12);
          for (let w = 0; w < 3; w++) {
            const from = Math.floor((k + w / 3) * stretch * SR);
            for (let b = 0; b < 20; b++) {
              const hz = 45 * Math.pow(2, (b * 8.3) / 20);
              // Goertzel at three places inside the band
              for (const d of [0.92, 1, 1.09]) {
                const c = 2 * Math.cos((2 * Math.PI * hz * d) / SR);
                let s1 = 0;
                let s2 = 0;
                for (let i = 0; i < N; i++) {
                  const s0 = (l[from + i] + r[from + i]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)) + c * s1 - s2;
                  s2 = s1;
                  s1 = s0;
                }
                band[b] += s1 * s1 + s2 * s2 - c * s1 * s2;
              }
            }
          }
          picture.push(...band.map((x) => 10 * Math.log10(x)));
        }
        const top = Math.max(...picture);
        return picture.map((x) => Math.max(-50, x - top));
      };
      for (const id of ids) {
        const [l, r] = await take(id, 100, sec);
        let peak = 0;
        let finite = true;
        for (let i = 0; i < l.length; i++) {
          peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
          if (!Number.isFinite(l[i] + r[i])) finite = false;
        }
        let tail = 0;
        for (let i = l.length - 4800; i < l.length; i++) tail = Math.max(tail, Math.abs(l[i]), Math.abs(r[i]));
        out.push({ id, peak, tail, finite, picture: draw([l, r]), again: draw(await take(id, 90, stretch * 10 + 0.1)) });
      }
      return out;
    },
    [ids, hits, sec, stretch] as const,
  );
/** shared between three pages, which render side by side */
async function listen(page: Page, ids: string[], ...rest: [{ at: number; note: number; len: number }[], number, number]): Promise<Heard[]> {
  const pages = [page, await page.context().newPage(), await page.context().newPage()];
  for (const p of pages.slice(1)) await p.goto(server.url);
  const parts = await Promise.all(
    pages.map((p, k) =>
      listenIn(
        p,
        ids.filter((_, i) => i % 3 === k),
        ...rest,
      ),
    ),
  );
  return ids.map((id) => parts.flat().find((h) => h.id === id)!);
}

/** mean difference in dB between two pictures, where at least one of them has something to hear */
function distance(a: number[], b: number[]): number {
  let sum = 0;
  let n = 0;
  a.forEach((x, i) => {
    if (x <= -50 && b[i] <= -50) return;
    sum += Math.abs(x - b[i]);
    n++;
  });
  return sum / n;
}
/** the most alike pair, and how much one sound differs from itself played softer */
function closest(all: Heard[]): { d: number; same: number; pairs: string[] } {
  const pairs: { name: string; d: number }[] = [];
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => pairs.push({ name: `${a.id} / ${b.id}`, d: distance(a.picture, b.picture) })));
  pairs.sort((x, y) => x.d - y.d);
  const self = all.map((h) => distance(h.picture, h.again)).sort((x, y) => x - y);
  return { d: pairs[0].d, same: self[self.length >> 1], pairs: pairs.slice(0, 8).map((p) => `${p.name} ${p.d.toFixed(1)}`) };
}

test('34 พรีเซ็ตของ Pro Synth มีเสียงจริง ไม่ค้าง และต่างกันทุกคู่', async ({ page }) => {
  test.setTimeout(120_000);
  const ids = await page.evaluate(() =>
    H.PRESETS.filter((p) => p.engine === 'pro' && p.category === 'pro' && p.id !== 'pro-init').map((p) => p.id),
  );
  expect(ids).toHaveLength(34);
  const heard = await listen(page, ids, [{ at: 0.02, note: 0, len: 1.6 }], 14, 0.3);
  for (const h of heard) {
    expect(h.finite, h.id).toBe(true);
    expect(h.peak, h.id).toBeGreaterThan(0.03);
    expect(h.peak, h.id).toBeLessThan(1);
    expect(h.tail, `${h.id} ยังดังค้าง`).toBeLessThan(0.02);
  }
  const c = closest(heard);
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 3));
});

test('12 เสียงของ Virtual Keyboard มีเสียงจริงและต่างกันทุกคู่', async ({ page }) => {
  const ids = await page.evaluate(() => H.KEYBOARD_SOUNDS);
  expect(ids).toHaveLength(12);
  const heard = await listen(page, ids, [{ at: 0.02, note: 0, len: 1.6 }], 8, 0.25);
  for (const h of heard) {
    expect(h.finite && h.peak > 0.03 && h.peak < 1, h.id).toBe(true);
    expect(h.tail, h.id).toBeLessThan(0.02);
  }
  const c = closest(heard);
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 3));
});

test('Glass & Crystal Keys 20 เสียงมีเสียงจริง จบเอง และต่างกันทุกคู่', async ({ page }) => {
  test.setTimeout(90_000);
  const ids = await page.evaluate(() => H.PRESETS.filter((p) => p.category === 'glass').map((p) => p.id));
  expect(ids).toHaveLength(20);
  const heard = await listen(page, ids, [{ at: 0.02, note: 0, len: 1.2 }], 17, 0.25);
  for (const h of heard) {
    expect(h.finite && h.peak > 0.03 && h.peak < 1, `${h.id} ${h.peak}`).toBe(true);
    expect(h.tail, h.id).toBeLessThan(0.02);
  }
  const c = closest(heard);
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 3));
});

for (const [category, name, count] of [
  ['bass', 'เบส', 13],
  ['guitar', 'กีตาร์', 9],
] as const)
  test(`เสียง${name}ทุกเสียงดังจริง ไม่ค้าง และต่างกันทุกคู่`, async ({ page }) => {
    const ids = await page.evaluate((c) => H.PRESETS.filter((p) => p.category === c).map((p) => p.id), category);
    expect(ids.length).toBeGreaterThanOrEqual(count);
    const heard = await listen(page, ids, [{ at: 0.02, note: 0, len: 1.4 }], 11, 0.25);
    for (const h of heard) {
      expect(h.finite && h.peak > 0.03 && h.peak < 1, `${h.id} ${h.peak}`).toBe(true);
      expect(h.tail, h.id).toBeLessThan(0.02);
    }
    const c = closest(heard);
    console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
    expect(c.d).toBeGreaterThan(Math.max(2, c.same * 2));
  });

test('8 ชุดกลองต่างกันจริงทุกคู่', async ({ page }) => {
  const ids = await page.evaluate(() => H.DRUM_SETS);
  expect(ids).toHaveLength(8);
  const heard = await listen(
    page,
    ids,
    [36, 38, 42, 46, 43, 49].map((note, i) => ({ at: 0.02 + i * 0.4, note, len: 0.2 })),
    8,
    0.24,
  );
  for (const h of heard) expect(h.finite && h.peak > 0.1 && h.peak <= 1, h.id).toBe(true);
  const c = closest(heard);
  console.log(`เสียงเดียวกันเล่นเบาลง ${c.same.toFixed(1)} dB · คู่ที่ใกล้กันที่สุด: ${c.pairs.join(', ')}`);
  expect(c.d).toBeGreaterThan(Math.max(3, c.same * 3));
});

test('Orchestra Hit ดังทันที ตรงคีย์ และจบเอง แม้กดค้าง', async ({ page }) => {
  const notes = await page.evaluate(async () => {
    const SR = 48000;
    const out: { note: number; peak: number; early: number; tail: number; cents: number }[] = [];
    for (const note of [48, 60, 72, 84]) {
      const ctx = new OfflineAudioContext(1, SR * 5, SR);
      const unit = new H.InstrumentUnit(ctx, false, H.instrumentFromPreset('orchestra-hit'), 120, () => {});
      await unit.instrument.ready;
      unit.output.connect(ctx.destination);
      unit.instrument.play(note, 110, 0, 4.5);
      const x = (await ctx.startRendering()).getChannelData(0);
      const top = (from: number, to: number) => x.slice(from * SR, to * SR).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      // a whole orchestra has no single clean partial: see how far each of several is off, and take the middle one
      const hz = 440 * 2 ** ((note - 69) / 12);
      const N = Math.min(2 * SR, Math.floor(0.7 * SR * 2 ** (((note > 74 ? 80 : 68) - note) / 12)));
      const off = [0.5, 1, 1.5, 3, 4].map((partial) => {
        let best = { power: 0, cents: 0 };
        for (let cents = -50; cents <= 50; cents += 5) {
          const w = (2 * Math.PI * hz * partial * 2 ** (cents / 1200)) / SR;
          let re = 0;
          let im = 0;
          for (let i = 0; i < N; i++) {
            const v = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
            re += v * Math.cos(w * i);
            im += v * Math.sin(w * i);
          }
          if (re * re + im * im > best.power) best = { power: re * re + im * im, cents };
        }
        return best.cents;
      });
      const cents = off.sort((a, b) => a - b)[2];
      out.push({ note, peak: top(0, 5), early: top(0, 0.05), tail: top(4, 5), cents });
    }
    return out;
  });
  console.log(JSON.stringify(notes));
  for (const n of notes) {
    expect(n.peak, `${n.note}`).toBeGreaterThan(0.05);
    expect(n.peak, `${n.note}`).toBeLessThan(1);
    expect(n.early, `${n.note}`).toBeGreaterThan(n.peak * 0.4);
    expect(n.tail, `${n.note}`).toBeLessThan(0.001);
    expect(Math.abs(n.cents), `${n.note}`).toBeLessThanOrEqual(15);
  }
});
