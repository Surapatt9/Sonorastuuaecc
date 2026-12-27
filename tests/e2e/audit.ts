import { clips, expect, inStudio, newSong, saved, type Locator, type Page, type Project } from './studio';
import { voiceFile } from './voice';

/**
 * No button without a function: everything that can be pressed is pressed on every screen, and something has to change
 * on the page, in its settings or in its address, or a file or a file dialog has to appear.
 */
const PRESS = 'button, a[href], [role="button"], [role="switch"], [role="radio"], [role="tab"]';

/** marks everything in this part of the page that can be pressed now; the same names are numbered */
export const list = (page: Page, scope: string): Promise<string[]> =>
  page.evaluate(
    ([where, press]) => {
      const seen = new Map<string, number>();
      const done = new Set<HTMLElement>();
      const out: string[] = [];
      for (const root of document.querySelectorAll<HTMLElement>(where))
        for (const el of root.querySelectorAll<HTMLElement>(press)) {
          if (done.has(el)) continue;
          done.add(el);
          const b = el.getBoundingClientRect();
          const s = getComputedStyle(el);
          if (
            !b.width ||
            !b.height ||
            s.visibility === 'hidden' ||
            (el as HTMLButtonElement).disabled ||
            el.closest('fieldset:disabled') ||
            el.getAttribute('aria-disabled') === 'true'
          )
            continue;
          // a link to the page that is open already
          if (el.getAttribute('aria-current') === 'page') continue;
          const role = el.getAttribute('role') ?? el.tagName.toLowerCase();
          const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
          const id = `${role}|${name}`;
          const n = seen.get(id) ?? 0;
          seen.set(id, n + 1);
          el.dataset.audit = `${id}|${n}`;
          out.push(el.dataset.audit);
        }
      return out;
    },
    [scope, PRESS] as const,
  );

/** everything that can be seen or is remembered, without the tooltip and the marks of this test */
export const state = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const c = document.body.cloneNode(true) as HTMLElement;
    c.querySelectorAll('[role="tooltip"], script, next-route-announcer').forEach((n) => n.remove());
    for (const a of ['data-audit', 'data-peer', 'data-self']) c.querySelectorAll(`[${a}]`).forEach((n) => n.removeAttribute(a));
    const values = [...document.querySelectorAll<HTMLInputElement>('input, select')].map((i) => i.value).join('|');
    let h = 7;
    const t = c.innerHTML + values + JSON.stringify(localStorage) + location.href;
    for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
    return `${h}.${t.length}`;
  });
export const settled = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => !document.querySelector('.animate-spin'), null, { timeout: 20_000 }).catch(() => {});

/** files that were offered and file dialogs that were opened */
export function fileEvents(page: Page): () => number {
  let n = 0;
  page.on('download', () => {
    n++;
  });
  page.on('filechooser', () => {
    n++;
  });
  return () => n;
}
export async function changes(page: Page, files: () => number, act: () => Promise<void>, ms = 1200): Promise<boolean> {
  const was = await state(page);
  const f = files();
  await act();
  for (let t = 0; t < ms; t += 50) {
    if (files() > f || (await state(page)) !== was) return true;
    await page.waitForTimeout(50);
  }
  return false;
}

/** keys and chords do something only for as long as they are held */
async function whileHeld(page: Page, files: () => number, el: Locator, at: { x: number; y: number }): Promise<boolean> {
  await el.hover({ position: at, timeout: 2000 });
  const shown = await changes(page, files, () => page.mouse.down(), 400);
  await page.mouse.up();
  await page.waitForTimeout(60);
  return shown;
}

/** what is chosen already has nothing left to do: choose its neighbour, then it has to come back */
async function comesBack(page: Page, scope: string, el: Locator, files: () => number): Promise<boolean> {
  const there = await el.evaluate((node) => {
    document.querySelectorAll('[data-peer], [data-self]').forEach((x) => {
      x.removeAttribute('data-peer');
      x.removeAttribute('data-self');
    });
    node.setAttribute('data-self', '');
    const on = ['aria-pressed', 'aria-selected', 'aria-checked', 'aria-current'].find((a) => node.getAttribute(a) === 'true');
    if (!on) return false;
    for (let up = node.parentElement; up && up !== document.body; up = up.parentElement) {
      const peer = [...up.querySelectorAll<HTMLButtonElement>(node.tagName)].find(
        (x) =>
          x !== node &&
          !x.disabled &&
          x.getAttribute('role') === node.getAttribute('role') &&
          (on === 'aria-current' ? !x.hasAttribute(on) : x.getAttribute(on) === 'false'),
      );
      if (peer) {
        peer.setAttribute('data-peer', '');
        return true;
      }
    }
    return false;
  });
  if (!there) return false;
  await page.locator('[data-peer]').click({ timeout: 2000 });
  await page.waitForTimeout(120);
  await settled(page);
  // the neighbour may have brought another tool bar with the same buttons in it
  await list(page, scope);
  // its name may say something else while the neighbour is chosen
  const self = page.locator('[data-self]');
  const again = (await self.count()) === 1 ? self : el;
  return changes(page, files, () => again.click({ timeout: 2000 }));
}

export async function audit(page: Page, scope: string, reset: () => Promise<void>, except: RegExp = /^$/): Promise<void> {
  const fresh = async (): Promise<void> => {
    await reset();
    await expect.poll(async () => (await list(page, scope)).length, 'buttons on this screen').toBeGreaterThan(0);
    await settled(page);
  };
  await fresh();
  const all = await list(page, scope);
  const dead: string[] = [];
  const gone: string[] = [];
  const files = fileEvents(page);
  const before = page.url();
  const find = async (el: Locator): Promise<boolean> => {
    await list(page, scope);
    return (await el.count()) === 1;
  };
  /** true when something happened, false when nothing did; throws when it cannot be pressed */
  const press = async (el: Locator): Promise<boolean> => {
    await settled(page);
    await el.scrollIntoViewIfNeeded({ timeout: 1500 });
    const b = (await el.boundingBox({ timeout: 1500 }))!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(30);
    const position = { x: Math.min(b.width / 2, 40), y: b.height / 2 };
    return (
      (await changes(page, files, () => el.click({ position, timeout: 2000 }))) ||
      (await comesBack(page, scope, el, files)) ||
      (await whileHeld(page, files, el, position)) ||
      (await changes(page, files, () => el.dblclick({ position, timeout: 2000 }), 300))
    );
  };
  for (const key of all) {
    if (except.test(key.slice(0, key.lastIndexOf('|')))) continue;
    const el = page.locator(`[data-audit="${key.replace(/"/g, '\\"')}"]`);
    let result: boolean | string = 'missing';
    for (let attempt = 0; attempt < 2 && typeof result === 'string'; attempt++) {
      if (attempt || page.url() !== before || !(await find(el))) {
        await fresh();
        if (!(await find(el))) continue;
      }
      try {
        result = await press(el);
      } catch (e) {
        result = String(e).split('\n').slice(0, 8).join(' ').replace(/\s+/g, ' ').slice(0, 300);
      }
    }
    if (result === false) dead.push(key);
    else if (typeof result === 'string') gone.push(`${key}: ${result}`);
    if (await page.locator('[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]').count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(140);
    } else if (await page.locator('input:focus').count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(60);
    }
    if (await page.getByRole('button', { name: /^(หยุดชั่วคราว|หยุดบันทึก)$/ }).count()) await fresh();
  }
  expect(dead, 'pressed, and nothing happened').toEqual([]);
  expect(gone, 'could not be pressed').toEqual([]);
}

/** a song with something of everything in it; the function puts it back as it was */
export async function song(page: Page): Promise<() => Promise<void>> {
  await newSong(page, { name: 'ตรวจปุ่ม', starter: 'วงดนตรี' });
  await page.getByRole('button', { name: 'เมนูโปรเจกต์' }).click();
  const [f] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: 'นำเข้าไฟล์เสียงหรือ MIDI' }).click()]);
  await f.setFiles(voiceFile());
  await expect(clips(page)).toHaveCount(5);
  await page.keyboard.press('m');
  await page.getByRole('button', { name: 'เพิ่ม BPM' }).click();
  const p = await saved(page);
  const settings = await page.evaluate(() => ({ ...localStorage }));
  const address = page.url();
  return async () => {
    // a plain text file of the same site: the app is closed, its storage can be reached
    await page.goto(address.replace(/#.*/, 'licenses.txt'));
    await page.evaluate(
      ([project, s]) =>
        new Promise<void>((ok, no) => {
          localStorage.clear();
          for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
          const r = indexedDB.open('sonora-studio');
          r.onsuccess = () => {
            const t = r.result.transaction('projects', 'readwrite');
            t.objectStore('projects').put(project);
            t.oncomplete = () => {
              r.result.close();
              ok();
            };
            t.onerror = () => no(t.error);
          };
        }),
      [p, settings] as [Project, Record<string, string>],
    );
    await page.goto(address);
    await inStudio(page);
    await expect(clips(page)).toHaveCount(5);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
  };
}
