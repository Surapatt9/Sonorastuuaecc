import { KEYBOARD_LIBRARY } from '../../src/audio/instruments/keyboardLibrary';
import { DRUM_SETS, getPreset, presetsIn } from '../../src/audio/instruments/presets';
import { presets, midi, plugController } from './band';
import { hasFfmpeg, pcm, probe, rms } from './media';
import {
  addTrack,
  clips,
  drag,
  expect,
  heard,
  inOptions,
  inStudio,
  middle,
  newSong,
  saved,
  silent,
  tapOutput,
  test,
  type Locator,
  type MidiClip,
  type Page,
  type Project,
} from './studio';

test.describe.configure({ mode: 'parallel' });

/** the tool as a page of its own; the song stays open */
async function tool(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.locator('main')).toBeVisible();
}
const songId = (page: Page): string => page.url().split('#studio-')[1];
const strip = (page: Page): Locator => page.getByRole('region', { name: 'เพลงที่เปิดอยู่' }).or(page.getByLabel('เพลงที่เปิดอยู่')).first();
const rec = (page: Page): Locator => strip(page).getByRole('button', { name: /^บันทึก/ });
const recStop = (page: Page): Locator => strip(page).getByRole('button', { name: 'หยุดบันทึก' });
const ready = (page: Page): Promise<void> => expect(page.getByText(/กำลังโหลดเสียง/)).toHaveCount(0, { timeout: 15_000 });
const midiClips = (p: Project): MidiClip[] => p.tracks.flatMap((t) => t.clips).filter((c): c is MidiClip => c.kind === 'midi');

test('Virtual Keyboard: every piano, chords, what is held, and a take in the Piano Roll', async ({ page }) => {
  test.setTimeout(120_000);
  await tapOutput(page);
  await newSong(page, { name: 'คีย์บอร์ด', bpm: 120 });
  const id = songId(page);
  await tool(page, 'keys');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  const [pianos] = KEYBOARD_LIBRARY;
  const count = pianos.sounds.length + pianos.more.length;
  const list = page.getByRole('list', { name: `เสียงคีย์บอร์ด ${pianos.label}` }).getByRole('listitem');
  await expect(list).toHaveCount(count);
  const playing = page.locator('[data-playing]').first();
  const used = new Set<string>();
  for (let i = 0; i < count; i++) {
    await list.nth(i).getByRole('button').first().click();
    await ready(page);
    await silent(page, `sound ${i + 1}: quiet before`);
    await page.keyboard.down('KeyA');
    await heard(page, `sound ${i + 1} is heard`);
    await page.keyboard.up('KeyA');
    const t = (await saved(page, id)).tracks;
    expect(t, 'the sound changes, the track stays').toHaveLength(1);
    used.add(t[0].instrument!.presetId);
  }
  expect(used.size).toBe(count);

  await test.step('several keys at once are named', async () => {
    for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.down(k);
    await expect(playing).toContainText('C');
    await expect(playing).toContainText(/C\d\s+E\d\s+G\d/);
    for (const k of ['KeyA', 'KeyD', 'KeyG']) await page.keyboard.up(k);
  });
  await test.step('octave, transpose, velocity and the knobs', async () => {
    await inOptions(page, () => page.getByRole('button', { name: 'เพิ่ม Transpose ครึ่งเสียง' }).click());
    await page.keyboard.down('KeyA');
    await expect(playing).toContainText('C♯');
    await page.keyboard.up('KeyA');
    await inOptions(page, () => page.getByRole('button', { name: /^Transpose/ }).click());
    await page.keyboard.press('KeyX');
    await page.keyboard.down('KeyA');
    await expect(playing).toContainText('C5');
    await page.keyboard.up('KeyA');
    await page.keyboard.press('KeyZ');
    const knobs = page.getByRole('group', { name: 'ปรับเสียง' });
    for (const k of ['Volume', 'Attack', 'Release', 'Reverb', 'Chorus'])
      await expect(knobs.getByRole('slider', { name: k }).first()).toBeVisible();
    await knobs.getByRole('slider', { name: 'Reverb' }).first().focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp');
    const own = (await saved(page, id)).tracks[0].instrument!;
    expect(own.fx!.map((f) => f.type)).toContain('reverb');
  });
  await test.step('what is played becomes MIDI on the track', async () => {
    await rec(page).click();
    await expect(recStop(page)).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(2400);
    await page.getByRole('group', { name: 'คอร์ดในคีย์' }).getByRole('button').first().hover();
    await page.mouse.down();
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.keyboard.press('KeyH', { delay: 200 });
    await recStop(page).click();
    await expect(page.getByRole('button', { name: 'แก้ไขใน Piano Roll' })).toBeEnabled({ timeout: 8000 });
    const p = await saved(page, id);
    const [c] = midiClips(p);
    expect(c.notes).toHaveLength(4);
    expect(p.tracks).toHaveLength(1);
    await page.getByRole('button', { name: 'แก้ไขใน Piano Roll' }).click();
    await inStudio(page);
    await expect(page.locator('[data-roll]')).toBeVisible();
    await silent(page, 'quiet before playing it back');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await heard(page, 'the take plays back');
  });
});

test('Virtual Drum: every piece and kit is heard and moves, keys can be chosen, pads play too', async ({ page }) => {
  test.setTimeout(120_000);
  await plugController(page);
  await tapOutput(page);
  await newSong(page, { name: 'กลอง' });
  const id = songId(page);
  await tool(page, 'drums');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  await inOptions(page, async () => {
    await page.getByRole('button', { name: 'เชื่อมต่อแพด MIDI' }).click();
    await expect(page.getByText('Test Controller')).toBeVisible();
  });
  await ready(page);
  for (const piece of ['Kick', 'Snare', 'Hi-Hat Closed', 'Hi-Hat Open', 'Crash 16"', 'Ride', 'High Tom', 'Mid Tom', 'Floor Tom']) {
    const d = set.getByRole('button', { name: piece, exact: true });
    await expect(d, piece).toBeVisible();
    await silent(page, `${piece}: quiet before`);
    // an animation runs on the piece that was hit
    const moves = d.evaluate(
      (el) =>
        new Promise<boolean>((ok) => {
          const end = performance.now() + 2500;
          const look = (): void => {
            if (el.getAnimations({ subtree: true }).length) ok(true);
            else if (performance.now() > end) ok(false);
            else requestAnimationFrame(look);
          };
          look();
        }),
    );
    await d.focus();
    await page.keyboard.press('Enter', { delay: 40 });
    await heard(page, `${piece} is heard`);
    expect(await moves, `${piece} moves`).toBe(true);
  }
  const kits = page.getByRole('group', { name: 'ชุดกลอง', exact: true }).getByRole('button');
  await expect(kits).toHaveCount(DRUM_SETS.length);
  for (let i = 0; i < DRUM_SETS.length; i++) {
    await kits.nth(i).click();
    await ready(page);
    await silent(page, 'quiet before the next kit');
    await page.keyboard.press('KeyA', { delay: 60 });
    await heard(page, `kit ${i + 1} is heard`);
    expect((await saved(page, id)).tracks[0].instrument!.presetId).toBe(DRUM_SETS[i]);
  }
  expect((await saved(page, id)).tracks).toHaveLength(1);

  await test.step('a key and a pad of our own', async () => {
    await kits.first().click();
    await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
    await page.getByRole('button', { name: 'กำหนดปุ่ม' }).click();
    await set.locator('[data-key="38"]').first().focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('KeyB');
    await expect(page.getByText(/เล่นด้วยปุ่ม B/)).toBeVisible();
    await midi(page, 0x99, 60, 110);
    await expect(page.getByText(/แพด MIDI หมายเลข 60/)).toBeVisible();
    await page.getByRole('button', { name: 'เสร็จแล้ว' }).click();
    for (const hit of [() => page.keyboard.press('KeyB', { delay: 60 }), () => midi(page, 0x99, 60, 110)]) {
      await silent(page, 'quiet before');
      await hit();
      await heard(page, 'the snare answers');
    }
  });
});

test('Step Sequencer: lengths, step sizes, a pattern on the timeline, kept, repeated and exported', async ({ page }, info) => {
  test.setTimeout(120_000);
  await tapOutput(page);
  await newSong(page, { name: 'จังหวะ', bpm: 100 });
  const id = songId(page);
  await tool(page, 'drums');
  await page.getByRole('radiogroup', { name: 'ความยาว Pattern' }).getByRole('radio', { name: '1 ห้อง' }).click();
  await page.getByRole('button', { name: 'เริ่ม Pattern' }).click();
  const hit = (name: string, step: number): Locator => page.getByRole('gridcell', { name: `${name} ช่อง ${step}`, exact: true });
  await expect(hit('Kick', 1)).toBeVisible();
  const grid = page.getByRole('combobox', { name: 'ความละเอียดของช่อง' });
  for (const [size, n] of [
    ['1/4', 4],
    ['1/8', 8],
    ['1/32', 32],
    ['1/16', 16],
  ] as const) {
    await grid.selectOption({ label: size });
    await expect(page.getByRole('grid', { name: `Step Sequencer ${n} ช่อง` })).toBeVisible();
  }
  for (const s of [1, 9]) await hit('Kick', s).click();
  for (const s of [5, 13]) await hit('Snare', s).click();
  await drag(page, await middle(hit('Hi-Hat ปิด', 1)), await middle(hit('Hi-Hat ปิด', 16)));
  const clip = async (i = 0): Promise<MidiClip> => midiClips(await saved(page, id))[i];
  let c = await clip();
  expect(c.notes.filter((n) => n.pitch === 36).map((n) => n.start)).toEqual([0, 2]);
  expect(c.notes.filter((n) => n.pitch === 42)).toHaveLength(16);
  expect(c.length).toBe(4);
  const length = page.getByRole('combobox', { name: 'ความยาวแพตเทิร์น' });
  for (const b of [2, 4, 8, 1]) {
    await length.selectOption({ label: `${b} ห้อง` });
    expect((await clip()).loop?.length).toBe(b * 4);
  }
  const swing = page.getByRole('slider', { name: /^Swing/ }).first();
  await swing.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
  c = await clip();
  expect(c.swing).toBeGreaterThan(0);

  await test.step('it plays round and round', async () => {
    await page.getByRole('button', { name: 'เล่น Pattern' }).click();
    await heard(page, 'the pattern is heard');
    await page.waitForTimeout(2700);
    await heard(page, 'and still is after its end');
    await page.getByRole('button', { name: 'หยุด', exact: true }).first().click();
  });
  await test.step('kept, and used in another pattern', async () => {
    await page.getByRole('button', { name: 'บันทึก Pattern' }).click();
    await page.getByRole('dialog').getByLabel('ชื่อพรีเซ็ต').fill('ฮุกของเรา');
    await page.getByRole('dialog').getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pattern ของฉัน (1)' })).toBeVisible();
    await page.getByRole('button', { name: 'Pattern ใหม่ต่อท้าย' }).click();
    await expect.poll(async () => midiClips(await saved(page, id)).length).toBe(2);
    await page.getByRole('button', { name: 'Pattern ของฉัน (1)' }).click();
    await page
      .getByRole('region', { name: 'Pattern ของฉัน' })
      .getByRole('button', { name: /^ฮุกของเรา/ })
      .first()
      .click();
    await page.keyboard.press('Escape');
    const n = (await clip(1)).notes;
    expect(n.map((x) => [x.pitch, x.start]).sort()).toEqual(c.notes.map((x) => [x.pitch, x.start]).sort());
    await page.getByRole('button', { name: 'ทำซ้ำ Pattern นี้ต่อท้ายบน Timeline' }).click();
    const all = midiClips(await saved(page, id));
    expect(all).toHaveLength(3);
    expect(new Set(all.map((x) => x.start)).size).toBe(3);
  });
  await test.step('exported by itself', async () => {
    for (const [item, ext] of [
      ['MIDI (.mid)', 'mid'],
      ['เสียง WAV', 'wav'],
    ]) {
      await page.getByRole('button', { name: 'ส่งออก Pattern' }).click();
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: item }).click()]);
      const file = info.outputPath(`pattern.${ext}`);
      await d.saveAs(file);
      expect(d.suggestedFilename()).toMatch(new RegExp(`\\.${ext}$`));
      if (ext === 'wav' && hasFfmpeg) {
        // one bar at 100 BPM and its tail
        expect(probe(file).seconds).toBeGreaterThan(2.35);
        const x = pcm(file);
        expect(rms(x, 0, 4410)).toBeGreaterThan(0.01);
      }
    }
  });
  await test.step('and it is on the timeline of the song', async () => {
    await page.getByRole('button', { name: 'ดูบน Timeline' }).click();
    await inStudio(page);
    await expect(clips(page)).toHaveCount(3);
  });
});

test('Pro Synth: 34 presets, its controls, presets of our own in another song, a controller and the arpeggiator', async ({ page }) => {
  test.setTimeout(150_000);
  await plugController(page);
  await tapOutput(page);
  await newSong(page, { name: 'ซินธ์', bpm: 120 });
  const id = songId(page);
  await tool(page, 'synth');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  const state = async () => (await saved(page, id)).tracks[0].instrument!;
  const names = presetsIn('pro').filter((p) => p.id !== 'pro-init');
  expect(names).toHaveLength(34);
  for (const g of ['Lead', 'Pad', 'Bass', 'Pluck', 'Keys', 'FX'])
    await expect(page.getByRole('region', { name: g, exact: true }).getByRole('listitem')).toHaveCount(
      names.filter((p) => p.group === g).length,
    );
  await page.getByLabel('ค้นหาพรีเซ็ตซินธ์').fill('reese');
  await page.getByRole('region', { name: 'Bass', exact: true }).getByRole('button', { name: /Reese/ }).first().click();
  expect(getPreset((await state()).presetId).name).toContain('Reese');
  await page.keyboard.down('KeyA');
  await heard(page, '1: a key is heard');
  await page.keyboard.up('KeyA');
  await page.getByLabel('ค้นหาพรีเซ็ตซินธ์').fill('');

  await test.step('2–4 waveform, filter and envelope', async () => {
    const before = (await state()).params;
    await page.getByRole('combobox', { name: 'Waveform ของ OSC 1' }).selectOption('square');
    await page.getByRole('button', { name: /^(เปิด|ปิด) OSC 3/ }).click();
    await page.getByRole('radiogroup', { name: 'ชนิดฟิลเตอร์' }).getByRole('radio').nth(1).click();
    // the handles of the two pictures: louder at the edge of the filter, and a slower attack
    for (const [k, arrow] of [
      ['Cutoff', 'ArrowUp'],
      ['Attack', 'ArrowRight'],
    ] as const) {
      const s = page.getByRole('slider', { name: k }).first();
      await s.focus();
      for (let i = 0; i < 6; i++) await page.keyboard.press(arrow);
    }
    const after = (await state()).params;
    const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
    expect(changed.length, changed.join()).toBeGreaterThanOrEqual(5);
  });
  await test.step('5 a preset of our own holds the real settings and works in another song', async () => {
    const mine = (await state()).params;
    await page.getByRole('button', { name: 'บันทึกพรีเซ็ต' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('ชื่อพรีเซ็ต').fill('เบสของเรา');
    await d.getByLabel('หมวดหมู่').fill('เวทีใหญ่');
    await d.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.getByRole('region', { name: 'พรีเซ็ตของฉัน' })).toContainText('เบสของเรา');
    await newSong(page, { name: 'อีกเพลง' });
    const other = songId(page);
    await tool(page, 'synth');
    await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
    await page
      .getByRole('region', { name: 'พรีเซ็ตของฉัน' })
      .getByRole('button', { name: /^เบสของเรา/ })
      .first()
      .click();
    const there = (await saved(page, other)).tracks[0].instrument!;
    expect(there.params).toEqual(mine);
    await page.getByRole('button', { name: 'เพิ่ม เบสของเรา ในรายการโปรด' }).click();
    await page.getByRole('button', { name: 'เมนูของ เบสของเรา' }).click();
    await page.getByRole('menuitem', { name: 'เปลี่ยนชื่อและหมวดหมู่' }).click();
    await d.getByLabel('ชื่อพรีเซ็ต').fill('เบสเวที');
    await d.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect.poll(async () => (await presets(page)).map((p) => [p.name, p.category, p.favorite])).toEqual([['เบสเวที', 'เวทีใหญ่', true]]);
    await page.getByRole('button', { name: 'เมนูของ เบสเวที' }).click();
    await page.getByRole('menuitem', { name: 'ลบ' }).click();
    await expect.poll(async () => (await presets(page)).length).toBe(0);
    for (const x of await page.getByRole('button', { name: 'ปิดข้อความ' }).all()) await x.click();
    await page.getByRole('button', { name: 'เปิดเพลงอื่น' }).click();
    await page.getByRole('menuitem', { name: /^ซินธ์/ }).click();
    await expect(page.getByRole('button', { name: /^เปิด ซินธ์.* ใน Studio$/ })).toBeVisible();
  });
  await test.step('6 a MIDI keyboard plays, bends, sweeps and holds', async () => {
    await page.getByRole('region', { name: 'Keys', exact: true }).getByRole('button').first().click();
    await inOptions(page, async () => {
      await page.getByRole('button', { name: 'เชื่อมต่อคีย์บอร์ด MIDI' }).click();
      await expect(page.getByText('Test Controller')).toBeVisible();
    });
    await silent(page, 'quiet before');
    await midi(page, 0x90, 60, 100);
    await heard(page, 'a note from the controller');
    await midi(page, 0xe0, 127, 127);
    await expect(page.getByRole('slider', { name: 'Pitch Bend', exact: true })).toHaveAttribute('aria-valuenow', '100');
    await midi(page, 0xe0, 0, 64);
    await midi(page, 0xb0, 1, 127);
    await expect(page.getByRole('slider', { name: 'Modulation Wheel' })).toHaveAttribute('aria-valuenow', '100');
    await midi(page, 0xb0, 1, 0);
    await midi(page, 0xb0, 64, 127);
    await expect(page.getByRole('button', { name: 'Sustain', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await midi(page, 0x80, 60, 0);
    await midi(page, 0xb0, 64, 0);
    await silent(page, 'nothing hangs when keys and pedal are up');
  });
  await test.step('8 the arpeggiator is recorded note by note', async () => {
    await page.getByRole('button', { name: 'เปิด Arpeggiator' }).click();
    await page.getByRole('radiogroup', { name: 'ลำดับโน้ต' }).getByRole('radio', { name: 'Up', exact: true }).click();
    await rec(page).click();
    await expect(strip(page).getByRole('timer')).toContainText('อีก');
    await expect(strip(page).getByRole('timer')).not.toContainText('อีก', { timeout: 8000 });
    for (const n of [60, 64, 67]) await midi(page, 0x90, n, 100);
    await page.waitForTimeout(1600);
    for (const n of [60, 64, 67]) await midi(page, 0x80, n, 0);
    await page.waitForTimeout(200);
    await recStop(page).click();
    await expect.poll(async () => midiClips(await saved(page, id)).length, { timeout: 8000 }).toBe(1);
    const c = midiClips(await saved(page, id))[0];
    expect(c.notes.length).toBeGreaterThan(6);
    // the keys do not arrive at the same moment, so the first round may still miss some
    const names = c.notes.map((n) => n.pitch % 12).slice(3);
    const next: Record<number, number> = { 0: 4, 4: 7, 7: 0 };
    for (const [i, n] of names.slice(1).entries()) expect(n, names.join()).toBe(next[names[i]]);
    // a chord that comes just after a step sounds at once, everything after it is on the grid of the song
    const [first, ...steps] = c.notes.slice(1).map((n, i) => n.start - c.notes[i].start);
    expect(first).toBeGreaterThan(0.14);
    expect(first).toBeLessThan(0.26);
    for (const s of steps) expect(s).toBeCloseTo(0.25, 3);
  });
});

test('Automation: a curve is drawn, moved and heard, and turning a knob while the song plays writes one', async ({ page }) => {
  test.setTimeout(90_000);
  await newSong(page, { name: 'เส้น', bpm: 120 });
  const id = songId(page);
  await tool(page, 'synth');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  await saved(page, id);
  await page.getByRole('button', { name: 'เปิด เส้น ใน Studio' }).click();
  await inStudio(page);
  await page.getByRole('tab', { name: 'Automation', exact: true }).click();
  const box = page.getByRole('tabpanel', { name: 'Automation', exact: true });
  await box.getByRole('button', { name: 'Filter Cutoff' }).click();
  const lane = async (i = 0) => (await saved(page, id)).tracks[0].automation![i];
  expect((await lane()).target).toContain('cutoff');
  const area = box.getByRole('img', { name: /^เส้น Automation ของ/ });
  const b = (await area.boundingBox())!;
  const was = (await lane()).points.length;
  await page.mouse.click(b.x + 160, b.y + b.height * 0.3);
  await page.mouse.click(b.x + 320, b.y + b.height * 0.8);
  await expect.poll(async () => (await lane()).points.length).toBeGreaterThanOrEqual(was + 2);
  const top = (await lane()).points;
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => JSON.stringify((await lane()).points)).not.toBe(JSON.stringify(top));
  await page.keyboard.press('Control+z');
  await expect.poll(async () => JSON.stringify((await lane()).points)).toBe(JSON.stringify(top));

  await test.step('written by hand while the song runs', async () => {
    await box.getByRole('button', { name: 'เขียน Automation' }).click();
    await page.getByRole('tab', { name: 'Mixer', exact: true }).click();
    const fader = page
      .getByRole('tabpanel', { name: 'Mixer' })
      .getByRole('slider', { name: /^ระดับเสียง/ })
      .first();
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await page.waitForTimeout(400);
    const f = await middle(fader);
    await page.mouse.move(f.x, f.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(f.x, f.y + i * 4);
      await page.waitForTimeout(80);
    }
    await page.mouse.up();
    await page.keyboard.press('Space');
    const all = (await saved(page, id)).tracks[0].automation!;
    const vol = all.find((l) => /vol/i.test(l.target));
    expect(vol, all.map((l) => l.target).join()).toBeTruthy();
    expect(vol!.points.length).toBeGreaterThan(2);
    expect(vol!.points.at(-1)!.value).toBeLessThan(vol!.points[0].value);
  });
});

test('Metronome: tempo by number, button and tapping, metres, accents, and it runs', async ({ page }) => {
  await tapOutput(page);
  await page.goto('./#metronome');
  const bpm = page.getByRole('region', { name: 'จังหวะ', exact: true }).getByRole('spinbutton', { name: 'BPM' });
  await expect(bpm).toBeVisible({ timeout: 15_000 });
  await bpm.fill('90');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'เพิ่ม 1 BPM' }).click();
  await expect(bpm).toHaveValue('91');
  await page.getByRole('button', { name: 'ลด 1 BPM' }).click();
  await expect(bpm).toHaveValue('90');
  const meters = page.getByRole('radiogroup', { name: 'Time Signature' });
  for (const [m, n] of [
    ['2/4', 2],
    ['3/4', 3],
    ['5/4', 5],
    ['6/8', 6],
    ['7/8', 7],
    ['12/8', 12],
    ['4/4', 4],
  ] as const) {
    await meters.getByRole('radio', { name: m, exact: true }).click();
    await expect(page.getByRole('group', { name: 'ความหนักของแต่ละจังหวะ' }).getByRole('button')).toHaveCount(n);
  }
  const second = page.getByRole('button', { name: /^จังหวะที่ 2:/ });
  const was = await second.getAttribute('aria-label');
  await second.click();
  await expect(second).not.toHaveAttribute('aria-label', was!);
  await page.getByRole('button', { name: 'เริ่มเคาะ' }).click();
  await heard(page, 'the click is heard');
  // the count follows the tempo: 4 beats at 240 BPM are one second
  await bpm.fill('240');
  await page.keyboard.press('Enter');
  const place = page.getByRole('timer', { name: 'ตำแหน่งจังหวะ' });
  const bar = async (): Promise<number> => Number((await place.innerText()).match(/\d+/)![0]);
  const [a, t] = [await bar(), Date.now()];
  await page.waitForTimeout(3000);
  const bars = (await bar()) - a;
  expect(Math.abs(bars - (Date.now() - t) / 1000)).toBeLessThanOrEqual(1.2);
  await page.getByRole('button', { name: 'หยุดเคาะ' }).click();
  await silent(page, 'stopped');
  const tap = page.getByRole('button', { name: 'Tap Tempo' });
  for (let i = 0; i < 6; i++) {
    await tap.click();
    await page.waitForTimeout(480);
  }
  const tapped = Number(await bpm.inputValue());
  expect(tapped).toBeGreaterThan(95);
  expect(tapped).toBeLessThan(130);
});

test('tools float, dock, change size, stay where they were and open in a window of their own', async ({ page, context }) => {
  await tapOutput(page);
  await newSong(page, { name: 'หน้าต่าง' });
  await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Grand Piano');
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Virtual Keyboard/ }).click();
  const w = page.getByRole('region', { name: 'หน้าต่าง Virtual Keyboard' });
  await expect(w).toBeVisible();
  // it grows a little while it opens
  await w.evaluate((el) => Promise.all(el.getAnimations().map((x) => x.finished)));
  const a = (await w.boundingBox())!;
  const bar = w
    .getByRole('button', { name: /^ย้ายหน้าต่าง/ })
    .or(w.locator('[aria-label^="ย้ายหน้าต่าง"]'))
    .first();
  const m = await middle(bar);
  await drag(page, m, { x: m.x - 120, y: m.y - 60 });
  const b = (await w.boundingBox())!;
  expect(Math.abs(a.x - b.x - 120)).toBeLessThan(2);
  await drag(page, { x: b.x + b.width - 2, y: b.y + b.height - 2 }, { x: b.x + b.width - 82, y: b.y + b.height - 42 });
  const c = (await w.boundingBox())!;
  expect(b.width - c.width).toBeGreaterThan(50);
  await saved(page);
  await page.reload();
  await inStudio(page);
  await expect(w).toBeVisible();
  const again = (await w.boundingBox())!;
  expect([again.x, again.y, again.width].map(Math.round)).toEqual([c.x, c.y, c.width].map(Math.round));
  await w.getByRole('button', { name: 'ตรึงไว้ด้านขวา' }).click();
  const side = page.getByRole('complementary', { name: 'Virtual Keyboard' });
  await expect(side).toBeVisible();
  const grip = page.getByRole('separator', { name: 'ปรับความกว้างของแผงขวา' });
  const wide = (await side.boundingBox())!.width;
  const g = await middle(grip);
  await drag(page, g, { x: g.x - 80, y: g.y });
  expect((await side.boundingBox())!.width).toBeGreaterThan(wide + 40);
  await side.getByRole('button', { name: 'เปลี่ยนเป็นหน้าต่างลอย' }).click();
  await w.getByRole('button', { name: 'ย้ายไปแผงด้านล่างของ Studio' }).click();
  await expect(w).toHaveCount(0);
  await expect(page.getByRole('tabpanel', { name: 'เครื่องดนตรี' }).locator('[data-key]').first()).toBeVisible();
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Virtual Keyboard/ }).click();
  const [pop] = await Promise.all([context.waitForEvent('page'), w.getByRole('button', { name: 'เปิดเป็นหน้าต่างแยก' }).click()]);
  await expect(pop.locator('[data-key]').first()).toBeVisible();
  await silent(page, 'quiet before');
  await pop.locator('[data-key="60"]').first().click({ delay: 200 });
  await heard(page, 'the other window plays through this one');
  await pop.close();
  await expect(page.locator('[data-playcap]')).toBeVisible();
});
