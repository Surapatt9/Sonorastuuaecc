import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { strToU8, unzipSync } from 'fflate';
import {
  clips,
  count,
  expect,
  heard,
  home,
  inStudio,
  newSong,
  panel,
  saved,
  stored,
  tapOutput,
  test,
  type AudioClip,
  type MidiClip,
  type Page,
} from './studio';
import { hasFfmpeg } from './media';
import { voiceFile } from './voice';

test.describe.configure({ mode: 'parallel' });
const songs = (page: Page) => page.getByRole('main').getByRole('heading', { level: 3 });
const menuOf = async (page: Page, song: string, item: string): Promise<void> => {
  await page.getByRole('button', { name: `เมนูของ ${song}`, exact: true }).click();
  await page.getByRole('menuitem', { name: item, exact: true }).click();
};

test('work is saved by itself and is still there after a reload', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, { name: 'งานค้าง', starter: 'วงดนตรี', key: 'G' });
  const before = await saved(page);
  expect(before.tracks).toHaveLength(5);
  expect(before.bpm).toBe(112);
  await page.getByRole('button', { name: 'เพิ่ม BPM' }).click();
  await page.keyboard.press('m');
  const now = await saved(page);
  expect(now.markers).toHaveLength(1);
  await page.reload();
  await inStudio(page);
  expect(await stored(page, now.id)).toEqual(now);
  await expect(page.getByLabel('BPM', { exact: true })).toHaveValue('113');
  await page.keyboard.press('Space');
  await heard(page, 'plays after the reload');
  await page.keyboard.press('Space');
  // the address of a song opens it directly, an unknown one says so
  await page.goto('./#studio-nosuchsong');
  await expect(page.getByText(/ไม่พบ/).first()).toBeVisible();
});

test('songs can be renamed, copied, deleted and brought back', async ({ page }) => {
  await newSong(page, { name: 'หนึ่ง' });
  await newSong(page, { name: 'สอง' });
  await home(page);
  await expect(songs(page)).toHaveText(['สอง', 'หนึ่ง']);
  await menuOf(page, 'หนึ่ง', 'เปลี่ยนชื่อ');
  await page.getByRole('main').getByLabel('ชื่อเพลง').fill('เพลงแรก');
  await page.keyboard.press('Enter');
  await expect(songs(page)).toHaveText(['เพลงแรก', 'สอง']);
  await menuOf(page, 'สอง', 'ทำสำเนา');
  await expect(songs(page)).toHaveText(['สอง สำเนา', 'เพลงแรก', 'สอง']);
  await menuOf(page, 'สอง สำเนา', 'ลบเพลงนี้');
  await expect(songs(page)).toHaveText(['เพลงแรก', 'สอง']);
  await page.getByRole('button', { name: 'เลิกทำ' }).click();
  await expect(songs(page)).toHaveCount(3);
  for (const n of ['สาม', 'สี่', 'ห้า']) await newSong(page, { name: n });
  await home(page);
  await page.getByRole('searchbox', { name: 'ค้นหาเพลง' }).fill('แรก');
  await expect(songs(page)).toHaveText(['เพลงแรก']);
  await songs(page).getByRole('link').click();
  await inStudio(page);
  expect((await saved(page)).name).toBe('เพลงแรก');
});

test('a project file carries the whole song, sound included, to another browser', async ({ page, browser }, info) => {
  await newSong(page, { name: 'ย้ายเครื่อง', starter: 'บีต', key: 'D', mode: 'Minor' });
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .getByRole('button', { name: 'เมนูโปรเจกต์' })
      .click()
      .then(() => page.getByRole('menuitem', { name: 'นำเข้าไฟล์เสียงหรือ MIDI' }).click()),
  ]);
  await chooser.setFiles(voiceFile());
  await expect(clips(page)).toHaveCount(4);
  const mine = await saved(page);
  await page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'ดาวน์โหลดไฟล์โปรเจกต์' }).click()]);
  expect(d.suggestedFilename()).toBe('ย้ายเครื่อง.sonora');
  const file = info.outputPath('song.sonora');
  await d.saveAs(file);
  const inside = Object.keys(unzipSync(readFileSync(file)));
  expect(inside).toEqual(expect.arrayContaining(['project.json', 'assets.json']));
  expect(inside.some((n) => n.startsWith('assets/'))).toBe(true);
  const other = await (
    await browser.newContext({ baseURL: info.project.use.baseURL, locale: 'th-TH', viewport: { width: 1440, height: 900 } })
  ).newPage();
  await tapOutput(other);
  await home(other);
  const [pick] = await Promise.all([other.waitForEvent('filechooser'), other.getByRole('button', { name: /^เปิดไฟล์โปรเจกต์/ }).click()]);
  await pick.setFiles(file);
  await inStudio(other);
  const theirs = await saved(other);
  expect(theirs.id).not.toBe(mine.id);
  const plain = (p: typeof mine) => p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, assetId: '' })) }));
  expect(plain(theirs)).toEqual(plain(mine));
  expect(await count(other, 'assets')).toBe(1);
  await other.keyboard.press('Space');
  await heard(other, 'plays in the other browser');
  await other.context().close();
});

test('sound files come in by dialog and by drop, become waveforms and can be edited', async ({ page }, info) => {
  await tapOutput(page);
  const files = [voiceFile()];
  if (hasFfmpeg)
    for (const [ext, args] of [
      ['mp3', ['-b:a', '192k']],
      ['ogg', ['-c:a', 'libvorbis']],
      ['flac', []],
    ] as [string, string[]][]) {
      const f = info.outputPath(`เสียง.${ext}`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', voiceFile(), ...args, f]);
      files.push(f);
    }
  await newSong(page, { bpm: 120 });
  await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
  const [pick] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: 'นำเข้าไฟล์เสียงหรือ MIDI' }).click(),
  ]);
  await pick.setFiles(files);
  await expect(clips(page)).toHaveCount(files.length, { timeout: 15_000 });
  let p = await saved(page);
  expect(p.tracks).toHaveLength(files.length);
  for (const t of p.tracks) {
    const c = t.clips[0] as AudioClip;
    expect(c.duration).toBeGreaterThan(3.9);
    expect(c.duration).toBeLessThan(4.15);
  }
  // dropped on bar 3 of the first track
  const lane = (await page.locator('[data-track]').first().boundingBox())!;
  const at = { x: lane.x + lane.width + 28 * 8 + 2, y: lane.y + 40 };
  const bytes = [...readFileSync(voiceFile())];
  await page.evaluate(
    ({ x, y, bytes: b }) => {
      const dt = new DataTransfer();
      dt.items.add(new File([new Uint8Array(b)], 'ลากมาวาง.wav', { type: 'audio/wav' }));
      const el = document.elementFromPoint(x, y)!;
      for (const type of ['dragenter', 'dragover', 'drop'])
        el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    },
    { ...at, bytes },
  );
  await expect(clips(page, 'ลากมาวาง')).toHaveCount(1, { timeout: 10_000 });
  p = await saved(page);
  const dropped = p.tracks[0].clips.find((c) => c.name.startsWith('ลากมาวาง'))!;
  expect(dropped.start).toBe(8);
  // the file list plays it, the editor shows and changes it
  await clips(page, 'ลากมาวาง').click();
  const editor = await panel(page, 'Editor');
  await expect(editor.getByRole('img', { name: 'รูปคลื่นเสียงของคลิป' })).toBeVisible();
  await editor.getByRole('button', { name: 'กลับหลัง' }).click();
  await expect
    .poll(
      async () =>
        (await saved(page)).tracks[0].clips.find(
          (c) => c.id === dropped.id && c.kind === 'audio' && c.assetId !== (dropped as AudioClip).assetId,
        ) !== undefined,
    )
    .toBe(true);
  await page.keyboard.press('5');
  await page.getByRole('radio', { name: 'ไฟล์' }).click();
  await page.getByRole('button', { name: 'ฟัง ลากมาวาง.wav', exact: true }).click();
  await heard(page, 'file preview');
});

test('a file that is not sound is refused with a reason, a MIDI file brings its tracks and tempo', async ({ page }) => {
  await newSong(page);
  const choose = async (f: { name: string; mimeType: string; buffer: Buffer }): Promise<void> => {
    await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'นำเข้าไฟล์เสียงหรือ MIDI' }).click()]);
    await c.setFiles(f);
  };
  await choose({ name: 'เสีย.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('this is not sound') });
  await expect(page.getByText(/เปิดไฟล์ MP3 “เสีย.mp3” ไม่ได้/)).toBeVisible();
  expect((await saved(page)).tracks).toHaveLength(0);
  const u32 = (n: number): number[] => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const chunk = (id: string, d: number[]): number[] => [...strToU8(id), ...u32(d.length), ...d];
  const midi = [
    ...chunk('MThd', [0, 1, 0, 3, 1, 224]),
    ...chunk('MTrk', [0, 255, 81, 3, 0x0a, 0x2c, 0x2b, 0, 255, 88, 4, 3, 2, 24, 8, 0, 255, 47, 0]),
    ...chunk('MTrk', [0, 0xc0, 40, 0, 0x90, 69, 100, 0x83, 0x60, 0x80, 69, 64, 0, 0x90, 72, 90, 0x83, 0x60, 0x80, 72, 64, 0, 255, 47, 0]),
    ...chunk('MTrk', [0, 0x99, 36, 110, 0x60, 0x89, 36, 64, 0, 255, 47, 0]),
  ];
  await choose({ name: 'เพลง.mid', mimeType: 'audio/midi', buffer: Buffer.from(midi) });
  await expect(clips(page)).toHaveCount(2);
  const p = await saved(page);
  expect(p.bpm).toBeCloseTo(90, 1);
  expect(p.timeSignature).toEqual({ beats: 3, unit: 4 });
  expect(p.tracks.map((t) => t.type)).toEqual(['instrument', 'drum']);
  expect((p.tracks[0].clips[0] as MidiClip).notes.map((n) => [n.pitch, n.start, n.duration])).toEqual([
    [69, 0, 1],
    [72, 1, 1],
  ]);
  expect(p.tracks[0].instrument?.presetId).toBe('violin');
});

test('inside claude.ai files go through its own download service, and a project comes back from there', async ({ page }) => {
  interface Host {
    claude: { use: (name: string) => Promise<unknown> };
    answer: string;
    files: { name: string; bytes: number[] }[];
  }
  await page.addInitScript(() => {
    const w = window as unknown as Host;
    w.answer = 'ok';
    w.files = [];
    const save = async (o: { filename: string; data: Blob }): Promise<{ status: string }> => {
      if (w.answer !== 'ok') throw Object.assign(new Error(w.answer), { code: w.answer });
      w.files.push({ name: o.filename, bytes: [...new Uint8Array(await o.data.arrayBuffer())] });
      return { status: 'saved' };
    };
    w.claude = { use: async (name) => (name === 'downloads' && !sessionStorage.getItem('off') ? { save } : null) };
  });
  const answer = (code: string): Promise<void> =>
    page.evaluate((c) => {
      (window as unknown as Host).answer = c;
    }, code);
  const files = async (): Promise<{ name: string; data: Buffer }[]> =>
    (await page.evaluate(() => (window as unknown as Host).files)).map((f) => ({ name: f.name, data: Buffer.from(f.bytes) }));
  const project = async (): Promise<void> => {
    await page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click();
    await page.getByRole('menuitem', { name: 'ดาวน์โหลดไฟล์โปรเจกต์' }).click();
  };
  await newSong(page, { name: 'ในคลาวด์', starter: 'บีต' });
  const mine = await saved(page);
  await project();
  await expect(page.getByText(/^บันทึก ในคลาวด์ SONORA\.zip แล้ว/)).toBeVisible();
  const [own] = await files();
  expect(own.name).toBe('ในคลาวด์ SONORA.zip');
  expect(Object.keys(unzipSync(own.data))).toEqual(['ในคลาวด์.sonora']);

  // no answer is worse than a bad one: every refusal says what to do, except the person's own no
  await answer('rate_limited');
  await project();
  await expect(page.getByText('ดาวน์โหลดถี่เกินไป รอสักครู่แล้วลองใหม่')).toBeVisible();
  await answer('host_unavailable');
  await project();
  await expect(page.getByText(/^ที่นี่บันทึกไฟล์ลงเครื่องไม่ได้/)).toBeVisible();
  await page.getByRole('button', { name: 'ปิดข้อความ' }).last().click();
  await answer('declined');
  await project();
  await page.waitForTimeout(400);
  await expect(page.getByText(/^(ที่นี่บันทึกไฟล์|บันทึกไฟล์ไม่สำเร็จ)/)).toHaveCount(0);

  await answer('ok');
  await page.getByRole('button', { name: 'ส่งออก', exact: true }).click();
  await page.getByRole('radio', { name: /^MIDI/ }).click();
  await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
  await expect(page.getByText('ที่นี่ไฟล์จะอยู่ใน “ในคลาวด์ MIDI.zip” แตกไฟล์ก่อนเปิดใช้')).toBeVisible();
  await page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click();
  await expect(page.getByText('บันทึก ในคลาวด์ MIDI.zip แล้ว')).toBeVisible();
  const midi = unzipSync((await files())[1].data)['ในคลาวด์.mid'];
  expect(Buffer.from(midi.slice(0, 4)).toString()).toBe('MThd');

  await home(page);
  const [pick] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /^เปิดไฟล์โปรเจกต์/ }).click()]);
  await pick.setFiles({ name: own.name, mimeType: 'application/zip', buffer: own.data });
  await inStudio(page);
  const back = await saved(page);
  expect(back.id).not.toBe(mine.id);
  expect(back.tracks).toEqual(mine.tracks);

  // somebody who may look but not save
  await page.evaluate(() => sessionStorage.setItem('off', 'yes'));
  await page.reload();
  await inStudio(page);
  await project();
  await expect(page.getByText(/^ที่นี่บันทึกไฟล์ลงเครื่องไม่ได้/)).toBeVisible();
});
