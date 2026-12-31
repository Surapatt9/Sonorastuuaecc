import { clips, expect, home, inOptions, newSong, test, type Page } from './studio';

/** What is not needed all the time is one press away: nothing of it may be lost, and what is always in view has to fit in its row. */

const setting = <T>(page: Page, key: string): Promise<T> =>
  page.evaluate((k) => JSON.parse(localStorage.getItem('sonora.settings') ?? '{}')[k] as T, key);
const open = async (page: Page, hash: string): Promise<void> => {
  await page.goto(`./#${hash}`);
  await expect(page.getByRole('group', { name: 'เพลงที่เปิดอยู่' })).toBeVisible({ timeout: 15_000 });
};

for (const [name, width, height, touch] of [
  ['desktop', 1440, 900, false],
  ['tablet', 820, 1180, true],
  ['phone', 390, 844, true],
] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: touch, isMobile: touch });

    test('every choice about playing does what it says', async ({ page }) => {
      await home(page);
      for (const hash of ['keys', 'glass', 'synth', 'pad', 'bass', 'guitar', 'drums']) {
        await page.evaluate(() => localStorage.removeItem('sonora.settings'));
        await open(page, hash);
        await page.reload();
        await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
        const box = page.getByRole('dialog');
        const b = (await box.boundingBox())!;
        expect(b.x, hash).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, hash).toBeLessThanOrEqual(width);
        expect(b.y, hash).toBeGreaterThanOrEqual(0);
        await box.getByLabel(/^Velocity ของ/).fill('64');
        expect(await setting(page, 'typingVelocity'), hash).toBe(64);
        await box.getByRole('switch', { name: /^ดังเท่ากัน/ }).click();
        expect(await setting(page, 'evenTouch'), hash).toBe(true);
        if (hash !== 'drums') {
          await box.getByRole('button', { name: 'ลด Transpose ครึ่งเสียง' }).click();
          expect(await setting(page, 'transpose'), hash).toBe(-1);
          await box.getByRole('button', { name: /^Transpose/ }).click();
          expect(await setting(page, 'transpose'), hash).toBe(0);
          await box.getByLabel('ความยาวโน้ต').selectOption('0.5');
          expect(await setting(page, 'noteLength'), hash).toBe(0.5);
        }
        if (hash === 'bass' || hash === 'guitar') {
          await box.getByRole('radio', { name: 'ซ่อน' }).click();
          expect(await setting(page, 'neckNames')).toBe('off');
          await box.getByRole('radio', { name: '7', exact: true }).click();
          expect(await setting(page, 'neckFrets')).toBe(7);
          await box.getByRole('switch', { name: /^Slide/ }).click();
          expect(await setting(page, 'slide')).toBe(false);
        }
        if (hash !== 'synth') {
          const volume = box.getByLabel('Volume ของเครื่องดนตรี');
          const was = await volume.inputValue();
          await volume.fill('-12');
          expect(was, hash).not.toBe('-12');
          await expect(volume).toHaveValue('-12');
        }
        await expect(box.getByRole('button', { name: 'MIDI Out' })).toBeVisible();
        if (!touch) await expect(box.getByRole('button', { name: 'กำหนดปุ่ม' })).toHaveCount(hash === 'synth' ? 0 : 1);
        await page.keyboard.press('Escape');
        await expect(box).toHaveCount(0);
      }
    });

    test('the bars keep to their rows, with a song and without one', async ({ page }) => {
      const tall = async (hash: string): Promise<number> => {
        await open(page, hash);
        const surface = page.locator('[data-key], [data-at]').first();
        await expect(surface).toBeVisible({ timeout: 15_000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), hash).toBeLessThanOrEqual(0);
        const row = page.getByRole('button', { name: 'ตัวเลือกการเล่น' });
        const next =
          hash === 'drums'
            ? page.getByRole('switch', { name: 'เล่นด้วยคีย์บอร์ดคอม' })
            : page.getByRole('button', { name: 'Sustain', exact: true });
        if (await next.isVisible()) {
          const [a, b] = [(await row.boundingBox())!, (await next.boundingBox())!];
          expect(Math.abs(a.y + a.height / 2 - b.y - b.height / 2), `${hash}: one row`).toBeLessThanOrEqual(2);
        }
        return (await page.getByRole('group', { name: 'เพลงที่เปิดอยู่' }).boundingBox())!.height;
      };
      await home(page);
      for (const hash of ['keys', 'glass', 'synth', 'pad', 'bass', 'guitar', 'drums'])
        expect(await tall(hash), hash).toBeLessThanOrEqual(56);
      await newSong(page, { name: 'เพลงที่มีชื่อยาวกว่าปกติมากพอที่จะล้น', starter: 'วงดนตรี' });
      for (const hash of ['keys', 'pad', 'bass', 'guitar', 'drums'])
        expect(await tall(hash), hash).toBeLessThanOrEqual(name === 'phone' ? 104 : 56);
    });
  });

test('further knobs come at a press and stay for the next visit', async ({ page }) => {
  await home(page);
  await open(page, 'guitar');
  const knobs = page.getByRole('group', { name: 'ปรับเสียง' });
  const glide = knobs.getByRole('slider', { name: 'Glide' });
  await expect(knobs.getByRole('slider', { name: 'Delay' })).toBeVisible();
  await expect(glide).toHaveCount(0);
  await knobs.getByRole('button', { name: /^ปุ่มปรับเสียงเพิ่มเติม/ }).click();
  await expect(glide).toBeVisible();
  await page.reload();
  await expect(glide).toBeVisible({ timeout: 15_000 });
  await knobs.getByRole('button', { name: 'ย่อปุ่มปรับเสียง' }).click();
  await expect(glide).toHaveCount(0);
});

test('Sustain is held while the choices are opened and closed', async ({ page }) => {
  await home(page);
  await open(page, 'keys');
  const pedal = page.getByRole('button', { name: 'Sustain', exact: true });
  await pedal.click();
  await expect(pedal).toHaveAttribute('aria-pressed', 'true');
  await inOptions(page, async () => {});
  await expect(pedal).toHaveAttribute('aria-pressed', 'true');
});

test('the tools for clips come with a chosen clip, and the view and the settings are in one menu', async ({ page }) => {
  await newSong(page, { starter: 'บีต' });
  const bar = page.getByRole('toolbar', { name: 'เครื่องมือตัดต่อ' });
  await expect(bar.getByRole('button', { name: 'ลบคลิป' })).toHaveCount(0);
  await clips(page).first().click();
  for (const n of ['ตัด', 'คัดลอก', 'ทำซ้ำต่อท้าย', 'วนซ้ำคลิป', 'ลบคลิป'])
    await expect(bar.getByRole('button', { name: n, exact: true })).toBeEnabled();
  await expect(bar.getByRole('button', { name: 'วางที่ตำแหน่งเล่น' })).toHaveCount(0);
  await bar.getByRole('button', { name: 'คัดลอก', exact: true }).click();
  await bar.getByRole('button', { name: 'วางที่ตำแหน่งเล่น' }).click();
  const menu = async (n: string): Promise<void> => {
    await bar.getByRole('button', { name: 'มุมมองและตั้งค่า' }).click();
    await page
      .getByRole('menuitemcheckbox', { name: n })
      .or(page.getByRole('menuitem', { name: n }))
      .click();
  };
  await menu('สูง');
  expect(await setting(page, 'trackSize')).toBe('large');
  await menu('เลื่อนตามตำแหน่งเล่น');
  expect(await setting(page, 'follow')).toBe(false);
  for (const n of ['ตั้งค่า', 'คีย์ลัด']) {
    await menu(n);
    await expect(page.getByRole('dialog', { name: n })).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await menu('หน้าคลังเครื่องดนตรี');
  await page.waitForURL(/#library/);
});

test('the header leads to every page', async ({ page }) => {
  await home(page);
  const nav = page.getByRole('navigation', { name: 'หน้าหลัก' });
  for (const [label, hash] of [
    ['คีย์บอร์ด', 'keys'],
    ['Glass Keys', 'glass'],
    ['Synth', 'synth'],
    ['กลอง', 'drums'],
    ['เบส', 'bass'],
    ['กีตาร์', 'guitar'],
  ] as const) {
    await nav.getByRole('button', { name: /^เครื่องดนตรี/ }).click();
    await page
      .getByRole('menuitem', { name: label, exact: true })
      .or(page.getByRole('menuitemcheckbox', { name: label, exact: true }))
      .click();
    await page.waitForURL(new RegExp(`#${hash}$`));
    await expect(nav.getByRole('button', { name: `เครื่องดนตรี: ${label}` })).toBeVisible();
  }
  for (const [label, hash] of [
    ['โปรเจกต์', 'projects'],
    ['เซตลิสต์', 'setlists'],
    ['คลังเพลง', 'songs'],
    ['Metronome', 'metronome'],
    ['Tuner', 'tuner'],
    ['คลังเครื่องดนตรี', 'library'],
  ] as const) {
    await nav.getByRole('link', { name: label, exact: true }).click();
    await page.waitForURL(new RegExp(`#${hash}$`));
  }
});
