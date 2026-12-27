import {
  addTrack,
  clips,
  count,
  drag,
  expect,
  home,
  inStudio,
  newSong,
  panel,
  saved,
  stored,
  test,
  trackHead,
  type AudioClip,
  type MidiClip,
  type Page,
} from './studio';

test.describe.configure({ mode: 'parallel' });
const timer = (page: Page) => page.getByRole('timer', { name: 'ตำแหน่งเล่น' });
const record = (page: Page) => page.getByRole('group', { name: 'ควบคุมการเล่น' }).getByRole('button', { name: /^บันทึกลง/ });
const stop = (page: Page) => page.getByRole('group', { name: 'ควบคุมการเล่น' }).getByRole('button', { name: 'หยุดบันทึก' });
const toStart = (page: Page) => page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
/** record from the beginning until the given bar starts */
async function take(page: Page, bar = 2): Promise<void> {
  await toStart(page);
  await record(page).click();
  await expect(timer(page)).toContainText(new RegExp(`00${bar}\\.`), { timeout: 15_000 });
  await stop(page).click();
  await expect(record(page)).toBeEnabled({ timeout: 8000 });
}

test('recording again keeps the earlier takes, and any of them can be chosen', async ({ page }) => {
  await newSong(page, { bpm: 160 });
  await addTrack(page, 'Audio Track');
  await take(page);
  const first = (await saved(page)).tracks[0].clips[0] as AudioClip;
  await take(page);
  await take(page);
  const p = await saved(page);
  expect(p.tracks[0].clips).toHaveLength(1);
  const c = p.tracks[0].clips[0] as AudioClip;
  expect(c.takes).toHaveLength(3);
  expect(new Set(c.takes!.map((t) => t.assetId)).size).toBe(3);
  expect(c.takes![0].assetId).toBe(first.assetId);
  expect(c.assetId).toBe(c.takes![2].assetId);
  expect(await count(page, 'assets')).toBe(3);
  await clips(page).first().click();
  const editor = await panel(page, 'Editor');
  await editor.getByRole('button', { name: /เทค 1/ }).first().click();
  expect(((await saved(page)).tracks[0].clips[0] as AudioClip).assetId).toBe(first.assetId);
  await page.keyboard.press('Control+z');
  expect(((await saved(page)).tracks[0].clips[0] as AudioClip).assetId).toBe(c.assetId);
});

test('recording around a loop makes one take per round', async ({ page }) => {
  await newSong(page, { bpm: 200 });
  await addTrack(page, 'Audio Track');
  // pull the end of the loop range back to one bar
  const strip = (await page.getByRole('button', { name: 'ช่วงวนซ้ำ' }).boundingBox())!;
  await drag(page, { x: strip.x + strip.width - 3, y: strip.y + 5 }, { x: strip.x + strip.width / 4, y: strip.y + 5 });
  if (!(await saved(page)).loop.enabled) await page.keyboard.press('l');
  expect((await saved(page)).loop).toMatchObject({ enabled: true, start: 0, end: 4 });
  await toStart(page);
  await record(page).click();
  await expect(timer(page)).toContainText('001.4', { timeout: 10_000 });
  await page.waitForTimeout(3000);
  await stop(page).click();
  await expect(record(page)).toBeEnabled({ timeout: 8000 });
  const c = (await saved(page)).tracks[0].clips[0] as AudioClip;
  expect(c.takes!.length).toBeGreaterThanOrEqual(3);
  expect(c.start).toBe(0);
  expect(c.duration).toBeGreaterThan(1.1);
  expect(c.duration).toBeLessThan(1.3);
});

test('two armed tracks record at the same time into their own files', async ({ page }) => {
  await newSong(page, { bpm: 160 });
  await addTrack(page, 'Audio Track');
  await addTrack(page, 'Audio Track');
  const p0 = await saved(page);
  for (const t of p0.tracks)
    await trackHead(page, t.name)
      .getByRole('button', { name: /^เตรียมบันทึก/ })
      .click();
  await take(page);
  const p = await saved(page);
  const [a, b] = p.tracks.map((t) => t.clips[0] as AudioClip);
  expect(a.assetId).not.toBe(b.assetId);
  expect(Math.abs(a.duration - b.duration)).toBeLessThan(0.05);
  expect(await count(page, 'assets')).toBe(2);
});

test('count-in, and playing an instrument from the computer keyboard into the timeline', async ({ page }) => {
  await newSong(page, { bpm: 120 });
  await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Electric Piano');
  await panel(page, 'เครื่องดนตรี');
  const typing = page.getByRole('switch', { name: /เล่นด้วยคีย์บอร์ดคอม/ });
  if ((await typing.getAttribute('aria-checked')) !== 'true') await typing.click();
  await record(page).click();
  await page.waitForTimeout(600);
  expect(await timer(page).innerText()).toContain('อีก'); // still counting in
  await expect(timer(page)).toContainText(/001\.2/, { timeout: 6000 });
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(240);
  await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD');
  await page.keyboard.down('KeyG');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyG');
  await stop(page).click();
  const c = (await saved(page)).tracks[0].clips[0] as MidiClip;
  expect(c.notes.map((n) => n.pitch).sort()).toEqual([60, 64, 67]);
  for (const n of c.notes) {
    expect(n.start).toBeGreaterThan(0.5);
    expect(n.start).toBeLessThan(3.5);
    expect(n.duration).toBeGreaterThan(0.2);
  }
});

test('a take survives a page that goes away in the middle of it', async ({ page }) => {
  await newSong(page, { name: 'เพลงที่ค้าง', bpm: 120 });
  await addTrack(page, 'Audio Track');
  await saved(page);
  const id = page.url().split('studio-')[1];
  await toStart(page);
  await record(page).click();
  await expect(timer(page)).toContainText('003.', { timeout: 15_000 });
  // like a crash: the page is replaced without any chance to say goodbye
  await page.evaluate(() => {
    window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);
  });
  await page.goto('about:blank');
  await home(page);
  const box = page.getByRole('region', { name: 'เสียงที่อัดค้างไว้' });
  await expect(box).toContainText('เพลงที่ค้าง');
  await box.getByRole('button', { name: 'กู้คืน' }).click();
  await inStudio(page);
  expect(page.url()).toContain(id);
  const c = (await stored(page, id)).tracks[0].clips[0] as AudioClip;
  expect(c.kind).toBe('audio');
  expect(c.start).toBe(0);
  expect(c.duration).toBeGreaterThan(2.5);
  expect(await count(page, 'sessions')).toBe(0);
  await home(page);
  await expect(box).toHaveCount(0);
});

test('without permission or without a microphone the reason is shown', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { fail: string }).fail = 'NotAllowedError';
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', (window as unknown as { fail: string }).fail));
  });
  await newSong(page);
  await addTrack(page, 'Audio Track');
  await record(page).click();
  await expect(page.getByText(/ไม่ได้รับอนุญาต|ปิดกั้น|อนุญาต/).first()).toBeVisible();
  await expect(record(page)).toBeEnabled();
  await page.evaluate(() => {
    (window as unknown as { fail: string }).fail = 'NotFoundError';
  });
  await record(page).click();
  await expect(page.getByText(/ไม่พบไมโครโฟน|ไม่พบอุปกรณ์/).first()).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { fail: string }).fail = 'NotReadableError';
  });
  await record(page).click();
  await expect(page.getByText(/โปรแกรมอื่น|ใช้งานอยู่/).first()).toBeVisible();
});

test('inside another page that asks by itself and loads again, the way back leads to the same track', async ({ page }) => {
  // what claude.ai does with an artifact: the first call is refused, and once the person allowed it the page loads again
  await page.addInitScript(() => {
    if (window.self === window.top) return;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => {
      if (sessionStorage.getItem('allowed')) return real(c);
      sessionStorage.setItem('allowed', 'yes');
      setTimeout(() => location.reload(), 300);
      return Promise.reject(new DOMException('no', 'NotAllowedError'));
    };
  });
  await page.route('**/around.html', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<iframe src="index.html" allow="microphone" style="width:1200px;height:700px"></iframe>',
    }),
  );
  await page.goto('./around.html');
  const app = page.frameLocator('iframe');
  await app.getByRole('button', { name: 'สร้างเพลง', exact: true }).click();
  for (const type of ['Drum Track', 'Audio Track']) {
    await app.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
    await app
      .getByRole('menuitem', { name: new RegExp(`^${type}`) })
      .first()
      .click();
    if (type === 'Drum Track')
      await app
        .getByRole('menuitem', { name: /^Acoustic Studio Kit/ })
        .first()
        .click();
  }
  await expect(app.getByRole('group', { name: /^แทร็ก / })).toHaveCount(2);
  const on = app.getByRole('button', { name: 'เปิดไมค์เพื่อเช็กระดับ' });
  if (!(await on.isVisible())) await app.getByRole('tab', { name: 'ไมค์และอินพุต' }).click();
  await expect(app.getByText(/ยังใช้ไมโครโฟนที่นี่ไม่ได้/)).toHaveCount(0);
  await on.click();
  await expect(app.getByText('กลับมาที่แทร็กเดิมแล้ว กดเปิดไมค์อีกครั้งเพื่อเริ่ม')).toBeVisible({ timeout: 15_000 });
  await expect(app.getByRole('group', { name: /^แทร็ก / })).toHaveCount(2);
  await on.click();
  await expect(app.getByRole('button', { name: 'ปิดไมค์' })).toBeVisible();
  await expect(app.getByText('ระดับกำลังดี พร้อมบันทึก')).toBeVisible({ timeout: 8000 });
});

test('a microphone that is unplugged ends the take without losing it', async ({ page }) => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      (window as unknown as { mic: MediaStream }).mic = s;
      return s;
    };
  });
  await newSong(page, { bpm: 160 });
  await addTrack(page, 'Audio Track');
  await toStart(page);
  await record(page).click();
  await expect(timer(page)).toContainText('002.', { timeout: 12_000 });
  await page.evaluate(() => {
    for (const t of (window as unknown as { mic: MediaStream }).mic.getAudioTracks()) t.dispatchEvent(new Event('ended'));
  });
  await expect(page.getByText(/หลุด|ถอด|ขาดการเชื่อมต่อ/).first()).toBeVisible();
  await expect(record(page)).toBeEnabled({ timeout: 8000 });
  expect(((await saved(page)).tracks[0].clips[0] as AudioClip).duration).toBeGreaterThan(1);
});
