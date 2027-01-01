import { clips, expect, heard, home, newSong, saved, silent, tapOutput, test, type MidiClip, type Page } from './studio';

/** The computer keyboard can be laid over the notes in four ways. */

const layouts = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
  await page.getByRole('button', { name: 'เลือกผังปุ่มคีย์บอร์ด' }).click();
  await page.getByRole('radiogroup', { name: 'ผังปุ่ม', exact: true }).getByRole('radio', { name }).click();
};
const down = (page: Page): Promise<number[]> =>
  page.locator('[data-key][data-down]').evaluateAll((l) => l.map((e) => Number((e as HTMLElement).dataset.key)).sort((a, b) => a - b));
const plays = async (page: Page, key: string, notes: number[]): Promise<void> => {
  await page.keyboard.down(key);
  await expect.poll(() => down(page), { message: key }).toEqual(notes);
  await page.keyboard.up(key);
  await expect.poll(() => down(page), { message: `${key} let go` }).toEqual([]);
};

test('two hands, the notes of the key, and whole chords; octaves and the old keys stay within reach', async ({ page }) => {
  await tapOutput(page);
  await home(page);
  await page.goto('./#keys');
  await expect(page.locator('[data-key]').first()).toBeVisible({ timeout: 15_000 });
  await plays(page, 'KeyA', [60]);

  await layouts(page, 'เปียโน 2 มือ');
  // tried in the window itself
  await silent(page, 'before');
  await page.keyboard.down('KeyR');
  await heard(page, 'the key in the window');
  await page.keyboard.up('KeyR');
  await page.getByRole('button', { name: 'Z เล่น C3' }).click();
  await page.keyboard.press('Escape');
  for (const [k, n] of [
    ['KeyZ', 48],
    ['KeyC', 52],
    ['KeyV', 53],
    ['KeyQ', 60],
    ['KeyR', 65],
    ['Digit2', 61],
    ['BracketRight', 79],
  ] as const)
    await plays(page, k, [n]);
  await expect(page.locator('[data-key="48"]')).toContainText('Z');
  await page.keyboard.press('ArrowUp');
  await plays(page, 'KeyZ', [60]);
  await page.keyboard.press('ArrowDown');

  await layouts(page, 'คอร์ด + ทำนอง');
  await page.keyboard.press('Escape');
  await plays(page, 'KeyZ', [48, 52, 55]);
  await plays(page, 'KeyB', [55, 59, 62]);
  await plays(page, 'Digit1', [48, 52, 55, 59]);
  await plays(page, 'KeyS', [62]);

  await layouts(page, 'ตามคีย์เพลง');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('[data-key]').first()).toBeVisible({ timeout: 15_000 });
  await plays(page, 'KeyD', [64]);
  await plays(page, 'KeyX', [50]);
  // drums keep the keys they had
  await page.goto('./#drums');
  await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
  await expect(page.getByRole('button', { name: 'เลือกผังปุ่มคีย์บอร์ด' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('./#keys');
  await layouts(page, 'แถวเดียว');
  await page.keyboard.press('Escape');
  await plays(page, 'KeyW', [61]);
  await page.keyboard.press('KeyX');
  await plays(page, 'KeyA', [72]);
});

test('in the key of a song, and recorded as it was played', async ({ page }) => {
  await newSong(page, { key: 'D' });
  await page.goto('./#keys');
  await expect(page.locator('[data-key]').first()).toBeVisible({ timeout: 15_000 });
  await layouts(page, 'คอร์ด + ทำนอง');
  await expect(page.getByRole('button', { name: 'Z เล่น D', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.setItem('sonora.settings', JSON.stringify({ keyLayout: 'chords', countInBars: 0 })));
  await page.reload();
  await expect(page.locator('[data-key]').first()).toBeVisible({ timeout: 15_000 });
  // the song is open again
  await expect(page.getByRole('button', { name: /^เปิด .* ใน Studio$/ })).toBeVisible();
  await page.keyboard.press('Shift+KeyR');
  const stop = page.getByRole('button', { name: 'หยุดบันทึก' }).first();
  await expect(stop).toBeVisible();
  await page.waitForTimeout(300);
  await page.keyboard.down('KeyZ');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyZ');
  await stop.click();
  await page.getByRole('button', { name: /^เปิด .* ใน Studio$/ }).click();
  await expect(clips(page)).toHaveCount(1);
  const notes = ((await saved(page)).tracks[0].clips[0] as MidiClip).notes.map((n) => n.pitch).sort((a, b) => a - b);
  expect(notes).toEqual([50, 54, 57]);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the keys of the map fit and play under a finger', async ({ page }) => {
    await tapOutput(page);
    await home(page);
    await page.goto('./#guitar');
    await layouts(page, 'คอร์ด + ทำนอง');
    const map = page.getByRole('group', { name: 'ปุ่มที่ใช้เล่น' });
    for (const k of await map.getByRole('button').all()) {
      const b = (await k.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(390);
      expect(b.y + b.height).toBeLessThanOrEqual(844);
      expect(b.height).toBeGreaterThanOrEqual(44);
    }
    await silent(page, 'before');
    const b = (await map.getByRole('button', { name: /^Z เล่น/ }).boundingBox())!;
    await page.mouse.move(b.x + 5, b.y + 5);
    await page.mouse.down();
    await heard(page, 'a chord');
    await page.mouse.up();
  });
});
