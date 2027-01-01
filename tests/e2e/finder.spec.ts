import { expect, heard, home, newSong, saved, silent, tapOutput, test, trackHead, type Locator, type Page } from './studio';

/** Every instrument and sound is a few letters away, from every page and without the mouse. */

const field = (page: Page): Locator => page.getByRole('combobox', { name: 'ค้นหาเครื่องดนตรีทั้งหมด' });
const found = (page: Page): Locator => page.getByRole('listbox', { name: 'เครื่องดนตรีที่พบ' }).getByRole('option');
const shown = (page: Page): Promise<unknown> => expect(page.getByRole('group', { name: 'เพลงที่เปิดอยู่' })).toBeVisible({ timeout: 15_000 });

test('from the start page with the keyboard alone: a sound is found, opened and heard', async ({ page }) => {
  await tapOutput(page);
  await home(page);
  await page.keyboard.press('Control+k');
  await expect(field(page)).toBeFocused();
  await expect(found(page)).toHaveCount(7);
  await page.keyboard.type('แซก');
  await expect(found(page).first()).toContainText('Alto Sax');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#keys$/);
  await shown(page);
  await expect(field(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Alto Sax' }).first()).toBeVisible();
  await silent(page, 'typing in the search played nothing');
  await page.waitForTimeout(400); // a hand needs that long to get from Enter to the keys
  await page.keyboard.down('a');
  await heard(page, 'the sound that was found');
  await page.keyboard.up('a');

  // the arrows choose, Escape leaves everything as it was
  await page.keyboard.press('Control+k');
  await page.keyboard.type('bass');
  await expect(found(page).first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(found(page).nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(found(page).last()).toHaveAttribute('aria-selected', 'true');
  await expect(found(page).last()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect(page).toHaveURL(/#keys$/);

  // the wrong layout of the keyboard, and nothing at all
  await page.keyboard.press('Control+k');
  await field(page).fill('แำสสน');
  await expect(found(page).first()).toContainText('Cello');
  // what is typed can be read
  const [ink, ground] = await field(page).evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
  expect(ink).not.toBe(ground);
  expect(await field(page).evaluate((e) => getComputedStyle(e).color === getComputedStyle(document.body).color)).toBe(true);
  await field(page).fill('zzzz');
  await expect(found(page)).toHaveCount(0);
  await expect(page.getByText(/^ไม่พบเครื่องดนตรีที่ตรงกับ/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeVisible();
});

test('in the studio what was found becomes a track', async ({ page }) => {
  await newSong(page);
  await page.getByRole('button', { name: 'เพิ่มแทร็ก' }).click();
  await page.getByRole('menuitem', { name: /^ค้นหาเครื่องดนตรี/ }).click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('violin');
  await page.keyboard.press('Enter');
  await expect(trackHead(page, 'Violin')).toBeVisible();
  await page.getByRole('toolbar', { name: 'เครื่องมือตัดต่อ' }).getByRole('button', { name: 'ค้นหาเครื่องดนตรี' }).click();
  await field(page).fill('jazz brush');
  await found(page).first().click();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('อัดไวโอลิน');
  await page.keyboard.press('Enter');
  const { tracks } = await saved(page);
  expect(tracks.map((t) => [t.type, t.live ?? t.instrument?.presetId])).toEqual([
    ['instrument', 'violin'],
    ['drum', 'kit-jazz'],
    ['audio', 'violin'],
  ]);
  const id = page.url().split('#studio-')[1];

  // on a page a sound that the song has leads to its track; another one goes into that track, which is said and can be taken back
  await page.goto('./#keys');
  await shown(page);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('violin');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'แทร็กที่เล่น: Violin' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('cello');
  await page.keyboard.press('Enter');
  const note = page.getByText('เปลี่ยนเสียงของแทร็ก “Violin” เป็น Cello');
  await expect(note).toBeVisible();
  await page.getByRole('button', { name: 'เลิกทำ', exact: true }).click();
  await page.goto(`./#studio-${id}`);
  expect((await saved(page)).tracks[0].instrument?.presetId).toBe('violin');
});

for (const [name, width, height, touch] of [
  ['small desktop', 1024, 700, false],
  ['tablet', 820, 1180, true],
  ['phone', 360, 740, true],
] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    test('the button is in the header, and the results fit', async ({ page }) => {
      await home(page);
      for (const hash of ['projects', 'guitar', 'library']) {
        await page.goto(`./#${hash}`);
        const button = page.getByRole('banner').getByRole('button', { name: 'ค้นหาเครื่องดนตรี' });
        await expect(button).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('banner').getByRole('button', { name: 'ตั้งค่า' })).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), hash).toBeLessThanOrEqual(0);
      }
      await page.getByRole('banner').getByRole('button', { name: 'ค้นหาเครื่องดนตรี' }).click();
      await field(page).fill('อัดกีตาร์');
      const b = (await field(page).boundingBox())!;
      expect(b.y).toBeLessThan(height / 2);
      await found(page).first().click();
      await expect(page).toHaveURL(/#guitar$/);
      await expect(page.getByRole('region', { name: 'Tuner ของแทร็กนี้' })).toBeVisible();
    });
  });
