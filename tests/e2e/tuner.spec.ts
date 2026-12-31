import { SUNG } from './voice';
import { expect, heard, home, newSong, addTrack, saved, silent, tapOutput, test, type AudioClip, type Page } from './studio';

/** The fake microphone sings A3, C4, E4 and D4 over and over; the tuner has to find them in that sound. */
const NAMES = ['A3', 'C4', 'E4', 'D4'];
const note = (page: Page) => page.getByLabel('โน้ตที่ได้ยิน');
const words = (page: Page) => page.getByRole('region', { name: 'หน้าปัดจูนเสียง' }).getByRole('status');
const range = (page: Page, name: string) => page.getByRole('region', { name: 'ย่านความถี่' }).getByRole('radio', { name });
async function open(page: Page): Promise<void> {
  await page.goto('./#tuner');
  await expect(page.getByRole('region', { name: 'หน้าปัดจูนเสียง' })).toBeVisible({ timeout: 15_000 });
}
const record = (page: Page) => page.getByRole('group', { name: 'ควบคุมการเล่น' }).getByRole('button', { name: /^บันทึกลง/ });
const listen = (page: Page): Promise<void> => page.getByRole('button', { name: 'เปิดไมค์เพื่อจูน' }).click();
/** everything the display says during one round of the song */
const watch = (page: Page, ms = 4600): Promise<{ note: string; hz: number; words: string }[]> =>
  page.evaluate(async (ms) => {
    const out: { note: string; hz: number; words: string }[] = [];
    const end = performance.now() + ms;
    while (performance.now() < end) {
      await new Promise((r) => setTimeout(r, 60));
      const text = (l: string): string => document.querySelector(`[aria-label="${l}"]`)!.textContent!;
      out.push({
        note: text('โน้ตที่ได้ยิน'),
        hz: Number.parseFloat(text('ความถี่และเซนต์')) || 0,
        words: document.querySelector('[aria-label="หน้าปัดจูนเสียง"] [role=status]')!.textContent!,
      });
    }
    return out;
  }, ms);
/** keeps the stream that the app was given */
const keepMic = async (page: Page): Promise<void> => {
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const mics: MediaStream[] = [];
    (window as unknown as { mics: MediaStream[] }).mics = mics;
    navigator.mediaDevices.getUserMedia = async (c) => {
      const s = await real(c);
      mics.push(s);
      return s;
    };
  });
};
const live = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      (window as unknown as { mics: MediaStream[] }).mics.flatMap((m) => m.getAudioTracks()).filter((t) => t.readyState === 'live').length,
  );

for (const [device, use] of [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['tablet', { viewport: { width: 834, height: 1112 }, hasTouch: true }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
  ['small phone', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }],
] as const)
  test.describe(device, () => {
    test.use(use);
    test('names the notes that are sung, and only those of the chosen range', async ({ page }) => {
      await keepMic(page);
      await open(page);
      expect(await live(page), 'nothing is recorded before it was asked for').toBe(0);
      await listen(page);
      await expect(note(page)).toHaveText(/[A-G]/);
      const all = await watch(page);
      expect([...new Set(all.map((x) => x.note))].filter((n) => /\d/.test(n)).sort()).toEqual([...NAMES].sort());
      SUNG.forEach((hz, i) => {
        const seen = all.filter((x) => x.note === NAMES[i]).map((x) => x.hz);
        expect(seen.length, NAMES[i]).toBeGreaterThan(3);
        const middle = seen.sort((a, b) => a - b)[seen.length >> 1];
        expect(Math.abs(1200 * Math.log2(middle / hz)), `${NAMES[i]} ${middle}`).toBeLessThan(8);
      });
      expect(all.some((x) => x.words === 'ตรงแล้ว')).toBe(true);

      await range(page, 'ย่านสูง').click();
      const high = await watch(page, 2400);
      expect(
        high.slice(2).every((x) => !/\d/.test(x.note)),
        'no note from outside',
      ).toBe(true);
      expect(high.some((x) => /ได้ยิน [A-E]\d .* อยู่นอกย่านที่เลือก/.test(x.words))).toBe(true);

      // a range of one's own by number, and by dragging an end of the line
      const low = page.getByRole('spinbutton', { name: 'ความถี่ต่ำสุด' });
      const top = page.getByRole('spinbutton', { name: 'ความถี่สูงสุด' });
      await range(page, 'ทุกย่าน').click();
      await low.fill('240');
      await page.keyboard.press('Enter');
      const end = page.getByRole('slider', { name: 'ปลายบนของย่าน' });
      await end.scrollIntoViewIfNeeded();
      const b = (await end.boundingBox())!;
      const line = (await end.locator('..').boundingBox())!;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.mouse.move(line.x + line.width * (Math.log(363 / 25) / Math.log(200)), b.y + b.height / 2, { steps: 6 });
      await page.mouse.up();
      expect(Math.abs(Number(await top.inputValue()) - 363)).toBeLessThan(12);
      await expect(low).toHaveValue('240');
      await expect(page.getByRole('region', { name: 'ย่านความถี่' }).getByRole('radio', { checked: true })).toHaveCount(0);
      const own = await watch(page);
      expect([...new Set(own.map((x) => x.note))].filter((n) => /\d/.test(n)).sort()).toEqual(['C4', 'D4', 'E4']);

      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sticks out').toBeLessThanOrEqual(0);
      // remembered, and the microphone is closed with the page
      expect(await live(page)).toBe(1);
      await page.evaluate(() => (location.hash = 'metronome'));
      await expect.poll(() => live(page)).toBe(0);
      await page.evaluate(() => (location.hash = 'tuner'));
      await expect(low).toHaveValue('240');
      await expect(page.getByRole('button', { name: 'เปิดไมค์เพื่อจูน' })).toBeVisible();
    });
  });

test('strings: each one is heard as it should sound, also with another A4, and the nearest one is shown', async ({ page }) => {
  await tapOutput(page);
  await open(page);
  const strings = page.getByRole('group', { name: 'สายเปล่า' }).getByRole('button');
  await expect(strings).toHaveCount(0);
  for (const [name, notes] of [
    ['เบส', 'E1A1D2G2'],
    ['อูคูเลเล่', 'G4C4E4A4'],
    ['ไวโอลิน', 'G3D4A4E5'],
    ['กีตาร์', 'E2A2D3G3B3E4'],
  ]) {
    await range(page, name).click();
    await expect.poll(async () => (await strings.allTextContents()).join('')).toBe(notes);
  }
  /** Hz of what leaves the speakers, by its strongest repetition near `want` */
  const hears = (want: number): Promise<number> =>
    page.evaluate((want) => {
      const all = (window as unknown as { taps: Map<AudioContext, { sides: AnalyserNode[] }> }).taps;
      const [ctx, t] = [...all][0];
      const x = new Float32Array(t.sides[0].fftSize);
      t.sides[0].getFloatTimeDomainData(x);
      const mid = ctx.sampleRate / want;
      let best = [0, -1];
      // ten turns, so that a cent is more than a sample
      for (let lag = Math.floor(mid * 9.6); lag < mid * 10.4; lag++) {
        let s = 0;
        for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
        if (s / (x.length - lag) > best[1]) best = [lag, s / (x.length - lag)];
      }
      return (ctx.sampleRate * 10) / best[0];
    }, want);
  const e4 = page.getByRole('button', { name: 'ฟังสาย E4' });
  for (const a4 of [440, 425]) {
    await page.getByRole('spinbutton', { name: 'เสียงมาตรฐาน A4' }).fill(String(a4));
    await page.keyboard.press('Enter');
    await e4.click();
    await heard(page, 'the string sounds');
    await expect(e4).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(700);
    const want = (a4 * 329.63) / 440;
    expect(Math.abs(1200 * Math.log2((await hears(want)) / want)), `A4 ${a4}`).toBeLessThan(12);
    await e4.click();
    await silent(page, 'pressed again it stops');
  }
  await listen(page);
  // with A4 at 425 everything that is sung is sharp
  await expect(page.locator('[data-near="near"]').first()).toBeVisible();
  await expect(words(page)).toHaveText(/^สาย [A-G]\d (สูงไป ผ่อนลง|ต่ำไป ขันให้ตึงขึ้น)$/);
});

test('says why it hears nothing: not allowed, no microphone, unplugged', async ({ page }) => {
  await keepMic(page);
  await page.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const w = window as unknown as { fail: string };
    w.fail = 'NotAllowedError';
    navigator.mediaDevices.getUserMedia = (c) => (w.fail ? Promise.reject(new DOMException('no', w.fail)) : real(c));
  });
  await open(page);
  const alert = page.getByRole('region', { name: 'หน้าปัดจูนเสียง' }).getByRole('alert');
  const next = (fail: string): Promise<void> => page.evaluate((f) => void ((window as unknown as { fail: string }).fail = f), fail);
  await listen(page);
  await expect(alert).toHaveText(/ยังไม่ได้รับอนุญาต/);
  await next('NotFoundError');
  await listen(page);
  await expect(alert).toHaveText(/ไม่พบไมโครโฟน/);
  await next('');
  await listen(page);
  await expect(alert).toHaveCount(0);
  await expect(note(page)).toHaveText(/[A-G]\d/);
  await page.evaluate(() => {
    for (const m of (window as unknown as { mics: MediaStream[] }).mics)
      for (const t of m.getAudioTracks()) t.dispatchEvent(new Event('ended'));
  });
  await expect(alert).toHaveText(/ถูกถอดออก/);
  await listen(page);
  await expect(note(page)).toHaveText(/[A-G]\d/);
});

test('beside a song: it shares the microphone with the recorder and leaves it alone', async ({ page }) => {
  await keepMic(page);
  await newSong(page, { bpm: 160 });
  await addTrack(page, 'Audio Track');
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Tuner/ }).click();
  const w = page.getByRole('region', { name: 'หน้าต่าง Tuner' });
  await w.getByRole('button', { name: 'เปิดไมค์เพื่อจูน' }).click();
  await expect(note(page)).toHaveText(/[A-G]\d/);
  await record(page).click();
  await page.waitForTimeout(3500);
  expect(await live(page), 'one microphone for both').toBe(1);
  await expect(note(page)).toHaveText(/[A-G]\d/);
  await w.getByRole('button', { name: 'ปิดไมค์' }).click();
  await page.waitForTimeout(700);
  expect(await live(page), 'the take goes on').toBe(1);
  await page.keyboard.press('Space');
  const clip = (await saved(page)).tracks[0].clips[0] as AudioClip;
  expect(clip.kind).toBe('audio');
  // one bar of counting in, the rest of the time is on the track
  expect(clip.duration).toBeGreaterThan(2.3);
});

test('found from the header, and Space opens and closes the microphone', async ({ page }) => {
  await home(page);
  await page.getByRole('navigation', { name: 'หน้าหลัก' }).getByRole('link', { name: 'Tuner', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'ปิดไมค์' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'เปิดไมค์เพื่อจูน' })).toBeVisible();
});
