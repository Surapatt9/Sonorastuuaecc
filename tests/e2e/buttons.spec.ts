import { KEYBOARD_LIBRARY } from '../../src/audio/instruments/keyboardLibrary';
import { PAD_LIBRARY } from '../../src/audio/instruments/padPresets';
import { getPreset } from '../../src/audio/instruments/presets';
import { audit, song } from './audit';
import { addSetlist, addSong, dump, restore } from './band';
import { masteredSong, part, type Part } from './master';
import { clips, expect, home, inStudio, newSong, panel, saved, test, trackHead, type Page } from './studio';

test.describe.configure({ mode: 'parallel' });
const studio = (name: string, scope: string, open: (page: Page) => Promise<void>, except?: RegExp) =>
  test(`studio, ${name}`, async ({ page }) => {
    test.setTimeout(300_000);
    const reset = await song(page);
    await audit(
      page,
      scope,
      async () => {
        await reset();
        await open(page);
      },
      except,
    );
  });
const track = (page: Page, name: string): Promise<void> => trackHead(page, name).click({ position: { x: 90, y: 14 } });
/** a level display that has nothing to forget yet; clicking it is checked with the mixer */
const PEAK = /Peak/;

studio('top bar', 'header', async () => {}, PEAK);
studio(
  'tool bar with a clip chosen',
  '[aria-label="เครื่องมือตัดต่อ"]',
  async (page) => {
    await clips(page).nth(1).click();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');
    await page.keyboard.press('Control+z');
    await clips(page).nth(1).click();
    // the message about the copy made here has to be gone, or the same message again would not be a change
    await expect(page.getByText('คัดลอก 1 คลิป')).toHaveCount(0);
  },
  /รวมคลิป MIDI/,
);
studio(
  'track list and ruler',
  'main',
  async () => {},
  /^button\|(Editor|เครื่องดนตรี|เอฟเฟกต์|Automation|Mixer)$|^button\|คลิป |^(button|tab)\|.*(แผง)/,
);
studio(
  'step sequencer',
  '[role="tabpanel"]',
  async (page) => {
    await track(page, 'กลองชุด');
    await panel(page, 'Editor');
  },
  /ช่อง (?!1$)/,
);
studio('piano roll', '[role="tabpanel"]', async (page) => {
  await track(page, 'เบส');
  await panel(page, 'Editor');
});
studio('audio editor', '[role="tabpanel"]', async (page) => {
  await clips(page).last().click();
  await panel(page, 'Editor');
});
studio('instrument panel', '[role="tabpanel"]', async (page) => {
  await track(page, 'เปียโน');
  await panel(page, 'เครื่องดนตรี');
});
studio('drum kit panel', '[role="tabpanel"]', async (page) => {
  await track(page, 'กลองชุด');
  await panel(page, 'เครื่องดนตรี');
});
studio(
  'microphone panel',
  '[role="tabpanel"]',
  async (page) => {
    await track(page, 'เสียงร้อง');
    await panel(page, 'ไมค์และอินพุต');
  },
  PEAK,
);
studio('effects panel', '[role="tabpanel"]', async (page) => {
  await track(page, 'เสียงร้อง');
  await panel(page, 'เอฟเฟกต์');
});
studio(
  'mixer',
  '[role="tabpanel"]',
  async (page) => {
    await panel(page, 'Mixer');
    await page.keyboard.press('Space');
    await page.waitForTimeout(1200);
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
  },
  PEAK,
);
for (const [name, tab] of [
  ['instruments', 'เครื่องดนตรี'],
  ['patterns', 'แพตเทิร์น'],
  ['sounds', 'เสียง'],
  ['files', 'ไฟล์'],
] as const)
  studio(`side library, ${name}`, 'aside', async (page) => {
    if (!(await page.getByRole('complementary', { name: 'คลังเสียง' }).count())) await page.keyboard.press('5');
    await page.getByRole('complementary', { name: 'คลังเสียง' }).getByRole('radio', { name: tab, exact: true }).click();
  });

test('dashboard without songs', async ({ page }) => {
  await audit(page, 'body', async () => {
    await page.goto('about:blank');
    await home(page);
  });
});
test('dashboard with songs', async ({ page }) => {
  test.setTimeout(120_000);
  for (const n of ['หนึ่ง', 'สอง']) await newSong(page, { name: n, starter: 'บีต' });
  await audit(page, 'main, header', async () => {
    await page.goto('about:blank');
    await home(page);
  });
});
for (const [n, category] of [
  'เปียโนและคีย์บอร์ด',
  'Glass & Crystal Keys',
  'ชุดกลอง',
  'ซินธิไซเซอร์',
  'Synth Pad',
  'จังหวะและคอร์ด',
  'เสียงตัวอย่าง',
  'ไฟล์',
].entries())
  test(`library, ${category}`, async ({ page }) => {
    test.setTimeout(300_000);
    await audit(page, n ? 'main' : 'body', async () => {
      await page.goto('about:blank');
      await page.goto('./#library');
      await page
        .getByRole('navigation', { name: 'หมวดของคลัง' })
        .getByRole('button', { name: new RegExp(`^${category}`) })
        .click();
    });
  });
for (const format of ['MP3', 'WAV', 'FLAC', 'MIDI', 'แยกแทร็ก'])
  test(`export, ${format}`, async ({ page }) => {
    test.setTimeout(120_000);
    await newSong(page, { name: 'ตรวจปุ่ม', starter: 'บีต' });
    const url = page.url().replace('#studio-', '#export-');
    await saved(page);
    await audit(page, 'body', async () => {
      await page.goto('about:blank');
      await page.goto(url);
      await page.getByRole('radio', { name: new RegExp(`^${format}`) }).click();
    });
  });
test('export of a mastered song', async ({ page }) => {
  test.setTimeout(180_000);
  await masteredSong(page);
  const url = page.url().replace('#master-', '#export-');
  await audit(page, 'main', async () => {
    await page.goto('about:blank');
    await page.goto(url);
    await page.getByRole('radio', { name: /^FLAC/ }).click();
    await page.getByRole('radio', { name: 'ตามแพลตฟอร์ม' }).click();
  });
});

/* ---- mastering: what is always in view, and each of the parts beside it ---- */
for (const name of ['EQ', 'Processing', 'Reference', 'ไฟล์ Master'] as Part[])
  test(`mastering, ${name}`, async ({ page }) => {
    test.setTimeout(300_000);
    const reset = await masteredSong(page);
    const open = async (): Promise<void> => {
      await reset();
      const box = await part(page, name);
      if (name === 'Processing') await box.getByRole('button', { name: 'Multiband Compressor', exact: true }).click();
    };
    // the handles are dragged, or moved with the arrow keys: mastering.spec.ts
    await audit(page, name === 'EQ' ? 'body' : '[data-focus]', open, /^button\|ย้าย /);
  });
test('mastering, how it is applied', async ({ page }) => {
  test.setTimeout(120_000);
  const reset = await masteredSong(page);
  for (const way of [/^ใช้กับเพลงนี้/, /^สร้างไฟล์ Master/])
    await audit(page, '[role="dialog"]', async () => {
      await reset();
      await page.getByRole('button', { name: 'Apply', exact: true }).click();
      await page.getByRole('radio', { name: way }).click();
    });
});
test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('mastering', async ({ page }) => {
    test.setTimeout(300_000);
    await audit(page, 'body', await masteredSong(page));
  });
});
for (const [name, open] of [
  ['settings', 'ตั้งค่า'],
  ['shortcuts', 'คีย์ลัด'],
] as const)
  test(`dialog, ${name}`, async ({ page }) => {
    await newSong(page);
    await saved(page);
    const url = page.url();
    await audit(page, '[role="dialog"]', async () => {
      await page.goto('about:blank');
      await page.goto(url);
      await inStudio(page);
      await page.getByRole('button', { name: 'มุมมองและตั้งค่า' }).click();
      await page.getByRole('menuitem', { name: open }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    });
  });

/* ---- the tools and the pages of the band ---- */

studio('automation panel', '[role="tabpanel"]', async (page) => {
  await track(page, 'เปียโน');
  await page.getByRole('tab', { name: 'Automation', exact: true }).click();
});
/** The neck has the same button a hundred times: the first frets of every string stand for the others. The open hi-hat: its middle lies under the closed hi-hat, as on a real one; its edge is played in tools.spec.ts */
const LEAVE = /Hi-Hat Open|เฟรต ([3-9]|1\d) /;
/** Sixty sounds with three buttons each: the first two of a family stand for the others here, and all of them have tests of their own */
const others = [
  ...KEYBOARD_LIBRARY.flatMap((c) => [...c.sounds, ...c.more].slice(2)).map((id) => getPreset(id).name),
  ...PAD_LIBRARY.flatMap((c) => c.sounds.slice(c.id === 'ready' ? 0 : 1)).map((p) => p.name),
];
const SOUNDS = new RegExp(`${LEAVE.source}|\\|(ฟัง |เพิ่ม )?(${others.join('|')})( ในรายการโปรด)?$`);
for (const [name, tool] of [
  ['Virtual Keyboard', /^Virtual Keyboard/],
  ['Pro Synth', /^Pro Synth/],
  ['Synth Pad', /^Synth Pad/],
  ['Virtual Drum', /^Virtual Drum/],
  ['Glass & Crystal Keys', /^Glass/],
  ['Virtual Bass', /^Virtual Bass/],
  ['Virtual Guitar', /^Virtual Guitar/],
  ['Metronome', /^Metronome/],
  ['Tuner', /^Tuner/],
  ['Setlist', /^Setlist/],
] as const)
  studio(
    `${name} as a window`,
    `[aria-label="หน้าต่าง ${name}"]`,
    async (page) => {
      await page.getByRole('button', { name: 'เครื่องมือ', exact: true }).click();
      await page.getByRole('menuitem', { name: tool }).click();
      await expect(page.getByRole('region', { name: `หน้าต่าง ${name}` })).toBeVisible();
    },
    name === 'Virtual Keyboard' || name === 'Synth Pad' ? SOUNDS : LEAVE,
  );
const alone = (title: string, hash: string, scope: string, except: RegExp): void =>
  test(title, async ({ page }) => {
    test.setTimeout(300_000);
    await home(page);
    const keep = await dump(page);
    const settings = await page.evaluate(() => ({ ...localStorage }));
    // sounds and settings of these pages are remembered without a song too
    const reset = async (): Promise<void> => {
      await page.goto('about:blank');
      await page.goto('./licenses.txt');
      await restore(page, keep);
      await page.evaluate((x) => {
        localStorage.clear();
        for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v);
      }, settings);
      await page.goto(`./#${hash}`);
      await expect(page.locator('main')).toBeVisible({ timeout: 15_000 });
    };
    await audit(page, scope, reset, except);
  });
for (const hash of ['keys', 'glass', 'synth', 'pad', 'drums', 'bass', 'guitar', 'metronome', 'tuner'])
  alone(`page #${hash} without a song`, hash, 'body', hash === 'keys' || hash === 'pad' ? SOUNDS : LEAVE);
for (const c of KEYBOARD_LIBRARY) alone(`keyboard library, ${c.label}`, 'keys', `[aria-label="เสียงคีย์บอร์ด ${c.label}"]`, LEAVE);
test('pages of the band, empty', async ({ page }) => {
  test.setTimeout(90_000);
  for (const hash of ['songs', 'setlists'])
    await audit(page, 'body', async () => {
      await page.goto('about:blank');
      await page.goto(`./#${hash}`);
      await expect(
        page
          .getByRole('heading', { level: 1 })
          .or(page.getByRole('heading', { level: 2 }))
          .first(),
      ).toBeVisible({ timeout: 15_000 });
    });
});
for (const name of ['songs', 'setlists', 'song', 'setlist', 'stage'])
  test(`page #${name} with songs and setlists`, async ({ page }) => {
    test.setTimeout(300_000);
    const one = await addSong(page, 'หนึ่ง', { artist: 'วงทดสอบ', from: 'blues' });
    await addSong(page, 'สอง', { from: 'pop' });
    const set = await addSetlist(page, 'ซ้อมวันเสาร์', ['หนึ่ง', 'สอง'], 'Rehearsal');
    await page.waitForTimeout(700);
    const hash = name === 'song' ? `song-${one}` : name === 'setlist' || name === 'stage' ? `${name}-${set}` : name;
    // what a press changes in the lists is put back before the next one that needs a fresh page
    const keep = await dump(page);
    const reset = async (): Promise<void> => {
      await page.goto('about:blank');
      await page.goto('./licenses.txt');
      await restore(page, keep);
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`./#${hash}`);
      await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(400);
    };
    // handles are dragged, or moved with the arrow keys: band.spec.ts
    await audit(page, 'body', reset, /^button\|ย้าย /);
  });
