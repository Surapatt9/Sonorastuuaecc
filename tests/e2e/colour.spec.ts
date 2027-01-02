import { masterFile, songFile } from './master';
import { addTrack, expect, home, newSong, panel, test, trackHead, type Locator, type Page } from './studio';

/** One colour for each family of instruments, the same wherever that family appears, on surfaces that are the same neutral grey
 *  on every page, and text that stays readable on all of them. */

/** the signal colour where an element stands, as the browser paints it */
const signal = (at: Locator, name = 'accent'): Promise<string> =>
  at.evaluate((el, n) => {
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
    g.fillStyle = getComputedStyle(el).getPropertyValue(`--color-${n}`);
    g.fillRect(0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)].join();
  }, name);
const show = async (page: Page, hash: string): Promise<Locator> => {
  await page.evaluate((h) => (location.hash = h), hash);
  await expect(page.locator('header').first()).toBeVisible();
  return page.locator('html');
};

test('every instrument has a colour of its own, and leaves nothing of it behind', async ({ page }) => {
  await home(page);
  const brand = await signal(page.locator('html'));
  const grey = await signal(page.locator('html'), 'panel');
  const levels = grey.split(',').map(Number);
  expect(Math.max(...levels) - Math.min(...levels), 'the panels are neutral').toBeLessThanOrEqual(4);
  const seen = new Map<string, string>();
  for (const hash of ['keys', 'glass', 'synth', 'pad', 'drums', 'bass', 'guitar', 'songs', 'setlists']) {
    const root = await show(page, hash);
    await expect(root).toHaveAttribute('data-tone', /./);
    await expect.poll(() => signal(root)).not.toBe([...seen.values()].at(-1) ?? brand);
    seen.set(hash, await signal(root));
    expect(await signal(root, 'panel'), hash).toBe(grey);
  }
  expect(new Set([...seen.values(), brand]).size).toBe(10);
  // the menu shows the colours of the pages it leads to
  await page.getByRole('button', { name: 'เครื่องดนตรี', exact: true }).click();
  for (const [name, hash] of [
    ['กลอง', 'drums'],
    ['เบส', 'bass'],
    ['Synth', 'synth'],
  ])
    expect(await signal(page.getByRole('menuitem', { name, exact: true }).locator('svg')), name).toBe(seen.get(hash));
  await page.keyboard.press('Escape');
  // the library changes with the family that is looked at
  await show(page, 'library');
  await page.getByRole('navigation', { name: 'หมวดของคลัง' }).getByRole('button', { name: /^เบส/ }).click();
  await expect.poll(() => signal(page.locator('html'))).toBe(seen.get('bass'));
  await newSong(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-tone');
  expect(await signal(page.locator('html'))).toBe(brand);
});

test('a track and its panels share one colour, also after it was changed', async ({ page }) => {
  await newSong(page);
  await addTrack(page, 'Drum Track', 'Acoustic Studio Kit');
  await addTrack(page, 'Bass Track', 'Finger Bass');
  const head = trackHead(page, 'Finger Bass');
  const box = await panel(page, 'เครื่องดนตรี');
  const green = await signal(head);
  expect(await signal(box)).toBe(green);
  await head.getByRole('button', { name: /^เมนูของ/ }).click();
  await page.getByRole('menuitem', { name: 'สีแทร็ก' }).click();
  await page.getByRole('menuitemradio', { name: 'สีที่ 10', exact: true }).click();
  await expect.poll(() => signal(head)).toBe('181,144,238');
  expect(await signal(box)).toBe('181,144,238');
  // kick, snare and hi-hat are told apart by colour, on the pads and in the steps
  await trackHead(page, 'Acoustic Studio Kit').click({ position: { x: 60, y: 8 } });
  await panel(page, 'เครื่องดนตรี');
  await page.getByRole('radio', { name: 'Drum Pad' }).click();
  const pads = await Promise.all([36, 38, 42, 45, 49].map((n) => signal(page.locator(`[data-key="${n}"]`).first(), 'accent-low')));
  expect(new Set(pads).size).toBe(5);
});

test('eight presets have eight colours, and the dark of the mastering page stays there', async ({ page }) => {
  await masterFile(page, 'เพลง.wav', songFile({ seconds: 3 }));
  const base = await signal(page.locator('html'), 'base');
  const tiles = page.getByRole('radiogroup', { name: 'Mastering Preset' }).getByRole('radio');
  await expect(tiles).toHaveCount(8);
  const seen = new Set<string>();
  for (const t of await tiles.all()) seen.add(await signal(t));
  expect(seen.size).toBe(8);
  await tiles.nth(1).click();
  expect(await signal(page.getByRole('region', { name: 'Intensity' }))).toBe(await signal(tiles.nth(1)));
  await home(page);
  await expect.poll(() => signal(page.locator('html'), 'base')).not.toBe(base);
  await expect(page.locator('html')).not.toHaveAttribute('data-night');
});

test('text is readable on every colour', async ({ page }) => {
  await home(page);
  const low = await page.evaluate(() => {
    const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!;
    const light = (el: Element, name: string): number => {
      g.fillStyle = getComputedStyle(el).getPropertyValue(`--color-${name}`);
      g.fillRect(0, 0, 1, 1);
      const [r, gr, b] = [...g.getImageData(0, 0, 1, 1).data].map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    };
    const out: string[] = [];
    const tones = ['brand', 'keys', 'glass', 'drums', 'bass', 'guitar', 'synth', 'pad', 'pro', 'strings', 'more', 'voice', 'fire'];
    const tracks = [
      '#ee8a7c',
      '#e79a55',
      '#d3ac3d',
      '#a9ba4f',
      '#6fc47c',
      '#3fc7a8',
      '#3dbfd0',
      '#62b0ee',
      '#8f9ff5',
      '#b590ee',
      '#d986d3',
      '#ea82a8',
    ];
    // the last round is for the mastering page, where the surfaces are black
    for (const [t, night] of [...[...tones, ...tracks].map((x) => [x, false] as const), ...tones.map((x) => [x, true] as const)]) {
      const room = document.body.appendChild(document.createElement('div'));
      if (night) room.dataset.night = '';
      const el = room.appendChild(document.createElement('div'));
      if (t.startsWith('#')) {
        el.dataset.tone = 'track';
        el.style.setProperty('--track', t);
      } else {
        el.dataset.tone = t;
      }
      for (const [text, on] of [
        ['accent-high', 'accent-low'],
        ['ink', 'accent-low'],
        ['dim', 'accent-low'],
        ['accent', 'accent-low'],
        ['on-accent', 'accent'],
        ['accent', 'panel'],
        ['dim', 'panel'],
        ['faint', 'panel'],
        ['dim', 'control'],
        ['on-key', 'key'],
        ['ink', 'rec'],
        ['rec-high', 'rec-low'],
      ]) {
        const [a, b] = [light(el, text), light(el, on)];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (!(ratio >= 4.5)) out.push(`${t}${night ? ' at night' : ''}: ${text} on ${on} ${ratio.toFixed(2)}`);
      }
      room.remove();
    }
    return out;
  });
  expect(low).toEqual([]);
});
