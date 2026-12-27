import {
  addTrack,
  beatNow,
  cell,
  clips,
  drag,
  expect,
  newSong,
  panel,
  saved,
  test,
  trackHead,
  type AudioClip,
  type MidiClip,
  type Page,
  type Project,
} from './studio';
import { voiceFile } from './voice';

test.describe.configure({ mode: 'parallel' });
const PX = 28;
/** a point on the timeline; `y` counts from the top of the track, 8 is the title of a clip */
const spot = async (page: Page, row: number, beat: number, y = 44): Promise<{ x: number; y: number }> => {
  const b = (await page.locator('[data-lane]').nth(row).boundingBox())!;
  return { x: b.x + beat * PX, y: b.y + y };
};
const layout = (p: Project): [number, number][][] =>
  p.tracks.map((t) =>
    t.clips
      .map((c): [number, number] => [c.start, c.kind === 'midi' ? c.length : Math.round(((c.duration * p.bpm) / 60) * 1000) / 1000])
      .sort((a, b) => a[0] - b[0]),
  );
const now = async (page: Page): Promise<[number, number][][]> => layout(await saved(page));
const piano = async (page: Page): Promise<void> => {
  await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Grand Piano');
  await panel(page, 'Editor');
  const make = page.getByRole('button', { name: /^สร้างคลิป/ });
  if (await make.count()) await make.first().click();
};
const tool = (page: Page, name: RegExp): Promise<void> =>
  page.getByRole('toolbar', { name: 'เครื่องมือตัดต่อ' }).getByRole('button', { name }).click();
const notes = async (page: Page, track = 0, clip = 0): Promise<[number, number, number, number][]> =>
  ((await saved(page)).tracks[track].clips[clip] as MidiClip).notes.map((n) => [n.pitch, n.start, n.duration, n.velocity]);

test('clips move, copy, stretch, loop, split and go away, and every step can be undone', async ({ page }) => {
  await newSong(page, { bpm: 120 });
  await piano(page);
  await piano(page);
  await page.keyboard.press('Control+z');
  expect(await now(page)).toEqual([[[0, 8]], []]);
  // over by a bar, then down to the other track as a copy
  await drag(page, await spot(page, 0, 1), await spot(page, 0, 5));
  expect(await now(page)).toEqual([[[4, 8]], []]);
  await page.keyboard.down('Alt');
  await drag(page, await spot(page, 0, 5), await spot(page, 1, 5));
  await page.keyboard.up('Alt');
  expect(await now(page)).toEqual([[[4, 8]], [[4, 8]]]);
  // both edges, then the loop handle in the corner of the title
  await drag(page, await spot(page, 0, 11.92), await spot(page, 0, 7.92));
  await drag(page, await spot(page, 0, 4.08), await spot(page, 0, 5.08));
  expect((await now(page))[0]).toEqual([[5, 3]]);
  await drag(page, await spot(page, 0, 7.75, 9), await spot(page, 0, 16.75, 9));
  let p = await saved(page);
  expect(layout(p)[0]).toEqual([[5, 12]]);
  expect((p.tracks[0].clips[0] as MidiClip).loop).toMatchObject({ length: 3 });
  // knife and eraser
  await tool(page, /^มีดตัดคลิป/);
  const cutAt = await spot(page, 1, 8);
  await page.mouse.click(cutAt.x, cutAt.y);
  expect((await now(page))[1]).toEqual([
    [4, 4],
    [8, 4],
  ]);
  await tool(page, /^ยางลบ/);
  await drag(page, await spot(page, 1, 5), await spot(page, 1, 10));
  expect((await now(page))[1]).toEqual([]);
  await page.keyboard.press('Control+z');
  expect((await now(page))[1]).toEqual([
    [4, 4],
    [8, 4],
  ]);
  await page.keyboard.press('Escape');
  await tool(page, /^เลือกและย้าย/);
  // choose with a frame, join, mute, take out of the loop
  await drag(page, await spot(page, 1, 3), await spot(page, 1, 9));
  await tool(page, /^รวมคลิป MIDI/);
  expect((await now(page))[1]).toEqual([[4, 8]]);
  await page.keyboard.press('n');
  expect((await saved(page)).tracks[1].clips[0].muted).toBe(true);
  await page.keyboard.press('n');
  expect((await saved(page)).tracks[1].clips[0].muted).toBeFalsy();
  // copy and paste at the playhead, cut, duplicate, delete
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+v');
  expect((await now(page))[1]).toEqual([
    [4, 8],
    [16, 8],
  ]);
  await page.keyboard.press('Control+d');
  expect((await now(page))[1]).toEqual([
    [4, 8],
    [16, 8],
    [24, 8],
  ]);
  await page.keyboard.press('Control+x');
  expect((await now(page))[1]).toEqual([
    [4, 8],
    [16, 8],
  ]);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect(await now(page)).toEqual([[], []]);
  for (let i = 0; i < 30; i++) await page.keyboard.press('Control+z');
  p = await saved(page);
  expect(p.tracks).toEqual([]);
  for (let i = 0; i < 30; i++) await page.keyboard.press('Control+Shift+z');
  expect(await now(page)).toEqual([[], []]);
});

test('tracks: name, colour, order, copy, delete, volume, pan, mute, solo', async ({ page }) => {
  await newSong(page, { starter: 'วงดนตรี' });
  const names = async (): Promise<string[]> => (await saved(page)).tracks.map((t) => t.name);
  const act = async (name: string, ...path: string[]): Promise<void> => {
    await trackHead(page, name).click({ button: 'right', position: { x: 60, y: 14 } });
    for (const s of path) {
      await page
        .getByRole(/^สีที่/.test(s) ? 'menuitemradio' : 'menuitem', { name: s })
        .first()
        .click();
      await page.waitForTimeout(120);
    }
  };
  await trackHead(page, 'เบส')
    .getByRole('button', { name: /^ชื่อแทร็ก/ })
    .dblclick();
  await page.getByLabel('ชื่อแทร็ก', { exact: true }).fill('เบสหนา');
  await page.keyboard.press('Enter');
  await act('กีตาร์', 'เปลี่ยนชื่อ');
  await page.getByLabel('ชื่อแทร็ก', { exact: true }).fill('โปร่ง');
  await page.keyboard.press('Enter');
  expect(await names()).toEqual(['กลองชุด', 'เบสหนา', 'โปร่ง', 'เปียโน', 'เสียงร้อง']);
  const before = (await saved(page)).tracks[1].color;
  await act('เบสหนา', 'สีแทร็ก', 'สีที่ 9');
  expect((await saved(page)).tracks[1].color).not.toBe(before);
  await act('เปียโน', 'ย้ายขึ้น');
  expect(await names()).toEqual(['กลองชุด', 'เบสหนา', 'เปียโน', 'โปร่ง', 'เสียงร้อง']);
  const grip = (await trackHead(page, 'กลองชุด').boundingBox())!;
  const h = grip.height;
  await drag(page, { x: grip.x + 22, y: grip.y + 20 }, { x: grip.x + 22, y: grip.y + 20 + h * 2 });
  expect(await names()).toEqual(['เบสหนา', 'เปียโน', 'กลองชุด', 'โปร่ง', 'เสียงร้อง']);
  await act('โปร่ง', 'ทำสำเนาแทร็ก');
  expect(await names()).toHaveLength(6);
  const copy = (await saved(page)).tracks[4];
  expect(copy.clips).toHaveLength(1);
  await act(copy.name, 'ลบแทร็ก');
  expect(await names()).toEqual(['เบสหนา', 'เปียโน', 'กลองชุด', 'โปร่ง', 'เสียงร้อง']);
  const head = trackHead(page, 'เปียโน');
  await head.getByRole('button', { name: 'Mute' }).click();
  await head.getByRole('button', { name: 'Solo' }).click();
  expect((await saved(page)).tracks[1]).toMatchObject({ mute: true, solo: true });
  await page.keyboard.press('t');
  await page.keyboard.press('o');
  expect((await saved(page)).tracks[1]).toMatchObject({ mute: false, solo: false });
  const fader = (await head.getByRole('slider', { name: /^ระดับเสียง/ }).boundingBox())!;
  await drag(
    page,
    { x: fader.x + fader.width * 0.6, y: fader.y + fader.height / 2 },
    { x: fader.x + fader.width * 0.3, y: fader.y + fader.height / 2 },
  );
  expect((await saved(page)).tracks[1].volume).toBeLessThan(-12);
  const pan = head.getByRole('slider', { name: 'Pan' });
  await pan.focus();
  await page.keyboard.press('Home');
  expect((await saved(page)).tracks[1].pan).toBe(-1);
  await pan.dblclick();
  expect((await saved(page)).tracks[1].pan).toBe(0);
});

test('tempo, key, metre, markers, loop range and time itself can change at any moment', async ({ page }) => {
  await newSong(page, { starter: 'วงดนตรี', key: 'C' });
  const first = await saved(page);
  const root = (p: Project): number => (p.tracks[1].clips[0] as MidiClip).notes[0].pitch;
  await page.getByRole('button', { name: /^คีย์เพลง/ }).click();
  await page.getByRole('radio', { name: 'D Major' }).click();
  expect(root(await saved(page)) - root(first)).toBe(2);
  await page.getByRole('switch', { name: /^ย้ายโน้ตตามคีย์/ }).click();
  await page.getByRole('radio', { name: 'E Major' }).click();
  let p = await saved(page);
  expect(p.key).toEqual({ tonic: 4, mode: 'major' });
  expect(root(p) - root(first)).toBe(2);
  await page.getByRole('radio', { name: 'Minor', exact: true }).click();
  expect((await saved(page)).key.mode).toBe('minor');
  await page.keyboard.press('Escape');
  for (const s of ['3/4', '6/8', '2/4', '4/4']) {
    await page.getByLabel('Time Signature', { exact: true }).selectOption(s);
    expect((await saved(page)).timeSignature).toEqual({ beats: Number(s[0]), unit: Number(s[2]) });
  }
  // tapping twice a second is 120
  const tap = (await page.getByRole('button', { name: 'Tap Tempo' }).boundingBox())!;
  await page.mouse.move(tap.x + 20, tap.y + 12);
  for (let i = 0; i < 6; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(494);
  }
  const tapped = (await saved(page)).bpm;
  expect(tapped).toBeGreaterThan(108);
  expect(tapped).toBeLessThan(126);
  const word = page.getByRole('group', { name: 'ความเร็วเพลง' }).getByText('BPM', { exact: true });
  const w = (await word.boundingBox())!;
  await drag(page, { x: w.x + 8, y: w.y + 6 }, { x: w.x + 8, y: w.y + 46 });
  expect((await saved(page)).bpm).toBe(Math.round(tapped - 20));
  await page.getByLabel('BPM', { exact: true }).fill('9999');
  await page.keyboard.press('Enter');
  expect((await saved(page)).bpm).toBe(300);
  await page.getByLabel('BPM', { exact: true }).fill('98.5');
  await page.keyboard.press('Enter');
  expect((await saved(page)).bpm).toBe(98.5);
  // tempo while it plays: the song goes on from the same place
  await page.keyboard.press('Space');
  await page.waitForTimeout(700);
  const a = await beatNow(page);
  await page.getByRole('button', { name: 'เพิ่ม BPM' }).click();
  await page.waitForTimeout(400);
  const b = await beatNow(page);
  expect(b).toBeGreaterThanOrEqual(a);
  expect(b - a).toBeLessThan(3);
  await page.keyboard.press('Space');
  // markers and the loop strip
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('m');
  const flag = page.getByRole('button', { name: /^ชื่อหมุด/ });
  await flag.dblclick();
  await page.getByLabel('ชื่อหมุด', { exact: true }).fill('ฮุก');
  await page.keyboard.press('Enter');
  p = await saved(page);
  expect(p.markers).toMatchObject([{ name: 'ฮุก', beat: 8 }]);
  const strip = (await page.getByRole('button', { name: 'ช่วงวนซ้ำ' }).boundingBox())!;
  const x0 = strip.x - p.loop.start * PX;
  await drag(page, { x: x0 + 20 * PX, y: strip.y + 5 }, { x: x0 + 28 * PX, y: strip.y + 5 });
  expect((await saved(page)).loop).toEqual({ enabled: true, start: 20, end: 28 });
  await page.keyboard.press('l');
  expect((await saved(page)).loop.enabled).toBe(false);
  await page.keyboard.press('l');
  // one empty bar in front of everything, then the loop range is taken out
  const before = layout(await saved(page));
  await page.mouse.click(x0 + 2, strip.y + 24, { button: 'right' });
  await page.getByRole('menuitem', { name: 'แทรกห้องว่าง 1 ห้อง' }).click();
  p = await saved(page);
  expect(layout(p)[1][0][0]).toBe(before[1][0][0] + 4);
  expect(p.markers[0].beat).toBe(12);
  expect(p.loop).toMatchObject({ start: 24, end: 32 });
  await page.mouse.click(x0 + 2, strip.y + 24, { button: 'right' });
  await page.getByRole('menuitem', { name: 'ลบช่วงวนซ้ำออกจากเพลง' }).click();
  const end = (q: Project): number => Math.max(...layout(q)[1].map(([s, l]) => s + l));
  expect(end(await saved(page))).toBe(end(p) - 8);
});

test('piano roll: draw, choose, move, resize, velocity, quantize, copy, chords, scale lock, zoom', async ({ page }) => {
  await newSong(page, { bpm: 120, key: 'C' });
  await piano(page);
  const bar = page.getByRole('toolbar', { name: 'เครื่องมือ Piano Roll' });
  const click = async (pitch: number, beat: number): Promise<void> => {
    const p = await cell(page, pitch, beat);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(40);
  };
  // off the grid on purpose
  await bar.getByLabel('กริดของโน้ต').selectOption('off');
  for (const [p, b] of [
    [60, 0.13],
    [64, 1.1],
    [67, 2.12],
  ])
    await click(p, b);
  expect((await notes(page)).every(([, s]) => Math.abs(s - Math.round(s)) > 0.04)).toBe(true);
  await bar.getByLabel('กริดของโน้ต').selectOption('1/4');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('q');
  expect((await notes(page)).map(([p, s]) => [p, s])).toEqual([
    [60, 0],
    [64, 1],
    [67, 2],
  ]);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Shift+ArrowUp');
  expect((await notes(page)).map(([p]) => p)).toEqual([73, 77, 80]);
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  expect((await notes(page)).map(([p, s]) => [p, s])).toEqual([
    [60, 1],
    [64, 2],
    [67, 3],
  ]);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowRight');
  expect((await notes(page)).every(([, , d]) => d > 1)).toBe(true);
  // velocity: typed for the selection, painted in the lane
  await bar.getByLabel('Velocity').fill('64');
  await page.keyboard.press('Enter');
  expect((await notes(page)).map((n) => n[3])).toEqual([64, 64, 64]);
  const roll = (await page.locator('[data-roll]').boundingBox())!;
  const [keyW, , lane, px] = (await page.locator('[data-roll]').getAttribute('data-roll'))!.split(',').map(Number);
  await page.keyboard.press('Escape');
  await drag(
    page,
    { x: roll.x + keyW + 1, y: roll.y + roll.height - lane + 8 },
    { x: roll.x + keyW + 2 * px + 2, y: roll.y + roll.height - 12 },
  );
  const v = (await notes(page)).map((n) => n[3]);
  expect(v[0]).toBeGreaterThan(100);
  expect(v[1]).toBeLessThan(v[0]);
  expect(v[2]).toBeLessThan(v[1]);
  // copy and paste at the playhead, repeat, double-click removes one, Delete removes the rest
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(80);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+v');
  expect(await notes(page)).toHaveLength(6);
  await page.keyboard.press('Control+d');
  expect(await notes(page)).toHaveLength(9);
  const on = await cell(page, 60, 1.3);
  await page.mouse.dblclick(on.x, on.y);
  expect(await notes(page)).toHaveLength(8);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  expect(await notes(page)).toHaveLength(0);
  // frame selection with the arrow tool, then chords and the scale lock
  await bar.getByLabel('สิ่งที่วางเมื่อคลิก').selectOption('triad');
  await click(60, 0.2);
  expect((await notes(page)).map(([p]) => p)).toEqual([60, 64, 67]);
  await bar.getByLabel('สิ่งที่วางเมื่อคลิก').selectOption('seventh');
  await click(62, 2.2);
  expect((await notes(page)).slice(3).map(([p]) => p)).toEqual([62, 65, 69, 72]);
  await bar.getByRole('button', { name: /^เลือก:/ }).click();
  for (let i = 0; i < 3; i++) await bar.getByRole('button', { name: 'แถวเตี้ยลง' }).click();
  await page
    .locator('[data-roll]')
    .getByRole('application')
    .evaluate((el) => {
      el.scrollTop = 450;
    });
  await drag(page, await cell(page, 60, 1.6), await cell(page, 74, 3.8));
  await expect(bar).toContainText('เลือก 4 จาก 7');
  await page.keyboard.press('Delete');
  expect(await notes(page)).toHaveLength(3);
  await bar.getByLabel('สิ่งที่วางเมื่อคลิก').selectOption('note');
  await bar.getByRole('button', { name: /^ดินสอ/ }).click();
  await bar.getByRole('button', { name: /^ล็อกโน้ต/ }).click();
  await click(66, 3.2);
  expect([65, 67]).toContain((await notes(page)).at(-1)![0]);
  const size = async (): Promise<number[]> => (await page.locator('[data-roll]').getAttribute('data-roll'))!.split(',').map(Number);
  const [, , , w0, r0] = await size();
  await bar.getByRole('button', { name: 'ซูมเข้าแนวนอน' }).click();
  await bar.getByRole('button', { name: 'แถวสูงขึ้น' }).click();
  const [, , , w1, r1] = await size();
  expect(w1).toBeGreaterThan(w0);
  expect(r1).toBeGreaterThan(r0);
  await bar.getByRole('button', { name: 'เห็นทั้งคลิป' }).click();
  expect((await size())[3]).not.toBe(w1);
});

test('audio editor: choose a part, cut it out, crop, fade, gain, normalize, split, loop', async ({ page }) => {
  await newSong(page, { bpm: 120 });
  await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
  const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'นำเข้าไฟล์เสียงหรือ MIDI' }).click()]);
  await f.setFiles(voiceFile());
  await expect(clips(page)).toHaveCount(1);
  await clips(page).click();
  const ed = await panel(page, 'Editor');
  const wave = ed.getByRole('img', { name: 'รูปคลื่นเสียงของคลิป' });
  await expect(wave).toBeVisible();
  const b = (await wave.boundingBox())!;
  const list = async (): Promise<AudioClip[]> =>
    (await saved(page)).tracks[0].clips.map((c) => c as AudioClip).sort((x, y) => x.start - y.start);
  const [whole] = await list();
  const at = (sec: number, y = 0.5): { x: number; y: number } => ({
    x: b.x + (sec / whole.duration) * (b.width - 2),
    y: b.y + 22 + (b.height - 22) * y,
  });
  expect(whole.duration).toBeGreaterThan(3.9);
  await drag(page, at(1), at(2));
  await ed.getByRole('button', { name: 'ตัดออก' }).click();
  let c = await list();
  expect(c).toHaveLength(2);
  expect(c[0].duration).toBeCloseTo(1, 1);
  expect(c[1].start).toBeCloseTo(4, 1);
  expect(c[1].offset).toBeCloseTo(2, 1);
  await page.keyboard.press('Control+z');
  await clips(page).click();
  await drag(page, at(1), at(2));
  await ed.getByRole('button', { name: 'ตัดแล้วดึงชิด' }).click();
  c = await list();
  expect(c[1].start).toBeCloseTo(2, 1);
  await page.keyboard.press('Control+z');
  await clips(page).click();
  await drag(page, at(1), at(3));
  await ed.getByRole('button', { name: /^เก็บ/ }).click();
  c = await list();
  expect(c).toHaveLength(1);
  expect(c[0].duration).toBeCloseTo(2, 1);
  expect(c[0].offset).toBeCloseTo(1, 1);
  await page.keyboard.press('Control+z');
  await clips(page).click();
  await drag(page, { x: b.x + 5, y: b.y + 27 }, { x: at(0.6).x, y: b.y + 27 });
  expect((await list())[0].fadeIn).toBeCloseTo(0.6, 1);
  await drag(page, { x: b.x + b.width - 8, y: b.y + 27 }, { x: at(3.4).x, y: b.y + 27 });
  expect((await list())[0].fadeOut).toBeGreaterThan(0.4);
  await ed.getByRole('button', { name: 'Normalize' }).click();
  await expect.poll(async () => (await list())[0].gain).not.toBe(0);
  const g = ed.getByRole('slider', { name: 'ระดับเสียงคลิป' });
  await g.dblclick();
  expect((await list())[0].gain).toBe(0);
  await ed.getByRole('button', { name: 'วนซ้ำ', exact: true }).click();
  expect((await list())[0].loop).not.toBeNull();
  await ed.getByRole('button', { name: 'เลิกวนซ้ำ' }).click();
  await ed.getByRole('button', { name: 'แบ่งคลิป' }).click();
  expect(await list()).toHaveLength(2);
});

test('Space plays whatever was clicked last, and presses the button that was reached with Tab', async ({ page }) => {
  await newSong(page, { starter: 'วงดนตรี' });
  const playing = page.getByRole('button', { name: 'หยุดชั่วคราว' });
  const toggle = async (message: string): Promise<void> => {
    await page.keyboard.press('Space');
    await expect(playing, message).toBeVisible();
    await page.keyboard.press('Space');
    await expect(playing, message).toHaveCount(0);
  };
  await page.getByRole('button', { name: 'เปิด Metronome' }).click();
  await toggle('after a button');
  await expect(page.getByRole('button', { name: 'ปิด Metronome' })).toBeVisible();
  await page.getByLabel('Snap to Grid').selectOption('1/8');
  await page.getByLabel('Snap to Grid').click();
  await page.keyboard.press('Escape');
  await toggle('after a list');
  const fx = await panel(page, 'เอฟเฟกต์');
  await fx.getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).first().click();
  await page.getByRole('menuitem', { name: /^Chorus/ }).click();
  await toggle('after a menu');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await fx.getByRole('slider', { name: 'Rate' }).click();
  await toggle('after a knob');
  await page.getByRole('tab', { name: 'Mixer' }).click();
  await toggle('after a tab');
  await page.getByRole('button', { name: 'ปิด Metronome' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'เปิด Metronome' })).toBeVisible();
  await expect(playing).toHaveCount(0);
});
