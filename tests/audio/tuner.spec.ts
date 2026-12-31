import { expect, test } from '@playwright/test';
import type { Harness } from './harness';

/** The tuner hears recordings of real instruments, through the same nodes as a microphone. */
declare const H: Harness;
test.describe.configure({ mode: 'parallel' });
let server: { url: string; close: () => void };
test.beforeAll(async () => {
  server = await (await import('../../scripts/harness.mjs')).startHarness();
});
test.afterAll(() => server.close());
test.beforeEach(async ({ page }) => {
  await page.goto(server.url);
});

for (const [id, range, from, to] of [
  ['steel-guitar', 'guitar', 40, 76],
  ['nylon-guitar', 'ukulele', 58, 79],
  ['clean-guitar', 'guitar', 40, 76],
  ['finger-bass', 'bass', 28, 55],
  ['upright-bass', 'bass', 28, 50],
  ['violin', 'violin', 55, 88],
  ['choir', 'voice', 48, 72],
  ['flute', 'high', 82, 96],
  ['studio-grand', 'all', 28, 96],
] as const)
  test(`${id} in the range ${range}`, async ({ page }) => {
    const out = await page.evaluate(
      async ([id, range, from, to]) => {
        const SR = 48000;
        const wrong: string[] = [];
        let heard = 0;
        let all = 0;
        for (let n = from; n <= to; n++) {
          const ctx = new OfflineAudioContext(2, SR * 1.3, SR);
          await H.loadWorklet(ctx, 'effects');
          await H.loadWorklet(ctx, 'synth');
          const unit = new H.InstrumentUnit(ctx, false, H.instrumentFromPreset(id), 120, () => {});
          await unit.instrument.ready;
          unit.output.connect(ctx.destination);
          const ear = new H.TunerEar(ctx, unit.output, H.rangeOf(range)!);
          unit.instrument.play(n, 90, 0.02, 1.25);
          unit.instrument.commit?.();
          for (let k = 2; k < 25; k++)
            void ctx.suspend(k * 0.05).then(() => {
              const { hz } = ear.read();
              // the first moment belongs to the finger or the hammer
              if (k < 7) return void ctx.resume();
              all++;
              if (hz) {
                heard++;
                const x = H.hzToNote(hz);
                if (x.note !== n) wrong.push(`${n}: ${hz.toFixed(1)} at ${(k * 0.05).toFixed(2)}`);
              }
              return void ctx.resume();
            });
          await ctx.startRendering();
        }
        return { wrong, heard, all };
      },
      [id, range, from, to] as const,
    );
    console.log(id, out.heard, '/', out.all, out.wrong.slice(0, 12).join(' | '));
    expect(out.wrong).toEqual([]);
    expect(out.heard / out.all).toBeGreaterThan(0.9);
  });
