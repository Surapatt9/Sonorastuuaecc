import type { UserPreset } from '../../src/model/userPresets';
import { midi, plugController, presets } from './band';
import { DEVICES, isPhone, r128 } from './master';
import {
  cell,
  clips,
  expect,
  heard,
  newSong,
  panel,
  recordAs,
  saved,
  silent,
  tapOutput,
  test,
  type AudioClip,
  type Locator,
  type MidiClip,
  type Page,
  type Project,
} from './studio';

test.describe.configure({ mode: 'parallel' });

/** the pads that were asked for, by name */
const ASKED: Record<string, string[]> = {
  พร้อมใช้: [
    'Warm Cloud',
    'Dream Atmosphere',
    'Live Band Pad',
    'Soft Strings',
    'Deep Space',
    'Emotional Layer',
    'Wide Juno',
    'Cinematic Air',
  ],
  'Warm Pad': ['Warm Analog Pad', 'Soft Warm Pad', 'Vintage Pad', 'Analog String Pad', 'Smooth Pad', 'Deep Warm Pad'],
  'Ambient Pad': ['Ambient Atmosphere', 'Air Pad', 'Dream Pad', 'Space Pad', 'Ethereal Pad', 'Floating Pad', 'Soft Atmosphere'],
  'String Pad': ['Warm Strings', 'Soft String Ensemble', 'Analog Strings', 'Cinematic Strings', 'Vintage String Pad', 'Orchestral Pad'],
  'Synth Pad': [
    'Analog Synth Pad',
    'Juno Style Pad',
    'Poly Synth Pad',
    'Digital Pad',
    'Detuned Synth Pad',
    'Retro Synth Pad',
    'Wide Stereo Pad',
  ],
  'Cinematic Pad': [
    'Epic Cinematic Pad',
    'Emotional Pad',
    'Deep Cinematic',
    'Dark Atmosphere',
    'Shimmer Pad',
    'Evolving Pad',
    'Dreamy Texture',
  ],
  'Special Pad': ['Choir Pad', 'Vocal Pad', 'Glass Pad', 'Bell Pad', 'Piano Pad', 'Organ Pad', 'Texture Pad'],
};
const EFFECTS = [
  'High Pass Filter',
  'Low Pass Filter',
  'Modulation',
  'Slow Phaser',
  'Chorus',
  'Ensemble',
  'Stereo Delay',
  'Reverb',
  'Hall Reverb',
  'Shimmer Reverb',
];
const library = (page: Page): Locator => page.getByRole('region', { name: 'Synth Pad Library' });
const pad = (page: Page, name: string): Locator => library(page).getByRole('button', { name, exact: true });
const chord = (page: Page, name: string): Locator => page.getByRole('button', { name: `คอร์ด ${name}`, exact: true });
const part = (page: Page, name: string): Promise<void> => page.getByRole('radio', { name, exact: true }).click();
const playing = (page: Page): Locator => page.locator('[data-playing]');
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });
/** keys that are lit on the large keyboard */
const lit = (page: Page): Promise<number[]> =>
  page
    .locator('[data-key][data-down]')
    .evaluateAll((l) => [...new Set(l.map((e) => Number((e as HTMLElement).dataset.key)))].sort((a, b) => a - b));
async function open(page: Page, s: object = {}): Promise<void> {
  await page.addInitScript((x) => {
    if (!localStorage.getItem('sonora.settings')) localStorage.setItem('sonora.settings', JSON.stringify(x));
  }, s);
  await tapOutput(page);
  await page.goto('./#pad');
  await expect(chord(page, 'Am')).toBeVisible({ timeout: 15_000 });
}
/** loudness of what leaves the page, twenty times a second */
async function trace(page: Page): Promise<() => Promise<number[]>> {
  await page.evaluate(() => {
    const w = window as unknown as { taps: Map<unknown, { sides: AnalyserNode[] }>; levels: number[]; watch?: number };
    w.levels = [];
    clearInterval(w.watch);
    const x = new Float32Array(16384);
    w.watch = window.setInterval(() => {
      let sum = 0;
      for (const t of w.taps.values())
        for (const n of t.sides) {
          n.getFloatTimeDomainData(x);
          for (let i = x.length - 3600; i < x.length; i++) sum += x[i] * x[i];
        }
      w.levels.push(10 * Math.log10(sum / 7200 + 1e-12));
    }, 50);
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { levels: number[]; watch?: number };
      clearInterval(w.watch);
      return w.levels;
    });
}
const lowest = (x: number[]): number => Math.min(...x);
const highest = (x: number[]): number => Math.max(...x);
const midiClips = (p: Project): MidiClip[] => p.tracks.flatMap((t) => t.clips).filter((c): c is MidiClip => c.kind === 'midi');

test('the library has all 48 pads, and one sound passes into the next while a chord is held', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  for (const [family, names] of Object.entries(ASKED)) {
    const list = page.getByRole('list', { name: `เสียง Pad ${family}` });
    for (const name of names) await expect(list.getByRole('button', { name, exact: true }), name).toBeAttached();
    await expect(list.getByRole('listitem')).toHaveCount(names.length);
  }
  await expect(page.getByRole('heading', { name: 'Warm Cloud', level: 2 })).toBeVisible();
  await chord(page, 'C').click();
  await heard(page, 'the chord', -40);
  await page.waitForTimeout(1500);
  const stop = await trace(page);
  for (const name of ['Warm Analog Pad', 'Choir Pad', 'Wide Juno', 'Soft Strings']) {
    await pad(page, name).click();
    await expect(page.getByRole('heading', { name, level: 2, exact: true })).toBeVisible();
    await page.waitForTimeout(1300);
    expect(await lit(page), name).toEqual([36, 60, 64, 67]);
  }
  const x = await stop();
  expect(lowest(x), `no gap between the sounds: ${x.map(Math.round).join(' ')}`).toBeGreaterThan(-45);
  expect(highest(x) - lowest(x)).toBeLessThan(20);
  await chord(page, 'C').click();
  await silent(page, 'the chord fades when it is tapped again');
  expect(await lit(page)).toEqual([]);
});

test('chords: named, shown on the keys, changed without a gap, and held for as long as they are wanted', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await pad(page, 'Warm Analog Pad').click();
  await chord(page, 'C').click();
  await expect(chord(page, 'C')).toHaveAttribute('aria-pressed', 'true');
  await heard(page, 'C', -40);
  await page.waitForTimeout(1000);
  const stop = await trace(page);
  for (const [name, root] of [
    ['G', 7],
    ['Am', 9],
    ['F', 5],
    ['C', 0],
  ] as const) {
    await chord(page, name).click();
    await expect(playing(page)).toContainText(new RegExp(`^${name}[A-G]`));
    expect((await lit(page))[0] % 12).toBe(root);
    await page.waitForTimeout(700);
  }
  await page.waitForTimeout(2500);
  const x = await stop();
  expect(highest(x) - lowest(x), `steady: ${x.map(Math.round).join(' ')}`).toBeLessThan(14);
  // every kind of chord is what its name says
  for (const [kind, name] of [
    ['Major', 'D'],
    ['Minor', 'Dm'],
    ['Major 7', 'Dmaj7'],
    ['Minor 7', 'Dm7'],
    ['Dominant 7', 'D7'],
    ['Sus2', 'Dsus2'],
    ['Sus4', 'Dsus4'],
    ['Add9', 'Dadd9'],
    ['Maj9', 'Dmaj9'],
    ['Min9', 'Dm9'],
  ]) {
    await page.getByRole('radio', { name: kind, exact: true }).click();
    await chord(page, name).click();
    await expect(playing(page), kind).toContainText(new RegExp(`^${name}[A-G]`));
  }
  await chord(page, 'Dm9').click();
  await expect(playing(page)).toBeEmpty();
});

test('keys: they fade by Release, Hold keeps them, the pedal and a MIDI controller work', async ({ page }) => {
  test.setTimeout(90_000);
  await plugController(page);
  await open(page);
  await pad(page, 'Warm Analog Pad').click();
  await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
  await page.getByRole('button', { name: 'เชื่อมต่อคีย์บอร์ด MIDI' }).click();
  await page.keyboard.press('Escape');
  for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.down(k);
  await expect(playing(page)).toContainText('C');
  await heard(page, 'three keys', -40);
  await page.waitForTimeout(1200);
  const stop = await trace(page);
  await page.waitForTimeout(200);
  for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.up(k);
  await page.waitForTimeout(3500);
  const x = await stop();
  const from = x[2];
  expect(x[7], `it does not stop at once: ${x.map(Math.round).join(' ')}`).toBeGreaterThan(from - 12);
  expect(x.at(-1)!).toBeLessThan(from - 30);

  // Hold: on after the hands have left, until the next chord
  await button(page, 'Hold').click();
  for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.down(k);
  for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.up(k);
  await page.waitForTimeout(1500);
  expect(await lit(page)).toEqual([60, 64, 67]);
  await heard(page, 'on hold', -40);
  await midi(page, 0x90, 65, 80);
  await midi(page, 0x90, 69, 80);
  await midi(page, 0x80, 65, 0);
  await midi(page, 0x80, 69, 0);
  await expect.poll(() => lit(page)).toEqual([65, 69]);
  await button(page, 'Hold').click();
  await expect.poll(() => lit(page)).toEqual([]);

  // the pedal, and the wheels of the controller
  await midi(page, 0xb0, 64, 127);
  await expect(button(page, 'Sustain')).toHaveAttribute('aria-pressed', 'true');
  await midi(page, 0x90, 60, 90);
  await midi(page, 0x80, 60, 0);
  await page.waitForTimeout(1200);
  await heard(page, 'held by the pedal', -40);
  await midi(page, 0xb0, 11, 32);
  await expect(page.getByRole('slider', { name: 'Expression' })).toHaveAttribute('aria-valuenow', '25');
  await midi(page, 0xb0, 1, 127);
  await expect(page.getByRole('slider', { name: 'Modulation Wheel' })).toHaveAttribute('aria-valuenow', '100');
  await midi(page, 0xb0, 11, 0);
  await silent(page, 'the expression pedal is closed');
  await midi(page, 0xb0, 11, 127);
  await heard(page, 'and open again', -40);
  await midi(page, 0xb0, 64, 0);
  await silent(page, 'the pedal is up');
});

test('fades: in from silence, out to silence, and the next chord is full again', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await pad(page, 'Organ Pad').click();
  await button(page, 'Live Band').click();
  await page.getByRole('radio', { name: '2 วิ', exact: true }).click();
  await button(page, 'Fade In').click();
  await expect(button(page, 'Fade In')).toHaveAttribute('aria-pressed', 'true');
  const up = await trace(page);
  await chord(page, 'C').click();
  await page.waitForTimeout(2800);
  const a = await up();
  await expect(button(page, 'Fade In')).toHaveAttribute('aria-pressed', 'false');
  const full = a.at(-1)!;
  const started = a.findIndex((v) => v > -90);
  expect(a[started + 8], `rising: ${a.map(Math.round).join(' ')}`).toBeLessThan(full - 9);
  expect(a[started + 22]).toBeLessThan(full - 2);
  const down = await trace(page);
  await button(page, 'Fade Out').click();
  await page.waitForTimeout(1000);
  await expect(button(page, 'Fade Out')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  const b = await down();
  expect(b[18], `falling: ${b.map(Math.round).join(' ')}`).toBeLessThan(full - 3);
  expect(b[18]).toBeGreaterThan(full - 30);
  await silent(page, 'nothing is left');
  await expect(chord(page, 'C')).toHaveAttribute('aria-pressed', 'false');
  await chord(page, 'F').click();
  await expect.poll(async () => lowest([await level(page)]), { timeout: 5000 }).toBeGreaterThan(full - 6);
  // volume and expression are heard, too
  await page.locator('input[aria-label=Expression]').fill('50');
  await expect.poll(() => level(page)).toBeLessThan(full - 8);
  await page.locator('input[aria-label=Expression]').fill('100');
  await expect.poll(() => level(page)).toBeGreaterThan(full - 6);
  await page.getByRole('slider', { name: 'Volume', exact: true }).fill('-30');
  await expect.poll(() => level(page)).toBeLessThan(full - 20);
});
const level = async (page: Page): Promise<number> => {
  const stop = await trace(page);
  await page.waitForTimeout(160);
  return (await stop()).at(-1)!;
};

test('a progression follows tempo and bars, is recorded as notes, and is edited in the Piano Roll', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript((x) => localStorage.setItem('sonora.settings', JSON.stringify(x)), { countInBars: 1, instrumentRecord: 'midi' });
  await tapOutput(page);
  await newSong(page, { bpm: 200 });
  const id = page.url().split('#studio-')[1];
  await page.goto('./#pad');
  await button(page, 'เพิ่มลงเพลง').click();
  await pad(page, 'Warm Analog Pad').click();
  await button(page, 'เล่นลำดับคอร์ด').click();
  const steps = page.getByRole('list', { name: 'ลำดับคอร์ด' });
  await expect(steps.locator('[aria-current]')).toContainText('G', { timeout: 5000 });
  // the record button is pressed while it plays: it begins anew with the first bar
  await button(page, 'บันทึก').first().click();
  await expect(button(page, 'หยุดบันทึก').first()).toBeVisible();
  await expect(steps.locator('[aria-current]')).toContainText('F', { timeout: 15_000 });
  await page.getByRole('slider', { name: 'Expression' }).press('ArrowDown');
  await page.waitForTimeout(300);
  await button(page, 'หยุดบันทึก').first().click();
  await expect(button(page, 'เล่นลำดับคอร์ด')).toBeVisible();
  let p = await saved(page, id);
  const [clip] = midiClips(p);
  const at = (beat: number): number[] =>
    clip.notes
      .filter((x) => clip.start + x.start <= beat + 0.01 && clip.start + x.start + x.duration > beat + 0.01)
      .map((x) => x.pitch % 12)
      .sort((a, b) => a - b);
  const set = (l: number[]): number[] => [...new Set(l)];
  expect(set(at(1)), 'C').toEqual([0, 4, 7]);
  expect(set(at(5)), 'G').toEqual([2, 7, 11]);
  expect(set(at(9)), 'Am').toEqual([0, 4, 9]);
  expect(set(at(13)), 'F').toEqual([0, 5, 9]);
  for (const x of clip.notes) {
    expect(Math.abs(((clip.start + x.start + 0.05) % 4) - 0.05), `on the bar: ${clip.start + x.start}`).toBeLessThan(0.05);
    expect(x.duration, JSON.stringify(clip.notes.map((n) => [n.pitch, n.start.toFixed(2), n.duration.toFixed(2)]))).toBeGreaterThan(1);
    expect(x.velocity).toBeGreaterThan(40);
  }
  expect(p.tracks[0].automation?.find((l) => l.target === 'expression')?.points.some((x) => x.value === 90)).toBe(true);

  await button(page, 'แก้ไขใน Piano Roll').click();
  await expect(page.locator('[data-roll]')).toBeVisible();
  const on = await cell(page, clip.notes[0].pitch, clip.notes[0].start + 1);
  await page.mouse.click(on.x, on.y);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowUp');
  p = await saved(page, id);
  expect(Math.min(...midiClips(p)[0].notes.map((x) => x.pitch))).toBe(Math.min(...clip.notes.map((x) => x.pitch)) + 1);
  await button(page, 'เล่น').first().click();
  await heard(page, 'the clip plays through the pad', -40);
});

test('written into the song, a progression can be heard, mixed and exported; Audio records it with its effects', async ({ page }, info) => {
  test.setTimeout(150_000);
  await page.addInitScript((x) => localStorage.setItem('sonora.settings', JSON.stringify(x)), {
    countInBars: 0,
    instrumentRecord: 'audio',
  });
  await tapOutput(page);
  await newSong(page, { bpm: 160, key: 'G' });
  const id = page.url().split('#studio-')[1];
  await page.goto('./#pad');
  await page.getByRole('combobox', { name: 'ลำดับคอร์ดสำเร็จรูป' }).selectOption({ label: 'G D Em C' });
  await page.getByRole('button', { name: /^คอร์ดที่ 2: D/ }).click();
  await page.getByRole('radio', { name: '2 ห้อง', exact: true }).click();
  await page.keyboard.press('Escape');
  await button(page, 'วางลงเพลง').click();
  await page.getByRole('menuitem', { name: 'หนึ่งรอบ' }).click();
  let p = await saved(page, id);
  const [clip] = midiClips(p);
  expect(clip).toMatchObject({ start: 0, length: 20, name: 'G D Em C' });
  expect(p.tracks[0].instrument!.presetId).toBe('pad-warm-cloud');

  // the same pad once more, by its sound
  await recordAs(page, 'Audio');
  await chord(page, 'G').click();
  await button(page, 'บันทึก').first().click();
  await expect(button(page, 'หยุดบันทึก').first()).toBeVisible();
  await page.waitForTimeout(3000);
  await button(page, 'หยุดบันทึก').first().click();
  await expect.poll(async () => (await saved(page, id)).tracks.length, { timeout: 10_000 }).toBe(2);
  p = await saved(page, id);
  const take = p.tracks[1].clips[0] as AudioClip;
  expect(take.kind).toBe('audio');
  expect(take.duration).toBeGreaterThan(2);

  await page.goto(`./#export-${id}`);
  await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
  await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 60_000 });
  const [d] = await Promise.all([page.waitForEvent('download'), button(page, 'ดาวน์โหลด').click()]);
  const file = info.outputPath('song.bin');
  await d.saveAs(file);
  const { lufs } = r128(file);
  expect(lufs).toBeGreaterThan(-40);
  expect(lufs).toBeLessThan(-5);
});

test('the pad goes on under drums, and stops from any page', async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  await pad(page, 'Live Band Pad').click();
  await button(page, 'เล่นลำดับคอร์ด').click();
  await heard(page, 'the pad', -45);
  await page.goto('./#drums');
  await expect(button(page, 'หยุด Synth Pad')).toBeVisible();
  await page.waitForTimeout(1200);
  const stop = await trace(page);
  for (let i = 0; i < 12; i++) await page.keyboard.press(i % 2 ? 'KeyS' : 'KeyA', { delay: 90 });
  await page.waitForTimeout(1500);
  const x = await stop();
  expect(lowest(x), x.map(Math.round).join(' ')).toBeGreaterThan(-50);
  await page.goto('./#bass');
  await page.waitForTimeout(400);
  await heard(page, 'still there', -45);
  await button(page, 'หยุด Synth Pad').click();
  await silent(page, 'stopped from the bass');
  await expect(button(page, 'หยุด Synth Pad')).toHaveCount(0);
});

test('every mode sounds different, and the sound panel and all ten effects work on the pad', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  await pad(page, 'Warm Analog Pad').click();
  const mode = (name: string): Promise<void> => page.getByRole('radiogroup', { name: 'โหมดคลอเพลง' }).getByRole('radio', { name }).click();
  await mode('Rhythmic Pad');
  await chord(page, 'C').click();
  await page.waitForTimeout(1200);
  let stop = await trace(page);
  await page.waitForTimeout(2600);
  let x = await stop();
  expect(highest(x) - lowest(x), `it pulses: ${x.map(Math.round).join(' ')}`).toBeGreaterThan(4);
  await mode('Arpeggiated Pad');
  await page.getByRole('combobox', { name: 'ความถี่โน้ต' }).selectOption('1/4');
  const seen = new Set<string>();
  for (let i = 0; i < 24; i++) {
    seen.add((await lit(page)).join());
    await page.waitForTimeout(110);
  }
  expect(seen.size, [...seen].join(' | ')).toBeGreaterThan(3);
  await mode('Layered Pad');
  await expect(button(page, '2 ชั้น')).toBeVisible();
  await button(page, '2 ชั้น').click();
  await button(page, 'เพิ่มอีกชั้น').click();
  await expect(page.getByRole('region', { name: 'ชั้นที่ 3' })).toBeVisible();
  await page.keyboard.press('Escape');
  await mode('Sustained Chord');
  await page.waitForTimeout(1500);
  stop = await trace(page);
  await page.waitForTimeout(1500);
  x = await stop();
  expect(highest(x) - lowest(x), `it stands: ${x.map(Math.round).join(' ')}`).toBeLessThan(6);

  await part(page, 'ปรับเสียง');
  const box = page.getByRole('group', { name: 'ปรับเสียง' });
  for (const name of ['Attack', 'Decay', 'Sustain', 'Release', 'Cutoff', 'Resonance', 'Detune', 'Stereo Width', 'Volume'])
    await expect(box.getByRole('slider', { name, exact: true }), name).toBeVisible();
  // the attack that a fast mode made short is back
  await expect(box.getByRole('slider', { name: 'Attack' })).not.toHaveAttribute('aria-valuetext', /^20 ms/);
  const loud = await level(page);
  await box.getByRole('slider', { name: 'Cutoff' }).press('Home');
  await expect.poll(() => level(page), { message: 'the filter is closed while the chord sounds' }).toBeLessThan(loud - 8);
  await box.getByRole('slider', { name: 'Cutoff' }).press('End');

  await part(page, 'เอฟเฟกต์');
  const list = page.getByRole('list', { name: 'เอฟเฟกต์ในตัวเสียง' });
  await expect(list.getByRole('listitem')).toHaveCount(EFFECTS.length);
  for (const name of EFFECTS) {
    await list.getByRole('button', { name: `ปรับ ${name}`, exact: true }).click();
    const off = list.getByRole('button', { name: `ปิด ${name}`, exact: true });
    if (!(await off.count())) await list.getByRole('button', { name: `เปิด ${name}`, exact: true }).click();
    await expect(off).toBeVisible();
    await expect(page.locator('[data-tone] [role=slider]').first()).toBeVisible();
  }
  await page.waitForTimeout(400);
  await heard(page, 'through all ten', -50);
});

test('a pad of my own is saved with its sound, not with my chords, and comes back after a reload', async ({ page }) => {
  await open(page);
  await pad(page, 'Smooth Pad').click();
  await part(page, 'ปรับเสียง');
  const release = page.getByRole('group', { name: 'ปรับเสียง' }).getByRole('slider', { name: 'Release' });
  await release.press('End');
  const value = await release.getAttribute('aria-valuetext');
  await button(page, 'บันทึก Preset').click();
  await page.getByRole('textbox', { name: 'ชื่อพรีเซ็ต' }).fill('ปูใต้คอรัส');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await presets(page)).length).toBe(1);
  const [mine] = (await presets(page)) as UserPreset<'sound'>[];
  expect(mine.data).toMatchObject({ presetId: 'pad-smooth' });
  expect(mine.data.pad).toBeUndefined();
  await pad(page, 'Glass Pad').click();
  await page.reload();
  await expect(library(page).getByRole('heading', { name: 'Preset ของฉัน' })).toBeVisible();
  await library(page)
    .getByRole('button', { name: /^ปูใต้คอรัส/ })
    .first()
    .click();
  await part(page, 'ปรับเสียง');
  await expect(release).toHaveAttribute('aria-valuetext', value!);
});

for (const [device, use] of DEVICES)
  test.describe(device, () => {
    test.use(use);
    test(`${device}: chords, Live Band and everything on it within reach`, async ({ page }) => {
      await open(page);
      const inside = async (l: Locator, name: string): Promise<void> => {
        await l.scrollIntoViewIfNeeded();
        const b = (await l.boundingBox())!;
        const v = page.viewportSize()!;
        expect(b.x >= 0 && b.x + b.width <= v.width + 1, `${name} lies in the window`).toBe(true);
        if (device !== 'desktop') expect(Math.min(b.width, b.height), `${name} can be hit with a finger`).toBeGreaterThanOrEqual(36);
      };
      for (const name of ['C', 'Dm', 'G']) await inside(chord(page, name), name);
      await button(page, 'Live Band').click();
      await inside(
        isPhone(page) ? page.getByRole('button', { name: 'เลือกเสียง: Warm Cloud' }) : button(page, 'Warm Cloud').last(),
        'the preset',
      );
      for (const name of ['Hold', 'Fade In', 'Fade Out', 'ช้าลง 1 BPM', 'เร็วขึ้น 1 BPM', 'เล่นลำดับคอร์ด'])
        await inside(button(page, name).last(), name);
      await expect(page.getByRole('list', { name: 'ลำดับคอร์ด' }).getByRole('listitem')).toHaveCount(5);
      await expect(page.getByRole('slider', { name: 'Volume', exact: true })).toBeAttached();
      await expect(page.getByLabel('BPM ของ Pad')).toHaveValue('120');
      await expect(page.getByRole('button', { name: /^คีย์/ }).last()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (device === 'desktop') await chord(page, 'Am').click();
      else await chord(page, 'Am').tap();
      await expect(page.locator('[data-now]')).toHaveText('Am');
      await heard(page, 'a chord by finger', -45);
      if (isPhone(page)) await expect(page.locator('[data-key]').first()).toBeAttached();
    });
  });

test('in the studio a pad track has its chords, Hold and the sound panel', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, {});
  await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Pad Track/ }).click();
  await page.getByRole('menuitem', { name: 'Ambient Pad' }).click();
  await page.getByRole('menuitem', { name: 'Space Pad' }).click();
  const box = await panel(page, 'เครื่องดนตรี');
  await expect(box.getByRole('button', { name: 'Hold', exact: true })).toBeVisible();
  await expect(box.getByRole('slider', { name: 'Detune', exact: true })).toBeVisible();
  await box.getByRole('button', { name: 'คอร์ด Em', exact: true }).click();
  await heard(page, 'the track', -50);
  await expect(clips(page)).toHaveCount(0);
});
