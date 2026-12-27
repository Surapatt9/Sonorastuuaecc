import type { Song } from '../../src/model/songs';
import { addSetlist, addSong, midiFile, order, presets, rows, setlists, songs, wav } from './band';
import {
  clips,
  drag,
  expect,
  heard,
  inStudio,
  middle,
  saved,
  stored,
  tapOutput,
  test,
  trackHead,
  type MidiClip,
  type Page,
} from './studio';

test.describe.configure({ mode: 'parallel' });
const song = async (page: Page, title: string): Promise<Song> => (await songs(page)).find((s) => s.title === title)!;
const settled = (page: Page) => page.waitForTimeout(600);

test('a song keeps every fact, its sections and its chords', async ({ page }) => {
  await addSong(page, 'ฝนต้นเดือน', { artist: 'วงทดสอบ', from: 'pop' });
  const first = page.getByLabel('คอร์ดของท่อนที่ 1', { exact: true });
  expect(await first.inputValue()).toBe('C G Am F');
  await page.getByRole('button', { name: 'คีย์ C', exact: true }).click();
  await page.getByRole('radio', { name: 'D Major' }).click();
  await page.keyboard.press('Escape');
  await expect(first).toHaveValue('D A Bm G');
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).fill('96');
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', { name: 'Time Signature' }).selectOption('6/8');
  await page.getByLabel('ความยาวเพลง (นาที:วินาที)').fill('3:45');
  await page.keyboard.press('Enter');
  await page.getByRole('radio', { name: 'ปานกลาง' }).click();
  await page.getByLabel('อัลบั้ม', { exact: true }).fill('ฤดูฝน');
  await page.getByLabel('ประเภทเพลง', { exact: true }).fill('Pop');
  await page.getByLabel('หมายเหตุ', { exact: true }).fill('เล่นครั้งแรกปลายปี');
  await page.getByRole('textbox', { name: 'หมายเหตุการเล่น' }).fill('กีตาร์ขึ้นก่อนสองห้อง');
  // the seven kinds that were asked for can all be added
  const n = (await song(page, 'ฝนต้นเดือน')).sections.length;
  const add = page.getByRole('group', { name: 'เพิ่มท่อน' });
  for (const k of ['Intro', 'Verse', 'Pre-Chorus', 'Chorus', 'Bridge', 'Solo', 'Outro'])
    await add.getByRole('button', { name: k, exact: true }).click();
  await page.getByLabel(`คอร์ดของท่อนที่ ${n + 6}`, { exact: true }).fill('Em7 A7');
  await settled(page);
  const s = await song(page, 'ฝนต้นเดือน');
  expect(s).toMatchObject({
    artist: 'วงทดสอบ',
    album: 'ฤดูฝน',
    genre: 'Pop',
    key: { tonic: 2, mode: 'major' },
    bpm: 96,
    timeSignature: { beats: 6, unit: 8 },
    seconds: 225,
    notes: 'เล่นครั้งแรกปลายปี',
    playNotes: 'กีตาร์ขึ้นก่อนสองห้อง',
  });
  expect(s.sections.slice(n).map((x) => x.kind)).toEqual(['intro', 'verse', 'prechorus', 'chorus', 'bridge', 'solo', 'outro']);
  expect(s.sections[n + 5].chords).toBe('Em7 A7');
  await page.getByRole('button', { name: 'ย้าย Outro' }).last().focus();
  await page.keyboard.press('ArrowUp');
  await settled(page);
  expect((await song(page, 'ฝนต้นเดือน')).sections.slice(-2).map((x) => x.kind)).toEqual(['outro', 'solo']);
  await page.reload();
  await expect(first).toHaveValue('D A Bm G');
  await expect(page.getByRole('textbox', { name: 'หมายเหตุการเล่น' })).toHaveValue('กีตาร์ขึ้นก่อนสองห้อง');
});

test('songs are searched, filtered, sorted, copied and deleted', async ({ page }) => {
  for (const [t, a, f] of [
    ['ฝนต้นเดือน', 'วงทดสอบ', 'pop'],
    ['ทางกลับบ้าน', 'วงทดสอบ', 'ballad'],
    ['ไฟกลางคืน', 'อีกวง', 'rock'],
    ['บลูส์หลังเที่ยงคืน', '', 'blues'],
  ])
    await addSong(page, t, { artist: a, from: f });
  await page.goto('./#songs');
  const names = () => page.locator('tbody tr a').allTextContents();
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByLabel('ค้นหาเพลงในคลัง').fill('วงทดสอบ');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('ค้นหาเพลงในคลัง').fill('ไม่มีเพลงนี้');
  await expect(page.getByText('ไม่พบเพลงที่ตรงกับที่ค้นหา')).toBeVisible();
  await page.getByLabel('ค้นหาเพลงในคลัง').fill('');
  await page.getByRole('columnheader', { name: 'BPM' }).getByRole('button').click();
  const bpm = async () => page.evaluate(() => [...document.querySelectorAll('tbody tr')].map((r) => Number(r.children[4].textContent)));
  const up = await bpm();
  expect(up).toEqual([...up].sort((a, b) => a - b));
  await page.getByRole('columnheader', { name: 'BPM' }).getByRole('button').click();
  expect(await bpm()).toEqual([...up].reverse());
  await page.getByRole('button', { name: 'เมนูของ ไฟกลางคืน' }).click();
  await page.getByRole('menuitem', { name: 'ทำสำเนา' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await page.getByRole('button', { name: 'เมนูของ ทางกลับบ้าน' }).click();
  await page.getByRole('menuitem', { name: 'ลบจากคลัง' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(4);
  expect(await names()).not.toContain('ทางกลับบ้าน');
  await page.getByRole('button', { name: 'เลิกทำ' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await settled(page);
  expect((await songs(page)).map((s) => s.title)).toContain('ทางกลับบ้าน');
});

test('setlists are built, ordered by dragging, noted, copied and found again', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  const titles = ['หนึ่ง', 'สอง', 'สาม'];
  for (const t of titles) await addSong(page, t, { from: 'pop' });
  const id = await addSetlist(page, 'คอนเสิร์ตปีใหม่', titles, 'Concert');
  // with the mouse, from the first place to the last
  const from = await middle(page.getByRole('button', { name: 'ย้าย หนึ่ง' }));
  const last = await middle(rows(page).nth(2));
  await drag(page, from, { x: from.x + 4, y: last.y + 16 });
  await expect.poll(() => order(page)).toEqual(['สอง', 'สาม', 'หนึ่ง']);
  // with the keyboard, one place up
  await page.getByRole('button', { name: 'ย้าย หนึ่ง' }).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => order(page)).toEqual(['สอง', 'หนึ่ง', 'สาม']);
  // out of the library beside it: the same song once more
  await page
    .getByRole('region', { name: 'คลังเพลง' })
    .getByRole('listitem')
    .filter({ hasText: 'สาม' })
    .dragTo(page.getByRole('list', { name: 'ลำดับเพลง' }));
  await expect(rows(page)).toHaveCount(4);
  await page.getByLabel('หมายเหตุของ สอง', { exact: true }).fill('ต่อเพลงถัดไปทันที');
  await page.getByLabel('สถานที่', { exact: true }).fill('ห้องซ้อมเอ');
  await settled(page);
  const l = (await setlists(page)).find((x) => x.id === id)!;
  expect(l).toMatchObject({ name: 'คอนเสิร์ตปีใหม่', occasion: 'Concert', venue: 'ห้องซ้อมเอ' });
  expect(l.items).toHaveLength(4);
  expect(l.items[0].note).toBe('ต่อเพลงถัดไปทันที');
  await page.getByRole('button', { name: 'ส่งให้วง' }).click();
  const text = await page.getByLabel('ข้อความเซตลิสต์').inputValue();
  expect(text).toContain('คอนเสิร์ตปีใหม่');
  expect(text).toMatch(/1\. สอง .*BPM/);
  await page.keyboard.press('Escape');

  await page.goto('./#setlists');
  await expect(page.getByRole('region', { name: 'Concert' })).toContainText('คอนเสิร์ตปีใหม่');
  await page.getByRole('button', { name: 'เมนูของ คอนเสิร์ตปีใหม่' }).click();
  await page.getByRole('menuitem', { name: 'ทำสำเนา' }).click();
  await settled(page);
  const two = await setlists(page);
  expect(two).toHaveLength(2);
  expect(two.map((x) => x.items.map((i) => i.songId).join())[0]).toBe(two[1].items.map((i) => i.songId).join());
  // the search comes with the fourth setlist
  for (const name of ['ซ้อมวันพุธ', 'งานเปิดร้าน']) await addSetlist(page, name, ['หนึ่ง'], 'Rehearsal');
  await page.goto('./#setlists');
  await page.getByLabel('ค้นหาเซตลิสต์').fill('วันพุธ');
  await expect(page.getByRole('region', { name: 'Concert' })).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Rehearsal' })).toContainText('ซ้อมวันพุธ');
  await page.getByLabel('ค้นหาเซตลิสต์').fill('ไม่มีชุดนี้');
  await expect(page.getByText('ไม่พบเซตลิสต์ที่ตรงกับ')).toBeVisible();
  await page.getByLabel('ค้นหาเซตลิสต์').fill('');
  await page
    .getByRole('button', { name: /^เมนูของ คอนเสิร์ตปีใหม่/ })
    .last()
    .click();
  await page.getByRole('menuitem', { name: /^ลบ/ }).click();
  await settled(page);
  expect(await setlists(page)).toHaveLength(3);
});

test('a song opens its project with tempo, key, metre, click, sections and files', async ({ page }) => {
  await addSong(page, 'ฝนต้นเดือน', { from: 'pop' });
  await page.getByRole('button', { name: 'คีย์ C', exact: true }).click();
  await page.getByRole('radio', { name: 'E Major' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).fill('88');
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: /ใช้การตั้งค่าเฉพาะเพลงนี้/ }).click();
  await page
    .getByRole('region', { name: 'Metronome ของเพลง' })
    .getByRole('radiogroup', { name: 'Subdivision' })
    .getByRole('radio')
    .nth(1)
    .click();
  const file = async (button: string, name: string, mimeType: string, buffer: Buffer): Promise<void> => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: button, exact: true }).click()]);
    await c.setFiles({ name, mimeType, buffer });
    await expect(page.getByRole('button', { name: `ฟัง ${name}` })).toBeVisible();
  };
  await file('เสียงอ้างอิง', 'demo.wav', 'audio/wav', wav(3, 220));
  await file('MIDI', 'melody.mid', 'audio/midi', midiFile());
  await settled(page);
  const s = await song(page, 'ฝนต้นเดือน');
  expect(s.files.map((f) => f.kind)).toEqual(['audio', 'midi']);
  await page.getByRole('button', { name: 'เปิดใน Studio' }).click();
  await inStudio(page);
  await expect(clips(page)).toHaveCount(2);
  const p = await saved(page);
  expect(p).toMatchObject({
    name: 'ฝนต้นเดือน',
    bpm: 88,
    key: { tonic: 4, mode: 'major' },
    timeSignature: { beats: 4, unit: 4 },
    songId: s.id,
  });
  expect(p.markers.length).toBe(s.sections.length);
  const notes = p.tracks.flatMap((t) => t.clips).find((c): c is MidiClip => c.kind === 'midi')!.notes;
  expect(notes.map((n) => n.pitch)).toEqual([60, 64]);
  expect(await page.evaluate(() => Object.values({ ...localStorage }).join())).toContain('"clickDivision":2');

  await test.step('a change in the studio is noticed, and either side can follow the other', async () => {
    await page.getByRole('spinbutton', { name: 'BPM', exact: true }).first().fill('110');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'ค่าไม่ตรงกับคลังเพลง' }).click();
    await page.getByRole('button', { name: 'ใช้ค่าจากคลังเพลง' }).click();
    await page.keyboard.press('Escape');
    expect((await saved(page)).bpm).toBe(88);
    await page.getByRole('spinbutton', { name: 'BPM', exact: true }).first().fill('112');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'ค่าไม่ตรงกับคลังเพลง' }).click();
    await page.getByRole('button', { name: 'แก้คลังเพลงตามโปรเจกต์' }).click();
    await settled(page);
    expect((await song(page, 'ฝนต้นเดือน')).bpm).toBe(112);
  });
});

test('Setlist Mode goes from song to song without losing anything in any of them', async ({ page }) => {
  await tapOutput(page);
  const a = await addSong(page, 'หนึ่ง', { from: 'pop' });
  const b = await addSong(page, 'สอง', { from: 'rock' });
  await addSetlist(page, 'ซ้อมวันเสาร์', ['หนึ่ง', 'สอง']);
  await page.getByRole('button', { name: 'Setlist Mode' }).click();
  await page.waitForURL(/#stage-/);
  const now = page.getByRole('list', { name: 'รายชื่อเพลงในเซต' }).locator('[aria-current="true"]');
  await expect(now).toContainText('หนึ่ง');
  // the song gets something of its own in the studio
  await page.getByRole('button', { name: 'เปิดใน Studio' }).click();
  await inStudio(page);
  const one = page.url().split('#studio-')[1];
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Setlist/ }).click();
  await page
    .locator('[data-playcap]')
    .click({ position: { x: 5, y: 5 } })
    .catch(() => {});
  await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
  await page
    .getByRole('menuitem', { name: /^Drum Track/ })
    .first()
    .click();
  await page.getByRole('menuitem', { name: /^Rock Kit/ }).click();
  await expect(
    trackHead(page, 'Rock Kit')
      .or(page.getByRole('group', { name: /^แทร็ก / }))
      .first(),
  ).toBeVisible();
  // straight on, before the autosave has had its time
  const tool = page.getByRole('region', { name: /หน้าต่าง Setlist/ });
  await tool.getByRole('button', { name: /สอง/ }).first().click();
  await expect(page).not.toHaveURL(new RegExp(one));
  await inStudio(page);
  const two = page.url().split('#studio-')[1];
  expect((await stored(page, one)).tracks).toHaveLength(1);
  const p2 = await saved(page, two);
  expect(p2).toMatchObject({ name: 'สอง', songId: b, tracks: [] });
  expect((await stored(page, one)).songId).toBe(a);

  await page.goto('./#setlists');
  await page.getByRole('button', { name: 'เล่น ซ้อมวันเสาร์' }).click();
  await page.waitForURL(/#stage-/);
  await expect(page.getByRole('img', { name: '4 จังหวะต่อห้อง' })).toBeVisible();
  await page.getByLabel('หมายเหตุระหว่างซ้อม').fill('จบด้วยกลอง');
  const title = await now.innerText();
  await page
    .getByRole('button', { name: 'เพลงก่อนหน้า' })
    .or(page.getByRole('button', { name: /^เพลงถัดไป/ }))
    .and(page.locator(':enabled'))
    .first()
    .click();
  await expect(now).not.toHaveText(title);
  await page.keyboard.press('PageUp');
  await expect(now).toContainText('หนึ่ง');
  // the click runs at the tempo of the song on stage
  await page.keyboard.press('c');
  const met = page.getByRole('button', { name: /Metronome/ }).first();
  await expect(met).toBeVisible();
  await page.getByRole('button', { name: 'เล่นโปรเจกต์ของเพลงนี้' }).click();
  await heard(page, 'the metronome is heard on stage');
  await page.keyboard.press('PageDown');
  await expect(now).toContainText('สอง');
  await settled(page);
  expect((await setlists(page))[0].items.some((i) => i.note === 'จบด้วยกลอง')).toBe(true);
  expect((await stored(page, one)).tracks).toHaveLength(1);
});

test('songs, setlists and clicks become templates and are used again', async ({ page }) => {
  const save = async (shelf: string, name: string): Promise<void> => {
    await page.getByRole('region', { name: shelf }).getByRole('button', { name: 'บันทึก', exact: true }).click();
    await page.getByRole('dialog').getByLabel('ชื่อพรีเซ็ต').fill(name);
    await page.getByRole('dialog').getByRole('button', { name: 'บันทึก', exact: true }).click();
    await expect(page.getByRole('region', { name: shelf }).getByRole('listitem').filter({ hasText: name })).toBeVisible();
  };
  await addSong(page, 'ต้นแบบ', { from: 'rock' });
  await save('Song Template ของฉัน', 'ร็อกของวง');
  const [t] = await presets(page);
  // a new song that starts from it has the same sections and none of its facts
  await page.goto('./#songs');
  await page
    .getByRole('button', { name: /^เพิ่มเพลง/ })
    .first()
    .click();
  const form = page.getByRole('form', { name: 'เพิ่มเพลง' });
  await form.getByLabel('ชื่อเพลง').fill('เพลงใหม่ของวง');
  await form.getByRole('combobox', { name: 'โครงสร้างเพลง' }).selectOption({ label: 'ร็อกของวง' });
  await form.getByRole('button', { name: 'เพิ่มเพลง', exact: true }).click();
  await page.waitForURL(/#song-/);
  await settled(page);
  const [a, b] = [await song(page, 'ต้นแบบ'), await song(page, 'เพลงใหม่ของวง')];
  expect(b.sections.map((x) => [x.kind, x.bars, x.chords])).toEqual(a.sections.map((x) => [x.kind, x.bars, x.chords]));
  expect(b.bpm).toBe(a.bpm);
  expect(t).toMatchObject({ kind: 'song', name: 'ร็อกของวง' });

  await addSetlist(page, 'ชุดประจำ', ['ต้นแบบ', 'เพลงใหม่ของวง']);
  await page.getByRole('button', { name: 'เมนูของเซตลิสต์' }).click();
  await page.getByRole('menuitem', { name: 'บันทึกเป็น Template' }).click();
  await page.goto('./#setlists');
  await page.getByRole('region', { name: 'Setlist Template' }).getByRole('button', { name: 'ชุดประจำ' }).first().click();
  await page.waitForURL(/#setlist-/);
  await expect(rows(page)).toHaveCount(2);
  await settled(page);
  expect(await setlists(page)).toHaveLength(2);

  await page.goto('./#metronome');
  const bpm = page.getByRole('region', { name: 'จังหวะ', exact: true }).getByRole('spinbutton', { name: 'BPM' });
  await bpm.fill('77');
  await page.keyboard.press('Enter');
  await page.getByRole('radiogroup', { name: 'Time Signature' }).getByRole('radio', { name: '7/8' }).click();
  await save('พรีเซ็ต Metronome', 'ซ้อมช้า');
  await bpm.fill('150');
  await page.keyboard.press('Enter');
  await page.getByRole('radiogroup', { name: 'Time Signature' }).getByRole('radio', { name: '3/4' }).click();
  await page.reload();
  await expect(bpm).toHaveValue('150');
  await page.getByRole('button', { name: /^ซ้อมช้า/ }).click();
  await expect(bpm).toHaveValue('77');
  await expect(page.getByRole('radio', { name: '7/8' })).toBeChecked();
});
