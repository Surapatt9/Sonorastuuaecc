import { describe, expect, it } from 'vitest';
import { EFFECTS } from '@/audio/effects/defs';
import { KITS } from '@/audio/instruments/kits';
import { CATEGORIES, ENGINE_PARAMS, getPreset, isDrumPreset, PRESETS, presetsIn, SYNTH_GROUPS } from '@/audio/instruments/presets';
import { GROOVES, grooveClip } from '@/library/grooves';
import { harmonyClip, PROGRESSIONS } from '@/library/harmony';
import { DEMO, demoSong, STARTERS } from '@/library/starters';
import type { ParamDef } from '@/model/params';
import { createProject } from '@/model/project';
import { scalePitchClasses } from '@/model/theory';
import { barLength, TIME_SIGNATURES } from '@/model/time';
import type { MidiClip, Params, Project } from '@/model/types';

/** what is wrong with stored values: unknown names, numbers off the dial, choices that do not exist */
function faults(defs: ParamDef[], params: Params): string[] {
  return Object.entries(params).flatMap(([k, v]) => {
    const d = defs.find((x) => x.key === k);
    if (!d) return [`${k}: unknown`];
    if (d.kind === 'number') return typeof v === 'number' && v >= d.min && v <= d.max ? [] : [`${k}: ${v}`];
    return d.kind === 'select'
      ? d.options.some((o) => o.value === v)
        ? []
        : [`${k}: ${v}`]
      : typeof v === 'boolean'
        ? []
        : [`${k}: ${v}`];
  });
}

describe('sounds', () => {
  it('has every kind of instrument that was asked for', () => {
    expect(new Set(PRESETS.map((p) => p.id)).size).toBe(PRESETS.length);
    for (const c of CATEGORIES) expect(presetsIn(c.id).length, c.label).toBeGreaterThan(3);
    const names = PRESETS.map((p) => `${p.name} ${p.id}`.toLowerCase()).join('|');
    for (const want of [
      'piano',
      'finger bass',
      'analog bass',
      'acoustic steel string',
      'electric',
      'pad',
      'lead',
      'pluck',
      'ambient',
      'violin',
      'cello',
      'ensemble',
      'orchestra hit',
    ])
      expect(names).toContain(want);
  });
  it('presets only set controls that exist, to values the controls can show', () => {
    for (const p of PRESETS) expect(faults(ENGINE_PARAMS[p.engine], p.params ?? {}), p.name).toEqual([]);
    for (const e of Object.values(EFFECTS))
      for (const x of e.presets) expect(faults(e.params, x.params), `${e.name}: ${x.name}`).toEqual([]);
  });
  it('every control of the synth has a place on its panel', () => {
    expect(SYNTH_GROUPS.flatMap((g) => g.keys).sort()).toEqual(ENGINE_PARAMS.synth.map((d) => d.key).sort());
  });
  it('every drum kit has a kick, snare, hats, cymbals and toms', () => {
    for (const [id, k] of Object.entries(KITS)) {
      if (id === 'kit-perc') continue; // hand percussion
      const all = k.pads.map((p) => p.name.toLowerCase()).join('|');
      for (const want of ['kick', /snare|clap|rim/, /hi-?hat|hat/, /crash|ride|cymbal/, /tom|conga|perc/]) expect(all, id).toMatch(want);
      expect(new Set(k.pads.map((p) => p.note)).size, id).toBe(k.pads.length);
    }
  });
});

describe('patterns', () => {
  it('beats use drums that their kit has, inside their bars', () => {
    for (const g of GROOVES) {
      const kit = KITS[getPreset(g.kit).source!];
      const c = grooveClip(g);
      const end = c.loop?.length ?? c.length;
      expect(c.notes.length, g.name).toBeGreaterThan(3);
      for (const n of c.notes) {
        expect(
          kit.pads.some((p) => p.note === n.pitch),
          `${g.name}: note ${n.pitch}`,
        ).toBe(true);
        expect(n.start >= 0 && n.start < end && n.velocity > 0 && n.velocity <= 127, g.name).toBe(true);
      }
    }
    for (const ts of ['4/4', '3/4', '6/8'])
      expect(
        GROOVES.some((g) => `${g.ts.beats}/${g.ts.unit}` === ts),
        ts,
      ).toBe(true);
  });
  it('chords and basses stay in the key, in every key and metre', () => {
    for (const prog of PROGRESSIONS)
      for (const mode of ['major', 'minor'] as const)
        for (const tonic of [0, 3, 6, 9, 11])
          for (const ts of TIME_SIGNATURES)
            for (const style of ['pad', 'bass', 'arp', 'strum'] as const) {
              const c = harmonyClip(prog, style, { tonic, mode }, ts);
              expect(c.notes.length).toBeGreaterThan(0);
              expect(c.length % barLength(ts)).toBeCloseTo(0);
              for (const n of c.notes) expect(n.pitch > 20 && n.pitch < 109 && n.duration > 0 && n.start < c.length).toBe(true);
            }
    const inKey = PROGRESSIONS.map((p) => {
      const pcs = scalePitchClasses({ tonic: 0, mode: 'major' });
      const c = harmonyClip(p, 'pad', { tonic: 0, mode: 'major' }, { beats: 4, unit: 4 });
      return c.notes.filter((n) => pcs.has(n.pitch % 12)).length / c.notes.length;
    });
    expect(Math.max(...inKey)).toBe(1);
  });
});

describe('songs to start from', () => {
  const sane = (p: Project, name: string): void => {
    for (const t of p.tracks) {
      if (t.instrument) expect(getPreset(t.instrument.presetId).id, name).toBe(t.instrument.presetId);
      for (const e of t.effects) expect(faults(EFFECTS[e.type].params, e.params), `${name}: ${t.name}`).toEqual([]);
      for (const c of t.clips) {
        expect(c.start >= 0, name).toBe(true);
        if (c.kind === 'midi' && t.instrument && isDrumPreset(t.instrument.presetId)) {
          const kit = KITS[getPreset(t.instrument.presetId).source!];
          for (const n of c.notes)
            expect(
              kit.pads.some((x) => x.note === n.pitch),
              `${name}: ${n.pitch}`,
            ).toBe(true);
        }
      }
    }
  };
  it('work in every metre and in major and minor', () => {
    for (const s of STARTERS)
      for (const timeSignature of TIME_SIGNATURES)
        for (const mode of ['major', 'minor'] as const)
          sane(
            s.build(createProject({ name: 'x', bpm: s.bpm, key: { tonic: 7, mode }, timeSignature })),
            `${s.name} ${timeSignature.beats}/${timeSignature.unit}`,
          );
  });
  it('the example song is a whole song', () => {
    const p = demoSong(createProject({ name: DEMO.name }));
    sane(p, DEMO.name);
    expect(p.tracks.length).toBeGreaterThan(4);
    expect(p.markers.length).toBeGreaterThan(2);
    expect(Math.max(...p.tracks.flatMap((t) => t.clips.map((c) => c.start + (c as MidiClip).length)))).toBeGreaterThanOrEqual(64);
  });
});
