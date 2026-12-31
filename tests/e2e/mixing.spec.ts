import { EFFECTS, EFFECT_ORDER } from '../../src/audio/effects/defs';
import { ENGINE_PARAMS, getPreset, paramDefs } from '../../src/audio/instruments/presets';
import { defaults, type ParamDef } from '../../src/model/params';
import type { Params } from '../../src/model/types';
import {
  addTrack,
  clips,
  expect,
  heard,
  levels,
  newSong,
  panel,
  saved,
  silent,
  tapOutput,
  test,
  trackHead,
  type Locator,
  type Page,
} from './studio';

test.describe.configure({ mode: 'parallel' });
/** move every control of a device away from where it stands */
async function turnAll(page: Page, box: Locator, defs: ParamDef[], now: Params): Promise<void> {
  // the knobs that are turned less often are behind one button
  const more = box.getByRole('button', { name: /^ปุ่มปรับเสียงเพิ่มเติม/ });
  if (await more.count()) await more.click();
  for (const d of defs) {
    if (d.kind === 'number') {
      const k = box.getByRole('slider', { name: d.label, exact: true }).first();
      await k.focus();
      await page.keyboard.press(Number(now[d.key]) <= d.min ? 'End' : 'Home');
    } else if (d.kind === 'select') {
      const s = box.getByRole('combobox', { name: d.label, exact: true });
      const v = d.options.map((x) => x.value).find((x) => x !== now[d.key])!;
      await s.selectOption(v);
    } else await box.getByRole('switch', { name: d.label, exact: true }).click();
  }
}
/** the same for a keyboard, whose panel shows its knobs in groups */
async function turnGroups(page: Page, box: Locator): Promise<string[]> {
  const names: string[] = [];
  const more = box.getByRole('button', { name: /^ปุ่มปรับเสียงเพิ่มเติม/ });
  if (await more.count()) await more.click();
  // where there is little room they are shown one group at a time
  const tabs = await box.getByRole('radiogroup', { name: 'กลุ่มของปุ่มปรับเสียง' }).getByRole('radio').all();
  for (const tab of tabs.length ? tabs : [null]) {
    await tab?.click();
    for (const k of await box.getByRole('group', { name: 'ปรับเสียง' }).getByRole('slider').all()) {
      names.push((await k.getAttribute('aria-label'))!);
      const at = async (a: string): Promise<number> => Number(await k.getAttribute(a));
      const low = (await at('aria-valuenow')) <= (await at('aria-valuemin'));
      await k.focus();
      await page.keyboard.press(low ? 'End' : 'Home');
    }
  }
  return names;
}
const moved = (defs: ParamDef[], before: Params, after: Params): string[] =>
  defs.filter((d) => before[d.key] === after[d.key]).map((d) => d.key);

// four at a time; the last group reaches back so that it has four as well
const GROUPS = Array.from({ length: Math.ceil(EFFECT_ORDER.length / 4) }, (_, i) => Math.min(i * 4, EFFECT_ORDER.length - 4));
for (const half of GROUPS.map((from) => EFFECT_ORDER.slice(from, from + 4)))
  test(`effects ${half.join(', ')}: every control and preset is stored, each can be switched, moved, copied and removed`, async ({
    page,
  }) => {
    await newSong(page);
    await addTrack(page, 'Audio Track');
    const fx = await panel(page, 'เอฟเฟกต์');
    const now = async () => (await saved(page)).tracks[0].effects;
    for (const type of half) {
      const def = EFFECTS[type];
      await fx.getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).first().click();
      await page.getByRole('menuitem', { name: new RegExp(`^${def.name}`) }).click();
      const box = fx.getByRole('region', { name: def.name, exact: true }).last();
      await expect(box).toBeVisible();
      const before = { ...defaults(def.params), ...(await now()).at(-1)!.params };
      await turnAll(page, box, def.params, before);
      expect(moved(def.params, before, (await now()).at(-1)!.params), `${def.name}: controls without effect`).toEqual([]);
      for (const p of def.presets) {
        await box.getByLabel(`ค่าสำเร็จรูปของ ${def.name}`).selectOption({ label: p.name });
      }
      expect((await now()).at(-1)!.params).toMatchObject(def.presets.at(-1)!.params);
      await box.getByRole('button', { name: `ปิด ${def.name}` }).click();
      expect((await now()).at(-1)!.enabled).toBe(false);
      await box.getByRole('button', { name: `เปิด ${def.name}` }).click();
      expect((await now()).at(-1)!.enabled).toBe(true);
    }
    expect((await now()).map((e) => e.type)).toEqual(half);
    await fx.getByRole('region').last().getByRole('button', { name: 'เลื่อนไปก่อนหน้า' }).click();
    expect((await now()).map((e) => e.type)).toEqual([half[0], half[1], half[3], half[2]]);
    const menu = async (item: string): Promise<void> => {
      await fx.getByRole('region').first().getByRole('button', { name: /^เมนู/ }).click();
      await page.getByRole('menuitem', { name: item }).click();
    };
    await menu('เพิ่มอีกตัวแบบเดียวกัน');
    expect(await now()).toHaveLength(5);
    await menu('คืนค่าเริ่มต้น');
    expect((await now())[0].params).toMatchObject(defaults(EFFECTS[half[0]].params));
    await menu(`ลบ ${EFFECTS[half[0]].name}`);
    expect((await now()).map((e) => e.type)).toEqual([half[1], half[3], half[2], half[0]]);
  });

test('mixer: faders, pan, mute, solo and master do to the sound what they show', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, { bpm: 60 });
  await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Drawbar Organ');
  await addTrack(page, 'Instrument Track', 'เปียโนและคีย์บอร์ด', 'Grand Piano');
  await trackHead(page, 'Drawbar Organ').click({ position: { x: 90, y: 14 } });
  await panel(page, 'Editor');
  await page.getByRole('button', { name: /^สร้างคลิป/ }).click();
  const roll = page.locator('[data-roll]');
  const b = (await roll.boundingBox())!;
  const [keyW, ruler, , px] = (await roll.getAttribute('data-roll'))!.split(',').map(Number);
  await page.mouse.move(b.x + keyW + 2, b.y + ruler + 60);
  await page.mouse.down();
  await page.mouse.move(b.x + keyW + px * 7.9, b.y + ruler + 60, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  const mixer = await panel(page, 'Mixer');
  const organ = mixer.getByRole('group', { name: 'ช่อง Drawbar Organ' });
  const piano = mixer.getByRole('group', { name: 'ช่อง Grand Piano' });
  const master = mixer.getByRole('group', { name: 'ช่อง Master' });
  await master.getByRole('switch', { name: 'Limiter เปิดอยู่' }).click();
  await page.getByRole('button', { name: 'เล่น', exact: true }).click();
  await heard(page, 'the organ');
  await page.waitForTimeout(700);
  const [l0, r0] = await levels(page);
  const near = async (want: [number, number], message: string): Promise<void> => {
    await page.waitForTimeout(550);
    const v = await levels(page);
    expect(Math.abs(v[0] - want[0]), `${message}: left ${v[0]} for ${want[0]}`).toBeLessThan(1.6);
    expect(Math.abs(v[1] - want[1]), `${message}: right ${v[1]} for ${want[1]}`).toBeLessThan(1.6);
  };
  const fader = organ.getByRole('slider', { name: /^ระดับเสียง/ });
  await fader.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('PageDown');
  await near([l0 - 12, r0 - 12], 'fader −12 dB');
  await fader.dblclick({ position: { x: 14, y: 60 } });
  await near([l0, r0], 'fader back at 0 dB');
  const total = master.getByRole('slider', { name: /^ระดับเสียง/ });
  await total.focus();
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  await near([l0 - 6, r0 - 6], 'master −6 dB');
  await page.keyboard.press('Delete');
  const pan = organ.getByRole('slider', { name: 'Pan' });
  await pan.focus();
  await page.keyboard.press('Home');
  await page.waitForTimeout(550);
  const left = await levels(page);
  expect(left[0] - left[1]).toBeGreaterThan(40);
  await page.keyboard.press('End');
  await page.waitForTimeout(550);
  const right = await levels(page);
  expect(right[1] - right[0]).toBeGreaterThan(40);
  await page.keyboard.press('Backspace');
  await near([l0, r0], 'pan in the middle');
  await organ.getByRole('button', { name: 'Mute' }).click();
  await silent(page, 'mute');
  await organ.getByRole('button', { name: 'Mute' }).click();
  await heard(page, 'unmute');
  await piano.getByRole('button', { name: 'Solo' }).click();
  await silent(page, 'another track is solo');
  await organ.getByRole('button', { name: 'Solo' }).click();
  await heard(page, 'both solo');
  const top = organ.getByRole('button', { name: /^Peak/ });
  await expect(top).not.toHaveText('−∞');
  await page.keyboard.press('Space');
  await page.waitForTimeout(900);
  await top.click();
  await expect(top).toHaveText('−∞');
});

for (const [category, name, id] of [
  ['เปียโนและคีย์บอร์ด', 'Grand Piano', 'grand-piano'],
  ['ซินธิไซเซอร์', 'Saw Lead', 'saw-lead'],
] as const)
  test(`instrument ${name}: every knob is stored, another sound can be chosen, and all of it can be put back`, async ({ page }) => {
    await newSong(page);
    await addTrack(page, 'Instrument Track', category, name);
    const box = await panel(page, 'เครื่องดนตรี');
    const now = async () => (await saved(page)).tracks[0].instrument!;
    const defs = paramDefs(getPreset(id));
    const was = await now();
    const before = was.params;
    if (id === 'grand-piano') {
      const names = await turnGroups(page, box);
      expect(new Set(names).size, 'no knob twice').toBe(names.length);
      // three of the knobs add an effect to the sound
      const fx = (await now()).fx ?? [];
      expect(fx.filter((f) => f.enabled).map((f) => f.type)).toEqual(expect.arrayContaining(['reverb', 'chorus', 'delay']));
    } else await turnAll(page, box, defs, before);
    expect(moved(defs, before, (await now()).params), 'controls without effect').toEqual([]);
    await box.getByRole('button', { name: /^คืนค่าเดิม/ }).click();
    expect((await now()).params).toEqual(before);
    expect((await now()).fx).toEqual(was.fx);
    await box.getByRole('button', { name: 'เสียงถัดไป' }).click();
    expect((await now()).presetId).not.toBe(id);
    await box.getByRole('button', { name: 'เสียงก่อนหน้า' }).click();
    expect((await now()).presetId).toBe(id);
    await box.getByLabel('เลือกเสียง').selectOption({ label: 'Violin' });
    expect((await now()).presetId).toBe('violin');
  });

test('drum kit: each pad has its own level, pan, tuning and length', async ({ page }) => {
  await newSong(page);
  await addTrack(page, 'Drum Track', 'Acoustic Studio Kit');
  const box = await panel(page, 'เครื่องดนตรี');
  await box.locator('[data-key]').nth(1).click();
  const pad = box.getByRole('region', { name: /^ปรับเสียง/ });
  for (const [label, key] of [
    ['ความดัง', 'Home'],
    ['Pan', 'End'],
    ['จูน', 'End'],
    ['ความยาว', 'Home'],
  ]) {
    await pad.getByRole('slider', { name: label, exact: true }).focus();
    await page.keyboard.press(key);
  }
  const pads = (await saved(page)).tracks[0].instrument!.pads!;
  expect(Object.values(pads)).toEqual([{ gain: -60, pan: 1, tune: 12, decay: 0.05 }]);
  await turnAll(
    page,
    box.locator('section').filter({ hasText: 'ทั้งชุด' }),
    ENGINE_PARAMS.drum,
    (await saved(page)).tracks[0].instrument!.params,
  );
});

test('a MIDI track plays the instrument of another track, the metronome clicks', async ({ page }) => {
  await tapOutput(page);
  await newSong(page, { bpm: 120 });
  await addTrack(page, 'Instrument Track', 'เครื่องสาย', 'Violin');
  await addTrack(page, 'MIDI Track');
  const box = await panel(page, 'เครื่องดนตรี');
  await box.getByLabel('ส่งโน้ตไปที่').selectOption({ label: 'Violin' });
  expect((await saved(page)).tracks[1].midiOut).toMatchObject({ type: 'track' });
  await panel(page, 'Editor');
  await page.getByRole('button', { name: /^สร้างคลิป/ }).click();
  await expect(clips(page)).toHaveCount(1);
  const roll = (await page.locator('[data-roll]').boundingBox())!;
  const [keyW, ruler, , px] = (await page.locator('[data-roll]').getAttribute('data-roll'))!.split(',').map(Number);
  await page.mouse.move(roll.x + keyW + 2, roll.y + ruler + 80);
  await page.mouse.down();
  await page.mouse.move(roll.x + keyW + px * 4, roll.y + ruler + 80, { steps: 5 });
  await page.mouse.up();
  await silent(page, 'nothing yet');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await heard(page, 'the violin plays the notes of the MIDI track');
  await page.keyboard.press('Space');
  await silent(page, 'stopped');
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'เปิด Metronome' }).click();
  await page.keyboard.press('Space');
  await heard(page, 'the metronome');
  await page.keyboard.press('Space');
});

for (const counter of [true, false])
  test(`sound that breaks up is explained, ${counter ? 'with' : 'without'} a counter in the browser`, async ({ page }) => {
    await page.addInitScript((keep) => {
      const Real = window.AudioContext;
      window.AudioContext = class extends Real {
        constructor(o?: AudioContextOptions) {
          super(o);
          (window as unknown as { audio: AudioContext }).audio = this;
          if (!keep) Object.defineProperty(this, 'playbackStats', { value: undefined });
        }
      };
    }, counter);
    await newSong(page);
    await page.keyboard.press('Space');
    // a real overload: each piece of 3 ms of sound takes 5 ms to make
    await page.evaluate(async () => {
      const { audio } = window as unknown as { audio: AudioContext };
      const code = `registerProcessor('busy', class extends AudioWorkletProcessor {
        process() { const t = Date.now(); while (Date.now() - t < 5); return true; }
      })`;
      await audio.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      new AudioWorkletNode(audio, 'busy').connect(audio.destination);
    });
    await expect(page.getByText(/^เครื่องประมวลผลเสียงไม่ทัน/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'เปิดการตั้งค่า' }).click();
    const settings = page.getByRole('dialog', { name: 'ตั้งค่า' });
    await settings.getByRole('radio', { name: 'เสถียร' }).click();
    await settings.getByRole('button', { name: 'โหลดหน้าใหม่เพื่อใช้ค่านี้' }).click();
    await expect(page.locator('[data-playcap]')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Space');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { audio?: AudioContext }).audio?.baseLatency ?? 0), {
        message: 'larger pieces',
      })
      .toBeGreaterThan(0.015);
  });
