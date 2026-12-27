import {
  addTrack,
  beatNow,
  cell,
  clips,
  drag,
  expect,
  middle,
  newSong,
  panel,
  peak,
  saved,
  test,
  trackHead,
  type AudioClip,
  type MidiClip,
} from './studio';
import { db, hasFfmpeg, pcm, probe, rms, tone } from './media';

/** the way a song is made, from an empty page to a file, with nothing but the mouse, the keyboard and a microphone */
test('a song from nothing to WAV and MP3', async ({ page }, info) => {
  test.setTimeout(120_000);
  await test.step('1–2 new project with its own tempo and key', async () => {
    await newSong(page, { name: 'เพลงแรกของฉัน', bpm: 120, key: 'A', mode: 'Minor' });
    const p = await saved(page);
    expect(p).toMatchObject({ name: 'เพลงแรกของฉัน', bpm: 120, key: { tonic: 9, mode: 'minor' }, timeSignature: { beats: 4, unit: 4 } });
    await page.getByRole('button', { name: 'เพิ่ม BPM' }).click();
    await page.getByRole('button', { name: 'เพิ่ม BPM' }).click();
    expect((await saved(page)).bpm).toBe(122);
    await page.getByLabel('BPM', { exact: true }).fill('100');
    await page.keyboard.press('Enter');
    expect((await saved(page)).bpm).toBe(100);
  });
  await test.step('3–4 drum track with a beat clicked into the step sequencer', async () => {
    await addTrack(page, 'Drum Track', 'Acoustic Studio Kit');
    await panel(page, 'Editor');
    const make = page.getByRole('button', { name: /^สร้าง/ });
    if (await make.count()) await make.first().click();
    const hit = (name: string, step: number) => page.getByRole('gridcell', { name: `${name} ช่อง ${step}`, exact: true });
    for (const s of [1, 9]) await hit('Kick', s).click();
    for (const s of [5, 13]) await hit('Snare', s).click();
    // one stroke paints a whole row
    await drag(page, await middle(hit('Hi-Hat ปิด', 1)), await middle(hit('Hi-Hat ปิด', 16)));
    const clip = (await saved(page)).tracks[0].clips[0] as MidiClip;
    const at = (pitch: number) => clip.notes.filter((n) => n.pitch === pitch).map((n) => n.start);
    expect(at(36)).toEqual([0, 2]);
    expect(at(38)).toEqual([1, 3]);
    expect(at(42)).toHaveLength(16);
    // the pattern repeats when its right edge is pulled out
    const box = (await clips(page).first().boundingBox())!;
    await drag(page, { x: box.x + box.width - 3, y: box.y + 40 }, { x: box.x + box.width * 4 - 3, y: box.y + 40 });
  });
  await test.step('5–6 piano track with a melody drawn in the piano roll', async () => {
    await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Grand Piano');
    await panel(page, 'Editor');
    const make = page.getByRole('button', { name: /^สร้าง/ });
    if (await make.count()) await make.first().click();
    for (const [pitch, beat] of [
      [69, 0.05],
      [72, 1.05],
      [76, 2.05],
      [74, 3.05],
    ]) {
      const at = await cell(page, pitch, beat);
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(30);
    }
    let notes = ((await saved(page)).tracks[1].clips[0] as MidiClip).notes;
    expect(notes.map((n) => [n.pitch, n.start])).toEqual([
      [69, 0],
      [72, 1],
      [76, 2],
      [74, 3],
    ]);
    // move the last note up a tone, then make it longer
    await drag(page, await cell(page, 74, 3.1), await cell(page, 76, 3.1));
    notes = ((await saved(page)).tracks[1].clips[0] as MidiClip).notes;
    expect(notes[3]).toMatchObject({ pitch: 76, start: 3 });
    const len = notes[3].duration;
    await drag(page, await cell(page, 76, 3 + len - 0.03), await cell(page, 76, 3.97));
    notes = ((await saved(page)).tracks[1].clips[0] as MidiClip).notes;
    expect(notes[3].duration).toBeGreaterThan(len);
  });
  await test.step('7–8 audio track and a take from the microphone', async () => {
    await addTrack(page, 'Audio Track');
    const mic = await panel(page, 'ไมค์และอินพุต');
    await mic.getByRole('button', { name: 'เปิดไมค์เพื่อเช็กระดับ' }).click();
    await expect(mic.getByRole('status')).toContainText(/ระดับกำลังดี|เบาไป|เกือบล้น/, { timeout: 8000 });
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await mic.getByRole('button', { name: 'บันทึกลงแทร็กนี้' }).click();
    await expect(page.getByRole('timer', { name: 'ตำแหน่งเล่น' })).toContainText(/002\./, { timeout: 12_000 });
    await mic.getByRole('button', { name: 'หยุดบันทึก' }).click();
    await expect(clips(page)).toHaveCount(3);
    const p = await saved(page);
    const take = p.tracks[2].clips[0] as AudioClip;
    expect(take.kind).toBe('audio');
    expect(take.start).toBe(0);
    expect(take.duration).toBeGreaterThan(2.3);
    expect(take.duration).toBeLessThan(4);
  });
  await test.step('9 the voice is arranged on the timeline', async () => {
    const voice = page.locator('[data-clip]').nth(2);
    const box = (await voice.boundingBox())!;
    const bar = 28 * 4;
    await drag(page, { x: box.x + 30, y: box.y + 40 }, { x: box.x + 30 + bar, y: box.y + 40 });
    expect((await saved(page)).tracks[2].clips[0].start).toBe(4);
    await page.keyboard.press('Control+z');
    expect((await saved(page)).tracks[2].clips[0].start).toBe(0);
    await page.keyboard.press('Control+Shift+z');
    expect((await saved(page)).tracks[2].clips[0].start).toBe(4);
    await page.keyboard.press('Control+d');
    expect((await saved(page)).tracks[2].clips).toHaveLength(2);
  });
  await test.step('10 levels and effects', async () => {
    const fader = trackHead(page, 'กลอง').or(trackHead(page, 'Acoustic Studio Kit')).first().getByRole('slider').first();
    await fader.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    expect((await saved(page)).tracks[0].volume).toBeLessThan(0);
    await page
      .locator('[data-track]')
      .nth(2)
      .click({ position: { x: 60, y: 20 } });
    const fx = await panel(page, 'เอฟเฟกต์');
    for (const name of ['Compressor', 'Reverb']) {
      await fx.getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).first().click();
      await page.getByRole('menuitem', { name: new RegExp(`^${name}`) }).click();
    }
    const mix = fx.getByRole('slider', { name: /^Mix/ }).last();
    await mix.focus();
    await page.keyboard.press('ArrowUp');
    expect((await saved(page)).tracks[2].effects.map((e) => e.type)).toEqual(['compressor', 'reverb']);
  });
  await test.step('11 every track plays at once', async () => {
    await panel(page, 'Mixer');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await page.waitForTimeout(3600);
    expect(await beatNow(page)).toBeGreaterThan(4);
    for (const i of [0, 1, 2]) {
      const strip = page.getByRole('tabpanel').getByRole('group', { name: /^ช่อง / }).nth(i);
      await expect.poll(() => peak(strip), { message: `track ${i + 1} is heard` }).toBeGreaterThan(-40);
    }
    await page.getByRole('button', { name: 'หยุดแล้วกลับไปจุดเริ่ม' }).click();
  });
  await test.step('12 export', async () => {
    await page.getByRole('button', { name: 'ส่งออก', exact: true }).click();
    const go = page.getByRole('button', { name: /^สร้างไฟล์/ });
    const make = async (format: string): Promise<string> => {
      await page.getByRole('radio', { name: new RegExp(`^${format}`) }).click();
      await go.click();
      await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
      expect(d.suggestedFilename()).toBe(`เพลงแรกของฉัน.${format.toLowerCase()}`);
      const file = info.outputPath(`song.${format.toLowerCase()}`);
      await d.saveAs(file);
      return file;
    };
    const mp3 = await make('MP3');
    const wav = await make('WAV');
    if (!hasFfmpeg) return;
    const a = probe(mp3);
    expect(a).toMatchObject({ codec: 'mp3', rate: 44100, channels: 2 });
    expect(a.bitRate).toBeGreaterThan(300_000);
    expect(a.tags.title).toBe('เพลงแรกของฉัน');
    const b = probe(wav);
    expect(b).toMatchObject({ codec: 'pcm_s24le', rate: 44100, channels: 2, bits: 24 });
    expect(b.seconds).toBeGreaterThan(9.5);
    const x = pcm(wav);
    expect(db(rms(x))).toBeGreaterThan(-24);
    const y = pcm(mp3);
    expect(Math.abs(db(rms(y)) - db(rms(x)))).toBeLessThan(0.5);
    // the sung A3 is really in the mix, bar 2
    const bar = Math.round(2.4 * 44100);
    const voice = Math.max(
      ...[220, 261.63, 329.63, 293.66].map((f) =>
        Math.max(...[0, 0.5, 1, 1.5].map((s) => tone(x, f, bar + s * 44100, bar + (s + 0.5) * 44100))),
      ),
    );
    expect(db(voice)).toBeGreaterThan(-40);
  });
});
