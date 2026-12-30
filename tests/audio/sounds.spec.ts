import { expect, test } from '@playwright/test';
import type { Harness } from './harness';
import { closest, listen } from './listen';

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

test('9 ชุดกลองต่างกันจริงทุกคู่', async ({ page }) => {
  const ids = await page.evaluate(() => H.DRUM_SETS);
  expect(ids).toHaveLength(9);
  expect(ids).toContain('kit-jazz');
  const heard = await listen(
    page,
    ids,
    // 40 is the brush of the jazz kit
    [36, 38, 40, 42, 46, 43, 49].map((note, i) => ({ at: 0.02 + i * 0.34, note, len: 0.2 })),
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
