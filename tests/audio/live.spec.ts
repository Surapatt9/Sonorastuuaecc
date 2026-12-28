import { expect, test } from '@playwright/test';
import type { Harness } from './harness';

/** What is timed by the audio clock while playing live: clicks and arpeggios. And the database they are stored in. */
declare const H: Harness;
let server: { url: string; close: () => void };
test.beforeAll(async () => {
  server = await (await import('../../scripts/harness.mjs')).startHarness();
});
test.afterAll(() => server.close());
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto(server.url);
});

test('clicks fall exactly on the tempo, with accents, subdivisions and a first beat of its own', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const SR = 48000;
    const run = async (bpm: number, ts: { beats: number; unit: number }, set: (m: InstanceType<Harness['Metronome']>) => void) => {
      const ctx = new OfflineAudioContext(1, SR * 8, SR);
      const m = new H.Metronome(ctx, ctx.destination);
      set(m);
      m.schedule(0, (8 * bpm) / 60 - 0.2, ts, (b) => (b * 60) / bpm);
      const d = (await ctx.startRendering()).getChannelData(0);
      const on: { at: number; peak: number }[] = [];
      let quiet = SR;
      for (let i = 0; i < d.length; i++) {
        if (Math.abs(d[i]) > 0.002) {
          if (quiet > SR * 0.02) on.push({ at: i / SR, peak: 0 });
          quiet = 0;
          on[on.length - 1].peak = Math.max(on[on.length - 1].peak, Math.abs(d[i]));
        } else quiet++;
      }
      return on;
    };
    return {
      plain: await run(137, { beats: 4, unit: 4 }, () => {}),
      eighths: await run(90, { beats: 6, unit: 8 }, () => {}),
      sub: await run(100, { beats: 3, unit: 4 }, (m) => {
        m.sound = 'tick';
        m.pattern = { subdivision: 2, swing: 0, accents: [] };
      }),
    };
  });
  const beat = 60 / 137;
  r.plain.forEach((c, i) => expect(Math.abs(c.at - i * beat)).toBeLessThan(0.0015));
  expect(r.plain.length).toBeGreaterThan(16);
  expect(r.plain[0].peak).toBeGreaterThan(r.plain[1].peak * 1.5);
  expect(r.plain[4].peak).toBeCloseTo(r.plain[0].peak, 1);
  r.eighths.forEach((c, i) => expect(Math.abs(c.at - i / 3)).toBeLessThan(0.0015));
  r.sub.forEach((c, i) => expect(Math.abs(c.at - i * 0.3)).toBeLessThan(0.0015));
  expect(r.sub[1].peak).toBeLessThan(r.sub[2].peak);
});

test('every click sound is heard and unlike the others', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const out: { id: string; peak: number; zero: number; len: number }[] = [];
    for (const [id] of H.CLICK_SOUNDS) {
      const ctx = new OfflineAudioContext(1, 24000, 48000);
      const m = new H.Metronome(ctx, ctx.destination);
      m.sound = id;
      m.click(0, { level: 0, kind: 'beat' });
      const d = (await ctx.startRendering()).getChannelData(0);
      let peak = 0;
      let zero = 0;
      let e = 0;
      let last = 0;
      for (let i = 1; i < d.length; i++) {
        peak = Math.max(peak, Math.abs(d[i]));
        if (d[i - 1] < 0 !== d[i] < 0 && i < 900) zero++;
        e += d[i] * d[i];
        if (Math.abs(d[i]) > 0.01) last = i;
      }
      out.push({ id, peak, zero, len: last + Math.round(e) });
    }
    return out;
  });
  for (const x of r) expect(x.peak, x.id).toBeGreaterThan(0.08);
  expect(new Set(r.map((x) => `${x.zero}-${Math.round(x.len / 40)}`)).size).toBe(r.length);
});

test('the metronome runs on its own and takes a new tempo without a gap', async ({ page }) => {
  await page.mouse.click(5, 5);
  const r = await page.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    const m = new H.Metronome(ctx, ctx.destination);
    const at: number[] = [];
    const click = m.click.bind(m);
    m.click = (t, c) => {
      at.push(t);
      click(t, c);
    };
    const f = new H.FreeClick(ctx, m, () => 0);
    f.start(240, { beats: 4, unit: 4 });
    await new Promise((x) => setTimeout(x, 1200));
    f.set(480 / 2.5, { beats: 4, unit: 4 });
    const cut = at.length;
    await new Promise((x) => setTimeout(x, 1500));
    // a busy page
    const until = performance.now() + 220;
    while (performance.now() < until);
    await new Promise((x) => setTimeout(x, 500));
    f.stop();
    const n = at.length;
    await new Promise((x) => setTimeout(x, 200));
    return { gaps: at.slice(1).map((t, i) => t - at[i]), cut, silent: at.length === n };
  });
  expect(r.silent).toBe(true);
  r.gaps.slice(0, r.cut - 1).forEach((g) => expect(g).toBeCloseTo(0.25, 4));
  r.gaps.slice(r.cut + 1).forEach((g) => expect(g).toBeCloseTo(60 / 192, 4));
});

test('arpeggios step in time, follow gate and hold, and stop with the keys', async ({ page }) => {
  await page.mouse.click(5, 5);
  const r = await page.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    const run = async (over: object, rolling: boolean, ms = 900) => {
      const got: { pitch: number; at: number; len: number }[] = [];
      let undone = 0;
      const start = ctx.currentTime;
      const a = new H.Arpeggiator(
        { enabled: true, mode: 'up', sync: true, division: '1/16', hz: 8, octaves: 1, gate: 50, swing: 0, hold: false, ...over },
        { now: () => ctx.currentTime, bpm: () => 120, rolling: () => rolling, beatAt: (t) => (t - start) * 2 },
        (pitch, _v, at, len) => {
          got.push({ pitch, at: (at - start) * 2, len });
          const voice = { pitch, startAt: at, endAt: at + len, release: () => {}, kill: () => {} };
          return { voice, undo: () => undone++ };
        },
      );
      await new Promise((x) => setTimeout(x, 90));
      for (const p of [60, 64, 67]) a.press(p, 100);
      await new Promise((x) => setTimeout(x, ms));
      for (const p of [60, 64, 67]) a.lift(p);
      const n = got.length;
      await new Promise((x) => setTimeout(x, 300));
      const after = got.length - n;
      a.stop();
      return { got, undone, after };
    };
    return {
      grid: await run({}, true),
      free: await run({ sync: false, hz: 10, gate: 100 }, false),
      hold: await run({ hold: true }, false, 400),
    };
  });
  const onGrid = r.grid.got.slice(1);
  expect(onGrid.length).toBeGreaterThan(5);
  for (const x of onGrid) expect(Math.abs(x.at / 0.25 - Math.round(x.at / 0.25))).toBeLessThan(0.02);
  expect(r.grid.got[0].len).toBeCloseTo(0.0625, 3);
  expect(r.grid.got.slice(0, 4).map((x) => x.pitch)).toEqual([60, 64, 67, 60]);
  expect(r.grid.after).toBe(0);
  expect(r.grid.undone).toBeLessThanOrEqual(1);
  r.free.got.slice(1).forEach((x, i) => expect((x.at - r.free.got[i].at) / 2).toBeCloseTo(0.1, 3));
  expect(r.hold.after).toBeGreaterThan(1);
});

test('a database written by the first version opens with everything in it and takes songs, setlists and presets', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const p = H.createProject({ name: 'เพลงเก่า' });
    await new Promise<void>((ok, no) => {
      const q = indexedDB.open('sonora-studio', 1);
      q.onupgradeneeded = () => {
        const db = q.result;
        db.createObjectStore('projects', { keyPath: 'id' }).add({ ...p, version: 1 });
        db.createObjectStore('summaries', { keyPath: 'id' }).add({ id: p.id, name: p.name, updatedAt: 1, assets: [] });
        db.createObjectStore('assets', { keyPath: 'id' });
        db.createObjectStore('assetData');
        db.createObjectStore('sessions', { keyPath: 'id' });
        db.createObjectStore('chunks', { keyPath: ['session', 'seq'] });
      };
      q.onsuccess = () => {
        q.result.close();
        ok();
      };
      q.onerror = () => no(q.error);
    });
    const s = await H.openDeviceStorage();
    const song = H.createSong({ title: 'เพลงใหม่' });
    await s.songs.put(song);
    await s.setlists.put(H.createSetlist({ name: 'คืนนี้', items: [{ id: 'i', songId: song.id, note: 'เริ่มเบา' }] }));
    await s.presets.put({
      id: 'x',
      kind: 'sound',
      name: 'ของฉัน',
      category: 'Lead',
      favorite: true,
      createdAt: 1,
      updatedAt: 1,
      data: { presetId: 'pro-saw-lead', params: { cutoff: 1234 } },
    });
    const again = await H.openDeviceStorage();
    const old = await again.projects.get(p.id);
    const list = {
      songs: await again.songs.list(),
      setlists: await again.setlists.list(),
      presets: await again.presets.list(),
    };
    await again.songs.remove(song.id);
    return { old: old?.name, ...list, left: (await again.songs.list()).length };
  });
  expect(r.old).toBe('เพลงเก่า');
  expect(r.songs.map((x) => x.title)).toEqual(['เพลงใหม่']);
  expect(r.setlists[0].items[0].note).toBe('เริ่มเบา');
  expect(r.presets[0]).toMatchObject({ name: 'ของฉัน', favorite: true, data: { params: { cutoff: 1234 } } });
  expect(r.left).toBe(0);
});

test('a short attack that is played live is never lost, even when the note decays to nothing', async ({ page }) => {
  const [lost, all] = await page.evaluate(async () => {
    const ctx = new AudioContext();
    await ctx.resume();
    let lost = 0;
    let all = 0;
    for (let round = 0; round < 60; round++) {
      const list: [ConstantSourceNode, GainNode][] = [];
      for (let i = 0; i < 25; i++) {
        const s = new ConstantSourceNode(ctx);
        const g = new GainNode(ctx, { gain: 0 });
        s.connect(g).connect(ctx.destination);
        new H.Envelope(g.gain, ctx.currentTime, 0.0015, 0.7, 0, 1e-3);
        s.start();
        list.push([s, g]);
        // notes fall anywhere between two blocks of sound
        const until = performance.now() + Math.random() * 1.5;
        while (performance.now() < until);
      }
      await new Promise((r) => setTimeout(r, 25));
      for (const [s, g] of list) {
        all++;
        if (g.gain.value < 0.6e-3) lost++;
        s.stop();
        g.disconnect();
      }
    }
    await ctx.close();
    return [lost, all];
  });
  expect(all).toBe(1500);
  expect(lost).toBe(0);
});
