import { expect, heard, home, inStudio, saved, silent, tapOutput, test, type Page } from './studio';

test.describe.configure({ mode: 'parallel' });
const open = async (page: Page, category: string): Promise<void> => {
  await tapOutput(page);
  await page.goto('./#library');
  await expect(page.getByRole('navigation', { name: 'หมวดของคลัง' })).toBeVisible({ timeout: 15_000 });
  await page
    .getByRole('navigation', { name: 'หมวดของคลัง' })
    .getByRole('button', { name: new RegExp(`^${category}`) })
    .click();
};

/** large categories are tried in parts, side by side */
const PARTS: [category: string, part: number, of: number][] = [
  ...[0, 1, 2, 3, 4].map((k): [string, number, number] => ['เปียโนและคีย์บอร์ด', k, 5]),
  ...[0, 1, 2].map((k): [string, number, number] => ['Glass & Crystal Keys', k, 3]),
  ...[0, 1, 2, 3, 4].map((k): [string, number, number] => ['Synth Pad', k, 5]),
  ...['ชุดกลอง', 'เบส', 'กีตาร์', 'ซินธิไซเซอร์', 'เครื่องสาย', 'เครื่องเป่า'].map((c): [string, number, number] => [c, 0, 1]),
];
for (const [category, part, of] of PARTS)
  test(`every sound of “${category}” plays: its example, the mouse and the computer keyboard${of > 1 ? `, ${part + 1}/${of}` : ''}`, async ({
    page,
  }) => {
    // bells take their time to fade
    test.setTimeout(120_000);
    await open(page, category);
    const list = page.getByRole('list', { name: 'เสียงในหมวดนี้' });
    const names = await list.getByRole('button', { pressed: undefined }).filter({ hasNotText: /^$/ }).allInnerTexts();
    expect(names.length).toBeGreaterThan(3);
    for (const name of names.filter((_, i) => i % of === part)) {
      await list.getByRole('button', { name: `ฟัง ${name}`, exact: true }).click();
      await heard(page, `${name}: example`);
      await list
        .getByRole('button', { name: `หยุด ${name}`, exact: true })
        .click()
        .catch(() => {
          /* it was over already */
        });
      await silent(page, `${name}: stops`);
      const keys = page.getByRole('group', { name: new RegExp(`^(คีย์บอร์ด|แผ่นกลอง) ${name}$`) });
      await expect(keys).toBeVisible();
      const key = keys.locator('[data-key]').nth(category === 'ชุดกลอง' ? 0 : 20);
      await key.scrollIntoViewIfNeeded();
      const b = (await key.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height - 12);
      await page.mouse.down();
      await heard(page, `${name}: mouse`);
      await page.mouse.up();
      await silent(page, `${name}: key released`);
      await page.keyboard.down('KeyA');
      await heard(page, `${name}: typed`);
      await page.keyboard.up('KeyA');
      await silent(page, `${name}: typed key released`);
    }
  });

test('beats, chords and samples can be heard', async ({ page }) => {
  await open(page, 'จังหวะและคอร์ด');
  const main = page.getByRole('main');
  const each = async (n: number): Promise<void> => {
    const all = main.getByRole('button', { name: /^ฟัง / });
    const total = await all.count();
    expect(total).toBeGreaterThan(5);
    for (let i = 0; i < Math.min(n, total); i++) {
      const k = Math.floor((i * total) / Math.min(n, total));
      const b = all.nth(k);
      const name = (await b.getAttribute('aria-label'))!;
      await b.click();
      await heard(page, name);
      await main.getByRole('button', { name: name.replace('ฟัง', 'หยุด'), exact: true }).click();
      await silent(page, `${name} stops`);
    }
  };
  await each(6);
  await main.getByRole('radio', { name: 'คอร์ดและเบส' }).click();
  await each(4);
  await page.getByRole('navigation', { name: 'หมวดของคลัง' }).getByRole('button', { name: 'เสียงตัวอย่าง' }).click();
  await each(10);
});

test('a sound that was shaped in the library starts a song', async ({ page }) => {
  await open(page, 'ซินธิไซเซอร์');
  await page.getByRole('list', { name: 'เสียงในหมวดนี้' }).getByRole('button', { name: 'Saw Lead', exact: true }).click();
  const knob = page.getByRole('slider', { name: /^ความดัง/ }).first();
  await knob.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: 'เริ่มเพลงใหม่ด้วยเสียงนี้' }).click();
  await inStudio(page);
  const t = (await saved(page)).tracks[0];
  expect(t.instrument?.presetId).toBe('saw-lead');
  expect(Object.keys(t.instrument!.params).length).toBeGreaterThan(0);
  expect(Object.values(t.instrument!.params).some((v) => typeof v === 'number' && v < 0)).toBe(true);
  await home(page);
  await expect(page.getByRole('heading', { name: 'เพลงล่าสุด' })).toBeVisible();
});
