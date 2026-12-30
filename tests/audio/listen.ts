import type { Page } from '@playwright/test';
import type { Harness } from './harness';

/** Plays sounds, looks at them the way an ear would, and says which two are most alike. */
declare const H: Harness;

export interface Heard {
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
export async function listen(
  page: Page,
  ids: string[],
  ...rest: [{ at: number; note: number; len: number }[], number, number]
): Promise<Heard[]> {
  const url = page.url();
  const pages = [page, await page.context().newPage(), await page.context().newPage()];
  for (const p of pages.slice(1)) await p.goto(url);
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
export function closest(all: Heard[]): { d: number; same: number; pairs: string[] } {
  const pairs: { name: string; d: number }[] = [];
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => pairs.push({ name: `${a.id} / ${b.id}`, d: distance(a.picture, b.picture) })));
  pairs.sort((x, y) => x.d - y.d);
  const self = all.map((h) => distance(h.picture, h.again)).sort((x, y) => x - y);
  return { d: pairs[0].d, same: self[self.length >> 1], pairs: pairs.slice(0, 8).map((p) => `${p.name} ${p.d.toFixed(1)}`) };
}
