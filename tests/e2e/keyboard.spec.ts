import type { UserPreset } from '../../src/model/userPresets';
import { midi, plugController, presets } from './band';
import {
  cell,
  drag,
  expect,
  heard,
  home,
  inStudio,
  middle,
  newSong,
  outputDb,
  panel,
  recordAs,
  saved,
  silent,
  tapOutput,
  test,
  type AudioClip,
  type Locator,
  type MidiClip,
  type Note,
  type Page,
  type Project,
} from './studio';

test.describe.configure({ mode: 'parallel' });

/** the sounds that were asked for, by name */
const ASKED: Record<string, string[]> = {
  'Acoustic Piano': [
    'Grand Piano',
    'Concert Grand Piano',
    'Studio Grand Piano',
    'Upright Piano',
    'Soft Piano',
    'Felt Piano',
    'Bright Piano',
    'Vintage Piano',
  ],
  'Electric Piano': ['Rhodes Electric Piano', 'Suitcase Rhodes', 'Wurlitzer', 'DX Electric Piano', 'FM Piano', 'Vintage Electric Piano'],
  Organ: ['Hammond Organ', 'Jazz Organ', 'Church Organ', 'Pipe Organ', 'Rock Organ', 'Drawbar Organ', 'Cathedral Organ'],
  'Crystal & Glass': [
    'Celesta',
    'Glass Marimba',
    'Glass Bell',
    'Crystal Keys',
    'Glockenspiel',
    'Vibraphone',
    'Music Box',
    'Tubular Bells',
    'Soft Bell Piano',
    'Mallet Keys',
  ],
  'Synth Keyboard': ['Synth Piano', 'Synth Pluck', 'Synth Lead', 'Synth Pad', 'Warm Keys', 'Digital Keys', 'Analog Keys', 'Ambient Keys'],
  'Cinematic & Ambient': [
    'Dream Piano',
    'Ethereal Keys',
    'Frozen Bell',
    'Fairy Keys',
    'Shimmer Piano',
    'Cinematic Piano',
    'Soft Music Box',
    'Ambient Bell',
    'Emotional Piano',
    'Space Keys',
  ],
};
const ready = (page: Page): Promise<void> => expect(page.getByText(/กำลังโหลดเสียง/)).toHaveCount(0, { timeout: 15_000 });
const settings = async (page: Page, s: object): Promise<void> => {
  await page.addInitScript((x) => {
    if (!localStorage.getItem('sonora.settings')) localStorage.setItem('sonora.settings', JSON.stringify(x));
  }, s);
};
const library = (page: Page): Locator => page.getByRole('region', { name: 'Keyboard Sound Library' });
const family = (page: Page, name: string): Locator => page.getByRole('list', { name: `เสียงคีย์บอร์ด ${name}` });
const row = (page: Page, name: string): Locator => library(page).getByRole('button', { name, exact: true });
const search = (page: Page): Locator => page.getByRole('searchbox', { name: 'ค้นหาเสียงคีย์บอร์ด' });
const heading = (page: Page, name: string): Locator => page.getByRole('heading', { name, level: 2, exact: true });
const knob = (page: Page, name: string): Locator => page.getByRole('group', { name: 'ปรับเสียง' }).getByRole('slider', { name, exact: true });
const keyboard = async (page: Page): Promise<void> => {
  await page.goto('./#keys');
  await expect(library(page)).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(500);
  await ready(page);
};
/** what the page plays while no song is open */
const free = (page: Page): Promise<UserPreset<'sound'>['data']> =>
  page
    .waitForTimeout(500)
    .then(() =>
      page.evaluate(() => (JSON.parse(localStorage.getItem('sonora.tools') ?? '{}') as { keys: UserPreset<'sound'>['data'] }).keys),
    );
const strip = (page: Page): Locator => page.getByRole('group', { name: 'เพลงที่เปิดอยู่' });
const rec = (page: Page): Locator => strip(page).getByRole('button', { name: /^บันทึก/ });
async function take(page: Page, play: () => Promise<void>): Promise<void> {
  await strip(page).getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
  await rec(page).click();
  await expect(strip(page).getByRole('button', { name: 'หยุดบันทึก' })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(200);
  await play();
  await page.waitForTimeout(150);
  await strip(page).getByRole('button', { name: 'หยุดบันทึก' }).click();
  await expect(rec(page)).toBeEnabled({ timeout: 8000 });
}
const notesOf = (p: Project): Note[] => p.tracks.flatMap((t) => t.clips).flatMap((c) => (c.kind === 'midi' ? (c as MidiClip).notes : []));

test('the library: every sound that was asked for, found by family, by name and by what it is', async ({ page }) => {
  await keyboard(page);
  for (const [name, sounds] of Object.entries(ASKED))
    for (const s of sounds) await expect(family(page, name).getByRole('button', { name: s, exact: true }), `${name}: ${s}`).toBeAttached();
  expect(Object.values(ASKED).flat()).toHaveLength(49);
  // one family at a time
  const families = page.getByRole('group', { name: 'หมวดเสียงคีย์บอร์ด' });
  await families.getByRole('button', { name: 'Organ', exact: true }).click();
  await expect(library(page).getByRole('list')).toHaveCount(1);
  await expect(family(page, 'Organ').getByRole('listitem')).toHaveCount(ASKED.Organ.length);
  // a search looks everywhere again, and a family narrows it down
  await search(page).fill('rhodes');
  await expect(library(page).getByRole('listitem')).toHaveCount(2);
  await search(page).fill('piano soft');
  await expect(row(page, 'Soft Piano')).toBeVisible();
  await expect(row(page, 'Soft Bell Piano')).toBeVisible();
  await families.getByRole('button', { name: 'Crystal', exact: true }).click();
  await expect(row(page, 'Soft Piano')).toHaveCount(0);
  await expect(row(page, 'Soft Bell Piano')).toBeVisible();
  await search(page).fill('');
  await search(page).fill('โบสถ์');
  await expect(library(page).getByRole('listitem').first()).toBeVisible();
  await search(page).fill('ไม่มีเสียงนี้');
  await expect(library(page).getByText(/ไม่พบเสียงที่มีคำว่า/)).toBeVisible();
});

test('a sound is heard before it is chosen, marked as a favourite, and the next one is one press away', async ({ page }) => {
  await tapOutput(page);
  await keyboard(page);
  await expect(heading(page, 'Grand Piano')).toBeVisible();
  const organs = page.getByRole('group', { name: 'หมวดเสียงคีย์บอร์ด' }).getByRole('button', { name: 'Organ', exact: true });
  await organs.click();
  await row(page, 'Church Organ').hover();
  await silent(page, 'quiet before');
  await library(page).getByRole('button', { name: 'ฟัง Church Organ', exact: true }).click();
  await heard(page, 'the organ introduces itself');
  await expect(heading(page, 'Grand Piano'), 'the piano is still the one that is played').toBeVisible();
  await library(page).getByRole('button', { name: 'หยุด Church Organ', exact: true }).click();
  await silent(page, 'and stops when it is told to');
  // stars
  for (const n of ['Church Organ', 'Rock Organ']) {
    await row(page, n).hover();
    await library(page)
      .getByRole('button', { name: `เพิ่ม ${n} ในรายการโปรด`, exact: true })
      .click();
  }
  await page.reload();
  await expect(library(page)).toBeVisible({ timeout: 15_000 });
  const stars = library(page).getByRole('list', { name: 'เสียงโปรด' });
  await expect(stars.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('group', { name: 'หมวดเสียงคีย์บอร์ด' }).getByRole('button', { name: 'โปรด', exact: true }).click();
  await expect(library(page).getByRole('listitem')).toHaveCount(2);
  // the next sound of what is shown
  await stars.getByRole('button', { name: 'Church Organ', exact: true }).click();
  await expect(heading(page, 'Church Organ')).toBeVisible();
  await page.getByRole('button', { name: 'เสียงถัดไป' }).click();
  await expect(heading(page, 'Rock Organ')).toBeVisible();
  await page.getByRole('button', { name: 'เสียงถัดไป' }).click();
  await expect(heading(page, 'Church Organ')).toBeVisible();
  await page.getByRole('button', { name: 'เสียงก่อนหน้า' }).click();
  await expect(heading(page, 'Rock Organ')).toBeVisible();
  await ready(page);
  await silent(page, 'quiet before');
  await page.keyboard.down('KeyA');
  await heard(page, 'it is played');
  await page.keyboard.up('KeyA');
});

test('a sound is shaped, saved under a name of its own, found again and put into a song', async ({ page }) => {
  await tapOutput(page);
  await keyboard(page);
  await row(page, 'Studio Grand Piano').click();
  await ready(page);
  const turn = async (name: string, key: string, times: number): Promise<void> => {
    await knob(page, name).focus();
    for (let i = 0; i < times; i++) await page.keyboard.press(key);
  };
  for (const n of [
    'Attack',
    'Decay',
    'Sustain',
    'Sustain Level',
    'Release',
    'Brightness',
    'Tone',
    'Resonance',
    'Stereo Width',
    'Reverb',
    'Chorus',
    'Delay',
    'Velocity Response',
  ])
    await expect(knob(page, n), n).toBeVisible();
  await turn('Brightness', 'PageUp', 2);
  await turn('Delay', 'PageUp', 3);
  await turn('Velocity Response', 'Home', 1);
  const shaped = await free(page);
  expect(shaped.params.brightness).toBeGreaterThan(70);
  expect(shaped.params.dynamics).toBe(0);
  expect(shaped.fx!.find((f) => f.type === 'delay')!.params.mix).toBe(30);
  await page.getByRole('button', { name: 'บันทึก Preset' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('ชื่อพรีเซ็ต').fill('เปียโนของเรา');
  await expect(form.getByLabel('หมวดหมู่')).toHaveValue('Acoustic Piano');
  await form.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(heading(page, 'เปียโนของเรา')).toBeVisible();
  expect((await presets(page)).map((p) => p.name)).toEqual(['เปียโนของเรา']);
  // another sound, a new visit, and back
  await row(page, 'Celesta').click();
  await expect(heading(page, 'Celesta')).toBeVisible();
  await page.reload();
  await expect(library(page)).toBeVisible({ timeout: 15_000 });
  const mine = library(page).getByRole('list', { name: 'Preset ของฉัน' });
  await mine.getByRole('button', { name: /^เปียโนของเรา/ }).click();
  await expect(heading(page, 'เปียโนของเรา')).toBeVisible();
  const again = await free(page);
  expect(again.presetId).toBe('studio-grand');
  expect(again.params).toMatchObject({ brightness: shaped.params.brightness, dynamics: 0 });
  await ready(page);
  await silent(page, 'quiet before');
  await mine.getByRole('button', { name: /^เปียโนของเรา/ }).hover();
  await mine.getByRole('button', { name: 'ฟัง เปียโนของเรา' }).click();
  await heard(page, 'our sound introduces itself');
  // the way back to the sound as it came
  await page.getByRole('button', { name: 'คืนค่าเดิม' }).click();
  await expect(heading(page, 'Studio Grand Piano')).toBeVisible();
  await expect(page.getByRole('button', { name: 'คืนค่าเดิม' })).toHaveCount(0);
  // in a song
  await newSong(page);
  const id = page.url().split('#studio-')[1];
  await page.goto('./#keys');
  await expect(library(page)).toBeVisible();
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  await mine.getByRole('button', { name: /^เปียโนของเรา/ }).click();
  await expect.poll(async () => (await saved(page, id)).tracks[0]?.instrument?.label).toBe('เปียโนของเรา');
  await page.reload();
  await expect(library(page)).toBeVisible({ timeout: 15_000 });
  const t = (await saved(page, id)).tracks[0];
  expect(t.instrument).toMatchObject({ presetId: 'studio-grand', params: { dynamics: 0 } });
  await expect(heading(page, 'เปียโนของเรา')).toBeVisible();
});

test('the keys change their size, and every octave can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await tapOutput(page);
  await keyboard(page);
  const c4 = page.locator('[data-key="60"]');
  const width = async (): Promise<number> => (await c4.boundingBox())!.width;
  const range = page.getByRole('slider', { name: 'เลื่อนช่วงเสียงของคีย์บอร์ด' });
  const board = (await page
    .getByRole('group', { name: /^คีย์บอร์ด / })
    .locator('..')
    .boundingBox())!;
  const inView = async (pitch: number): Promise<boolean> => {
    const b = (await page.locator(`[data-key="${pitch}"]`).boundingBox())!;
    return b.x >= board.x - 1 && b.x + b.width <= board.x + board.width + 1;
  };
  const was = await width();
  expect(await inView(60)).toBe(true);
  expect(await inView(21), 'the lowest key is out of view').toBe(false);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'เพิ่มขนาดคีย์' }).click();
  expect(await width()).toBeGreaterThan(was * 1.3);
  expect(await inView(60), 'the hand stays where it was').toBe(true);
  const big = await width();
  await page.reload();
  await expect(c4).toBeVisible({ timeout: 15_000 });
  expect(await width(), 'the size is remembered').toBeCloseTo(big, 0);
  await page.getByRole('button', { name: 'ลดขนาดคีย์' }).click();
  expect(await width()).toBeLessThan(big);

  // with the small keyboard: a drag, a press beside the part that is seen, and the arrow keys
  const s = (await range.boundingBox())!;
  const mid = await middle(page.locator('[data-mini="60"]'));
  await drag(page, mid, { x: s.x + 2, y: mid.y });
  await expect.poll(() => inView(21)).toBe(true);
  await ready(page);
  await silent(page, 'quiet before the lowest key');
  await page.locator('[data-key="21"]').click({ delay: 250 });
  await heard(page, 'the lowest key', -60);
  await page.mouse.click(s.x + s.width - 4, mid.y);
  await expect.poll(() => inView(108)).toBe(true);
  await range.focus();
  await page.keyboard.press('Home');
  await expect.poll(() => inView(21)).toBe(true);
  for (let i = 0; i < 2; i++) await page.keyboard.press('PageUp');
  await expect.poll(() => inView(21)).toBe(false);
  await expect(range).toHaveAttribute('aria-valuetext', /^[A-G]\d ถึง [A-G]\d$/);
  // choosing an octave brings its keys back, and keys that sound light up in small too
  await page.getByRole('button', { name: 'ลดคู่แปด' }).click();
  await expect.poll(() => inView(48)).toBe(true);
  await page.keyboard.down('KeyA');
  await expect(page.locator('[data-key="48"][data-down]')).toBeVisible();
  await expect(page.locator('[data-mini="48"][data-down]')).toBeVisible();
  await page.keyboard.up('KeyA');
  await expect(page.locator('[data-down]')).toHaveCount(0);
});

for (const inSong of [false, true])
  test(`another sound is chosen while a key is held${inSong ? ', on a track' : ''}: the note rings on, the next one is new, nothing is left over`, async ({
    page,
  }) => {
    await tapOutput(page);
    if (inSong) await newSong(page);
    await keyboard(page);
    if (inSong) await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
    await row(page, 'Church Organ').click();
    await ready(page);
    await silent(page, 'quiet before');
    await page.keyboard.down('KeyA');
    await heard(page, 'the organ');
    await page.waitForTimeout(400);
    // a recording, one that is still to be loaded, and one that is calculated
    for (const n of ['Jazz Organ', 'Warm Keys', 'Celesta']) {
      await row(page, n).click();
      await expect(heading(page, n)).toBeVisible();
      await ready(page);
      await page.waitForTimeout(500);
      expect(await outputDb(page), `the held note goes on under ${n}`).toBeGreaterThan(-45);
    }
    await page.keyboard.up('KeyA');
    await silent(page, 'and ends with the key');
    await page.keyboard.down('KeyS');
    await heard(page, 'the new sound');
    await page.keyboard.up('KeyS');
    await silent(page, 'nothing is left over');
  });

test('a MIDI keyboard: velocity, pedal, and its knobs turn those on the screen', async ({ page }) => {
  await plugController(page);
  await tapOutput(page);
  await keyboard(page);
  await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
  await page.getByRole('button', { name: 'เชื่อมต่อคีย์บอร์ด MIDI' }).click();
  await expect(page.getByText('Test Controller')).toBeVisible();
  await page.keyboard.press('Escape');
  const loud = async (v: number): Promise<number> => {
    await silent(page, 'quiet before');
    await midi(page, 0x90, 60, v);
    await page.waitForTimeout(260);
    const db = await outputDb(page);
    await midi(page, 0x80, 60, 0);
    return db;
  };
  const [soft, hard] = [await loud(20), await loud(120)];
  expect(hard - soft, 'a hard key is louder').toBeGreaterThan(8);
  await silent(page, 'quiet before the pedal');
  await midi(page, 0xb0, 64, 127);
  await midi(page, 0x90, 60, 100);
  await page.waitForTimeout(200);
  await midi(page, 0x80, 60, 0);
  await page.waitForTimeout(900);
  expect(await outputDb(page), 'the pedal holds it').toBeGreaterThan(-50);
  await midi(page, 0xb0, 64, 0);
  await silent(page, 'the pedal lets go');
  await midi(page, 0xb0, 74, 127);
  await expect(knob(page, 'Brightness')).toHaveAttribute('aria-valuenow', '100');
  await midi(page, 0xb0, 91, 64);
  await expect.poll(async () => Number(await knob(page, 'Reverb').getAttribute('aria-valuenow'))).toBeGreaterThan(45);
  await midi(page, 0xb0, 73, 127);
  await expect.poll(async () => Number(await knob(page, 'Attack').getAttribute('aria-valuenow'))).toBeGreaterThan(1500);
  await expect.poll(async () => (await free(page)).params.attack).toBeGreaterThan(1500);
});

test('Grand Piano to MIDI: recorded, overdubbed, edited in the Piano Roll, quantized, automated, played back', async ({ page }) => {
  test.setTimeout(120_000);
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await tapOutput(page);
  await newSong(page, { bpm: 120 });
  const id = page.url().split('#studio-')[1];
  await page.goto('./#keys');
  await expect(library(page)).toBeVisible();
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  await row(page, 'Grand Piano').click();
  await ready(page);
  const play = async (code: string): Promise<void> => {
    await page.keyboard.press(code, { delay: 330 });
  };
  await take(page, async () => {
    await play('KeyA');
    await page.waitForTimeout(130);
    await play('KeyD');
  });
  await take(page, () => play('KeyG'));
  let p = await saved(page, id);
  expect(p.tracks).toHaveLength(1);
  expect(
    notesOf(p)
      .map((x) => x.pitch)
      .sort(),
    'the second take joins the first',
  ).toEqual([60, 64, 67]);
  for (const x of notesOf(p)) {
    expect(x.velocity).toBeGreaterThan(0);
    expect(x.duration).toBeGreaterThan(0.4);
    expect(x.duration).toBeLessThan(1.1);
  }
  await page.getByRole('button', { name: /^แก้ไขใน Piano Roll/ }).click();
  await inStudio(page);
  const roll = page.locator('[data-roll]');
  await expect(roll).toBeVisible();
  const notes = async (): Promise<Note[]> => notesOf(await saved(page, id)).sort((a, b) => a.pitch - b.pitch);
  await test.step('quantize', async () => {
    const n = (await notes())[0];
    const at = await cell(page, n.pitch, n.start + 0.2);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('q');
    await expect.poll(async () => (await notes()).every((x) => Math.abs(x.start * 4 - Math.round(x.start * 4)) < 1e-6)).toBe(true);
  });
  await test.step('a note is made longer', async () => {
    const n = (await notes())[0];
    const end = await cell(page, n.pitch, n.start + n.duration);
    await drag(page, { x: end.x - 3, y: end.y }, { x: end.x + 60, y: end.y });
    expect((await notes())[0].duration).toBeGreaterThan(n.duration);
    await page.keyboard.press('Control+z');
    expect((await notes())[0].duration).toBeCloseTo(n.duration, 3);
    await page.keyboard.press('Control+Shift+z');
    expect((await notes())[0].duration).toBeGreaterThan(n.duration);
  });
  await test.step('it plays back', async () => {
    await silent(page, 'quiet before');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await heard(page, 'the notes');
    await page.getByRole('button', { name: 'หยุดแล้วกลับไปจุดเริ่ม' }).click();
  });
  await test.step('automation of a knob of the sound panel', async () => {
    await panel(page, 'เครื่องดนตรี');
    await knob(page, 'Brightness').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'สร้างเส้น Automation' }).click();
    p = await saved(page, id);
    expect(p.tracks[0].automation?.map((l) => l.target)).toEqual(['inst:brightness']);
    await panel(page, 'เครื่องดนตรี');
    await expect(page.getByRole('group', { name: 'ปรับเสียง' }).locator('[data-marked]')).toHaveCount(1);
  });
  await page.reload();
  await inStudio(page);
  expect(notesOf(await saved(page, id))).toHaveLength(3);
});

test('Celesta to sound: an audio clip on the timeline that plays without the instrument', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await tapOutput(page);
  await newSong(page, { bpm: 120 });
  const id = page.url().split('#studio-')[1];
  await page.goto('./#keys');
  await expect(library(page)).toBeVisible();
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  await row(page, 'Celesta').click();
  await ready(page);
  await recordAs(page, 'Audio');
  await take(page, async () => {
    for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.press(k, { delay: 200 });
  });
  const p = await saved(page, id);
  const [clip] = p.tracks.filter((t) => t.type === 'audio').flatMap((t) => t.clips as AudioClip[]);
  expect(clip.duration).toBeGreaterThan(0.6);
  expect(notesOf(p), 'no notes were written').toHaveLength(0);
  await page.goto(`./#studio-${id}`);
  await inStudio(page);
  await silent(page, 'quiet before');
  await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
  await page.getByRole('button', { name: 'เล่น', exact: true }).click();
  await heard(page, 'the recording');
});

test('a synth keyboard opens in the Pro Synth, where all of it can be changed', async ({ page }) => {
  await tapOutput(page);
  await keyboard(page);
  await row(page, 'Warm Keys').click();
  const more = page.getByRole('button', { name: /^ปุ่มปรับเสียงเพิ่มเติม/ });
  await more.click();
  await page.getByRole('button', { name: 'แก้ใน Pro Synth' }).click();
  await page.waitForURL(/#synth$/);
  await expect(heading(page, 'Warm Keys')).toBeVisible();
  await silent(page, 'quiet before');
  await page.keyboard.down('KeyA');
  await heard(page, 'the same sound');
  await page.keyboard.up('KeyA');
  await page.reload();
  await expect(heading(page, 'Warm Keys')).toBeVisible({ timeout: 15_000 });
});

for (const [name, width, height] of [
  ['phone', 390, 844],
  ['phone on its side', 844, 390],
  ['tablet', 820, 1180],
] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test('the library, the controls and the keys are in reach of a finger', async ({ page }) => {
      await tapOutput(page);
      await page.goto('./#keys');
      const open = page.getByRole('button', { name: /^เลือกเสียง: / });
      const sheet = page.getByRole('dialog', { name: 'Keyboard Sound Library' });
      const sounds = name === 'tablet' ? library(page) : sheet;
      await expect(page.locator('[data-key="60"]')).toBeVisible({ timeout: 15_000 });
      if (name !== 'tablet') await open.tap();
      await sounds.getByRole('searchbox').fill('church');
      const star = sounds.getByRole('button', { name: 'เพิ่ม Church Organ ในรายการโปรด', exact: true });
      const b = (await star.boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(40);
      await star.tap();
      await sounds.getByRole('button', { name: 'Church Organ', exact: true }).tap();
      if (name !== 'tablet') {
        await expect(sheet).toHaveCount(0);
        await expect(open).toHaveAccessibleName('เลือกเสียง: Church Organ');
        await expect(page.getByRole('group', { name: 'เสียงโปรด' }).getByRole('button', { name: 'Church Organ' })).toBeAttached();
      }
      await ready(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const key = (await page.locator('[data-key="60"]').boundingBox())!;
      expect(key.width).toBeGreaterThanOrEqual(26);
      expect(key.height).toBeGreaterThanOrEqual(90);
      expect(key.y + key.height).toBeLessThanOrEqual(height + 1);
      await silent(page, 'quiet before');
      await page.locator('[data-key="60"]').tap();
      await heard(page, 'a finger plays it');
      // every group of controls
      const tabs = page.getByRole('radiogroup', { name: 'กลุ่มของปุ่มปรับเสียง' });
      if (name === 'tablet') await expect(tabs).toHaveCount(0);
      for (const [group, control] of [
        ['Envelope', 'Attack'],
        ['Tone', 'Resonance'],
        ['Space', 'Stereo Width'],
        ['Dynamics', 'Velocity Response'],
      ]) {
        if (name !== 'tablet') await tabs.getByRole('radio', { name: group }).tap();
        await expect(knob(page, control)).toBeVisible();
      }
    });
  });

test('the keyboard floats over the studio and keeps its library', async ({ page }) => {
  await newSong(page);
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Virtual Keyboard/ }).click();
  const w = page.getByRole('region', { name: 'หน้าต่าง Virtual Keyboard' });
  await expect(w.getByRole('region', { name: 'Keyboard Sound Library' })).toBeVisible();
  await expect(w.locator('[data-key="60"]')).toBeVisible();
  await expect(w.getByRole('slider', { name: 'เลื่อนช่วงเสียงของคีย์บอร์ด' })).toBeVisible();
  await home(page);
});
