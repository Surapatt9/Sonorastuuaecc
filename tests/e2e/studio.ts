import { expect, test as base, type Locator, type Page } from '@playwright/test';
import type { AudioClip, Clip, MidiClip, Note, Project, Track } from '../../src/model/types';

/** every test fails on an uncaught error or a console error */
export const test = base.extend<{ noErrors: void }>({
  noErrors: [
    async ({ page }, use) => {
      const seen: string[] = [];
      page.on('pageerror', (e) => seen.push(e.stack ?? e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') seen.push(m.text());
      });
      await use();
      expect(seen, 'errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };
export type { AudioClip, Clip, Locator, MidiClip, Note, Page, Project, Track };

export async function home(page: Page): Promise<void> {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'สร้างเพลงใหม่' })).toBeVisible({ timeout: 15_000 });
}
export async function newSong(
  page: Page,
  o: { name?: string; bpm?: number; key?: string; mode?: 'Major' | 'Minor'; meter?: string; starter?: string } = {},
): Promise<void> {
  await home(page);
  const form = page.getByRole('form', { name: 'สร้างเพลงใหม่' });
  if (o.name) await form.getByLabel('ชื่อเพลง').fill(o.name);
  if (o.starter) await form.getByRole('radio', { name: o.starter }).click();
  if (o.bpm) {
    await form.getByLabel('BPM', { exact: true }).fill(String(o.bpm));
    await page.keyboard.press('Enter');
  }
  if (o.meter) await form.getByLabel('Time Signature').selectOption(o.meter);
  if (o.key) {
    await form.getByRole('button', { name: /^คีย์เพลง/ }).click();
    if (o.mode) await page.getByRole('radio', { name: o.mode }).click();
    await page.getByRole('radio', { name: `${o.key} ${o.mode ?? 'Major'}` }).click();
    await page.keyboard.press('Escape');
  }
  await form.getByRole('button', { name: 'สร้างเพลง', exact: true }).click();
  await inStudio(page);
}
export async function inStudio(page: Page): Promise<void> {
  await expect(page.locator('[data-playcap]')).toBeVisible({ timeout: 15_000 });
}

/** the song as it is stored in the browser, after the autosave has finished */
export async function saved(page: Page, id = page.url().split(/#(?:studio|master|export)-/)[1]): Promise<Project> {
  await page.waitForTimeout(60);
  await expect(page.getByText('บันทึกแล้ว').first()).toBeAttached({ timeout: 8000 });
  return stored(page, id);
}
export const stored = (page: Page, id: string): Promise<Project> =>
  page.evaluate(
    (key) =>
      new Promise<Project>((ok, no) => {
        const r = indexedDB.open('sonora-studio');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const q = r.result.transaction('projects').objectStore('projects').get(key);
          q.onsuccess = () => {
            r.result.close();
            ok(q.result as Project);
          };
          q.onerror = () => no(q.error);
        };
      }),
    id,
  );
export const count = (page: Page, store: string): Promise<number> =>
  page.evaluate(
    (s) =>
      new Promise<number>((ok, no) => {
        const r = indexedDB.open('sonora-studio');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const q = r.result.transaction(s).objectStore(s).count();
          q.onsuccess = () => {
            r.result.close();
            ok(q.result);
          };
        };
      }),
    store,
  );

/** through the menu, the way a person does it */
export async function addTrack(page: Page, ...path: string[]): Promise<void> {
  const n = await page.getByRole('group', { name: /^แทร็ก / }).count();
  await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
  for (const [i, label] of path.entries()) {
    const item = page.getByRole('menuitem', { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first();
    await expect(item).toBeVisible();
    await item.click();
    if (i < path.length - 1) await page.waitForTimeout(120);
  }
  await expect(page.getByRole('group', { name: /^แทร็ก / })).toHaveCount(n + 1);
}
export const trackHead = (page: Page, name: string): Locator => page.getByRole('group', { name: `แทร็ก ${name}`, exact: true });
export type PanelName = 'Editor' | 'เครื่องดนตรี' | 'ไมค์และอินพุต' | 'เอฟเฟกต์' | 'Mixer';
/** open a panel at the bottom; leaves it open when it already is */
export async function panel(page: Page, name: PanelName): Promise<Locator> {
  const tab = page.getByRole('tab', { name, exact: true });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  const body = page.getByRole('tabpanel', { name, exact: true });
  await expect(body).toBeVisible();
  return body;
}
export const clips = (page: Page, name?: string): Locator =>
  page.getByRole('button', { name: name ? new RegExp(`^คลิป ${name}`) : /^คลิป / });

/** centre of a cell in the open piano roll */
export async function cell(page: Page, pitch: number, beat: number): Promise<{ x: number; y: number }> {
  const roll = page.locator('[data-roll]');
  const [keyW, ruler, lane, px, row] = (await roll.getAttribute('data-roll'))!.split(',').map(Number);
  const grid = roll.getByRole('application');
  const box = (await roll.boundingBox())!;
  const want = (127 - pitch + 0.5) * row;
  const view = box.height - ruler - lane;
  const top = await grid.evaluate(
    (el, [y, h]) => {
      if (y < el.scrollTop + 12 || y > el.scrollTop + h - 12) el.scrollTop = y - h / 2;
      return el.scrollTop;
    },
    [want, view] as const,
  );
  const left = await grid.evaluate((el) => el.scrollLeft);
  await page.waitForTimeout(40);
  return { x: box.x + keyW + beat * px - left, y: box.y + ruler + want - top };
}
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
export const middle = async (l: Locator): Promise<{ x: number; y: number }> => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
/** song position shown in the transport, in beats of 4/4 */
export const beatNow = async (page: Page): Promise<number> => {
  const t = (await page.getByLabel('ตำแหน่งเล่น').first().innerText()).match(/(\d+)\.(\d+)\.(\d+)/)!;
  return (Number(t[1]) - 1) * 4 + (Number(t[2]) - 1) + (Number(t[3]) - 1) / 4;
};
/** highest level a mixer strip has shown, in dBFS */
export const peak = async (strip: Locator): Promise<number> => {
  const t = await strip.getByRole('button', { name: /^Peak/ }).innerText();
  return t.includes('∞') ? -Infinity : Number(t.replace('−', '-'));
};

/** listen to what the page really sends to the loudspeakers; call before the page is opened */
export async function tapOutput(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
    const taps = new Map<BaseAudioContext, { input: AudioNode; sides: AnalyserNode[] }>();
    (window as unknown as { taps: typeof taps }).taps = taps;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      const r = connect.apply(this, a);
      const c = this.context;
      if (a[0] instanceof AudioDestinationNode && c instanceof AudioContext) {
        let t = taps.get(c);
        if (!t) {
          const input = new GainNode(c, { channelCount: 2, channelCountMode: 'explicit' });
          const split = c.createChannelSplitter(2);
          connect.call(input, split);
          t = {
            input,
            sides: [0, 1].map((i) => {
              const n = c.createAnalyser();
              n.fftSize = 16384;
              connect.call(split, n, i);
              return n;
            }),
          };
          taps.set(c, t);
        }
        connect.call(this, t.input);
      }
      return r;
    } as typeof AudioNode.prototype.connect;
  });
}
/** level of the last third of a second, left and right, in dBFS */
export const levels = (page: Page, how: 'peak' | 'rms' = 'rms'): Promise<[number, number]> =>
  page.evaluate((k) => {
    const out: [number, number] = [0, 0];
    const all = (window as unknown as { taps: Map<unknown, { sides: AnalyserNode[] }> }).taps;
    for (const t of all.values())
      t.sides.forEach((n, i) => {
        const x = new Float32Array(n.fftSize);
        n.getFloatTimeDomainData(x);
        let p = 0;
        let s = 0;
        for (const v of x) {
          p = Math.max(p, Math.abs(v));
          s += v * v;
        }
        out[i] = Math.max(out[i], k === 'peak' ? p : Math.sqrt(s / x.length));
      });
    return out.map((v) => (v > 1e-6 ? 20 * Math.log10(v) : -120)) as [number, number];
  }, how);
export const outputDb = async (page: Page): Promise<number> => Math.max(...(await levels(page, 'peak')));
export const heard = (page: Page, message: string, above = -45): Promise<void> =>
  expect.poll(() => outputDb(page), { message, timeout: 8000, intervals: [100] }).toBeGreaterThan(above);
export const silent = (page: Page, message: string): Promise<void> =>
  expect.poll(() => outputDb(page), { message, timeout: 8000, intervals: [150] }).toBeLessThan(-70);

/** does something in the choices beside the instrument that are set once in a while, and closes them again */
export async function inOptions(page: Page, act: () => Promise<void>): Promise<void> {
  await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
  await act();
  await page.keyboard.press('Escape');
}
/** what playing an instrument is recorded as */
export async function recordAs(page: Page, name: 'MIDI' | 'Audio'): Promise<void> {
  await page
    .getByRole('button', { name: /^ตัวเลือกการบันทึก/ })
    .first()
    .click();
  await page.getByRole('radiogroup', { name: 'บันทึกเครื่องดนตรีเป็น' }).getByRole('radio', { name }).click();
  await page.keyboard.press('Escape');
}
