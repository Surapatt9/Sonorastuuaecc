import { describe, expect, it } from 'vitest';
import { drawnNotes, extrasOf, GEAR, gearPad, isOn, kitOf, plainGear, withGear } from '@/audio/instruments/gear';
import { KITS } from '@/audio/instruments/kits';
import manifest from '@/audio/instruments/sample-manifest.json';
import { kept } from '@/studio/actions/tracks';
import { padKeyMap, PIECES, typedPad } from '@/studio/padKeys';
import { onFloor, PLATES, SHAPES } from '@/views/tools/drumShapes';

const all = Object.fromEntries([...GEAR.map((x) => [x.id, true]), ...PIECES.map((x) => [x.id, true])]) as Record<string, boolean>;

describe('cymbals and percussion on a drum set', () => {
  it('has a recording, a drawing and a note of its own for everything, in every kit', () => {
    const names = new Set(
      Object.entries(manifest).flatMap(([k, s]) => (k.startsWith('drums') ? s.zones.map((z) => (z as { n?: string }).n) : [])),
    );
    for (const { id, pad } of GEAR) {
      expect(names.has((pad.source as { sprite: string }).sprite), id).toBe(true);
      expect(id in PLATES || id in SHAPES || onFloor(id), id).toBe(true);
    }
    for (const id of Object.keys(KITS)) {
      const { pads } = kitOf(id, all);
      expect(new Set(pads.map((p) => p.note)).size, id).toBe(pads.length);
      const notes = GEAR.map((g) => gearPad(id, g.id)!.note);
      expect(new Set(notes).size, id).toBe(GEAR.length);
      expect(pads.slice(0, KITS[id].pads.length), id).toEqual(KITS[id].pads);
    }
  });
  it('leaves a kit alone until something is added', () => {
    expect(kitOf('kit-studio')).toBe(KITS['kit-studio']);
    expect(kitOf('kit-studio', {})).toBe(KITS['kit-studio']);
    const gear = { taiko: true };
    expect(kitOf('kit-studio', gear)).toBe(kitOf('kit-studio', { ...gear }));
    const before = padKeyMap(KITS['kit-studio'], {});
    const after = padKeyMap(kitOf('kit-studio', { taiko: true, crash: false }), {});
    for (const [n, k] of before) expect(after.get(n)).toBe(k);
    expect(after.get(87)).toBeTruthy();
  });
  it('adds, takes away and goes back to the plain set', () => {
    const k = 'kit-studio';
    let g = withGear(k, undefined, 'taiko', true, 'full');
    expect(extrasOf(k, g, 'full').map((x) => x.id)).toEqual(['taiko']);
    g = withGear(k, g, 'crash', false, 'full');
    expect(isOn(k, g, 'crash', 'full')).toBe(false);
    expect(drawnNotes(k, g, 'full').has(49)).toBe(false);
    const key = padKeyMap(kitOf(k, g), {}).get(49)!;
    expect(typedPad(kitOf(k, g), key)).toBeNull();
    expect(withGear(k, g, 'crash', true, 'full')).toEqual({ taiko: true });
    // what was taken off keeps its name for the notes that were recorded with it
    const off = withGear(k, g, 'taiko', false, 'full');
    expect(kitOf(k, off).pads.find((p) => p.note === 87)).toMatchObject({ name: 'Taiko', off: true });
    expect(plainGear(k, g)).toEqual({ taiko: false });
    expect(plainGear(k, { crash: false, cowbell: true })).toEqual({});
  });
  it('draws on a small screen what it has no place for by itself', () => {
    expect(isOn('kit-studio', undefined, 'splash', 'full')).toBe(true);
    expect(isOn('kit-studio', undefined, 'splash', 'small')).toBe(false);
    const g = withGear('kit-studio', undefined, 'splash', true, 'small');
    expect(extrasOf('kit-studio', g, 'small').map((x) => x.pad.note)).toEqual([55]);
    expect(extrasOf('kit-studio', g, 'full')).toEqual([]);
    expect(withGear('kit-studio', g, 'splash', false, 'small')).toEqual({});
  });
  it('stays on the set when another kit is chosen, and not on a piano', () => {
    const s = { presetId: 'kit-studio', params: {}, gear: { taiko: true } };
    expect(kept(s, 'kit-rock')).toEqual({ gear: { taiko: true } });
    expect(kept(s, 'grand-piano')).toEqual({});
  });
  it('gives the percussion set the cymbals of the studio kit, and uses what a kit has already', () => {
    expect(gearPad('kit-perc', 'crash')).toMatchObject({ note: 49, home: 'kit-studio:49' });
    expect(gearPad('kit-808', 'cowbell')).toBe(KITS['kit-808'].pads.find((p) => p.name === 'Cowbell'));
    expect(gearPad('kit-jazz', 'clap')!.note).not.toBe(39);
    expect(gearPad('kit-studio', 'nothing')).toBeUndefined();
  });
});
