import { KITS } from '../../src/audio/instruments/kits';
import { midi, plugController, sentMidi } from './band';
import { hasFfmpeg, pcm, rms } from './media';
import {
  addTrack,
  drag,
  expect,
  heard,
  inOptions,
  inStudio,
  middle,
  newSong,
  panel,
  peak,
  recordAs,
  saved,
  silent,
  tapOutput,
  test,
  trackHead,
  type AudioClip,
  type Locator,
  type MidiClip,
  type Note,
  type Page,
  type Project,
} from './studio';

test.describe.configure({ mode: 'parallel' });

const bar = (page: Page): Locator => page.getByRole('group', { name: 'ควบคุมการเล่น' });
const rec = (page: Page): Locator => bar(page).getByRole('button', { name: /^บันทึก/ });
const recStop = (page: Page): Locator => bar(page).getByRole('button', { name: 'หยุดบันทึก' });
const ready = (page: Page): Promise<void> => expect(page.getByText(/กำลังโหลดเสียง/)).toHaveCount(0, { timeout: 15_000 });
const settings = async (page: Page, s: object): Promise<void> => {
  await page.addInitScript((x) => {
    if (!localStorage.getItem('sonora.settings')) localStorage.setItem('sonora.settings', JSON.stringify(x));
  }, s);
};
const radio = (page: Page, name: string): Promise<void> => page.getByRole('radio', { name, exact: true }).first().click();
const playing = (page: Page): Locator => page.locator('[data-playing]').first();
const fret = (page: Page, string: number, n: number): Locator =>
  page.getByRole('button', { name: new RegExp(`^สาย ${string} เฟรต ${n} `) });
async function tool(page: Page, hash: string): Promise<void> {
  await page.goto(`./#${hash}`);
  await page.waitForTimeout(700); // the samples begin to load once the page is there
  await ready(page);
}
/** the instrument of the studio, opened through the bar that goes from one to the next */
async function virtual(page: Page, name: string): Promise<Locator> {
  const box = await panel(page, 'เครื่องดนตรี');
  await box
    .getByRole('button', { name, exact: true })
    .or(page.getByRole('button', { name, exact: true }))
    .first()
    .click();
  await page.waitForTimeout(300);
  await ready(page);
  return box;
}
async function typing(page: Page): Promise<void> {
  const s = page.getByRole('switch', { name: /เล่นด้วยคีย์บอร์ดคอม/ }).first();
  if ((await s.getAttribute('aria-checked')) !== 'true') await s.click();
}
async function record(page: Page, play: () => Promise<void>): Promise<void> {
  await bar(page).getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
  await rec(page).click();
  await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(250);
  await play();
  await page.waitForTimeout(150);
  await recStop(page).click();
  await expect(rec(page)).toBeEnabled({ timeout: 8000 });
}
const notes = (p: Project, track: number): Note[] => p.tracks[track].clips.flatMap((c) => (c.kind === 'midi' ? (c as MidiClip).notes : []));
async function press(page: Page, at: Locator, ms = 140): Promise<void> {
  const m = await middle(at);
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test('drums: the kit and the pads are two faces of one instrument, on one track', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, { bpm: 200 });
  await tool(page, 'drums');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  await radio(page, 'ชุดกลองจำลอง');
  await silent(page, 'quiet before');
  await press(page, set.getByRole('button', { name: 'Snare', exact: true }));
  await heard(page, 'the snare of the kit');
  await radio(page, 'Drum Pad');
  await expect(set).toHaveCount(0);
  const pads = KITS['kit-studio']?.pads ?? Object.values(KITS)[0].pads;
  expect(pads.length).toBeGreaterThan(20);
  for (const p of pads) await expect(page.locator(`[data-key="${p.note}"]`).first(), p.name).toBeVisible();
  await silent(page, 'quiet before the pad');
  await press(page, page.locator('[data-key="38"]').first());
  await heard(page, 'the snare of the pads');
  // the choice stays
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Drum Pad' }).first()).toBeChecked();
});

test('drums: the Jazz Brush Kit has its brushes below the set and on the pads, by hand and with the same keys', async ({ page }) => {
  await tapOutput(page);
  await tool(page, 'drums');
  await page.getByRole('button', { name: 'Jazz Brush Kit', exact: true }).click();
  await ready(page);
  await typing(page);
  for (const face of ['ชุดกลองจำลอง', 'Drum Pad']) {
    await radio(page, face);
    for (const [note, name, key] of [
      [39, 'Brush Tap', 'KeyF'],
      [40, 'Brush Swirl', 'KeyG'],
      [41, 'Brush Slap', 'KeyH'],
    ] as const) {
      const pad = page.locator(`[data-key="${note}"]`);
      await expect(pad).toContainText(name);
      await silent(page, `${face}: quiet before ${name}`);
      await press(page, pad);
      await heard(page, `${face}: ${name}`);
      await silent(page, `${face}: ${name} fades`);
      await page.keyboard.press(key, { delay: 90 });
      await heard(page, `${face}: ${name} with a key`);
    }
  }
});

test('drums: harder in the middle, or always the same; the hi-hat closes over the open one', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await newSong(page, { bpm: 120 });
  await virtual(page, 'Virtual Drum');
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  const kick = (await set.getByRole('button', { name: 'Kick', exact: true }).boundingBox())!;
  const at = async (x: number, y: number): Promise<void> => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(80);
    await page.mouse.up();
    await page.waitForTimeout(80);
  };
  const cx = kick.x + kick.width / 2;
  const cy = kick.y + kick.height / 2;
  await record(page, async () => {
    await at(cx, cy);
    await at(cx + kick.width * 0.4, cy);
    await set.getByRole('button', { name: 'Hi-Hat Open', exact: true }).focus();
    await page.keyboard.press('Enter', { delay: 60 });
    await set.getByRole('button', { name: 'Hi-Hat Closed', exact: true }).focus();
    await page.keyboard.press('Enter', { delay: 60 });
  });
  const n = notes(await saved(page), 0);
  expect(n.map((x) => x.pitch)).toEqual([36, 36, 46, 42]);
  expect(n[0].velocity, 'the middle is louder than the rim').toBeGreaterThan(n[1].velocity + 8);
});

test('bass: the neck, a slide that does not pluck again, and the keyboard', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await tapOutput(page);
  await newSong(page, { bpm: 120, key: 'C' });
  const box = await virtual(page, 'Virtual Bass');
  await expect(box.getByRole('group', { name: /^คอ / })).toBeVisible();
  await record(page, async () => {
    await press(page, fret(page, 4, 0));
    await page.waitForTimeout(100);
    const a = await middle(fret(page, 3, 3));
    const b = await middle(fret(page, 3, 5));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.waitForTimeout(150);
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await heard(page, 'the string that slides');
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(700);
  });
  let p = await saved(page);
  expect(notes(p, 0).map((x) => x.pitch)).toEqual([28, 36]);
  const curve = p.tracks[0].automation?.find((a) => /bend|pitch/i.test(a.target));
  expect(curve, 'the slide is written as a curve').toBeTruthy();
  const v = curve!.points.map((x) => x.value);
  expect(Math.max(...v)).toBeCloseTo(2, 1);
  expect(v.at(-1), 'and it goes home').toBeCloseTo(0, 5);
  await silent(page, 'nothing hangs');

  await page.keyboard.press('Control+z');
  await inOptions(page, () => page.getByRole('switch', { name: /^Slide/ }).click());
  await record(page, async () => {
    await drag(page, await middle(fret(page, 3, 3)), await middle(fret(page, 3, 5)));
  });
  p = await saved(page);
  expect(
    notes(p, 0).map((x) => x.pitch),
    'without the slide every fret is plucked',
  ).toEqual([36, 37, 38]);

  await radio(page, 'คีย์บอร์ด');
  await expect(box.getByRole('group', { name: /^คอ / })).toHaveCount(0);
  await silent(page, 'quiet before the keyboard');
  await typing(page);
  await page.keyboard.down('KeyA');
  await heard(page, 'the same bass from the keyboard');
  await expect(playing(page)).toContainText('C2');
  await page.keyboard.up('KeyA');
  await silent(page, 'the key is up');
});

test('guitar: single notes, chords, and a hand that strums down and up across the strings', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await tapOutput(page);
  await newSong(page, { bpm: 120, key: 'C' });
  await virtual(page, 'Virtual Guitar');
  const clear = async (): Promise<Note[]> => {
    const n = notes(await saved(page), 0);
    await page.keyboard.press('Control+z');
    return [...n].sort((a, b) => a.start - b.start);
  };
  await test.step('a single note', async () => {
    await record(page, () => press(page, fret(page, 2, 1)));
    expect((await clear()).map((x) => x.pitch)).toEqual([60]);
  });
  await test.step('a chord sounds while it is held', async () => {
    await radio(page, 'Chord');
    await record(page, async () => {
      await press(page, page.getByRole('button', { name: 'เล่นคอร์ด G', exact: true }), 300);
    });
    const n = await clear();
    expect(n.map((x) => x.pitch).sort((a, b) => a - b)).toEqual([43, 47, 50, 55, 59, 67]);
    for (const x of n) expect(x.duration).toBeLessThan(1.4);
    await silent(page, 'the hand is lifted');
  });
  await test.step('any other chord, and fingers of our own', async () => {
    await page.getByRole('button', { name: 'คอร์ดอื่น' }).click();
    await page.getByRole('group', { name: 'รูทของคอร์ด' }).getByRole('button', { name: 'A', exact: true }).click();
    await page.getByRole('group', { name: 'ชนิดของคอร์ด' }).getByRole('button').nth(1).click();
    await page.keyboard.press('Escape');
    const now = page.getByLabel('คอร์ดที่จับอยู่');
    await expect(now).toHaveText(/^A./);
    await press(page, fret(page, 2, 3));
    await expect(fret(page, 2, 3)).toHaveAttribute('aria-pressed', 'true');
  });
  await test.step('strumming', async () => {
    await radio(page, 'Strum');
    await page.getByRole('button', { name: 'ตีคอร์ด C', exact: true }).click();
    const zone = (await page.getByRole('group', { name: 'ลากผ่านสายเพื่อตีคอร์ด' }).boundingBox())!;
    const x = zone.x + zone.width / 2;
    const sweep = async (from: number, to: number, steps: number): Promise<void> => {
      await page.mouse.move(x, zone.y + zone.height * from);
      await page.mouse.down();
      await page.mouse.move(x, zone.y + zone.height * to, { steps });
      await page.mouse.up();
      await page.waitForTimeout(250);
    };
    await record(page, () => sweep(0.98, 0.02, 12));
    const down = (await clear()).map((n) => n.pitch);
    expect(down, 'towards the thin strings').toEqual([48, 52, 55, 60, 64]);
    await record(page, () => sweep(0.02, 0.98, 12));
    expect((await clear()).map((n) => n.pitch)).toEqual([64, 60, 55, 52, 48]);
    await record(page, async () => {
      await page.getByRole('button', { name: 'ตีลง', exact: true }).click();
      await page.waitForTimeout(300);
    });
    expect((await clear()).map((n) => n.pitch)).toEqual([48, 52, 55, 60, 64]);
    await page.getByRole('button', { name: 'อุดสาย' }).click();
    await silent(page, 'the strings are damped');
  });
});

test('guitar: a strumming pattern plays on the grid of the song, and the stop button ends it', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi', guitarMode: 'strum', strumSpread: 20 });
  await tapOutput(page);
  await newSong(page, { bpm: 120, key: 'C' });
  await virtual(page, 'Virtual Guitar');
  await page.getByLabel('แพตเทิร์นการตี').selectOption({ label: 'ลงทุกจังหวะ' });
  await record(page, async () => {
    await page.getByRole('button', { name: 'เล่นแพตเทิร์นต่อเนื่องตาม BPM' }).click();
    await heard(page, 'the pattern');
    await page.waitForTimeout(1100);
    await page.getByRole('button', { name: 'ตีคอร์ด G', exact: true }).click();
    await page.waitForTimeout(1300);
  });
  await expect(page.getByRole('button', { name: 'เล่นแพตเทิร์นต่อเนื่องตาม BPM' })).toBeVisible();
  await silent(page, 'it has stopped with the song');
  const n = notes(await saved(page), 0);
  const first = n.filter((x) => x.pitch === 48 || x.pitch === 43);
  expect(first.length).toBeGreaterThanOrEqual(4);
  for (const x of first) expect(Math.abs(x.start - Math.round(x.start)), `a stroke at ${x.start}`).toBeLessThan(0.03);
  expect(new Set(first.map((x) => x.pitch)).size, 'the chord changes while it plays').toBe(2);
});

test('note length, keys of our own, keys that are taken, and MIDI Out', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await plugController(page);
  await tapOutput(page);
  await newSong(page, { bpm: 120, key: 'C' });
  await virtual(page, 'Virtual Bass');
  await typing(page);
  await test.step('every note lasts as long as was chosen', async () => {
    await inOptions(page, async () => void (await page.getByLabel('ความยาวโน้ต').selectOption('1')));
    await record(page, async () => {
      await page.keyboard.press('KeyA', { delay: 60 });
      await page.waitForTimeout(700);
    });
    const [n] = notes(await saved(page), 0);
    expect(n.duration).toBeCloseTo(1, 2);
    await inOptions(page, async () => void (await page.getByLabel('ความยาวโน้ต').selectOption('0')));
    await page.keyboard.press('Control+z');
  });
  await test.step('a key of our own', async () => {
    await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
    await page.getByRole('button', { name: 'กำหนดปุ่ม' }).click();
    await press(page, fret(page, 3, 3));
    await page.keyboard.press('KeyR');
    await expect(page.getByRole('status').filter({ hasText: 'R' })).toBeVisible();
    expect(await rec(page).isVisible(), 'R did not record').toBe(true);
    await page.keyboard.press('KeyB');
    await expect(page.getByRole('status').filter({ hasText: 'B' })).toBeVisible();
    await page.getByRole('button', { name: 'เสร็จแล้ว' }).click();
    await silent(page, 'quiet before');
    await page.keyboard.down('KeyB');
    await heard(page, 'the new key');
    await expect(playing(page)).toContainText('C2');
    await page.keyboard.up('KeyB');
    await silent(page, 'and it ends');
  });
  await test.step('out to another synth', async () => {
    await page.getByRole('button', { name: 'ตัวเลือกการเล่น' }).click();
    await page.getByRole('button', { name: 'MIDI Out' }).click();
    await page.getByRole('button', { name: 'เชื่อมต่ออุปกรณ์ MIDI' }).click();
    await page.getByLabel('อุปกรณ์ MIDI Out').selectOption({ label: 'Test Synth' });
    await page.getByLabel('MIDI Out Channel').selectOption('3');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await press(page, fret(page, 4, 0));
    await expect.poll(async () => (await sentMidi(page)).length).toBeGreaterThanOrEqual(2);
    const m = await sentMidi(page);
    expect(m[0].slice(0, 2)).toEqual([0x92, 28]);
    expect(m.at(-1)![1]).toBe(28);
    expect(m.at(-1)![0] === 0x82 || m.at(-1)![2] === 0, 'the note ends there too').toBe(true);
    await midi(page, 0x90, 40, 100);
    await heard(page, 'the MIDI keyboard plays the bass');
    await midi(page, 0x80, 40, 0);
    await silent(page, 'and lets go');
  });
});

test('drums, bass and guitar: recorded as notes and as sound, layered, undone, played back, mixed and exported', async ({ page }, info) => {
  test.setTimeout(150_000);
  await settings(page, { countInBars: 0, instrumentRecord: 'midi', guitarMode: 'strum' });
  await tapOutput(page);
  await newSong(page, { name: 'วงเต็ม', bpm: 160, key: 'C' });
  const id = page.url().split('#studio-')[1];
  const mode = (name: 'MIDI' | 'Audio'): Promise<void> => recordAs(page, name);
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  const kit = async (name: string): Promise<void> => press(page, set.getByRole('button', { name, exact: true }), 60);
  await virtual(page, 'Virtual Drum');
  await record(page, async () => {
    for (const x of ['Kick', 'Snare', 'Kick', 'Snare']) await kit(x);
  });
  await test.step('a second round adds to the first, and can be undone', async () => {
    const was = notes(await saved(page), 0).length;
    expect(was).toBe(4);
    await record(page, () => kit('Ride'));
    expect(notes(await saved(page), 0)).toHaveLength(5);
    await page.keyboard.press('Control+z');
    expect(notes(await saved(page), 0)).toHaveLength(4);
    await page.keyboard.press('Control+Shift+z');
    expect(notes(await saved(page), 0)).toHaveLength(5);
  });
  await virtual(page, 'Virtual Bass');
  await record(page, async () => {
    for (const n of [0, 3, 5]) await press(page, fret(page, 4, n), 200);
  });
  await virtual(page, 'Virtual Guitar');
  const chord = page.getByRole('button', { name: 'ตีคอร์ด Am', exact: true });
  await record(page, async () => {
    await press(page, chord);
    await page.waitForTimeout(500);
  });
  let p = await saved(page, id);
  expect(p.tracks.map((t) => notes(p, p.tracks.indexOf(t)).length > 0)).toEqual([true, true, true]);
  expect(p.tracks.map((t) => t.type)).toEqual(['drum', 'instrument', 'instrument']);

  await test.step('the same three as sound', async () => {
    await mode('Audio');
    await virtual(page, 'Virtual Drum');
    await record(page, () => kit('Snare'));
    await virtual(page, 'Virtual Bass');
    await record(page, () => press(page, fret(page, 4, 3), 300));
    await virtual(page, 'Virtual Guitar');
    await record(page, async () => {
      await press(page, chord);
      await page.waitForTimeout(400);
    });
    p = await saved(page, id);
    const sound = p.tracks.filter((t) => t.type === 'audio');
    expect(sound).toHaveLength(3);
    for (const t of sound) expect((t.clips[0] as AudioClip).duration).toBeGreaterThan(0.4);
  });

  await test.step('every track reaches the mixer when the song plays', async () => {
    const mixer = await panel(page, 'Mixer');
    await bar(page).getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await bar(page).getByRole('button', { name: 'เล่น', exact: true }).click();
    await heard(page, 'the song');
    for (const t of p.tracks)
      await expect
        .poll(() => peak(mixer.getByRole('group', { name: new RegExp(`${t.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).first()), {
          message: t.name,
          timeout: 6000,
        })
        .toBeGreaterThan(-50);
    await page.keyboard.press('Space');
  });

  await test.step('every track is in the exported file', async () => {
    const out = async (name: string): Promise<Float32Array> => {
      await page.goto(`./#export-${id}`);
      await page.getByRole('radio', { name: /^WAV/ }).click();
      await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
      await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
      const file = info.outputPath(name);
      await d.saveAs(file);
      return hasFfmpeg ? pcm(file) : new Float32Array();
    };
    for (const t of p.tracks) {
      await page.goto(`./#studio-${id}`);
      await inStudio(page);
      const solo = trackHead(page, t.name).getByRole('button', { name: `Solo ${t.name}`, exact: true });
      await solo.click();
      await saved(page, id);
      const x = await out(`${t.id}.wav`);
      if (hasFfmpeg) expect(rms(x), `${t.name} is in the file`).toBeGreaterThan(0.001);
      await page.goto(`./#studio-${id}`);
      await inStudio(page);
      await solo.click();
      await saved(page, id);
    }
  });
});

test('drums: cymbals and percussion are put on the set, swapped, played, recorded and taken off again', async ({ page }) => {
  await tapOutput(page);
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await newSong(page, { bpm: 200 });
  await virtual(page, 'Virtual Drum');
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  const open = (): Promise<void> => page.getByRole('button', { name: /^เพิ่มฉาบ\/อุปกรณ์/ }).click();
  const piece = (name: string): Locator => set.getByRole('button', { name, exact: true });
  await expect(piece('Taiko')).toHaveCount(0);
  await silent(page, 'quiet before');
  await open();
  await page.getByRole('button', { name: 'เพิ่ม Splash 8"' }).click();
  await heard(page, 'what was added is heard at once');
  await expect(page.getByLabel('เสียงของ Splash 8"')).toBeVisible();
  await page.getByLabel('เสียงของ Splash 8"').selectOption({ label: 'China 20"' });
  await radio(page, 'เครื่องเคาะ');
  await page.getByRole('button', { name: 'เพิ่ม Cowbell', exact: true }).click();
  await page
    .getByRole('group', { name: 'ชนิดอุปกรณ์' })
    .or(page.getByRole('radiogroup', { name: 'ชนิดอุปกรณ์' }))
    .getByRole('radio', { name: 'กลอง', exact: true })
    .click();
  await page.getByRole('button', { name: 'เพิ่ม Taiko' }).click();
  await page.keyboard.press('Escape');
  const added: [string, number][] = [
    ['Splash 8"', 33],
    ['Cowbell', 56],
    ['Taiko', 87],
  ];
  // it hangs among the cymbals, not in a row of its own
  const top = async (name: string): Promise<number> => (await piece(name).boundingBox())!.y;
  expect(await top('Splash 8"')).toBeLessThan(await top('High Tom'));
  for (const [name] of added) {
    await silent(page, `quiet before ${name}`);
    await press(page, piece(name));
    await heard(page, name);
  }
  await record(page, async () => {
    for (const [name] of added) await press(page, piece(name), 80);
  });
  let p = await saved(page);
  expect(notes(p, 0).map((n) => n.pitch)).toEqual(added.map((x) => x[1]));
  expect(p.tracks[0].instrument).toMatchObject({
    gear: { splash8: true, cowbell: true, taiko: true },
    pads: { 33: { from: 'gear:china20' } },
  });

  // the song keeps them
  await page.reload();
  await inStudio(page);
  await virtual(page, 'Virtual Drum');
  for (const [name] of added) await expect(piece(name)).toBeVisible();

  // taken off: gone from the set, still in the song; one step back brings it again
  await open();
  await radio(page, 'กลอง');
  await page.getByRole('button', { name: 'ถอด Taiko' }).click();
  await page.keyboard.press('Escape');
  await expect(piece('Taiko')).toHaveCount(0);
  await page
    .getByRole('button', { name: /^เลิกทำ/ })
    .first()
    .click();
  await expect(piece('Taiko')).toBeVisible();
  await open();
  await radio(page, 'ฉาบ');
  await page.getByRole('button', { name: 'ถอด Crash 16"' }).click();
  await expect(piece('Crash 16"')).toHaveCount(0);
  await page.getByRole('button', { name: 'คืนชุดเดิม' }).click();
  await page.keyboard.press('Escape');
  await expect(piece('Crash 16"')).toBeVisible();
  for (const [name] of added) await expect(piece(name)).toHaveCount(0);
  p = await saved(page);
  expect(notes(p, 0)).toHaveLength(3);
});

test('playing around a loop: every round adds its notes', async ({ page }) => {
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await newSong(page, { bpm: 200 });
  await virtual(page, 'Virtual Drum');
  const strip = (await page.getByRole('button', { name: 'ช่วงวนซ้ำ' }).boundingBox())!;
  await drag(page, { x: strip.x + strip.width - 3, y: strip.y + 5 }, { x: strip.x + strip.width / 4, y: strip.y + 5 });
  if (!(await saved(page)).loop.enabled) await page.keyboard.press('l');
  expect((await saved(page)).loop).toMatchObject({ enabled: true, start: 0, end: 4 });
  const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
  await record(page, async () => {
    await press(page, set.getByRole('button', { name: 'Kick', exact: true }), 60);
    await page.waitForTimeout(1200);
    await press(page, set.getByRole('button', { name: 'Snare', exact: true }), 60);
  });
  const p = await saved(page);
  expect(
    notes(p, 0)
      .map((x) => x.pitch)
      .sort(),
  ).toEqual([36, 38]);
  for (const x of notes(p, 0)) expect(x.start).toBeLessThan(4);
});

test('the studio offers the virtual instruments, and the playing area can grow', async ({ page }) => {
  await newSong(page);
  await panel(page, 'เครื่องดนตรี');
  for (const name of ['Virtual Drum', 'Virtual Bass', 'Virtual Guitar', 'Virtual Keyboard'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  await addTrack(page, 'Instrument Track', 'Virtual Bass');
  const neck = page.getByRole('group', { name: /^คอ / });
  await expect(neck).toBeVisible();
  const before = (await neck.boundingBox())!.height;
  await page.getByRole('button', { name: 'ขยายพื้นที่เล่น' }).click();
  await expect.poll(async () => (await neck.boundingBox())!.height).toBeGreaterThan(before + 60);
  await page.getByRole('button', { name: 'ย่อพื้นที่เล่น' }).click();
  await virtual(page, 'Virtual Drum');
  await virtual(page, 'Virtual Bass');
  expect((await saved(page)).tracks, 'the bass that is there is used again').toHaveLength(2);
});

test.describe('a phone on its side', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  test('the drum set has the room, also with cymbals added', async ({ page }) => {
    await tapOutput(page);
    await tool(page, 'drums');
    await radio(page, 'ชุดกลองจำลอง');
    await page.getByRole('button', { name: /^เพิ่มฉาบ\/อุปกรณ์/ }).tap();
    for (const g of ['crash14', 'china20']) await page.locator(`[data-gear="${g}"]`).getByRole('button', { name: /^เพิ่ม/ }).tap();
    await page.keyboard.press('Escape');
    const set = page.getByRole('group', { name: /^ชุดกลอง ./ });
    expect((await set.boundingBox())!.height).toBeGreaterThan(160);
    const cymbal = set.getByRole('button', { name: 'Crash 14"', exact: true });
    await silent(page, 'quiet before the cymbal');
    await cymbal.tap();
    await heard(page, 'a finger plays the added cymbal');
  });
});

for (const [name, width, height] of [
  ['phone', 390, 844],
  ['tablet', 820, 1180],
] as const)
  test.describe(name, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });
    test('every instrument fits, can be reached and is large enough for a finger', async ({ page }) => {
      await tapOutput(page);
      for (const [hash, extra] of [
        ['drums', 'Drum Pad'],
        ['bass', null],
        ['guitar', 'Chord'],
        ['guitar', 'Strum'],
        ['keys', null],
      ] as const) {
        await tool(page, hash);
        if (extra) await radio(page, extra);
        await page.waitForTimeout(200);
        const label = `${hash} ${extra ?? ''}`;
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
          `${label}: no sideways scrolling`,
        ).toBeLessThanOrEqual(0);
        const keys = page.locator(hash === 'keys' ? '[data-key="60"]' : hash === 'drums' ? '[data-key="38"]' : '[data-at="0.1"]').first();
        const b = (await keys.boundingBox())!;
        expect(b.y + b.height, `${label}: on the screen`).toBeLessThanOrEqual(height);
        expect(b.width, label).toBeGreaterThanOrEqual(hash === 'keys' ? 20 : 34);
        expect(b.height, label).toBeGreaterThanOrEqual(30);
        await silent(page, `${label}: quiet before`);
        await keys.tap();
        await heard(page, `${label}: a finger plays it`);
        if (hash === 'drums') {
          await radio(page, 'ชุดกลองจำลอง');
          await page.getByRole('button', { name: /^เพิ่มฉาบ\/อุปกรณ์/ }).tap();
          for (const g of ['crash14', 'splash8', 'china20', 'roll'])
            await page.locator(`[data-gear="${g}"]`).getByRole('button', { name: /^เพิ่ม/ }).tap();
          await page.keyboard.press('Escape');
          for (const name of ['Crash 14"', 'Cymbal Roll']) {
            const c = page.getByRole('group', { name: /^ชุดกลอง ./ }).getByRole('button', { name, exact: true });
            const at = (await c.boundingBox())!;
            expect(Math.min(at.width, at.height), `${name}: large enough for a finger`).toBeGreaterThanOrEqual(44);
            expect(at.x, name).toBeGreaterThanOrEqual(0);
            expect(at.x + at.width, name).toBeLessThanOrEqual(width);
            const kick = (await page.locator('[data-key="36"]').boundingBox())!;
            expect(at.y + at.height, `${name}: among the cymbals`).toBeLessThan(kick.y + 20);
            await silent(page, `quiet before ${name}`);
            await c.tap();
            await heard(page, `${name}: a finger plays it`);
          }
          await radio(page, 'Drum Pad');
        }
        const damp = page.getByRole('button', { name: 'อุดสาย' });
        if (await damp.count()) await damp.click();
      }
    });
  });
