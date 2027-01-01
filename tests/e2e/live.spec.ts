import {
  addTrack,
  clips,
  expect,
  heard,
  home,
  newSong,
  outputDb,
  panel,
  saved,
  silent,
  tapOutput,
  test,
  trackHead,
  type AudioClip,
  type Page,
} from './studio';

/** An instrument can be played on the screen or recorded from outside; what has strings is tuned with the microphone that records it. */

/** a microphone in front of a plucked string whose pitch the test chooses, and a count of the microphones that are open */
interface Rig {
  tune(hz: number): void;
  open(): number;
  asked: number;
}
const rig = (page: Page): Promise<void> =>
  page
    .addInitScript(() => {
      const oscillators: OscillatorNode[] = [];
      const given: MediaStreamTrack[] = [];
      let hz = 82.41;
      const r: Rig = {
        tune: (f) => {
          hz = f;
          oscillators.forEach((o, i) => (o.frequency.value = f * ((i % 8) + 1)));
        },
        open: () => given.filter((t) => t.readyState === 'live').length,
        asked: 0,
      };
      (window as unknown as { rig: Rig }).rig = r;
      navigator.mediaDevices.getUserMedia = async () => {
        r.asked++;
        const ctx = new AudioContext();
        const out = ctx.createMediaStreamDestination();
        for (let i = 1; i <= 8; i++) {
          const o = new OscillatorNode(ctx, { frequency: hz * i });
          o.connect(new GainNode(ctx, { gain: 0.2 / i })).connect(out);
          o.start();
          oscillators.push(o);
        }
        given.push(...out.stream.getTracks());
        return out.stream;
      };
    })
    .then(() => undefined);
const tune = (page: Page, hz: number): Promise<void> => page.evaluate((f) => (window as unknown as { rig: Rig }).rig.tune(f), hz);
const mics = (page: Page): Promise<[open: number, asked: number]> =>
  page.evaluate(() => {
    const { rig } = window as unknown as { rig: Rig };
    return [rig.open(), rig.asked];
  });
const cents = (hz: number, c: number): number => hz * 2 ** (c / 1200);
const way = (page: Page, name: 'Virtual' | 'อัดเอง') =>
  page.getByRole('radiogroup', { name: 'เล่น Virtual หรืออัดเอง' }).getByRole('radio', { name }).locator('visible=true');
const tuner = (page: Page) => page.getByRole('region', { name: 'Tuner ของแทร็กนี้' });
const openMic = (page: Page) => page.getByRole('button', { name: /^เปิดไมค์/ });
const last = (list: AudioClip[]): AudioClip => list[list.length - 1];

for (const [device, use] of [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['tablet', { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
] as const)
  test.describe(device, () => {
    test.use(use);
    test('a real guitar: chosen, tuned and recorded on its page, and back to the one on the screen', async ({ page }) => {
      test.setTimeout(60_000);
      await rig(page);
      await tapOutput(page);
      await page.addInitScript(() => localStorage.setItem('sonora.settings', JSON.stringify({ countInBars: 0 })));
      await page.goto('./#guitar');
      await expect(page.locator('[data-at], [data-key]').first()).toBeVisible({ timeout: 15_000 });
      await way(page, 'อัดเอง').click();
      await expect(page.locator('[data-at], [data-key]')).toHaveCount(0);
      await expect(tuner(page)).toContainText('แล้วดีดหรือสีทีละสาย');
      expect(await mics(page), 'no microphone before it was asked for').toEqual([0, 0]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

      await tune(page, cents(82.41, -18));
      await openMic(page).click();
      await expect(tuner(page)).toContainText('สาย E2 ต่ำไป ขันให้ตึงขึ้น');
      await tune(page, cents(82.41, 1));
      await expect(tuner(page)).toContainText('สาย E2 ตรงแล้ว');
      await tune(page, cents(196, 21));
      await expect(tuner(page)).toContainText('สาย G3 สูงไป ผ่อนลง');
      await expect(tuner(page).getByRole('button', { name: 'ฟังสาย G3' })).toHaveAttribute('data-near', 'near');
      expect(await mics(page), 'tuner and recorder share one').toEqual([1, 1]);

      // another instrument in front of the same microphone
      await page.getByRole('radiogroup', { name: 'เครื่องที่อัด' }).getByRole('radio', { name: 'อูคูเลเล่' }).click();
      await expect(tuner(page).getByRole('button', { name: /^ฟังสาย/ })).toHaveCount(4);
      await tune(page, 440);
      await expect(tuner(page)).toContainText('สาย A4 ตรงแล้ว');
      await page.getByRole('radiogroup', { name: 'เครื่องที่อัด' }).getByRole('radio', { name: 'กีตาร์' }).click();

      await tune(page, 110);
      await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
      const stop = page.getByRole('button', { name: 'หยุดบันทึก' }).first();
      await expect(stop).toBeVisible();
      await expect(tuner(page), 'the tuner goes on during the take').toContainText('สาย A2 ตรงแล้ว');
      await page.waitForTimeout(1500);
      await stop.click();
      await page.getByRole('button', { name: /^เปิด .* ใน Studio$/ }).click();
      await expect.poll(async () => (await saved(page)).tracks[0]?.clips.length, { timeout: 10_000 }).toBe(1);
      const p = await saved(page);
      expect(p.tracks).toHaveLength(1);
      expect(p.tracks[0]).toMatchObject({ type: 'audio', name: 'กีตาร์', live: 'guitar' });
      expect(last(p.tracks[0].clips as AudioClip[]).duration).toBeGreaterThan(1.3);

      // the microphone was closed with the page; the take is what stood in front of it, and the screen plays again
      await expect.poll(async () => (await mics(page))[0]).toBe(0);
      await silent(page, 'before the take');
      await page.getByRole('button', { name: 'เล่น', exact: true }).first().click();
      await heard(page, 'the take');
      await page.getByRole('button', { name: /^หยุด/ }).first().click();
      await page.goto('./#guitar');
      await way(page, 'Virtual').click();
      const string = page.locator('[data-at], [data-key]').first();
      await expect(string).toBeVisible();
      await silent(page, 'before');
      const b = (await string.boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await heard(page, 'the virtual guitar');
      await page.mouse.up();
      await page.reload();
      await expect(way(page, 'Virtual')).toHaveAttribute('aria-checked', 'true');
    });
  });

test('every instrument has the choice; only strings get a tuner, and leaving the page closes the microphone', async ({ page }) => {
  await rig(page);
  await home(page);
  const pictures = new Set<string>();
  for (const [hash, strings] of [
    ['keys', null],
    ['glass', null],
    ['pad', null],
    ['synth', null],
    ['drums', null],
    ['bass', 4],
    ['guitar', 6],
  ] as const) {
    await page.goto(`./#${hash}`);
    await way(page, 'อัดเอง').click();
    await expect(openMic(page)).toBeVisible();
    pictures.add(
      await page
        .getByRole('heading', { name: /^อัด.+เอง$/ })
        .locator('xpath=..')
        .locator('svg')
        .first()
        .innerHTML(),
    );
    if (strings) await expect(tuner(page).getByRole('button', { name: /^ฟังสาย/ }), hash).toHaveCount(strings);
    else await expect(tuner(page), hash).toHaveCount(0);
  }
  // keys, glass keys, and both synthesizers are recorded as two kinds of instrument
  expect(pictures.size, 'every kind has its own picture').toBe(5);
  const row = page.getByRole('radiogroup', { name: 'เครื่องที่อัด' }).getByRole('radio');
  const four = await row.evaluateAll((all) => all.map((x) => x.querySelector('svg')!.innerHTML));
  expect(new Set(four).size).toBe(4);
  await openMic(page).click();
  await expect.poll(async () => (await mics(page))[0]).toBe(1);
  await way(page, 'Virtual').click();
  await expect.poll(async () => (await mics(page))[0], 'closed when the screen is played').toBe(0);
  await way(page, 'อัดเอง').click();
  await openMic(page).click();
  await expect.poll(async () => (await mics(page))[0]).toBe(1);
  await page.goto('./#metronome');
  await expect.poll(async () => (await mics(page))[0]).toBe(0);
  await page.goto('./#guitar');
  await expect(way(page, 'อัดเอง'), 'the choice is remembered').toHaveAttribute('aria-checked', 'true');
});

test('hearing oneself: on with the microphone, as loud as one likes, and the take does not change with it', async ({ page }) => {
  await rig(page);
  await tapOutput(page);
  await page.addInitScript(() => localStorage.setItem('sonora.settings', JSON.stringify({ countInBars: 0 })));
  await page.goto('./#guitar');
  await way(page, 'อัดเอง').click();
  const hear = page.getByRole('switch', { name: /^ฟังเสียงตัวเอง/ });
  const closeMic = page.getByRole('button', { name: 'ปิดไมค์', exact: true });
  await expect(hear).toHaveAttribute('aria-checked', 'false');
  await openMic(page).click();
  await expect.poll(async () => (await mics(page))[0]).toBe(1);
  await silent(page, 'an open microphone alone is not heard');
  await hear.click();
  await heard(page, 'the guitar in the headphones', -30);
  await expect(page.getByText(/^ได้ยินช้ากว่าที่เล่นราว \d+ ms/)).toBeVisible();
  expect(await mics(page), 'the same microphone').toEqual([1, 1]);

  // closing the microphone ends it, opening it again brings it back, also on another instrument
  await closeMic.click();
  await silent(page, 'closed');
  await expect.poll(async () => (await mics(page))[0]).toBe(0);
  await expect(hear).toHaveAttribute('aria-checked', 'false');
  await page.goto('./#bass');
  await way(page, 'อัดเอง').click();
  await silent(page, 'nothing opens by itself');
  await openMic(page).click();
  await expect(hear).toHaveAttribute('aria-checked', 'true');
  await heard(page, 'the bass in the headphones', -30);

  // quiet in the headphones, as loud as before in the recording
  const level = page.getByRole('slider', { name: 'ความดังที่ได้ยิน' });
  await level.focus();
  await page.keyboard.press('Home');
  await expect.poll(() => outputDb(page), { timeout: 8000 }).toBeLessThan(-40);
  await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
  const stop = page.getByRole('button', { name: 'หยุดบันทึก' }).first();
  await expect(stop).toBeVisible();
  await page.waitForTimeout(1500);
  await stop.click();
  await expect(page.getByRole('button', { name: 'บันทึก', exact: true })).toBeEnabled();
  await hear.click();
  await silent(page, 'off again');
  await closeMic.click();
  await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).first().click();
  await page.getByRole('button', { name: 'เล่น', exact: true }).first().click();
  await heard(page, 'the take', -30);
});

test('in the studio: a bass from outside, its tuner in the panel, and the way to the virtual one and back', async ({ page }) => {
  await rig(page);
  await newSong(page);
  await page.getByRole('button', { name: 'เพิ่มแทร็ก' }).click();
  await page.getByRole('menuitem', { name: /^Bass Track/ }).click();
  await page.getByRole('menuitem', { name: 'อัดเบสเอง' }).click();
  await expect(trackHead(page, 'เบส')).toBeVisible();
  const mic = await panel(page, 'ไมค์และอินพุต');
  await expect(tuner(page).getByRole('button', { name: /^ฟังสาย/ })).toHaveCount(4);
  await tune(page, cents(41.2, -20));
  await openMic(page).click();
  await expect(tuner(page)).toContainText('สาย E1 ต่ำไป ขันให้ตึงขึ้น');
  await mic.getByRole('button', { name: 'บันทึกลงแทร็กนี้' }).click();
  await expect(mic.getByRole('button', { name: 'หยุดบันทึก' })).toBeVisible();
  await page.waitForTimeout(3200);
  await mic.getByRole('button', { name: 'หยุดบันทึก' }).click();
  await expect(clips(page)).toHaveCount(1);
  expect((await mics(page))[1]).toBe(1);

  await way(page, 'Virtual').click();
  await expect
    .poll(async () => (await saved(page)).tracks.map((t) => [t.type, t.live ?? t.instrument?.presetId]))
    .toEqual([
      ['audio', 'bass'],
      ['instrument', 'finger-bass'],
    ]);
  await way(page, 'อัดเอง').click();
  await expect(tuner(page)).toBeVisible();
  await way(page, 'Virtual').click();
  expect((await saved(page)).tracks, 'there and back makes nothing new').toHaveLength(2);

  // a plain audio track may be told what it holds, and forgets it again
  await addTrack(page, 'Audio Track');
  await expect(tuner(page)).toHaveCount(0);
  const head = trackHead(page, 'Audio');
  await expect(head.locator('.lucide-mic').first()).toBeVisible();
  const what = async (name: string): Promise<void> => {
    await page.getByRole('button', { name: /^เครื่องที่อัด:/ }).click();
    const item = page.getByRole('menuitem', { name, exact: true });
    await expect(item.locator('svg'), 'its picture').toBeVisible();
    await item.click();
    await expect(page.getByRole('button', { name: `เครื่องที่อัด: ${name}` })).toBeVisible();
  };
  await what('ไวโอลิน');
  await expect(tuner(page).getByRole('button', { name: 'ฟังสาย E5' })).toBeVisible();
  await expect(trackHead(page, 'ไวโอลิน')).toBeVisible();
  await expect(trackHead(page, 'ไวโอลิน').locator('.lucide-mic'), 'the violin instead of the microphone').toHaveCount(0);
  await what('เครื่องสายอื่น');
  await tune(page, 65.41);
  await openMic(page).click();
  await expect(tuner(page).getByLabel('โน้ตที่ได้ยิน')).toHaveText('C2');
  await expect(tuner(page)).toContainText('ตรงแล้ว');
  await what('เสียงร้อง');
  await expect(tuner(page)).toHaveCount(0);
});
