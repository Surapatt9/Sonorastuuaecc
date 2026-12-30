import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KEYBOARD_LIBRARY, familyOf } from '@/audio/instruments/keyboardLibrary';
import { controlTarget, KEY_CONTROLS, MORE_CONTROLS } from '@/audio/instruments/keyControls';
import { ENGINE_PARAMS, getPreset, KEYBOARD_SOUNDS, presetTrim, PRESETS } from '@/audio/instruments/presets';
import manifest from '@/audio/instruments/sample-manifest.json';
import { keyWidth, KEY_SIZES, nextKeySize, whiteAt, whiteIndex } from '@/model/keyboard';

describe('the keyboard library', () => {
  const all = KEYBOARD_LIBRARY.flatMap((c) => [...c.sounds, ...c.more]);
  it('has 49 sounds in six families, each once, each a preset with a name, a text and a level of its own', () => {
    expect(KEYBOARD_LIBRARY.map((c) => c.sounds.length)).toEqual([8, 6, 7, 10, 8, 10]);
    expect(new Set(all).size).toBe(all.length);
    expect([...KEYBOARD_SOUNDS].sort()).toEqual([...all].sort());
    const presets = all.map((id) => {
      const p = getPreset(id);
      expect(p.id, id).toBe(id);
      expect(p.about, id).toBeTruthy();
      expect(presetTrim(id), `${id} has no measured level`).not.toBe(0);
      expect(familyOf(id), id).toBeTruthy();
      return p;
    });
    expect(new Set(presets.map((p) => p.name)).size, 'no name twice').toBe(all.length);
    expect(new Set(presets.map((p) => p.about)).size, 'no text twice').toBe(all.length);
  });
  it('plays every recording from a file that is there, and no two keyboards from the same settings', () => {
    const sets = manifest as Record<string, { file: string }>;
    const made = new Map<string, string>();
    for (const id of all) {
      const p = getPreset(id);
      if (p.engine === 'sampler') {
        expect(sets[p.source as string], id).toBeTruthy();
        expect(existsSync(`public/samples/${sets[p.source as string].file}`), id).toBe(true);
      }
      const recipe = JSON.stringify([p.engine, p.source, p.params, p.fx]);
      expect(made.get(recipe), id).toBeUndefined();
      made.set(recipe, id);
    }
  });
  it('gives each of the thirteen controls something to turn in every engine', () => {
    expect(KEY_CONTROLS).toHaveLength(13);
    for (const id of all) {
      const p = getPreset(id);
      const has = new Set(ENGINE_PARAMS[p.engine].map((d) => d.key));
      const targets = KEY_CONTROLS.map((c) => {
        const t = controlTarget(p, c.id);
        if ('param' in t) expect(has.has(t.param), `${id}: ${c.id} → ${t.param}`).toBe(true);
        return 'param' in t ? t.param : `fx ${t.fx}`;
      });
      expect(new Set(targets).size, `${id}: two knobs for the same thing`).toBe(13);
      for (const k of MORE_CONTROLS[p.engine]) {
        expect(has.has(k), `${p.engine}: ${k}`).toBe(true);
        expect(targets, `${p.engine}: ${k} is there twice`).not.toContain(k);
      }
    }
  });
  it('names a sound once in the whole studio', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
  });
});

describe('the keys on the screen', () => {
  it('counts white keys, and puts a black one with the white one at its left', () => {
    for (const p of [21, 60, 62, 64, 65, 67, 69, 71, 72, 108]) expect(whiteAt(whiteIndex(p)), String(p)).toBe(p);
    expect(whiteIndex(61)).toBe(whiteIndex(60));
    expect(whiteIndex(108) - whiteIndex(21) + 1).toBe(52);
  });
  it('is as wide as chosen, but never leaves room that it could fill', () => {
    expect(keyWidth(390, 52)).toBe(34);
    expect(keyWidth(1200, 52)).toBe(26);
    expect(keyWidth(1200, 52, 48)).toBe(48);
    expect(keyWidth(2600, 52)).toBe(50);
    expect(keyWidth(1200, 15), 'few keys do not become doors').toBe(64);
    expect(keyWidth(0, 0)).toBeGreaterThan(0);
  });
  it('goes up and down one size at a time, and stops where nothing changes any more', () => {
    let size: number | null = keyWidth(1000, 52);
    const seen: number[] = [];
    while ((size = nextKeySize(size, 1, 1000, 52)) !== null) seen.push(size);
    expect(seen.at(-1)).toBe(KEY_SIZES.at(-1));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    size = 80;
    const back: number[] = [];
    while ((size = nextKeySize(size, -1, 1000, 52)) !== null) back.push(size);
    // 52 keys fill 1000 px with 19 px each
    expect(back.at(-1)).toBe(18);
    expect(nextKeySize(keyWidth(3000, 52), -1, 3000, 52)).toBeNull();
  });
});
