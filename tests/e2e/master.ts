import { execFileSync } from 'node:child_process';
import type { Mastering } from '../../src/model/mastering';
import { dump, restore } from './band';
import { drag, expect, home, saved, type Locator, type Page } from './studio';

/** What the tests of the mastering page share: finished songs as files, the way to the page, and ears for its output. */

export const RATE = 44100;
export interface SongShape {
  seconds?: number;
  /** strength of the hi-hats and of the edge of the chords */
  bright?: number;
  /** strength of kick and bass */
  low?: number;
  /** level of the finished sum */
  gain?: number;
}
/** a finished song in stereo that repeats itself every two seconds: kick, snare, hi-hats, bass, chords on both sides, a lead */
export function songFile({ seconds = 12, bright = 1, low = 1, gain = 0.7 }: SongShape = {}): Buffer {
  const n = Math.round(seconds * RATE);
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 4, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 4, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 4, 40);
  const bar = RATE * 2;
  let seed = 7;
  const noise = Float64Array.from({ length: bar }, () => {
    seed = (seed * 48271) % 2147483647;
    return (seed / 2147483647) * 2 - 1;
  });
  const wave = (hz: number, t: number, k: number): number =>
    Math.sin(2 * Math.PI * hz * t) + k * 0.4 * Math.sin(4 * Math.PI * hz * t) + k * 0.25 * Math.sin(6 * Math.PI * hz * t);
  for (let i = 0; i < n; i++) {
    const at = i % bar;
    const t = at / RATE;
    const beat = t % 0.5;
    const eighth = t % 0.25;
    const hiss = noise[at] - noise[(at + 1) % bar];
    const kick = 0.42 * low * Math.sin(2 * Math.PI * (48 * beat + 2.4 * (1 - Math.exp(-beat * 28)))) * Math.exp(-beat * 9);
    const snare = Math.floor(t * 2) % 2 ? 0.13 * noise[at] * Math.exp(-beat * 22) : 0;
    const hat = 0.035 * bright * hiss * Math.exp(-eighth * 45);
    const bass = 0.12 * low * wave(t < 1 ? 110 : 98, t, 0.6) * Math.min(1, eighth * 200) * Math.exp(-eighth * 5);
    const lead = 0.07 * wave(t < 1 ? 659 : 587, t, 0.7 * bright) * Math.min(1, beat * 60) * Math.exp(-beat * 3);
    const middle = kick + snare + hat + bass + lead;
    const left = 0.055 * (wave(220, t, bright) + wave(329.5, t, bright));
    const right = 0.055 * (wave(277, t, bright) + wave(440, t, bright));
    for (const [k, x] of [middle + left + right * 0.3, middle + right + left * 0.3].entries())
      b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, x * gain))), 44 + i * 4 + k * 2);
  }
  return b;
}

/** a file, measured by ffmpeg after EBU R128 */
export function r128(file: string): { lufs: number; lra: number; peak: number } {
  // the report is written to stderr
  const t = execFileSync('sh', [
    '-c',
    'ffmpeg -hide_banner -nostats -i "$0" -af ebur128=peak=true:framelog=quiet -f null - 2>&1',
    file,
  ]).toString();
  const get = (r: RegExp): number => Number(r.exec(t.slice(t.lastIndexOf('Summary:')))![1]);
  return { lufs: get(/I:\s+(-?[\d.]+) LUFS/), lra: get(/LRA:\s+(-?[\d.]+) LU/), peak: get(/Peak:\s+(-?[\d.]+) dBFS/) };
}

export const DEVICES = [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['tablet', { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
] as const;
export const isPhone = (page: Page): boolean => page.viewportSize()!.width < 640;

export const ready = (page: Page): Promise<void> =>
  expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled({ timeout: 40_000 });
/** a file from the device opens in the mastering page */
export async function masterFile(page: Page, name: string, buffer: Buffer): Promise<void> {
  await home(page);
  const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^Mastering ไฟล์เพลง/ }).click()]);
  await f.setFiles({ name, mimeType: 'audio/wav', buffer });
  await page.waitForURL(/#master-/, { timeout: 15_000 });
  await ready(page);
}
export const mastering = async (page: Page): Promise<Mastering> => (await saved(page)).mastering!;

export type Part = 'EQ' | 'Processing' | 'Reference' | 'ไฟล์ Master';
/** one of the parts with the finer settings: beside the presets, or in a sheet of its own on a phone */
export async function part(page: Page, name: Part): Promise<Locator> {
  if (!isPhone(page)) {
    await page.getByRole('radiogroup', { name: 'ส่วนที่ปรับละเอียด' }).getByRole('radio', { name }).click();
    return page.locator('[data-focus]');
  }
  await close(page);
  if (name === 'EQ') await page.getByRole('button', { name: 'EQ', exact: true }).click();
  else if (name === 'Reference') await page.getByRole('button', { name: 'เปิด Reference Matching' }).click();
  else await page.getByRole('button', { name: name === 'Processing' ? /^Processing Chain/ : /^ไฟล์ Master/ }).click();
  const sheet = page.getByRole('dialog', { name });
  await expect(sheet).toBeVisible();
  return sheet;
}
/** puts the sheet away, where there is one */
export async function close(page: Page): Promise<void> {
  if (!(await page.getByRole('dialog').count())) return;
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}
/** the buttons for playing lie in the sheet too while one is open */
export const button = (page: Page, name: string | RegExp): Locator =>
  page.getByRole('button', { name, exact: typeof name === 'string' }).last();
export async function play(page: Page): Promise<void> {
  if (await page.getByRole('button', { name: 'หยุดชั่วคราว' }).count()) return;
  await button(page, 'เล่น').click();
  await expect(button(page, 'หยุดชั่วคราว')).toBeVisible();
}
export async function pause(page: Page): Promise<void> {
  if (await page.getByRole('button', { name: 'หยุดชั่วคราว' }).count()) await button(page, 'หยุดชั่วคราว').click();
}
export const hear = (page: Page, which: 'Original' | 'Mastered'): Promise<void> =>
  page.getByRole('radiogroup', { name: 'เทียบเสียงก่อนและหลัง Mastering' }).last().getByRole('radio', { name: which, exact: true }).click();
export async function equalLoudness(page: Page, on: boolean): Promise<void> {
  await page.getByRole('button', { name: 'การฟัง' }).click();
  const s = page.getByRole('switch', { name: /^เทียบที่ความดังเท่ากัน/ });
  if ((await s.getAttribute('aria-checked')) !== String(on)) await s.click();
  await page.keyboard.press('Escape');
}

export const BANDS = [
  [30, 90],
  [90, 250],
  [250, 700],
  [700, 2000],
  [2000, 5000],
  [5000, 9000],
  [9000, 16000],
] as const;
/** what the page plays for two seconds, the length of one round of the song: level of each band in dB; call `tapOutput` first */
export const listen = (page: Page, seconds = 2): Promise<number[]> =>
  page.evaluate(
    async ([bands, ms]) => {
      const taps = (window as unknown as { taps: Map<AudioContext, { sides: AnalyserNode[] }> }).taps;
      const sum = bands.map(() => 1e-20);
      let frames = 0;
      const until = performance.now() + ms;
      while (performance.now() < until) {
        for (const { sides } of taps.values())
          for (const node of sides) {
            node.smoothingTimeConstant = 0;
            const d = new Float32Array(node.frequencyBinCount);
            node.getFloatFrequencyData(d);
            const bin = node.context.sampleRate / node.fftSize;
            bands.forEach(([from, to], i) => {
              for (let k = Math.ceil(from / bin); k < to / bin; k++) if (d[k] > -200) sum[i] += 10 ** (d[k] / 10);
            });
          }
        frames++;
        await new Promise((r) => setTimeout(r, 50));
      }
      return sum.map((s) => 10 * Math.log10(s / frames));
    },
    [BANDS, seconds * 1000] as const,
  );
export const loud = (bands: number[]): number => 10 * Math.log10(bands.reduce((s, v) => s + 10 ** (v / 10), 0));
/** the greatest difference of two sounds in one band; `tone` leaves out that one of them is louder */
export function apart(a: number[], b: number[], tone = false): number {
  const d = a.map((v, i) => v - b[i]);
  const mean = tone ? d.reduce((s, v) => s + v, 0) / d.length : 0;
  return Math.max(...d.map((v) => Math.abs(v - mean)));
}
/** how far the tone of one sound is from that of another, dB */
export function distance(a: number[], b: number[]): number {
  const d = a.map((v, i) => v - b[i]);
  const mean = d.reduce((s, v) => s + v, 0) / d.length;
  return Math.sqrt(d.reduce((s, v) => s + (v - mean) ** 2, 0) / d.length);
}

/** drags with a finger where the screen is made for one: the page must not scroll away under it */
export async function finger(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  if (!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) return drag(page, from, to);
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await send('touchStart', from);
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 });
    await page.waitForTimeout(16);
  }
  await send('touchEnd');
  await cdp.detach();
}

/** a song with something of everything in its mastering: applied and changed since, a reference, a file; the function puts it back */
export async function masteredSong(page: Page): Promise<() => Promise<void>> {
  await masterFile(page, 'ตรวจปุ่ม.wav', songFile({ seconds: 4 }));
  const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'เพิ่มเพลงอ้างอิง' }).first().click()]);
  await f.setFiles({ name: 'อ้างอิง.wav', mimeType: 'audio/wav', buffer: songFile({ seconds: 4, bright: 2 }) });
  await expect(page.getByRole('heading', { name: 'อ้างอิง', exact: true })).toBeVisible({ timeout: 20_000 });
  await close(page);
  for (const [way, go] of [
    [/^ใช้กับเพลงนี้/, 'Apply กับเพลงนี้'],
    [/^สร้างไฟล์ Master/, 'สร้างไฟล์'],
  ] as const) {
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('radio', { name: way }).click();
    await page.getByRole('button', { name: go, exact: true }).click();
    await page.getByRole('button', { name: 'ปรับต่อ' }).click({ timeout: 40_000 });
  }
  await page.getByRole('radiogroup', { name: 'Mastering Preset' }).getByRole('radio', { name: 'Clarity' }).click();
  await saved(page);
  const keep = await dump(page);
  const settings = await page.evaluate(() => ({ ...localStorage }));
  const address = page.url();
  return async () => {
    await page.goto(address.replace(/#.*/, 'licenses.txt'));
    await restore(page, keep);
    await page.evaluate((x) => {
      localStorage.clear();
      for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v);
    }, settings);
    await page.goto(address);
    await ready(page);
    await expect(page.locator('[aria-busy]')).toHaveAttribute('aria-busy', 'false', { timeout: 20_000 });
  };
}
