import type { Setlist, Song } from '../../src/model/songs';
import type { UserPreset } from '../../src/model/userPresets';
import { expect, type Page } from './studio';

/** everything in one of the lists the browser keeps */
export const all = <T>(page: Page, store: 'songs' | 'setlists' | 'presets' | 'projects'): Promise<T[]> =>
  page.evaluate(
    (s) =>
      new Promise<T[]>((ok, no) => {
        const r = indexedDB.open('sonora-studio');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const q = r.result.transaction(s).objectStore(s).getAll();
          q.onsuccess = () => {
            r.result.close();
            ok(q.result as T[]);
          };
          q.onerror = () => no(q.error);
        };
      }),
    store,
  );
export const songs = (page: Page): Promise<Song[]> => all<Song>(page, 'songs');
export const setlists = (page: Page): Promise<Setlist[]> => all<Setlist>(page, 'setlists');
export const presets = (page: Page): Promise<UserPreset[]> => all<UserPreset>(page, 'presets');

export async function addSong(page: Page, title: string, o: { artist?: string; from?: string } = {}): Promise<string> {
  await page.goto('./#songs');
  await expect(page.getByRole('heading', { name: 'คลังเพลง', level: 1 })).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole('button', { name: /^เพิ่มเพลง/ })
    .first()
    .click();
  const form = page.getByRole('form', { name: 'เพิ่มเพลง' });
  await form.getByLabel('ชื่อเพลง').fill(title);
  if (o.artist) await form.getByLabel('ศิลปิน').fill(o.artist);
  if (o.from) await form.getByRole('combobox', { name: 'โครงสร้างเพลง' }).selectOption(o.from);
  await form.getByRole('button', { name: 'เพิ่มเพลง', exact: true }).click();
  await page.waitForURL(/#song-/);
  await expect(page.getByLabel('ชื่อเพลง', { exact: true })).toHaveValue(title);
  return page.url().split('#song-')[1];
}
export async function addSetlist(page: Page, name: string, titles: string[], occasion?: string): Promise<string> {
  await page.goto('./#setlists');
  await expect(page.getByRole('heading', { name: 'เซตลิสต์', level: 1 })).toBeVisible({ timeout: 15_000 });
  const form = page.getByRole('form', { name: 'สร้างเซตลิสต์' });
  await expect(form.or(page.getByRole('button', { name: /^สร้างเซตลิสต์/ })).first()).toBeVisible();
  if (!(await form.count())) await page.getByRole('button', { name: /^สร้างเซตลิสต์/ }).click();
  await form.getByLabel('ชื่อเซตลิสต์').fill(name);
  if (occasion) await form.getByRole('radio', { name: occasion }).click();
  await form.getByRole('button', { name: 'สร้างเซตลิสต์', exact: true }).click();
  await page.waitForURL(/#setlist-/);
  for (const t of titles) await page.getByRole('button', { name: `เพิ่ม ${t}`, exact: true }).click();
  await expect(rows(page)).toHaveCount(titles.length);
  return page.url().split('#setlist-')[1];
}
export const rows = (page: Page) => page.getByRole('list', { name: 'ลำดับเพลง' }).locator('[data-row]');
export const order = (page: Page): Promise<string[]> => rows(page).locator('a').allTextContents();

/** a short WAV file with one tone in it */
export function wav(seconds: number, hz: number, rate = 44100): Buffer {
  const n = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return b;
}
/** two quarter notes, C and E */
export function midiFile(): Buffer {
  const track = [
    [0, 0x90, 60, 100],
    [96, 0x80, 60, 0],
    [0, 0x90, 64, 100],
    [96, 0x80, 64, 0],
    [0, 0xff, 0x2f, 0],
  ].flat();
  return Buffer.from([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track]);
}

/** a MIDI keyboard with wheels and pads, played from the test, and a synth that keeps what it is sent; call before the page is opened */
export async function plugController(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const input = {
      id: 'k',
      name: 'Test Controller',
      state: 'connected',
      type: 'input',
      onmidimessage: null as null | ((e: unknown) => void),
    };
    const sent: number[][] = [];
    const output = { id: 'o', name: 'Test Synth', state: 'connected', type: 'output', send: (d: Iterable<number>) => sent.push([...d]) };
    (window as unknown as { sent: number[][] }).sent = sent;
    const access = { inputs: new Map([['k', input]]), outputs: new Map([['o', output]]), onstatechange: null, sysexEnabled: false };
    Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
    (window as unknown as { midi: (...d: number[]) => void }).midi = (...d) =>
      input.onmidimessage?.({ data: new Uint8Array(d), timeStamp: performance.now() });
  });
}
export const midi = (page: Page, ...d: number[]): Promise<void> =>
  page.evaluate((x) => (window as unknown as { midi: (...d: number[]) => void }).midi(...x), d);

/** every message that went out to the synth */
export const sentMidi = (page: Page): Promise<number[][]> => page.evaluate(() => (window as unknown as { sent: number[][] }).sent);

type Lists = Record<string, unknown[]>;
/** the lists of songs, setlists, presets and projects, to put them back later */
export const dump = async (page: Page): Promise<Lists> =>
  Object.fromEntries(
    await Promise.all((['songs', 'setlists', 'presets', 'projects'] as const).map(async (s) => [s, await all<unknown>(page, s)] as const)),
  );
/** call this while the app itself is closed */
export const restore = (page: Page, lists: Lists): Promise<void> =>
  page.evaluate(
    (x) =>
      new Promise<void>((ok, no) => {
        const r = indexedDB.open('sonora-studio');
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const t = r.result.transaction(Object.keys(x), 'readwrite');
          for (const [name, items] of Object.entries(x)) {
            const s = t.objectStore(name);
            s.clear();
            for (const i of items) s.put(i);
          }
          t.oncomplete = () => {
            r.result.close();
            ok();
          };
          t.onerror = () => no(t.error);
        };
      }),
    lists,
  );
