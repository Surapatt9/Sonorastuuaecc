import { changes, fileEvents, settled, song } from './audit';
import { masteredSong, part } from './master';
import { clips, expect, home, middle, newSong, panel, saved, test, trackHead, type Locator, type Page } from './studio';

/** Every entry of every menu does something: a menu is opened anew for each of its entries, one from each list below it. */
test.describe.configure({ mode: 'parallel' });
interface Entry {
  path: string[];
  name: string;
}

/** the entries of one open menu that can be chosen */
const names = (page: Page, level: number): Promise<{ name: string; more: boolean; on: boolean }[]> =>
  page
    .getByRole('menu')
    .nth(level)
    .evaluate((menu) =>
      [...menu.querySelectorAll('[role^="menuitem"]')]
        .filter((x) => !x.hasAttribute('data-disabled'))
        .map((x) => ({
          name: x.getAttribute('aria-label') ?? x.querySelector('span.flex-1')?.firstChild?.textContent ?? '',
          more: x.getAttribute('aria-haspopup') === 'menu',
          on: x.getAttribute('aria-checked') === 'true',
        })),
    );
async function entry(page: Page, level: number, name: string): Promise<Locator> {
  await page
    .getByRole('menu')
    .nth(level)
    .evaluate((menu, want) => {
      document.querySelectorAll('[data-entry]').forEach((x) => x.removeAttribute('data-entry'));
      [...menu.querySelectorAll('[role^="menuitem"]')]
        .find((x) => (x.getAttribute('aria-label') ?? x.querySelector('span.flex-1')?.firstChild?.textContent) === want)
        ?.setAttribute('data-entry', '');
    }, name);
  return page.locator('[data-entry]');
}
async function walk(page: Page, open: () => Promise<void>): Promise<Entry[]> {
  const out: Entry[] = [];
  const visit = async (path: string[]): Promise<void> => {
    const level = path.length;
    const here = (await names(page, level)).filter((x) => x.name);
    // a list of sounds or colours: the first one that is not chosen stands for all of them, they share one function
    for (const x of level ? [here.find((y) => !y.on && !y.more), ...here.filter((y) => y.more)] : here) {
      if (!x) continue;
      if (!x.more) {
        out.push({ path, name: x.name });
        continue;
      }
      await go(page, open, [...path, x.name]);
      await visit([...path, x.name]);
      await go(page, open, path);
    }
  };
  await go(page, open, []);
  await visit([]);
  await page.keyboard.press('Escape');
  return out;
}
async function closed(page: Page): Promise<void> {
  for (let i = 0; i < 4 && (await page.getByRole('menu').count()); i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(80);
  }
}
/** opens the menu and the lists on the way */
async function go(page: Page, open: () => Promise<void>, path: string[]): Promise<void> {
  await closed(page);
  await open();
  await expect(page.getByRole('menu').first()).toBeVisible();
  for (const [i, x] of path.entries()) {
    await (await entry(page, i, x)).hover();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('menu')).toHaveCount(i + 2);
  }
}
async function check(page: Page, reset: () => Promise<void>, open: () => Promise<void>): Promise<void> {
  await reset();
  const all = await walk(page, open);
  expect(all.length, 'entries').toBeGreaterThan(0);
  const files = fileEvents(page);
  const dead: string[] = [];
  for (const e of all) {
    await reset();
    await settled(page);
    const what = [...e.path, e.name].join(' › ');
    // opened and closed once without choosing anything, so that what opening does by itself is not taken for an effect
    await go(page, open, []);
    await closed(page);
    await page.waitForTimeout(60);
    const did = await changes(page, files, async () => {
      await go(page, open, e.path);
      await (await entry(page, e.path.length, e.name)).click();
      await expect(page.getByRole('menu')).toHaveCount(0);
      await page.waitForTimeout(60);
    });
    if (!did) dead.push(what);
  }
  expect(dead, 'chosen, and nothing happened').toEqual([]);
  console.log(`${all.length} entries: ${all.map((e) => [...e.path, e.name].join(' › ')).join(', ')}`);
}

const track = (page: Page, name: string): Promise<void> => trackHead(page, name).click({ position: { x: 90, y: 14 } });
const right = async (page: Page, target: Locator, dx = 0, dy = 0): Promise<void> => {
  const { x, y } = await middle(target);
  await page.mouse.click(x + dx, y + dy, { button: 'right' });
};
const studio = (name: string, before: (page: Page) => Promise<unknown>, open: (page: Page) => Promise<void>) =>
  test(`studio, ${name}`, async ({ page }) => {
    test.setTimeout(150_000);
    const reset = await song(page);
    await check(
      page,
      async () => {
        await reset();
        await before(page);
      },
      () => open(page),
    );
  });
const nothing = async (): Promise<void> => {};

studio('project', nothing, (page) => page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click());
studio('add a track', nothing, (page) => page.getByRole('button', { name: 'เพิ่มแทร็ก' }).click());
for (const t of ['กลองชุด', 'เปียโน', 'เสียงร้อง'])
  studio(
    `track ${t}`,
    async (page) => {
      await trackHead(page, 'เบส').getByRole('button', { name: /^Solo/ }).click();
      await trackHead(page, 'เบส').getByRole('button', { name: /^Mute/ }).click();
    },
    (page) =>
      trackHead(page, t)
        .getByRole('button', { name: `เมนูของ ${t}` })
        .click(),
  );
for (const [name, n] of [
  ['beat', 0],
  ['notes', 1],
  ['audio', 4],
] as const)
  studio(
    `clip with ${name}`,
    async (page) => {
      await page.keyboard.press('Home');
      await page.keyboard.press('ArrowRight');
    },
    (page) => right(page, clips(page).nth(n)),
  );
studio(
  'all clips',
  async (page) => {
    await clips(page).first().click();
    await page.keyboard.press('Control+a');
  },
  (page) => right(page, clips(page).first()),
);
studio(
  'empty place on the timeline',
  async (page) => {
    await clips(page).first().click();
    await page.keyboard.press('Control+c');
    await page.keyboard.press('l');
  },
  async (page) => {
    const b = (await page.locator('[data-lane]').nth(4).boundingBox())!;
    await page.mouse.click(b.x + 200, b.y + b.height / 2, { button: 'right' });
  },
);
studio(
  'ruler',
  async (page) => {
    await page.keyboard.press('l');
  },
  (page) => right(page, page.locator('[data-tip^="คลิกหรือลากเพื่อย้ายตำแหน่งเล่น"]')),
);
studio('marker', nothing, (page) => right(page, page.getByRole('button', { name: /ท่อน 1/ }).first()));
studio(
  'effects to add',
  async (page) => {
    await track(page, 'เสียงร้อง');
    await panel(page, 'เอฟเฟกต์');
  },
  async (page) => {
    await (await panel(page, 'เอฟเฟกต์')).getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).first().click();
  },
);
studio(
  'one effect',
  async (page) => {
    await track(page, 'เสียงร้อง');
    const fx = await panel(page, 'เอฟเฟกต์');
    await fx.getByRole('slider').first().press('ArrowUp');
  },
  async (page) => {
    await (
      await panel(page, 'เอฟเฟกต์')
    )
      .getByRole('button', { name: /^เมนูของ/ })
      .first()
      .click();
  },
);
studio(
  'mixer strip',
  async (page) => {
    await panel(page, 'Mixer');
  },
  (page) => right(page, page.getByRole('group', { name: 'ช่อง กลองชุด' }), 0, 20),
);
studio(
  'mixer effects',
  async (page) => {
    await panel(page, 'Mixer');
  },
  (page) => page.getByRole('group', { name: 'ช่อง กลองชุด' }).getByRole('button', { name: 'เพิ่มเอฟเฟกต์' }).click(),
);
studio(
  'row of drum steps',
  async (page) => {
    await track(page, 'กลองชุด');
    await panel(page, 'Editor');
  },
  async (page) => {
    await (
      await panel(page, 'Editor')
    )
      .getByRole('button', { name: /^เติมจังหวะ/ })
      .nth(1)
      .click();
  },
);
studio(
  'ready-made beats',
  async (page) => {
    await track(page, 'กลองชุด');
    await panel(page, 'Editor');
  },
  async (page) => {
    await (await panel(page, 'Editor')).getByRole('button', { name: 'แพตเทิร์นสำเร็จรูป' }).click();
  },
);
const roll = async (page: Page): Promise<Locator> => {
  await track(page, 'เบส');
  return (await panel(page, 'Editor')).getByRole('application');
};
studio(
  'piano roll, chosen notes',
  async (page) => {
    const r = await roll(page);
    await r.click({ position: { x: 5, y: 5 }, modifiers: ['Shift'] }).catch(() => {});
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+c');
  },
  async (page) => right(page, (await panel(page, 'Editor')).getByRole('application'), 0, -40),
);
studio(
  'piano roll, nothing chosen',
  async (page) => {
    await roll(page);
  },
  async (page) => right(page, (await panel(page, 'Editor')).getByRole('application'), 0, -40),
);
studio(
  'file',
  async (page) => {
    if (!(await page.getByRole('complementary', { name: 'คลังเสียง' }).count())) await page.keyboard.press('5');
    await page.getByRole('complementary', { name: 'คลังเสียง' }).getByRole('radio', { name: 'ไฟล์', exact: true }).click();
  },
  (page) =>
    page
      .getByRole('complementary', { name: 'คลังเสียง' })
      .getByRole('button', { name: /^เมนูของ/ })
      .first()
      .click(),
);
for (const [name, n] of [
  ['last song', 0],
  ['older song', 1],
] as const)
  test(`dashboard, ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    for (const x of ['หนึ่ง', 'สอง']) {
      await newSong(page, { name: x, starter: 'บีต' });
      await saved(page);
    }
    await check(
      page,
      async () => {
        await page.goto('about:blank');
        await home(page);
        await expect(
          page
            .getByRole('main')
            .getByRole('button', { name: /^เมนูของ/ })
            .nth(n),
        ).toBeVisible();
      },
      () =>
        page
          .getByRole('main')
          .getByRole('button', { name: /^เมนูของ/ })
          .nth(n)
          .click(),
    );
  });

for (const [name, where, button] of [
  ['page', 'EQ', 'เมนู Mastering'],
  ['reference', 'Reference', 'จัดการเพลงอ้างอิง'],
  ['finished file', 'ไฟล์ Master', /^เมนูของ/],
] as const)
  test(`mastering, ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    const reset = await masteredSong(page);
    await check(
      page,
      async () => {
        await reset();
        await part(page, where);
      },
      () => page.getByRole('button', { name: button }).click(),
    );
  });

test.describe('phone', () => {
  const W = 390;
  const H = 844;
  test.use({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true });
  test('a list below a menu opens in its place, on the screen and large enough for a finger', async ({ page }) => {
    await newSong(page);
    const menu = page.getByRole('menu');
    const row = (name: string | RegExp): Locator => menu.getByRole('menuitem', { name, exact: typeof name === 'string' });
    /** the names of the lists below the open one, once it is known to be all there */
    const seen = async (what: string): Promise<string[]> => {
      await expect(menu, what).toHaveCount(1);
      await expect(async () => {
        const b = (await menu.boundingBox())!;
        expect(Math.min(b.x, b.y, W - b.x - b.width, H - b.y - b.height), `${what}: room to the edge of the screen`).toBeGreaterThanOrEqual(
          0,
        );
      }).toPass({ timeout: 3000 });
      expect(await menu.evaluate((m) => m.scrollTop), `${what}: begins at its top`).toBe(0);
      const rows = await menu.evaluate((m) =>
        [...m.querySelectorAll<HTMLElement>('[role^="menuitem"]')].map((x) => ({
          name: x.querySelector('span.flex-1')?.firstChild?.textContent ?? '',
          more: x.getAttribute('aria-haspopup') === 'menu',
          h: x.offsetHeight,
        })),
      );
      expect(Math.min(...rows.map((r) => r.h)), `${what}: height of a row`).toBeGreaterThanOrEqual(40);
      return rows.filter((r) => r.more).map((r) => r.name);
    };
    const add = page.getByRole('button', { name: 'แทร็ก', exact: true }).first();
    await add.tap();
    const kinds = await seen('add a track');
    expect(kinds).toContain('Keyboard Track');
    for (const kind of kinds) {
      await row(new RegExp(`^${kind}`)).tap();
      for (const group of await seen(kind)) {
        await row(group).tap();
        await seen(`${kind} › ${group}`);
        await row(group).first().tap();
        await expect(row(kind)).toBeVisible();
      }
      await row(kind).tap();
      await expect(row(new RegExp(`^${kind}`))).toBeVisible();
    }
    await row(/^Keyboard Track/).tap();
    await row('Organ').tap();
    await row('Jazz Organ').tap();
    await expect(menu).toHaveCount(0);
    expect((await saved(page)).tracks.at(-1)!.instrument!.presetId).toBe('jazz-organ');
    // the same in the menu of the track, which a long press opens
    await page.getByRole('button', { name: 'แทร็ก', exact: true }).last().tap();
    await right(page, trackHead(page, 'Jazz Organ'));
    await row('เปลี่ยนเสียง').tap();
    await seen('change the sound');
    await row('Glass & Crystal Keys').tap();
    await seen('change the sound › Glass & Crystal Keys');
    await menu.getByRole('menuitemcheckbox').first().tap();
    await expect(menu).toHaveCount(0);
    expect((await saved(page)).tracks.at(-1)!.instrument!.presetId).not.toBe('jazz-organ');
  });
  test('whatever a button of the studio opens is on the screen', async ({ page }) => {
    test.setTimeout(120_000);
    await newSong(page, { starter: 'บีต' });
    const buttons = page.locator('button[aria-haspopup]:visible');
    const opened = page.locator('[role="menu"], [role="dialog"], [role="listbox"]');
    const off: string[] = [];
    let n = 0;
    for (const tab of ['แทร็ก', 'Editor', 'เล่น', 'เอฟเฟกต์', 'Mixer', 'Auto']) {
      await page.getByRole('navigation').getByRole('button', { name: tab, exact: true }).tap();
      await page.waitForTimeout(300);
      for (let i = 0; i < (await buttons.count()); i++) {
        const name = await buttons.nth(i).evaluate((b) => b.getAttribute('aria-label') ?? b.textContent);
        await buttons.nth(i).tap();
        await expect(opened.first(), `${tab}: ${name}`).toBeVisible();
        await page.waitForTimeout(150);
        for (const l of await opened.all()) {
          const b = (await l.boundingBox())!;
          if (Math.min(b.x, b.y, W - b.x - b.width, H - b.y - b.height) < -1) off.push(`${tab}: ${name}`);
        }
        await page.keyboard.press('Escape');
        await expect(opened).toHaveCount(0);
        n++;
      }
    }
    expect(n).toBeGreaterThan(20);
    expect(off).toEqual([]);
  });
});
