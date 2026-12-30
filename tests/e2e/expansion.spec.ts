import { KEYBOARD_LIBRARY } from '../../src/audio/instruments/keyboardLibrary';
import { DRUM_SETS, getPreset, presetsIn } from '../../src/audio/instruments/presets';
import { presets } from './band';
import { hasFfmpeg, pcm, probe, rms } from './media';
import {
  addTrack,
  drag,
  expect,
  heard,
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
  trackHead,
  type AudioClip,
  type Locator,
  type MidiClip,
  type Page,
  type Project,
  type Track,
} from './studio';

test.describe.configure({ mode: 'parallel' });

const songId = (page: Page): string => page.url().split('#studio-')[1];
const strip = (page: Page): Locator => page.getByRole('group', { name: 'เพลงที่เปิดอยู่' });
/** on the page of an instrument, or in the studio */
const controls = (page: Page): Locator => strip(page).or(page.getByRole('group', { name: 'ควบคุมการเล่น' }));
const rec = (page: Page): Locator => controls(page).getByRole('button', { name: /^บันทึก/ });
const recStop = (page: Page): Locator => controls(page).getByRole('button', { name: 'หยุดบันทึก' });
const ready = (page: Page): Promise<void> => expect(page.getByText(/กำลังโหลดเสียง/)).toHaveCount(0, { timeout: 15_000 });
const mode = recordAs;
async function tool(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(strip(page)).toBeVisible();
}
const settings = async (page: Page, s: object): Promise<void> => {
  await page.addInitScript((x) => {
    if (!localStorage.getItem('sonora.settings')) localStorage.setItem('sonora.settings', JSON.stringify(x));
  }, s);
};
/** a recorded file as it lies in the browser's storage: how loud it is, and when its first sound begins */
const sound = (page: Page, assetId: string): Promise<{ peak: number; rms: number; onset: number; seconds: number }> =>
  page.evaluate(async (id) => {
    const blob = await new Promise<Blob>((ok, no) => {
      const r = indexedDB.open('sonora-studio');
      r.onsuccess = () => {
        const q = r.result.transaction('assetData').objectStore('assetData').get(id);
        q.onsuccess = () => {
          r.result.close();
          ok(q.result as Blob);
        };
        q.onerror = () => no(q.error);
      };
    });
    const b = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer());
    const d = b.getChannelData(0);
    let peak = 0;
    let sum = 0;
    for (const v of d) {
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    const first = d.findIndex((v) => Math.abs(v) > Math.max(1e-4, peak * 0.1));
    return { peak, rms: Math.sqrt(sum / d.length), onset: first < 0 ? -1 : first / b.sampleRate, seconds: b.duration };
  }, assetId);
const audioTracks = (p: Project): Track[] => p.tracks.filter((t) => t.type === 'audio');

const KINDS: { hash: string; list: string | null; count: number; from: number; to: number; role: string }[] = [
  ...KEYBOARD_LIBRARY.map((f) => {
    const ids = [...f.sounds, ...f.more];
    const last = getPreset(ids[ids.length - 1]);
    return {
      hash: 'keys',
      list: `เสียงคีย์บอร์ด ${f.label}`,
      count: ids.length,
      from: 0,
      to: 99,
      role: last.category === 'glass' ? 'Glass Keys Track' : 'Keyboard Track',
    };
  }),
  { hash: 'glass', list: 'เสียง Glass & Crystal', count: 20, from: 0, to: 10, role: 'Glass Keys Track' },
  { hash: 'glass', list: 'เสียง Glass & Crystal', count: 20, from: 10, to: 20, role: 'Glass Keys Track' },
  { hash: 'bass', list: 'เสียงเบส', count: presetsIn('bass').length, from: 0, to: 99, role: 'Bass Track' },
  { hash: 'guitar', list: 'เสียงกีตาร์', count: presetsIn('guitar').length, from: 0, to: 99, role: 'Guitar Track' },
  { hash: 'drums', list: null, count: DRUM_SETS.length, from: 0, to: 99, role: 'Drum Track' },
];
for (const k of KINDS)
  test(`recording ${k.hash === 'keys' ? k.list : `${k.hash} ${k.from}`}: every sound as notes and as sound, both play back`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
    await tapOutput(page);
    await newSong(page, { bpm: 200 });
    const id = songId(page);
    await tool(page, k.hash);
    await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
    const items = k.list
      ? page.getByRole('list', { name: new RegExp(`^${k.list}`) }).getByRole('listitem')
      : page.getByRole('group', { name: 'ชุดกลอง', exact: true }).getByRole('button');
    await expect(items).toHaveCount(k.count);
    const take = async (): Promise<void> => {
      await rec(page).click();
      await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(150);
      await page.keyboard.press('KeyA', { delay: 260 });
      await page.waitForTimeout(120);
      await recStop(page).click();
      await expect(rec(page)).toBeEnabled({ timeout: 8000 });
    };
    let source = '';
    for (let i = k.from; i < Math.min(k.to, k.count); i++) {
      const item = items.nth(i);
      await (k.list ? item.getByRole('button').first() : item).click();
      await ready(page);
      await mode(page, 'MIDI');
      await take();
      let p = await saved(page, id);
      const from = p.tracks.find((t) => t.instrument)!;
      source = from.id;
      const name = from.instrument!.presetId;
      const notes = from.clips.flatMap((c) => (c as MidiClip).notes);
      expect(notes.length, `${name}: notes`).toBe(1);
      expect(notes[0].duration).toBeGreaterThan(0.3);
      expect(notes[0].velocity).toBeGreaterThan(0);
      await silent(page, `${name}: quiet before the notes play`);
      await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
      await page.getByRole('button', { name: 'เล่น', exact: true }).click();
      await heard(page, `${name}: the notes play back`);
      await page.getByRole('button', { name: 'หยุดแล้วกลับไปจุดเริ่ม' }).click();
      await mode(page, 'Audio');
      await take();
      p = await saved(page, id);
      expect(p.tracks.find((t) => t.id === source)!.clips.flatMap((c) => (c as MidiClip).notes)).toHaveLength(1);
      const [printed] = audioTracks(p);
      expect(printed?.playedOn, name).toBe(source);
      const clip = printed.clips[0] as AudioClip;
      const s = await sound(page, clip.assetId);
      expect(s.peak, `${name}: the recording is not silent`).toBeGreaterThan(0.01);
      expect(clip.duration).toBeGreaterThan(0.4);
      if (i === Math.min(k.to, k.count) - 1) break;
      // an empty song for the next sound
      for (let n = 0; n < 12 && (await saved(page, id)).tracks.some((t) => t.clips.length); n++) {
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(60);
      }
      p = await saved(page, id);
      expect(p.tracks, 'both takes are undone').toHaveLength(1);
    }
    await page.evaluate((x) => {
      location.hash = `studio-${x}`;
    }, id);
    await inStudio(page);
    const p = await saved(page, id);
    const t = p.tracks.find((x) => x.id === source)!;
    await trackHead(page, t.name).locator('[data-tip]').first().hover();
    await expect(page.getByText(k.role).first()).toBeVisible();
    // the recording alone, without the instrument that made it
    await trackHead(page, t.name)
      .getByRole('button', { name: `Mute ${t.name}`, exact: true })
      .click();
    await silent(page, 'quiet before the recording');
    await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
    await page.getByRole('button', { name: 'เล่น', exact: true }).click();
    await heard(page, 'the recording alone');
  });

test('recording Pro Synth: a sound of every group as notes and as sound', async ({ page }) => {
  test.setTimeout(240_000);
  await settings(page, { countInBars: 0, instrumentRecord: 'audio' });
  await tapOutput(page);
  await newSong(page, { bpm: 200 });
  const id = songId(page);
  await tool(page, 'synth');
  await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
  const groups = [...new Set(presetsIn('pro').map((p) => p.group))];
  expect(groups.length).toBeGreaterThan(4);
  for (const [i, g] of groups.entries()) {
    await page.getByRole('region', { name: g, exact: true }).getByRole('listitem').first().getByRole('button').first().click();
    await ready(page);
    for (const m of ['MIDI', 'Audio'] as const) {
      await mode(page, m);
      await rec(page).click();
      await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(150);
      await page.keyboard.press('KeyA', { delay: 500 });
      await recStop(page).click();
      await expect(rec(page)).toBeEnabled({ timeout: 8000 });
    }
    const p = await saved(page, id);
    // played over the same place: notes join the clip, sound gets a layer of its own
    expect(p.tracks.find((t) => t.instrument)!.clips.flatMap((c) => (c as MidiClip).notes)).toHaveLength(i + 1);
    expect(audioTracks(p)).toHaveLength(i + 1);
    const newest = audioTracks(p).at(-1)!.clips[0] as AudioClip;
    expect((await sound(page, newest.assetId)).peak, g).toBeGreaterThan(0.01);
  }
});

test('sound that is recorded holds only what was played, after the effects, in time, and stays after a reload', async ({ page }) => {
  test.setTimeout(120_000);
  await settings(page, { countInBars: 0, instrumentRecord: 'midi', monitorInstruments: true });
  await tapOutput(page);
  await newSong(page, { bpm: 120 });
  const id = songId(page);
  await addTrack(page, 'Bass Track', 'Finger Bass');
  await panel(page, 'เครื่องดนตรี');
  const typing = page.getByRole('switch', { name: /เล่นด้วยคีย์บอร์ดคอม/ });
  if ((await typing.getAttribute('aria-checked')) !== 'true') await typing.click();
  await ready(page);
  const take = async (keys: boolean): Promise<void> => {
    await rec(page).click();
    await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
    if (keys) {
      await page.waitForTimeout(700);
      await page.keyboard.press('KeyA', { delay: 300 });
    } else await page.waitForTimeout(1300);
    await recStop(page).click();
    await expect(rec(page)).toBeEnabled({ timeout: 8000 });
  };
  await take(true);
  const note = ((await saved(page)).tracks[0].clips[0] as MidiClip).notes[0];
  // the note of the clip sounds along, but nobody plays: the recording stays empty
  await mode(page, 'Audio');
  await page.getByRole('button', { name: 'ตัวเลือกการบันทึก' }).click();
  await page.getByRole('switch', { name: /^Monitor เครื่องดนตรี/ }).click();
  await page.keyboard.press('Escape');
  await take(false);
  const empty = audioTracks(await saved(page))[0].clips[0] as AudioClip;
  expect((await sound(page, empty.assetId)).peak, 'the clip that plays along is not in the recording').toBeLessThan(0.001);
  await page.keyboard.press('Control+z');
  expect((await saved(page)).tracks).toHaveLength(1);

  // monitoring is off now: nothing is heard, yet it is recorded
  await trackHead(page, 'Finger Bass').getByRole('button', { name: 'Mute Finger Bass', exact: true }).click();
  await take(true);
  const dry = audioTracks(await saved(page))[0];
  const d = await sound(page, (dry.clips[0] as AudioClip).assetId);
  expect(d.peak).toBeGreaterThan(0.01);
  // the key was pressed 0.7 s into the take, as for the notes
  const clip = dry.clips[0] as AudioClip;
  const at = clip.start / 2 + d.onset - clip.offset;
  const first = note.start / 2;
  expect(Math.abs(at - first), `sound at ${at.toFixed(3)} s, note at ${first.toFixed(3)} s`).toBeLessThan(0.16);

  // an effect of the track is in the recording: turned down by 24 dB
  const fx = await (async () => {
    await trackHead(page, 'Finger Bass').click({ position: { x: 90, y: 14 } });
    return panel(page, 'เอฟเฟกต์');
  })();
  await fx.getByRole('button', { name: 'Pitch Shifter' }).click();
  await fx.getByRole('slider', { name: 'Output' }).focus();
  await page.keyboard.press('Home');
  await take(true);
  const p = await saved(page);
  expect(audioTracks(p), 'a layer of its own').toHaveLength(2);
  const wet = await sound(page, (audioTracks(p)[1].clips[0] as AudioClip).assetId);
  expect(20 * Math.log10(d.peak / wet.peak)).toBeGreaterThan(18);
  expect(audioTracks(p)[1].effects, 'it is in the sound, not on the track again').toHaveLength(0);

  await page.reload();
  await inStudio(page);
  expect((await saved(page, id)).tracks).toHaveLength(3);
  await page.getByRole('button', { name: 'เล่น', exact: true }).click();
  await heard(page, 'it plays after the reload');
});

test('Effects Rack: chains, presets of our own, dragging, before and after', async ({ page }) => {
  test.setTimeout(120_000);
  await tapOutput(page);
  await newSong(page, { key: 'D', bpm: 120 });
  await addTrack(page, 'Keyboard Track', 'Organ', 'Drawbar Organ');
  const now = async () => (await saved(page)).tracks[0].effects;
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Pitch Effects/ }).click();
  const fx = page.getByRole('tabpanel', { name: 'เอฟเฟกต์', exact: true });
  await expect(fx.getByRole('region', { name: 'Pitch Shifter', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Harmony Effects/ }).click();
  expect((await now()).map((e) => e.type)).toEqual(['pitch', 'harmony']);
  expect((await now())[1].params).toMatchObject({ key: '2', scale: 'major' });

  await test.step('a preset of one effect', async () => {
    const box = fx.getByRole('region', { name: 'Harmonizer', exact: true });
    await box.getByLabel('ค่าสำเร็จรูปของ Harmonizer').selectOption({ label: 'Third Down' });
    expect((await now())[1].params, 'the key of the song stays').toMatchObject({ key: '2', h1Interval: 'thirdDown' });
    await box.getByRole('slider', { name: 'Volume 1' }).focus();
    await page.keyboard.press('Home');
    await box.getByRole('button', { name: 'บันทึกและจัดการพรีเซ็ตของ Harmonizer' }).click();
    await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await page.getByLabel('ชื่อพรีเซ็ต').fill('คู่สามเบา');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await presets(page)).map((p) => p.name)).toContain('คู่สามเบา');
    await page.keyboard.press('Escape');
    await box.getByLabel('ค่าสำเร็จรูปของ Harmonizer').selectOption({ label: 'Third Up' });
    await box.getByLabel('ค่าสำเร็จรูปของ Harmonizer').selectOption({ label: 'คู่สามเบา' });
    expect((await now())[1].params).toMatchObject({ h1Interval: 'thirdDown', h1Level: -60 });
  });
  await test.step('dragging changes the order', async () => {
    const chip = (name: string): Locator => fx.getByRole('button', { name: `ไปที่ ${name}` });
    await drag(page, await middle(chip('Pitch Shifter')), await middle(chip('Harmonizer')).then((m) => ({ ...m, x: m.x + 20 })));
    expect((await now()).map((e) => e.type)).toEqual(['harmony', 'pitch']);
  });
  await test.step('a whole chain is kept and used again', async () => {
    await fx.getByRole('button', { name: 'Effect Chain' }).click();
    await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
    await page.getByLabel('ชื่อพรีเซ็ต').fill('ชุดของฉัน');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: /^ชุดของฉัน/ })).toBeVisible();
    await page.getByRole('button', { name: /^มาสเตอร์พร้อมปล่อย/ }).click();
    expect((await now()).map((e) => e.type)).toEqual(['eq', 'compressor', 'limiter']);
    await fx.getByRole('button', { name: 'Effect Chain' }).click();
    await page.getByRole('button', { name: /^ชุดของฉัน/ }).click();
    expect((await now()).map((e) => e.type)).toEqual(['harmony', 'pitch']);
    await page.reload();
    await inStudio(page);
    await panel(page, 'เอฟเฟกต์');
    await fx.getByRole('button', { name: 'Effect Chain' }).click();
    await page.getByRole('button', { name: /^ร้องนำพร้อมมิกซ์/ }).click();
    expect((await now()).map((e) => e.type)).toEqual(['gate', 'eq', 'compressor', 'delay', 'reverb']);
    await fx.getByRole('button', { name: 'Effect Chain' }).click();
    await page.getByRole('button', { name: /^ชุดของฉัน/ }).click();
  });
  await test.step('before and after', async () => {
    const box = fx.getByRole('region', { name: 'Pitch Shifter', exact: true });
    await box.getByRole('slider', { name: 'Output' }).focus();
    await page.keyboard.press('Home');
    const side = (name: string): Promise<void> =>
      fx.getByRole('radiogroup', { name: 'เทียบเสียงก่อนและหลังใส่เอฟเฟกต์' }).getByRole('radio', { name }).click();
    await panel(page, 'เครื่องดนตรี');
    const typing = page.getByRole('switch', { name: /เล่นด้วยคีย์บอร์ดคอม/ });
    if ((await typing.getAttribute('aria-checked')) !== 'true') await typing.click();
    await panel(page, 'เอฟเฟกต์');
    await page.keyboard.down('KeyA');
    await heard(page, 'the organ, turned down', -70);
    await page.waitForTimeout(700);
    const after = await outputDb(page);
    const stored = JSON.stringify(await now());
    await side('ก่อน');
    await page.waitForTimeout(700);
    const before = await outputDb(page);
    expect(before - after, 'without the rack it is louder').toBeGreaterThan(15);
    expect(JSON.stringify(await now()), 'the song is as it was').toBe(stored);
    await side('หลัง');
    await page.waitForTimeout(700);
    expect(Math.abs((await outputDb(page)) - after)).toBeLessThan(3);
    await page.keyboard.up('KeyA');
  });
});

test('Virtual Bass and Guitar: the neck sounds the note that is written on it, chords are strummed', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, { key: 'C' });
  const playing = page.locator('[data-playing]').first();
  await tool(page, 'bass');
  await page.waitForTimeout(1200); // the samples begin to load once the page is there
  await ready(page);
  for (const [name, note] of [
    ['สาย 4 เฟรต 0 E1', 'E1'],
    ['สาย 3 เฟรต 3 C2', 'C2'],
    ['สาย 1 เฟรต 5 C3', 'C3'],
  ]) {
    await silent(page, `${name}: quiet before`);
    await page.getByRole('button', { name, exact: true }).hover();
    await page.mouse.down();
    await heard(page, name);
    await expect(playing).toContainText(note);
    await page.mouse.up();
  }
  await tool(page, 'guitar');
  await page.waitForTimeout(1200);
  await ready(page);
  await page.getByRole('radio', { name: 'Strum' }).click();
  await silent(page, 'quiet before the chord');
  await page.getByRole('button', { name: 'ตีคอร์ด C', exact: true }).hover();
  await page.mouse.down();
  await heard(page, 'the chord');
  await expect(playing).toContainText(/C3.*E3.*G3.*C4.*E4/s);
  await page.mouse.up();
});

test('Cymbal Library: every kind can be heard, and another crash takes its place in the kit', async ({ page }) => {
  await tapOutput(page);
  await newSong(page);
  await addTrack(page, 'Drum Track', 'Acoustic Studio Kit');
  await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Cymbal Library/ }).click();
  const w = page.getByRole('region', { name: 'หน้าต่าง Virtual Drum' });
  const kinds = w.getByRole('radiogroup', { name: 'ชนิดฉาบและกลอง' }).getByRole('radio');
  await expect(kinds).toHaveCount(22);
  for (let i = 0; i < 13; i++) {
    await kinds.nth(i).click();
    const name = (await kinds.nth(i).innerText()).trim();
    await silent(page, `${name}: quiet before`);
    await w.getByRole('button', { name: /^ฟัง / }).nth(1).click();
    await heard(page, `${name} is heard`);
    await page.keyboard.press('Escape');
  }
  await kinds.filter({ hasText: 'Crash 18' }).click();
  await w.getByRole('button', { name: 'ใช้เสียงนี้ Rock Kit' }).click();
  await expect(w.getByRole('listitem').filter({ hasText: 'Rock Kit' }).getByText('ใช้อยู่')).toBeVisible();
  const pads = (await saved(page)).tracks[0].instrument!.pads!;
  expect(Object.values(pads).map((x) => x.from)).toEqual([expect.stringMatching(/^kit-rock:\d+$/)]);
  await w.getByRole('button', { name: 'ใช้เสียงนี้ Acoustic Studio Kit' }).click();
  expect(Object.values((await saved(page)).tracks[0].instrument!.pads!)[0].from).toBeUndefined();
});

test('drums, glass keys, a voice with pitch and harmony, mixed and exported', async ({ page }, info) => {
  test.setTimeout(180_000);
  await settings(page, { countInBars: 0, instrumentRecord: 'midi' });
  await newSong(page, { name: 'ตัวอย่างเต็ม', bpm: 120, key: 'C' });
  const id = songId(page);
  const play = async (hash: string, keys: string[]): Promise<void> => {
    await tool(page, hash);
    await page.getByRole('button', { name: 'เพิ่มลงเพลง' }).click();
    await ready(page);
    await rec(page).click();
    await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
    for (const k of keys) {
      await page.keyboard.press(k, { delay: 180 });
      await page.waitForTimeout(120);
    }
    await recStop(page).click();
    await expect(rec(page)).toBeEnabled({ timeout: 8000 });
  };
  await play('drums', ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyA', 'KeyS']);
  await play('glass', ['KeyA', 'KeyD', 'KeyG', 'KeyK']);
  await page.evaluate((x) => {
    location.hash = `studio-${x}`;
  }, id);
  await inStudio(page);
  await addTrack(page, 'Audio Track');
  await page.getByRole('button', { name: 'กลับไปต้นเพลง' }).click();
  await rec(page).click();
  await expect(recStop(page)).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(2600);
  await recStop(page).click();
  await expect(rec(page)).toBeEnabled({ timeout: 8000 });
  const fx = await panel(page, 'เอฟเฟกต์');
  await fx.getByRole('button', { name: 'Effect Chain' }).click();
  await page.getByRole('button', { name: /^ร้องประสาน/ }).click();
  const p = await saved(page, id);
  expect(p.tracks.map((t) => t.type)).toEqual(['drum', 'instrument', 'audio']);
  expect(p.tracks[2].effects.map((e) => e.type)).toEqual(['pitch', 'harmony', 'eq', 'compressor', 'reverb']);
  const files: Float32Array[] = [];
  const out = async (name: string): Promise<void> => {
    await saved(page, id);
    await page.goto(`./#export-${id}`);
    await page.getByRole('radio', { name: /^WAV/ }).click();
    await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
    await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
    const file = info.outputPath(name);
    await d.saveAs(file);
    if (!hasFfmpeg) return;
    expect(probe(file).channels).toBe(2);
    files.push(pcm(file));
    expect(rms(files.at(-1)!)).toBeGreaterThan(0.003);
  };
  await out('with.wav');
  await page.goto(`./#studio-${id}`);
  await inStudio(page);
  await trackHead(page, p.tracks[2].name).click({ position: { x: 90, y: 14 } });
  await panel(page, 'เอฟเฟกต์');
  await fx.getByRole('button', { name: 'ปิด Harmonizer' }).click();
  await fx.getByRole('button', { name: 'ปิด Pitch Shifter' }).click();
  await out('without.wav');
  if (!hasFfmpeg) return;
  const n = Math.min(files[0].length, files[1].length);
  const diff = files[0].slice(0, n).map((v, i) => v - files[1][i]);
  expect(rms(diff), 'the harmonies are in the file').toBeGreaterThan(0.002);
});
