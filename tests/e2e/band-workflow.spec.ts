import { addSetlist, addSong, songs } from './band';
import { db, hasFfmpeg, pcm, probe, rms, tone } from './media';
import {
  drag,
  expect,
  heard,
  inStudio,
  middle,
  panel,
  peak,
  saved,
  silent,
  tapOutput,
  test,
  trackHead,
  type AudioClip,
  type MidiClip,
} from './studio';

const hz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

/** setlist → song → tempo and key → click → drums → keys → synth → voice → arrange → mix → file */
test('from the setlist to a finished file, with every new tool on the way', async ({ page }, info) => {
  test.setTimeout(180_000);
  await tapOutput(page);
  await test.step('1–2 a setlist and the song that is next', async () => {
    await addSong(page, 'ก่อนหน้า', { from: 'ballad' });
    const id = await addSong(page, 'เพลงของเรา', { artist: 'วงทดสอบ', from: 'pop' });
    await page.getByRole('spinbutton', { name: 'BPM', exact: true }).fill('120');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'คีย์ C', exact: true }).click();
    await page.getByRole('radio', { name: 'G Major' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('switch', { name: /ใช้การตั้งค่าเฉพาะเพลงนี้/ }).click();
    const click = page.getByRole('region', { name: 'Metronome ของเพลง' });
    await click.getByRole('radiogroup', { name: 'นับถอยหลังก่อนบันทึก' }).getByRole('radio', { name: '1 ห้อง' }).click();
    await addSetlist(page, 'ห้องซ้อม', ['ก่อนหน้า', 'เพลงของเรา'], 'Rehearsal');
    await page.getByRole('button', { name: 'Setlist Mode' }).click();
    await page.waitForURL(/#stage-/);
    const now = page.getByRole('list', { name: 'รายชื่อเพลงในเซต' }).locator('[aria-current="true"]');
    await expect(now).toContainText('ก่อนหน้า');
    await page.keyboard.press('PageDown');
    await expect(now).toContainText('เพลงของเรา');
    await page.getByRole('button', { name: 'เปิดใน Studio' }).click();
    await inStudio(page);
    expect((await songs(page)).find((s) => s.id === id)!.projectId).toBe(page.url().split('#studio-')[1]);
  });
  const id = page.url().split('#studio-')[1];
  const project = () => saved(page, id);
  const go = (hash: string) =>
    page.evaluate((h) => {
      location.hash = h;
    }, hash);
  await test.step('3–4 tempo, key and click are those of the song', async () => {
    expect(await project()).toMatchObject({ name: 'เพลงของเรา', bpm: 120, key: { tonic: 7, mode: 'major' } });
    await go('metronome');
    await expect(page.getByRole('region', { name: 'จังหวะ', exact: true }).getByRole('spinbutton', { name: 'BPM' })).toHaveValue('120');
    await page.getByRole('button', { name: 'เริ่มเคาะ' }).click();
    await heard(page, 'the click runs');
    await page.getByRole('button', { name: 'หยุดเคาะ' }).click();
    await silent(page, 'and stops');
  });
  await test.step('5 a beat on the Virtual Drum', async () => {
    await go('drums');
    await page.getByRole('button', { name: 'เริ่ม Pattern' }).click();
    const hit = (name: string, step: number) => page.getByRole('gridcell', { name: `${name} ช่อง ${step}`, exact: true });
    for (const s of [1, 9]) await hit('Kick', s).click();
    for (const s of [5, 13]) await hit('Snare', s).click();
    await drag(page, await middle(hit('Hi-Hat ปิด', 1)), await middle(hit('Hi-Hat ปิด', 16)));
    await page.getByRole('button', { name: 'ทำซ้ำ Pattern นี้ต่อท้ายบน Timeline' }).click();
    expect((await project()).tracks[0].clips.map((c) => c.start)).toEqual([0, 4]);
  });
  const strip = page.getByLabel('เพลงที่เปิดอยู่');
  const take = async (play: () => Promise<void>): Promise<void> => {
    await strip.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await strip.getByRole('button', { name: /^บันทึก/ }).click();
    // one bar is counted in, as the song asks for
    await expect(strip.getByRole('timer')).toContainText('อีก');
    await expect(strip.getByRole('timer')).not.toContainText('อีก', { timeout: 8000 });
    await play();
    await strip.getByRole('button', { name: 'หยุดบันทึก' }).click();
    await expect(strip.getByRole('button', { name: /^บันทึก/ })).toBeEnabled({ timeout: 8000 });
  };
  await test.step('6–7 chords on the Virtual Keyboard, a line on the Pro Synth', async () => {
    await go('keys');
    const chords = page.getByRole('group', { name: 'คอร์ดในคีย์' }).getByRole('button', { name: /^เล่นคอร์ด/ });
    await expect(chords.first()).toHaveAccessibleName('เล่นคอร์ด G');
    await take(async () => {
      for (const i of [0, 3]) {
        await chords.nth(i).hover();
        await page.mouse.down();
        await page.waitForTimeout(800);
        await page.mouse.up();
        await page.waitForTimeout(100);
      }
    });
    await go('synth');
    await page.getByRole('region', { name: 'Lead', exact: true }).getByRole('button').first().click();
    await take(async () => {
      for (const k of ['KeyG', 'KeyJ', 'KeyG']) await page.keyboard.press(k, { delay: 380 });
    });
    const p = await project();
    expect(p.tracks).toHaveLength(3);
    expect((p.tracks[1].clips[0] as MidiClip).notes.length).toBe(6);
    expect((p.tracks[2].clips[0] as MidiClip).notes.map((n) => n.pitch % 12)).toEqual([7, 11, 7]);
  });
  await test.step('8 a voice from the microphone', async () => {
    await go(`studio-${id}`);
    await inStudio(page);
    await page.getByRole('button', { name: 'เพิ่มแทร็ก', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Audio Track/ }).click();
    const mic = await panel(page, 'ไมค์และอินพุต');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await mic.getByRole('button', { name: 'บันทึกลงแทร็กนี้' }).click();
    await expect(page.getByRole('timer', { name: 'ตำแหน่งเล่น' })).toContainText(/002\.1/, { timeout: 12_000 });
    await mic.getByRole('button', { name: 'หยุดบันทึก' }).click();
    await expect.poll(async () => (await project()).tracks[3].clips.length, { timeout: 8000 }).toBe(1);
    expect(((await project()).tracks[3].clips[0] as AudioClip).kind).toBe('audio');
  });
  await test.step('9 arrange: the synth comes in later', async () => {
    const clip = page.locator('[data-track]').nth(2).locator('[data-clip]').or(page.locator('[data-clip]').nth(3)).first();
    const at = async () => (await project()).tracks[2].clips[0].start;
    const was = await at();
    const b = (await clip.boundingBox())!;
    await drag(page, { x: b.x + 20, y: b.y + 40 }, { x: b.x + 20 + 28 * 4, y: b.y + 40 });
    expect(await at()).toBeCloseTo(was + 4, 3);
  });
  await test.step('10 mix: a fader, an effect and a curve', async () => {
    await trackHead(page, (await project()).tracks[2].name).click({ position: { x: 90, y: 14 } });
    const fx = await panel(page, 'เอฟเฟกต์');
    await fx.getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).first().click();
    await page.getByRole('menuitem', { name: /^Delay/ }).click();
    await page.getByRole('tab', { name: 'Automation', exact: true }).click();
    const auto = page.getByRole('tabpanel', { name: 'Automation', exact: true });
    await auto.getByRole('button', { name: 'Filter Cutoff' }).click();
    const line = (await auto.getByRole('img', { name: /^เส้น Automation ของ/ }).boundingBox())!;
    await page.mouse.click(line.x + 200, line.y + line.height * 0.4);
    const p = await project();
    expect(p.tracks[2].effects.map((e) => e.type)).toEqual(['delay']);
    expect(p.tracks[2].automation).toHaveLength(1);
    await panel(page, 'Mixer');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await page.waitForTimeout(4600);
    for (const i of [0, 1, 2, 3]) {
      const s = page.getByRole('tabpanel').getByRole('group', { name: /^ช่อง / }).nth(i);
      await expect.poll(() => peak(s), { message: `track ${i + 1} is heard` }).toBeGreaterThan(-45);
    }
    await page.getByRole('button', { name: 'หยุดแล้วกลับไปจุดเริ่ม' }).click();
  });
  await test.step('11 save and export', async () => {
    await page.getByRole('button', { name: 'ส่งออก', exact: true }).click();
    const files: Record<string, string> = {};
    for (const format of ['WAV', 'MP3', 'MIDI']) {
      await page.getByRole('radio', { name: new RegExp(`^${format}`) }).click();
      await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
      await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
      const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
      files[format] = info.outputPath(d.suggestedFilename());
      await d.saveAs(files[format]);
    }
    if (!hasFfmpeg) return;
    expect(probe(files.WAV).codec).toMatch(/^pcm/);
    expect(probe(files.MP3).codec).toBe('mp3');
    const x = pcm(files.WAV);
    expect(db(rms(x))).toBeGreaterThan(-30);
    const s = (sec: number): number => Math.round(sec * 44100);
    // the G of the first chord, played on the keyboard in bar 1
    const g = Math.max(...[43, 55, 67].map((p) => tone(x, hz(p), s(0.2), s(0.7))));
    expect(db(g)).toBeGreaterThan(-45);
  });
  await test.step('the other song of the set was not touched', async () => {
    const other = (await songs(page)).find((x) => x.title === 'ก่อนหน้า')!;
    if (!other.projectId) return;
    const p = await page.evaluate(
      (key) =>
        new Promise<{ tracks: unknown[]; name: string }>((ok) => {
          const r = indexedDB.open('sonora-studio');
          r.onsuccess = () => {
            const q = r.result.transaction('projects').objectStore('projects').get(key);
            q.onsuccess = () => {
              r.result.close();
              ok(q.result as { tracks: unknown[]; name: string });
            };
          };
        }),
      other.projectId,
    );
    expect(p).toMatchObject({ name: 'ก่อนหน้า', tracks: [] });
  });
});
