import { readFileSync, writeFileSync } from 'node:fs';
import { METRICS } from '../../src/audio/master/match';
import { EQ_PRESETS, MASTER_PRESETS, PRESET_ORDER } from '../../src/audio/master/presets';
import { STAGE_DEFS } from '../../src/audio/master/stages';
import { defaultSettings, MIDDLE, STAGES } from '../../src/model/mastering';
import {
  apart,
  button,
  close,
  DEVICES,
  distance,
  equalLoudness,
  finger,
  hear,
  isPhone,
  listen,
  loud,
  masterFile,
  mastering,
  part,
  pause,
  play,
  r128,
  ready,
  songFile,
} from './master';
import { hasFfmpeg, probe } from './media';
import { expect, heard, home, inStudio, newSong, panel, saved, silent, tapOutput, test, type AudioClip, type Page } from './studio';

/** Mastering from the first press to the finished file, on a desktop, a tablet and a phone. What is heard is measured. */
test.describe.configure({ mode: 'parallel' });
test.skip(!hasFfmpeg, 'ffmpeg is needed to measure the files');

const tile = (page: Page, name: string) =>
  page.getByRole('radiogroup', { name: 'Mastering Preset' }).getByRole('radio', { name, exact: true });
const seconds = async (page: Page): Promise<number> => {
  const [m, s] = (await page.getByLabel('เวลาปัจจุบัน').last().innerText()).split(':').map(Number);
  return m * 60 + s;
};
/** the numbers below the name “Intensity”: the mix, and what mastering makes of it */
const forecast = async (page: Page): Promise<[number, number]> => {
  const t = (await page.getByRole('region', { name: 'Intensity' }).innerText()).replaceAll('−', '-');
  const m = /(-[\d.]+)\s*→\s*(?:≈\s*)?(-[\d.]+)\s*LUFS/.exec(t)!;
  return [Number(m[1]), Number(m[2])];
};
/** the excerpts have been listened to again with the settings as they are now */
async function thought(page: Page): Promise<[number, number]> {
  await page.waitForTimeout(150);
  await expect(page.getByRole('region', { name: 'Intensity' }).locator('[aria-busy]')).toHaveAttribute('aria-busy', 'false', {
    timeout: 20_000,
  });
  return forecast(page);
}
/** two seconds from the beginning of the song */
async function sound(page: Page): Promise<number[]> {
  await page.getByRole('slider', { name: 'ตำแหน่งเพลง' }).last().press('Home');
  await play(page);
  await page.waitForTimeout(450);
  return listen(page);
}
/** a file as it is kept in the browser */
const bytes = async (page: Page, id: string): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate(
      (key) =>
        new Promise<string>((ok, no) => {
          const r = indexedDB.open('sonora-studio');
          r.onerror = () => no(r.error);
          r.onsuccess = () => {
            const q = r.result.transaction('assetData').objectStore('assetData').get(key);
            q.onerror = () => no(q.error);
            q.onsuccess = () => {
              const f = new FileReader();
              f.onload = () => ok((f.result as string).split(',')[1]);
              f.readAsDataURL(q.result as Blob);
              r.result.close();
            };
          };
        }),
      id,
    ),
    'base64',
  );
const fits = async (page: Page): Promise<void> =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'nothing sticks out').toBeLessThanOrEqual(0);

for (const [device, use] of DEVICES)
  test.describe(device, () => {
    test.use(use);

    test('a finished song comes in and is heard before and after, with every preset and any intensity', async ({ page }, info) => {
      test.setTimeout(150_000);
      await tapOutput(page);
      const own = info.outputPath('mix.wav');
      writeFileSync(own, songFile());
      await masterFile(page, 'เพลงของฉัน.wav', readFileSync(own));
      await expect(page.getByRole('heading', { name: 'Mastering', level: 1 })).toBeVisible();
      await expect(page.getByText('เพลงของฉัน').first()).toBeVisible();
      await fits(page);
      // what is needed all the time is in view without scrolling
      for (const x of [
        button(page, 'เล่น'),
        page.getByRole('button', { name: 'Apply', exact: true }),
        page.getByRole('slider', { name: 'Intensity' }),
      ]) {
        const b = (await x.boundingBox())!;
        expect(b.y).toBeGreaterThanOrEqual(0);
        if (device !== 'tablet' || (await x.getAttribute('role')) !== 'slider')
          expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height);
      }
      // the mix is the file that was chosen
      const truth = r128(own);
      const [mix, goal] = await thought(page);
      expect(Math.abs(mix - truth.lufs), 'loudness of the mix').toBeLessThan(0.15);
      expect(goal).toBeGreaterThan(mix + 1);

      // the player: play, seek, pause, stop
      await play(page);
      await heard(page, 'the song');
      await expect.poll(() => seconds(page)).toBeGreaterThan(0);
      const wave = page.getByRole('slider', { name: 'ตำแหน่งเพลง' }).last();
      const box = (await wave.boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
      await expect.poll(() => seconds(page)).toBeGreaterThanOrEqual(6);
      await pause(page);
      await silent(page, 'paused');
      const stood = await seconds(page);
      expect(stood).toBeGreaterThanOrEqual(6);
      expect(stood).toBeLessThan(9);
      await button(page, 'หยุดและกลับไปต้นเพลง').click();
      await expect.poll(() => seconds(page)).toBe(0);

      // before and after, as loud as each other or as they are
      const after = await sound(page);
      await hear(page, 'Original');
      const before = await sound(page);
      expect(apart(before, after, true), 'mastering is heard').toBeGreaterThan(0.8);
      await equalLoudness(page, false);
      const raw = await sound(page);
      expect(apart(raw, before), 'the original keeps its level').toBeLessThan(0.4);
      await hear(page, 'Mastered');
      const full = await sound(page);
      expect(Math.abs(loud(full) - loud(after) - (goal - mix)), 'turned down by what it is louder').toBeLessThan(0.7);

      // the main switch gives the mix back
      const main = page.getByRole('switch', { name: 'Mastering', exact: true });
      await main.click();
      await expect(main).toHaveAttribute('aria-checked', 'false');
      expect(apart(await sound(page), raw), 'switched off').toBeLessThan(0.4);
      expect((await mastering(page)).on).toBe(false);
      await main.click();
      expect(apart(await sound(page), full), 'switched on').toBeLessThan(0.6);

      // eight presets, eight sounds
      await equalLoudness(page, true);
      const seen: { id: string; bands: number[] }[] = [];
      for (const id of PRESET_ORDER) {
        const t = tile(page, MASTER_PRESETS[id].name);
        await t.click();
        await expect(t).toHaveAttribute('aria-checked', 'true');
        await expect(page.getByRole('radiogroup', { name: 'Mastering Preset' }).locator('[aria-checked="true"]')).toHaveCount(1);
        await thought(page);
        seen.push({ id, bands: await sound(page) });
        expect((await mastering(page)).settings.preset).toBe(id);
      }
      for (const a of seen)
        for (const b of seen) if (a.id < b.id) expect(apart(a.bands, b.bands, true), `${a.id} and ${b.id}`).toBeGreaterThan(0.5);

      // more intensity: louder, step by step
      await tile(page, 'Fire').click();
      await equalLoudness(page, false);
      const slide = page.getByRole('slider', { name: 'Intensity', exact: true });
      const level = async (word: string, v: number): Promise<void> => {
        await page.getByRole('region', { name: 'Intensity' }).getByRole('button', { name: word }).click();
        await expect(slide).toHaveAttribute('aria-valuenow', String(v));
      };
      const steps: number[] = [];
      for (const [word, v] of [
        ['Normal', 50],
        ['Heavy', 100],
        ['Light', 0],
      ] as const) {
        await level(word, v);
        await thought(page);
        steps.push(loud(await sound(page)));
      }
      expect(steps[0] - steps[2], 'normal over light').toBeGreaterThan(1);
      expect(steps[1] - steps[0], 'heavy over normal').toBeGreaterThan(1);
      // the song plays on while it changes
      await level('Heavy', 100);
      await page.waitForTimeout(300);
      expect(loud(await listen(page)) - steps[2], 'heavy at once').toBeGreaterThan(2);
      // any step in between, by dragging and by keys
      const s = (await slide.boundingBox())!;
      await finger(page, { x: s.x + s.width - 4, y: s.y + s.height / 2 }, { x: s.x + 4 + (s.width - 8) * 0.3, y: s.y + s.height / 2 });
      await expect(slide).toHaveAttribute('aria-valuenow', '30');
      await slide.focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      expect((await mastering(page)).settings).toMatchObject({ preset: 'fire', intensity: 32 });

      // it is all there again after a reload
      await page.reload();
      await ready(page);
      await expect(tile(page, 'Fire')).toHaveAttribute('aria-checked', 'true');
      await expect(slide).toHaveAttribute('aria-valuenow', '32');
      // and Reset brings back the start, which can be undone
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      expect((await mastering(page)).settings).toEqual(defaultSettings());
      await expect(tile(page, 'Universal')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByRole('button', { name: 'Reset', exact: true })).toBeDisabled();
      await page.getByRole('button', { name: 'เลิกทำ' }).click();
      await expect(tile(page, 'Fire')).toHaveAttribute('aria-checked', 'true');
    });

    test('the equaliser: points to drag, filters, ready-made curves, bypass and reset', async ({ page }) => {
      test.setTimeout(150_000);
      await tapOutput(page);
      await masterFile(page, 'เพลงของฉัน.wav', songFile());
      const eq = await part(page, 'EQ');
      const flat = await sound(page);
      const graph = eq.getByRole('img', { name: /^กราฟ EQ/ });
      const g = (await graph.boundingBox())!;
      const at = (hz: number, db: number) => ({
        x: g.x + 16 + (Math.log(hz / 20) / Math.log(1000)) * (g.width - 32),
        y: g.y + g.height / 2 - (db / 15) * (g.height / 2 - 6),
      });
      // the fourth point, 2.5 kHz, up and to the right
      await finger(page, at(2500, 0), at(3400, 10));
      const { bands, preset } = (await mastering(page)).settings.eq;
      expect(preset).toBe('custom');
      expect(Math.abs(bands[3].freq / 3400 - 1), 'frequency').toBeLessThan(0.08);
      expect(Math.abs(bands[3].gain - 10), 'gain').toBeLessThan(0.7);
      expect(bands.filter((b) => b.gain)).toHaveLength(1);
      const up = await sound(page);
      /** level of a band against the one below the middle, which the point does not reach */
      const over = (b: number[], i: number): number => b[i] - b[2];
      expect(over(up, 4) - over(flat, 4), '2 to 5 kHz').toBeGreaterThan(4);
      // its three knobs
      await expect(eq.getByRole('radio', { name: 'ย่าน 4 Parametric' })).toHaveAttribute('aria-checked', 'true');
      for (const [name, key] of [
        ['Q Factor', 'q'],
        ['Frequency', 'freq'],
        ['Gain', 'gain'],
      ] as const) {
        const was = (await mastering(page)).settings.eq.bands[3][key];
        await eq.getByRole('slider', { name, exact: true }).focus();
        await page.keyboard.press('ArrowDown');
        expect((await mastering(page)).settings.eq.bands[3][key], name).toBeLessThan(was);
      }
      // before and after the equaliser, and its bypass
      const listenBefore = eq.getByRole('button', { name: /ก่อน EQ$/ });
      await listenBefore.click();
      await expect(listenBefore).toHaveAttribute('aria-pressed', 'true');
      expect(over(await sound(page), 4) - over(flat, 4), 'before the equaliser').toBeLessThan(1);
      await listenBefore.click();
      const all = eq.getByRole('switch', { name: 'เปิด EQ' });
      await all.click();
      expect(over(await sound(page), 4) - over(flat, 4), 'bypassed').toBeLessThan(1);
      expect((await mastering(page)).settings.stages.eq?.on).toBe(false);
      await all.click();
      expect(over(await sound(page), 4) - over(flat, 4), 'on again').toBeGreaterThan(3);
      // one band alone
      await eq.getByRole('switch', { name: 'ใช้ย่าน 4' }).click();
      expect(over(await sound(page), 4) - over(flat, 4), 'band off').toBeLessThan(1);

      // reset, then the filters at both ends
      await eq.getByRole('button', { name: 'Reset EQ' }).click();
      expect((await mastering(page)).settings.eq).toEqual(defaultSettings().eq);
      for (const [name, knob, key, turns, band] of [
        ['High Pass', 'High Pass', 'low', 'ArrowUp', 0],
        ['Low Pass', 'Low Pass', 'high', 'ArrowDown', 6],
      ] as const) {
        await eq.getByRole('radio', { name }).click();
        await eq.getByRole('slider', { name: knob }).focus();
        for (let i = 0; i < 6; i++) await page.keyboard.press(turns === 'ArrowUp' ? 'PageUp' : 'PageDown');
        const v = (await mastering(page)).settings.stages.cut!.params![key] as number;
        if (key === 'low') expect(v).toBeGreaterThan(90);
        else expect(v).toBeLessThan(9000);
        expect(over(await sound(page), band) - over(flat, band), name).toBeLessThan(-6);
        await eq.getByRole('button', { name: 'Reset EQ' }).click();
      }
      expect(apart(await sound(page), flat), 'as it was').toBeLessThan(0.7);

      // eight ready-made curves
      const curves = new Map<string, number[]>();
      const chips = eq.getByRole('radiogroup', { name: 'EQ Preset' });
      for (const p of EQ_PRESETS.filter((x) => x.id !== 'custom' && x.id !== 'flat')) {
        await chips.getByRole('radio', { name: p.name, exact: true }).click();
        const { settings } = await mastering(page);
        expect(settings.eq.preset).toBe(p.id);
        expect(
          settings.eq.bands.some((b) => b.gain),
          p.name,
        ).toBe(true);
        curves.set(p.id, await sound(page));
      }
      expect(over(curves.get('bass')!, 0) - over(flat, 0), 'Bass Boost').toBeGreaterThan(1.5);
      expect(over(curves.get('airy')!, 6) - over(flat, 6), 'Airy').toBeGreaterThan(1.5);
      expect(over(curves.get('bright')!, 5) - over(curves.get('warm')!, 5), 'Bright against Warm').toBeGreaterThan(3);
      await chips.getByRole('radio', { name: 'Custom', exact: true }).click();
      expect((await mastering(page)).settings.eq.preset).toBe('custom');
      await pause(page);
      await fits(page);
    });

    test('a reference is measured from its file, tried out, followed, exchanged and taken away', async ({ page }, info) => {
      test.setTimeout(150_000);
      await tapOutput(page);
      const files = [
        ['ref1', songFile({ bright: 3, low: 0.7, gain: 0.9 })],
        ['ref2', songFile({ bright: 0.2, low: 1.3, gain: 0.5 })],
      ].map(([name, data]) => {
        const file = info.outputPath(`${name as string}.wav`);
        writeFileSync(file, data as Buffer);
        return file;
      });
      await masterFile(page, 'เพลงของฉัน.wav', songFile());
      const plain = await sound(page);
      await pause(page);
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name: 'เพิ่มเพลงอ้างอิง' }).first().click(),
      ]);
      await chooser.setFiles(files[0]);
      // the result opens by itself
      const box = isPhone(page) ? page.getByRole('dialog', { name: 'Reference' }) : page.locator('[data-focus]');
      await expect(box.getByRole('heading', { name: 'ref1' })).toBeVisible({ timeout: 20_000 });
      const number = async (row: string, col: number): Promise<number> =>
        Number(
          (
            await box
              .getByRole('row', { name: new RegExp(`^${row}`) })
              .getByRole('cell')
              .nth(col)
              .innerText()
          ).replace('−', '-'),
        );
      for (const m of METRICS) for (const col of [0, 1]) expect(await number(m.name, col), m.name).toEqual(expect.any(Number));
      const truth = r128(files[0]);
      expect(Math.abs((await number('Integrated Loudness', 1)) - truth.lufs)).toBeLessThan(0.15);
      expect(Math.abs((await number('True Peak', 1)) - truth.peak)).toBeLessThan(0.3);
      expect(await number('High-Frequency Balance', 1)).toBeGreaterThan((await number('High-Frequency Balance', 0)) + 4);
      await expect(box.getByText('ค่าที่แนะนำ')).toBeVisible();
      await expect(box.getByText(/ไม่ได้ใช้ AI หรือ API ภายนอก/)).toBeVisible();

      // the reference itself can be heard
      await box.getByRole('button', { name: 'ฟังเพลงอ้างอิง' }).click();
      await heard(page, 'the reference');
      await page.waitForTimeout(300);
      const goal = await listen(page);
      await box.getByRole('button', { name: 'หยุดเพลงอ้างอิง' }).click();
      await silent(page, 'the reference stops');

      // listening to the match changes nothing in the song
      await box.getByRole('button', { name: 'Preview Match' }).click();
      await expect(box.getByText('กำลังลองฟัง ยังไม่ได้บันทึก')).toBeVisible();
      await page.waitForTimeout(1500);
      const tried = await sound(page);
      expect(distance(tried, goal), 'nearer to the reference').toBeLessThan(distance(plain, goal) * 0.8);
      expect((await mastering(page)).settings.match.on).toBe(false);
      await box.getByRole('button', { name: 'หยุดลองฟัง' }).click();
      expect(apart(await sound(page), plain), 'back').toBeLessThan(0.7);
      // followed, and as far as one likes
      await box.getByRole('button', { name: 'Apply Match' }).click();
      expect((await mastering(page)).settings.match).toEqual({ on: true, amount: 70 });
      const amount = box.getByRole('slider', { name: 'Match Intensity' });
      await amount.focus();
      await page.keyboard.press('End');
      expect((await mastering(page)).settings.match.amount).toBe(100);
      await page.waitForTimeout(1500);
      const whole = await sound(page);
      expect(distance(whole, goal), 'the whole way').toBeLessThan(distance(tried, goal));
      await amount.focus();
      await page.keyboard.press('Home');
      await page.waitForTimeout(1200);
      expect(distance(await sound(page), plain), 'none of it').toBeLessThan(0.6);
      await pause(page);

      // measured again, exchanged, taken away, brought back
      const choose = async (name: string): Promise<void> => {
        await box.getByRole('button', { name: 'จัดการเพลงอ้างอิง' }).click();
        await page.getByRole('menuitem', { name }).click();
      };
      await choose('วิเคราะห์อีกครั้ง');
      await expect(page.getByText('วิเคราะห์เพลงอ้างอิงแล้ว')).toBeVisible({ timeout: 15_000 });
      const [other] = await Promise.all([page.waitForEvent('filechooser'), choose('เปลี่ยนเพลงอ้างอิง')]);
      await other.setFiles(files[1]);
      await expect(box.getByRole('heading', { name: 'ref2' })).toBeVisible({ timeout: 20_000 });
      expect(Math.abs((await number('Integrated Loudness', 1)) - r128(files[1]).lufs)).toBeLessThan(0.15);
      expect((await mastering(page)).settings.match.on, 'a new one is not followed unasked').toBe(false);
      await fits(page);
      await choose('เอาเพลงอ้างอิงออก');
      expect((await mastering(page)).reference).toBeNull();
      await expect(box.getByRole('button', { name: 'เพิ่มเพลงอ้างอิง' })).toBeVisible();
      // the message lies over the sheet, and its button leaves the sheet open
      await page.getByRole('button', { name: 'เลิกทำ' }).click();
      await expect(box.getByRole('heading', { name: 'ref2' })).toBeVisible();
    });

    test('every processor of the chain can be switched, turned, put back and moved', async ({ page }) => {
      test.setTimeout(120_000);
      await tapOutput(page);
      await masterFile(page, 'เพลงของฉัน.wav', songFile({ seconds: 6 }));
      const box = await part(page, 'Processing');
      await equalLoudness(page, false).catch(async () => {
        // a sheet lies over the header on a phone
        await close(page);
        await equalLoudness(page, false);
        await part(page, 'Processing');
      });
      const names = await box.getByRole('switch').evaluateAll((all) => all.map((x) => x.getAttribute('aria-label')!.replace(/^ใช้ /, '')));
      expect(names).toEqual(STAGES.map((id) => STAGE_DEFS[id].name));
      for (const id of STAGES) {
        const { name, params } = STAGE_DEFS[id];
        const on = box.getByRole('switch', { name: `ใช้ ${name}`, exact: true });
        const was = await on.getAttribute('aria-checked');
        await on.click();
        await expect(on).not.toHaveAttribute('aria-checked', was!);
        if (was === 'true') await on.click();
        await expect(on).toHaveAttribute('aria-checked', 'true');
        await box.getByRole('button', { name, exact: true }).click();
        const def = params.find((d) => d.kind === 'number')!;
        const knob = box.getByRole('slider', { name: def.label, exact: true }).first();
        const value = Number(await knob.getAttribute('aria-valuenow'));
        await knob.focus();
        await page.keyboard.press(value >= (def as { max: number }).max ? 'PageDown' : 'PageUp');
        await expect(knob).not.toHaveAttribute('aria-valuenow', String(value));
        expect((await mastering(page)).settings.stages[id]?.params, name).toHaveProperty(def.key);
        await box.getByRole('button', { name: 'คืนค่าตาม Preset' }).click();
        await expect(knob).toHaveAttribute('aria-valuenow', String(value));
        expect((await mastering(page)).settings.stages[id], name).toBeUndefined();
        await box.getByRole('button', { name, exact: true }).click();
      }
      // heard: half of the level away at the very end
      const full = await sound(page);
      await box.getByRole('button', { name: 'Output Gain', exact: true }).click();
      const out = box.getByRole('slider', { name: 'Gain', exact: true });
      await out.focus();
      for (let i = 0; i < 3; i++) await page.keyboard.press('PageDown');
      const down = Number(await out.getAttribute('aria-valuenow'));
      expect(down).toBeLessThan(-2);
      expect(Math.abs(loud(await sound(page)) - loud(full) - down), 'output gain').toBeLessThan(0.4);
      // the six in the middle in another order
      await box
        .getByRole('button', { name: /Saturation/ })
        .first()
        .focus();
      await page.keyboard.press('ArrowUp');
      const { order } = (await mastering(page)).settings;
      expect(order).toHaveLength(MIDDLE.length);
      expect([...order!].sort()).toEqual([...MIDDLE].sort());
      expect(order).not.toEqual(MIDDLE);
      await heard(page, 'still playing');
      await pause(page);
      await fits(page);
    });

    test('applied to the song or written to a file, exported in every format, and the original stays as it was', async ({ page }, info) => {
      test.setTimeout(180_000);
      const mine = songFile();
      await masterFile(page, 'เพลงของฉัน.wav', mine);
      const [asset] = (await saved(page)).tracks[0].clips.map((c) => (c as AudioClip).assetId);
      const kept = (): Promise<boolean> => bytes(page, asset).then((b) => b.equals(mine));
      expect(await kept(), 'the file that came in').toBe(true);
      await tile(page, 'Fire').click();
      await page.getByRole('region', { name: 'Intensity' }).getByRole('button', { name: 'Heavy' }).click();
      const [, guess] = await thought(page);

      // on the master bus of the song: settings only
      const sheet = page.getByRole('dialog');
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      await expect(sheet.getByRole('radio', { name: /^ใช้กับเพลงนี้/ })).toHaveAttribute('aria-checked', 'true');
      await Promise.all([
        expect(sheet.getByRole('progressbar', { name: 'กำลังประมวลผลทั้งเพลง' })).toBeVisible(),
        sheet.getByRole('button', { name: 'Apply กับเพลงนี้' }).click(),
      ]);
      await expect(sheet.getByRole('heading', { name: 'เสร็จแล้ว' })).toBeVisible({ timeout: 40_000 });
      await expect(sheet.getByText('ไม่มีจุดที่เสียงแตก')).toBeVisible();
      await fits(page);
      const { applied, masters } = await mastering(page);
      expect(applied!.settings).toMatchObject({ preset: 'fire', intensity: 100 });
      expect(applied!.after.lufs).toBeGreaterThan(applied!.before.lufs + 3);
      expect(Math.abs(applied!.after.lufs - guess), 'as foretold').toBeLessThan(0.6);
      expect(applied!.after.truePeak).toBeLessThanOrEqual(-0.99);
      expect(applied!.after.clipped).toBe(0);
      expect(masters).toEqual([]);
      await sheet.getByRole('button', { name: 'ปรับต่อ' }).click();
      await expect(page.getByText('Apply แล้ว')).toBeVisible();

      // a file of its own
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      await sheet.getByRole('radio', { name: /^สร้างไฟล์ Master/ }).click();
      await sheet.getByLabel('ชื่อไฟล์ Master').fill('ฉบับเต็ม');
      await sheet.getByRole('button', { name: 'สร้างไฟล์', exact: true }).click();
      await expect(sheet.getByRole('heading', { name: 'เสร็จแล้ว' })).toBeVisible({ timeout: 40_000 });
      const [d] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'ดาวน์โหลด WAV' }).click()]);
      expect(d.suggestedFilename()).toBe('ฉบับเต็ม.wav');
      const master = info.outputPath('master.wav');
      await d.saveAs(master);
      expect(probe(master)).toMatchObject({ codec: 'pcm_s24le', rate: 44100, channels: 2 });
      const heardBy = r128(master);
      expect(Math.abs(heardBy.lufs - applied!.after.lufs), 'measured by another program').toBeLessThan(0.15);
      expect(heardBy.peak, 'no clipping').toBeLessThanOrEqual(-0.9);
      expect((await mastering(page)).masters.map((m) => m.name)).toEqual(['ฉบับเต็ม']);
      expect(await kept(), 'after both').toBe(true);
      await sheet.getByRole('button', { name: 'ปรับต่อ' }).click();
      const list = await part(page, 'ไฟล์ Master');
      await list.getByRole('button', { name: 'ฟัง ฉบับเต็ม' }).click();
      await expect(list.getByRole('button', { name: 'หยุด ฉบับเต็ม' })).toBeVisible();
      await list.getByRole('button', { name: 'หยุด ฉบับเต็ม' }).click();

      // from the finished file to the export page: that file is chosen
      await list.getByRole('button', { name: 'ส่งออก ฉบับเต็ม' }).click();
      await expect(page.getByRole('heading', { name: /^ส่งออก / })).toBeVisible();
      const source = page.getByRole('combobox', { name: 'เสียงที่ส่งออก' });
      await expect(source.locator('option:checked')).toHaveText('ไฟล์: ฉบับเต็ม');
      const pick = (group: string, name: string | RegExp): Promise<void> =>
        page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name }).click();
      const make = async (name: string): Promise<string> => {
        await page.getByLabel('ชื่อไฟล์', { exact: true }).fill(name);
        await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
        await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
        // MP3 draws the wave a little differently, and the file is decoded again to look at it: more room at a press
        const tight = page.getByRole('button', { name: 'คุมเสียงไม่ให้แตก แล้วสร้างใหม่' });
        if (name === 'เอ็มพีสาม' && (await tight.count())) {
          await expect(page.getByText(/ไม่มีเสียงแตก แต่ True Peak สูงกว่า/)).toBeVisible();
          await tight.click();
          await expect(page.getByRole('progressbar', { name: 'ความคืบหน้า' })).toBeVisible();
          await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
        }
        await expect(page.getByText('ตรวจแล้ว ไม่มีเสียงแตก')).toBeVisible();
        const [x] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
        expect(x.suggestedFilename()).toMatch(new RegExp(`^${name}\\.`));
        const file = info.outputPath(x.suggestedFilename());
        await x.saveAs(file);
        await page.getByRole('button', { name: 'ส่งออกแบบอื่น' }).click();
        return file;
      };
      await pick('ชนิดไฟล์', /^FLAC/);
      await pick('Bit Depth', '24 bit');
      await pick('Sample Rate', '44.1 kHz');
      const flac = await make('ฟแลค');
      expect(probe(flac)).toMatchObject({ codec: 'flac', rate: 44100, channels: 2, bits: 24 });
      expect(Math.abs(r128(flac).lufs - heardBy.lufs), 'the same master').toBeLessThan(0.1);
      // the mastered song, aimed at a platform
      await source.selectOption('master');
      await pick('ชนิดไฟล์', /^WAV/);
      await pick('Sample Rate', '48 kHz');
      await pick('Bit Depth', '16 bit');
      await pick('ความดัง', 'ตามแพลตฟอร์ม');
      await page.getByRole('combobox', { name: 'แพลตฟอร์ม' }).selectOption('spotify');
      await expect(page.getByText(/เป็นค่าเป้าหมาย ไม่รับประกันว่าทุกแพลตฟอร์มจะใช้เกณฑ์เดียวกัน/)).toBeVisible();
      const wav = await make('เวฟ');
      expect(probe(wav)).toMatchObject({ codec: 'pcm_s16le', rate: 48000, channels: 2 });
      expect(Math.abs(r128(wav).lufs + 14), 'Spotify').toBeLessThan(0.4);
      expect(r128(wav).peak).toBeLessThanOrEqual(-0.9);
      // as mastered, as MP3, in mono
      await pick('ความดัง', 'ตามที่ Master ไว้');
      await pick('ชนิดไฟล์', /^MP3/);
      await pick('คุณภาพ MP3', '320 kbps');
      const mp3 = await make('เอ็มพีสาม');
      expect(probe(mp3)).toMatchObject({ codec: 'mp3', rate: 48000, channels: 2 });
      expect(Math.abs(probe(mp3).bitRate / 1000 / 320 - 1)).toBeLessThan(0.06);
      expect(Math.abs(r128(mp3).lufs - applied!.after.lufs), 'as mastered').toBeLessThan(1.2);
      expect(r128(mp3).peak).toBeLessThanOrEqual(-0.9);
      await page.getByRole('switch', { name: 'รวมเป็น Mono' }).click();
      await pick('ชนิดไฟล์', /^FLAC/);
      expect(probe(await make('โมโน'))).toMatchObject({ codec: 'flac', channels: 1 });
      await page.getByRole('switch', { name: 'รวมเป็น Mono' }).click();
      // and the mix, as it came in
      await source.selectOption('mix');
      await pick('ชนิดไฟล์', /^WAV/);
      await pick('Sample Rate', '44.1 kHz');
      await pick('ความดัง', 'ตามมิกซ์');
      const mix = await make('มิกซ์');
      expect(Math.abs(r128(mix).lufs - applied!.before.lufs), 'the mix').toBeLessThan(0.1);
      await fits(page);

      // Reset gives the song its own sound back; the file stays
      await page.getByRole('button', { name: 'ปรับ Mastering' }).click();
      await ready(page);
      await page.getByRole('button', { name: 'Reset', exact: true }).click();
      const after = await mastering(page);
      expect(after.applied).toBeNull();
      expect(after.settings).toEqual(defaultSettings());
      expect(after.masters).toHaveLength(1);
      expect(await kept(), 'after everything').toBe(true);
    });
  });

test('a song of the studio goes through its mixer into the mastering, and sounds mastered in the studio', async ({ page }) => {
  test.setTimeout(150_000);
  await tapOutput(page);
  await newSong(page, { name: 'จากสตูดิโอ', starter: 'บีต', bpm: 120 });
  const id = page.url().split('#studio-')[1];
  /** two seconds of the song in the studio, from its beginning */
  const studio = async (): Promise<number[]> => {
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    const b = await listen(page);
    await page.keyboard.press('Space');
    return b;
  };
  const plain = await studio();
  // every way in leads to the same page
  const back = async (): Promise<void> => {
    await expect(page.getByRole('heading', { name: 'Mastering', level: 1 })).toBeVisible();
    expect(page.url()).toContain(`#master-${id}`);
    await page.getByRole('button', { name: 'กลับไปที่ Studio' }).first().click();
    await inStudio(page);
  };
  await page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click();
  await page.getByRole('menuitem', { name: 'Mastering' }).click();
  await back();
  const mixer = await panel(page, 'Mixer');
  await mixer.getByRole('button', { name: 'Mastering' }).click();
  await back();
  await home(page);
  await page.getByRole('button', { name: 'เมนูของ จากสตูดิโอ', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mastering' }).click();
  await back();
  await page.locator('header').getByRole('button', { name: 'Mastering' }).click();
  await ready(page);
  await tile(page, 'Punch').click();
  const [, goal] = await thought(page);
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Apply กับเพลงนี้' }).click();
  await expect(page.getByRole('heading', { name: 'เสร็จแล้ว' })).toBeVisible({ timeout: 60_000 });
  const { applied } = await mastering(page);
  expect(Math.abs(applied!.after.lufs - goal)).toBeLessThan(0.7);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'กลับไปที่ Studio' }).first().click();
  await inStudio(page);
  // the same song, through the same mixer, now mastered
  const loudened = await studio();
  expect(apart(loudened, plain, true), 'another sound').toBeGreaterThan(0.7);
  const strip = await panel(page, 'Mixer');
  await expect(strip.getByRole('button', { name: 'Mastering' })).toHaveAttribute('data-tip', /ใช้ Mastering อยู่/);
  // a change of the mix is noticed; undo takes Apply back as well
  await strip.getByRole('group', { name: /^ช่อง / }).first().getByRole('button', { name: 'Mute' }).click();
  await page.locator('header').getByRole('button', { name: 'Mastering' }).click();
  await ready(page);
  await expect(page.getByText('มิกซ์เปลี่ยน Apply อีกครั้ง')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Apply แล้ว')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByText('Apply แล้ว')).toHaveCount(0);
  expect((await mastering(page)).applied).toBeNull();
  await page.keyboard.press('Control+y');
  await expect(page.getByText('Apply แล้ว')).toBeVisible();
});

test('mastering, its reference and its files travel with the project file', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const data = songFile({ seconds: 6 });
  await masterFile(page, 'เพลงของฉัน.wav', data);
  await tile(page, 'Spatial').click();
  await page.getByRole('region', { name: 'Intensity' }).getByRole('button', { name: 'Heavy' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'เพิ่มเพลงอ้างอิง' }).first().click(),
  ]);
  await chooser.setFiles({ name: 'อ้างอิง.wav', mimeType: 'audio/wav', buffer: songFile({ seconds: 4, bright: 2 }) });
  await page.getByRole('button', { name: 'Apply Match' }).click({ timeout: 20_000 });
  await part(page, 'EQ');
  await page.getByRole('radiogroup', { name: 'EQ Preset' }).getByRole('radio', { name: 'Warm' }).click();
  await thought(page);
  for (const [way, go] of [
    [/^ใช้กับเพลงนี้/, 'Apply กับเพลงนี้'],
    [/^สร้างไฟล์ Master/, 'สร้างไฟล์'],
  ] as const) {
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.getByRole('radio', { name: way }).click();
    await page.getByRole('button', { name: go, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'เสร็จแล้ว' })).toBeVisible({ timeout: 40_000 });
    await page.getByRole('button', { name: 'ปรับต่อ' }).click();
  }
  const mine = await mastering(page);
  expect(mine.applied).not.toBeNull();
  await page.getByRole('button', { name: 'กลับไปที่ Studio' }).first().click();
  await inStudio(page);
  await page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click();
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'ดาวน์โหลดไฟล์โปรเจกต์' }).click()]);
  const file = info.outputPath('song.sonora');
  await d.saveAs(file);

  const context = await browser.newContext({ baseURL: info.project.use.baseURL, locale: 'th-TH', viewport: { width: 1440, height: 900 } });
  const other = await context.newPage();
  await tapOutput(other);
  await home(other);
  const [pick] = await Promise.all([other.waitForEvent('filechooser'), other.getByRole('button', { name: /^เปิดไฟล์โปรเจกต์/ }).click()]);
  await pick.setFiles(file);
  await inStudio(other);
  const theirs = (await saved(other)).mastering!;
  const plain = (m: typeof mine) => ({
    ...m,
    reference: { ...m.reference!, assetId: '' },
    masters: m.masters.map((x) => ({ ...x, assetId: '' })),
    applied: { ...m.applied!, mix: '' },
  });
  expect(plain(theirs)).toEqual(plain(mine));
  expect(await bytes(other, theirs.masters[0].assetId)).toEqual(await bytes(page, mine.masters[0].assetId));
  await other.locator('header').getByRole('button', { name: 'Mastering' }).click();
  await ready(other);
  await expect(tile(other, 'Spatial')).toHaveAttribute('aria-checked', 'true');
  await expect(other.getByText('Apply แล้ว')).toBeVisible();
  const box = await part(other, 'Reference');
  await box.getByRole('button', { name: 'ฟังเพลงอ้างอิง' }).click();
  await heard(other, 'the reference in the other browser');
  await context.close();
});

test('says what is missing, refuses what is no sound, and stops when it is told to', async ({ page }) => {
  test.setTimeout(120_000);
  const choose = async (press: () => Promise<void>, name: string, buffer: Buffer): Promise<void> => {
    const [f] = await Promise.all([page.waitForEvent('filechooser'), press()]);
    await f.setFiles({ name, mimeType: 'audio/wav', buffer });
  };
  // an empty song asks for a file, and takes it into the song that is open
  await newSong(page, { name: 'ว่าง' });
  await page.locator('header').getByRole('button', { name: 'Mastering' }).click();
  await expect(page.getByRole('heading', { name: 'เพลงนี้ยังไม่มีเสียง' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toHaveCount(0);
  const take = (): Promise<void> => page.getByRole('button', { name: 'นำเข้าไฟล์เพลง' }).click();
  await choose(take, 'เสีย.wav', Buffer.from('this is not sound'));
  await expect(page.getByText(/เปิดไฟล์ WAV “เสีย.wav” ไม่ได้/)).toBeVisible();
  const url = page.url();
  await choose(take, 'ยาว.wav', songFile({ seconds: 40 }));
  await ready(page);
  expect(page.url()).toBe(url);

  // a reference that is no sound changes nothing
  await choose(() => page.getByRole('button', { name: 'เพิ่มเพลงอ้างอิง' }).first().click(), 'พัง.wav', Buffer.from('nor is this'));
  await expect(page.getByText(/เปิดไฟล์ WAV “พัง.wav” ไม่ได้/)).toBeVisible();
  expect((await saved(page)).mastering?.reference ?? null).toBeNull();
  // cancelled while it works: the song stays as it was
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await page.getByRole('button', { name: 'Apply กับเพลงนี้' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ยกเลิก' }).click();
  await expect(page.getByRole('button', { name: 'Apply กับเพลงนี้' })).toBeEnabled();
  await page.waitForTimeout(800);
  expect((await saved(page)).mastering?.applied ?? null).toBeNull();
  await page.keyboard.press('Escape');

  // nothing to hear: says why, and goes on once there is
  await page.getByRole('button', { name: 'กลับไปที่ Studio' }).first().click();
  await inStudio(page);
  await page
    .getByRole('group', { name: /^แทร็ก / })
    .getByRole('button', { name: 'Mute' })
    .click();
  await page.locator('header').getByRole('button', { name: 'Mastering' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Mute');
  await page.keyboard.press('Control+z');
  await ready(page);
});
