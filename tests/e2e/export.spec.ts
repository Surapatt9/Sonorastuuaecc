import { readFileSync, writeFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { readMidi } from '../../src/model/midiFile';
import { addTrack, expect, newSong, panel, saved, test, trackHead, type MidiClip, type Page } from './studio';
import { db, hasFfmpeg, pcm, probe, rms } from './media';

test.describe.configure({ mode: 'parallel' });
test.skip(!hasFfmpeg, 'ffmpeg is needed to check the files');

const page_ = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'ส่งออก', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^ส่งออก / })).toBeVisible();
};
const format = (page: Page, name: string): Promise<void> =>
  page
    .getByRole('radiogroup', { name: 'ชนิดไฟล์' })
    .getByRole('radio', { name: new RegExp(`^${name}`) })
    .click();
const pick = (page: Page, group: string, name: string): Promise<void> =>
  page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name, exact: true }).click();
const flip = async (page: Page, name: RegExp, on: boolean): Promise<void> => {
  const s = page.getByRole('switch', { name });
  if ((await s.getAttribute('aria-checked')) !== String(on)) await s.click();
};
const bars = async (page: Page, from: number, to: number): Promise<void> => {
  await pick(page, 'ช่วงที่ส่งออก', 'กำหนดเอง');
  for (const [label, v] of [
    ['ห้องเริ่ม', from],
    ['ห้องสุดท้าย', to],
  ] as const) {
    await page.getByLabel(label).fill(String(v));
    await page.keyboard.press('Enter');
  }
};
/** press the button, wait, download, and go back to the settings */
async function make(page: Page, path: (n: string) => string, name: string): Promise<string> {
  await page.getByRole('button', { name: /^สร้างไฟล์/ }).click();
  await expect(page.getByRole('heading', { name: 'ไฟล์พร้อมแล้ว' })).toBeVisible({ timeout: 40_000 });
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'ดาวน์โหลด', exact: true }).click()]);
  const file = path(`${name}-${d.suggestedFilename().replace(/^.*\./, 'x.')}`);
  await d.saveAs(file);
  await page.getByRole('button', { name: 'ส่งออกแบบอื่น' }).click();
  return file;
}

test('WAV in every depth and rate, in stereo and mono, exactly as long as the range', async ({ page }, info) => {
  await newSong(page, { name: 'ชิ้นงาน', starter: 'บีต', bpm: 120 });
  await page_(page);
  await format(page, 'WAV');
  await bars(page, 2, 3);
  await flip(page, /^เก็บหางเสียง/, false);
  const out = (n: string) => info.outputPath(n);
  await pick(page, 'Bit Depth', '16 bit');
  await pick(page, 'Sample Rate', '44.1 kHz');
  await pick(page, 'ความดัง', 'ตามมิกซ์');
  const a = await make(page, out, 'a');
  expect(probe(a)).toMatchObject({ codec: 'pcm_s16le', rate: 44100, channels: 2, seconds: 4 });
  await pick(page, 'Bit Depth', '24 bit');
  await pick(page, 'Sample Rate', '48 kHz');
  await pick(page, 'ความดัง', 'Peak −1 dB');
  const b = await make(page, out, 'b');
  expect(probe(b)).toMatchObject({ codec: 'pcm_s24le', rate: 48000, channels: 2, seconds: 4 });
  await pick(page, 'Bit Depth', '32 bit float');
  await pick(page, 'Sample Rate', '96 kHz');
  await pick(page, 'ความดัง', 'ตามมิกซ์');
  await flip(page, /^รวมเป็น/, true);
  const c = await make(page, out, 'c');
  expect(probe(c)).toMatchObject({ codec: 'pcm_f32le', rate: 96000, channels: 1, seconds: 4 });
  // the same music in all three: only the level of the second was changed
  const [x, y, z] = [pcm(a, 48000), pcm(b, 48000), pcm(c, 48000)];
  expect(db(rms(x))).toBeGreaterThan(-30);
  expect(Math.abs(db(rms(x)) - db(rms(z)))).toBeLessThan(0.3);
  const gain = rms(y) / rms(x);
  let off = 0;
  for (let i = 4800; i < x.length - 4800; i++) off = Math.max(off, Math.abs(y[i] - x[i] * gain));
  expect(db(off)).toBeLessThan(-36);
});

test('MP3 at every quality, with its tail, its tags and the loop range', async ({ page }, info) => {
  await newSong(page, { name: 'ชิ้นงาน', starter: 'บีต', bpm: 120 });
  await page_(page);
  await format(page, 'MP3');
  await bars(page, 1, 2);
  await flip(page, /^เก็บหางเสียง/, false);
  await page.getByLabel('ศิลปิน').fill('ฝน');
  await page.getByLabel('ชื่อไฟล์').fill('เดโม 1');
  const out = (n: string) => info.outputPath(n);
  const sound: number[] = [];
  for (const [kbps, rate] of [
    [128, '44.1 kHz'],
    [192, '48 kHz'],
    [256, '44.1 kHz'],
    [320, '48 kHz'],
  ] as const) {
    await pick(page, 'คุณภาพ MP3', `${kbps} kbps`);
    await pick(page, 'Sample Rate', rate);
    const f = await make(page, out, String(kbps));
    const p = probe(f);
    expect(p).toMatchObject({ codec: 'mp3', rate: rate === '48 kHz' ? 48000 : 44100, channels: 2 });
    expect(Math.abs(p.bitRate / 1000 / kbps - 1)).toBeLessThan(0.06);
    expect(Math.abs(p.seconds - 4)).toBeLessThan(0.1);
    expect(p.tags).toMatchObject({ title: 'เดโม 1', artist: 'ฝน' });
    sound.push(db(rms(pcm(f))));
  }
  // a low bit rate throws a little of the sound away
  expect(Math.max(...sound) - Math.min(...sound)).toBeLessThan(1);
  await flip(page, /^เก็บหางเสียง/, true);
  expect(probe(await make(page, out, 'tail')).seconds).toBeGreaterThan(4.3);
  await flip(page, /^เก็บหางเสียง/, false);
  await pick(page, 'ช่วงที่ส่งออก', 'ช่วง Loop');
  expect(Math.abs(probe(await make(page, out, 'loop')).seconds - 16)).toBeLessThan(0.1);
});

test('MIDI holds every note, stems add up to the mix', async ({ page }, info) => {
  await newSong(page, { name: 'ชิ้นงาน', starter: 'วงดนตรี', bpm: 120 });
  await trackHead(page, 'กีตาร์').getByRole('button', { name: 'Mute' }).click();
  await panel(page, 'Mixer');
  await page.getByRole('switch', { name: 'Limiter เปิดอยู่' }).click();
  const p = await saved(page);
  await page_(page);
  const out = (n: string) => info.outputPath(n);
  await format(page, 'MIDI');
  const mid = readFileSync(await make(page, out, 'm'));
  expect(mid.subarray(0, 4).toString()).toBe('MThd');
  const m = readMidi(mid.buffer.slice(mid.byteOffset, mid.byteOffset + mid.byteLength) as ArrayBuffer);
  expect(m.bpm).toBeCloseTo(120, 2);
  expect(m.tracks.map((t) => [t.name, t.drum])).toEqual(
    expect.arrayContaining([
      ['กลองชุด', true],
      ['เบส', false],
      ['เปียโน', false],
    ]),
  );
  const bass = p.tracks.find((t) => t.name === 'เบส')!.clips[0] as MidiClip;
  const turns = bass.length / (bass.loop?.length ?? bass.length);
  expect(m.tracks.find((t) => t.name === 'เบส')!.notes).toHaveLength(bass.notes.length * turns);
  // stems: one file for every track that is heard, all of the same length, and together they are the mix
  await format(page, 'แยกแทร็ก');
  await bars(page, 1, 2);
  await flip(page, /^เก็บหางเสียง/, false);
  await pick(page, 'Bit Depth', '32 bit float');
  const files = unzipSync(readFileSync(await make(page, out, 's')));
  const names = Object.keys(files);
  expect(names).toEqual(['01 กลองชุด.wav', '02 เบส.wav', '03 เปียโน.wav']);
  const parts = names.map((n, i) => {
    const f = out(`stem${i}.wav`);
    writeFileSync(f, files[n]);
    return f;
  });
  const rate = probe(parts[0]).rate;
  const waves = parts.map((f) => {
    expect(probe(f)).toMatchObject({ codec: 'pcm_f32le', seconds: 4 });
    const x = pcm(f, rate);
    expect(db(rms(x))).toBeGreaterThan(-50);
    return x;
  });
  expect(p.master.effects.filter((e) => e.enabled)).toEqual([]);
  await format(page, 'WAV');
  await pick(page, 'Sample Rate', rate === 48000 ? '48 kHz' : '44.1 kHz');
  await pick(page, 'ความดัง', 'ตามมิกซ์');
  const mix = pcm(await make(page, out, 'mix'), rate);
  let off = 0;
  for (let i = 0; i < mix.length; i++) off = Math.max(off, Math.abs(mix[i] - waves.reduce((s, w) => s + w[i], 0)));
  expect(db(off)).toBeLessThan(-60);
});

test('says why nothing can be exported, and stops when it is cancelled', async ({ page }) => {
  await newSong(page, { name: 'ว่าง' });
  await page_(page);
  const go = page.getByRole('button', { name: /^สร้างไฟล์/ });
  await expect(go).toBeDisabled();
  await expect(page.getByRole('main').getByRole('alert')).toContainText('ยังไม่มีคลิป');
  await format(page, 'MIDI');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('ยังไม่มีโน้ต MIDI');
  await page.getByRole('button', { name: 'กลับไปที่เพลง' }).click();
  await addTrack(page, 'Drum Track', 'Acoustic Studio Kit');
  await newSong(page, { name: 'ยาว', starter: 'วงดนตรี' });
  for (const n of ['กลองชุด', 'เบส', 'กีตาร์', 'เปียโน']) await trackHead(page, n).getByRole('button', { name: 'Mute' }).click();
  await page_(page);
  await format(page, 'MP3');
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Mute');
  await expect(go).toBeDisabled();
  await page.getByRole('button', { name: 'กลับไปที่เพลง' }).click();
  await page.keyboard.press('Control+z');
  await page_(page);
  await go.click();
  await expect(page.getByRole('progressbar', { name: 'ความคืบหน้า' })).toBeVisible();
  await page.getByRole('button', { name: 'ยกเลิก' }).click();
  await expect(go).toBeEnabled();
  await expect(page.getByRole('progressbar', { name: 'ความคืบหน้า' })).toHaveCount(0);
});
