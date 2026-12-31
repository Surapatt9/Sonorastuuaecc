// Renders a typical phrase with every preset and writes the gain that brings them all to the same loudness.
// Effects that belong to a sound are part of the measurement. Give preset ids to measure only those.
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startHarness } from './harness.mjs';

const only = process.argv.slice(2);
const file = new URL('../src/audio/instruments/preset-trims.json', import.meta.url);
const h = await startHarness();
const browser = await chromium.launch();

/** runs in the page */
async function measure([part, parts, only]) {
  const H = globalThis.H;
  const RATE = 48000;
  const TARGET = { chords: -20, melody: -20, bass: -19, drums: -16.5, fx: -20 };
  const KEYS = ['Piano', 'Electric', 'Organ', 'Keys', 'Synth Keys', 'Cinematic'];
  const CHORDS = new Set([...KEYS, 'Acoustic Guitar', 'Pad', 'Ambient', 'Ensemble', 'เสียงร้อง', 'Electronic']);
  const out = [];
  for (const p of H.PRESETS.filter((p) => !only.length || only.includes(p.id)).filter((_, i) => i % parts === part)) {
    const style =
      p.engine === 'drum'
        ? 'drums'
        : p.category === 'bass' || p.group === 'Bass'
          ? 'bass'
          : p.group === 'FX'
            ? 'fx'
            : (p.category === 'pad' || CHORDS.has(p.group)) && !['pizzicato', 'chip', 'fm-bell', 'synth-lead'].includes(p.id)
              ? 'chords'
              : 'melody';
    const pad = p.category === 'pad';
    const slow = pad || (['Pad', 'Ambient', 'Ensemble', 'เสียงร้อง'].includes(p.group) && p.id !== 'pizzicato') || p.id === 'synth-pad';
    const step = style === 'fx' ? 5 : pad ? 4 : slow ? 2 : 0.5;
    const n = style === 'fx' ? 1 : slow ? 3 : 8;
    const take = async (trim) => {
      const ctx = new OfflineAudioContext(2, RATE * (n * step + 1), RATE);
      await H.loadWorklet(ctx, 'effects');
      await H.loadWorklet(ctx, 'synth');
      const state = H.instrumentFromPreset(p.id);
      const inst = H.createInstrument(ctx, state, false);
      const chain = new H.EffectChain(ctx, false, () => {});
      chain.sync(H.resolveFx(state), 120);
      const gain = ctx.createGain();
      gain.gain.value = 10 ** (trim / 20);
      await inst.ready;
      inst.output.connect(gain).connect(chain.input);
      chain.output.connect(ctx.destination);
      if (style === 'drums') {
        const has = (k) => H.KITS[p.source].pads.some((d) => d.note === k);
        const hat = has(42) ? 42 : 70;
        const sn = has(38) ? 38 : 63;
        for (let i = 0; i < 16; i++) {
          const t = 0.05 + i * 0.25;
          if (i % 4 === 0 || i % 16 === 10) inst.play(36, 112, t, 0.2);
          if (i % 8 === 4) inst.play(sn, 110, t, 0.2);
          inst.play(hat, i % 2 ? 70 : 95, t, 0.2);
        }
      } else {
        const base = style === 'bass' ? p.home + 5 : style === 'fx' ? p.home : Math.min(p.high - 12, p.home + 12);
        const line = style === 'bass' ? [0, 0, 7, 5, 0, 3, 5, 7] : [0, 4, 7, 12, 11, 7, 4, 2];
        for (let i = 0; i < n; i++)
          for (const x of style === 'chords' ? [0, 4, 7].map((k) => k + [0, 5, 7, 0][i % 4]) : style === 'fx' ? [0] : [line[i % 8]])
            inst.play(base + x, 96, 0.05 + i * step, step * 0.92);
      }
      inst.commit?.();
      const a = await ctx.startRendering();
      return H.measureLoudness([a.getChannelData(0), a.getChannelData(1)], RATE);
    };
    // very spiky sounds stay a little quieter so that a single track cannot hit the limiter by itself
    const correction = (m) => Math.min(TARGET[style] - m.integrated, (style === 'drums' ? -0.6 : -3) - m.peakDb);
    let m = await take(0);
    const raw = m;
    let trim = correction(m);
    if (p.fx) {
      // the sound's own effects may not be linear: listen again with the gain in place
      for (let k = 0; k < 2; k++) {
        m = await take(trim);
        trim += correction(m);
      }
    }
    out.push({ id: p.id, style, lufs: raw.integrated, peak: raw.peakDb, trim: Math.round(trim * 10) / 10 });
  }
  return out;
}
const PARTS = 4;
const results = await Promise.all(
  Array.from({ length: PARTS }, async (_, i) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error(e));
    page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
    await page.goto(h.url);
    return page.evaluate(measure, [i, PARTS, only]);
  }),
);
await browser.close();
h.close();
const trims = JSON.parse(await readFile(file, 'utf8'));
for (const r of results.flat()) {
  const before = trims[r.id];
  trims[r.id] = r.trim;
  console.log(
    `${r.id.padEnd(20)} ${r.style.padEnd(7)} ${r.lufs.toFixed(1).padStart(6)} LUFS  peak ${r.peak.toFixed(1).padStart(6)}  trim ${r.trim}${before !== undefined && before !== r.trim ? `  (was ${before})` : ''}`,
  );
}
await writeFile(file, `${JSON.stringify(trims, null, 1)}\n`);
