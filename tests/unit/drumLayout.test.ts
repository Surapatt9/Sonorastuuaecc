import { describe, expect, it } from 'vitest';
import { GEAR, MAX_EXTRA } from '@/audio/instruments/gear';
import type { Piece } from '@/audio/instruments/kits';
import { arrange, CYMBALS, ROOM, vacancies, type Placed, type Stage } from '@/views/tools/drumLayout';
import { onFloor, PLATES } from '@/views/tools/drumShapes';

const STAGES: Stage[] = ['full', 'small', 'perc'];
const BOXES = { desktop: { w: 1104, h: 325 }, tablet: { w: 820, h: 470 }, phone: { w: 390, h: 590 }, side: { w: 844, h: 180 } };
const kindOf = (id: string): 'cymbal' | 'stand' | 'floor' => (id in PLATES ? 'cymbal' : onFloor(id) ? 'floor' : 'stand');
const items = (ids: string[]): { id: string; kind: 'cymbal' | 'stand' | 'floor' }[] => ids.map((id) => ({ id, kind: kindOf(id) }));
const ids = (g: string): string[] => GEAR.filter((x) => x.group === g).map((x) => x.id);
const SETS = {
  cymbals: ids('cymbal'),
  percussion: [...ids('metal'), ...ids('wood')].slice(0, MAX_EXTRA),
  mixed: GEAR.filter((_, i) => i % 3 === 0).map((x) => x.id),
  drums: ids('drum'),
};

describe('where added pieces stand in the set', () => {
  for (const stage of STAGES)
    for (const [screen, box] of Object.entries(BOXES))
      it(`gives each its own room, ${stage} on ${screen}`, () => {
        const { cell, ground } = ROOM[stage];
        for (const list of Object.values(SETS)) {
          const { placed, bounds } = arrange(stage, items(list), box);
          const room = (p: Placed): { l: number; r: number; t: number; b: number } =>
            kindOf(p.id) === 'floor'
              ? { l: p.x - 80, r: p.x + 80, t: p.y - 160, b: p.y }
              : { l: p.x - cell.w * 0.45, r: p.x + cell.w * 0.45, t: p.y - cell.h * 0.42, b: p.y + cell.h * 0.42 };
          for (const [i, p] of placed.entries()) {
            const a = room(p);
            expect(a.l, p.id).toBeGreaterThanOrEqual(bounds.l);
            expect(a.r, p.id).toBeLessThanOrEqual(bounds.r);
            expect(a.t, p.id).toBeGreaterThanOrEqual(bounds.t);
            expect(a.b, p.id).toBeLessThanOrEqual(bounds.b);
            for (const q of placed.slice(i + 1)) {
              const b = room(q);
              const apart = a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;
              expect(apart, `${p.id} and ${q.id}`).toBe(true);
            }
            // the middle of it is not behind a cymbal of the set
            if (p.y < ground)
              for (const c of CYMBALS[stage])
                expect(Math.hypot((p.x - c.x) / c.rx, (p.y - c.y) / c.ry), `${p.id}, ${c.piece}`).toBeGreaterThan(1.2);
          }
        }
      });
  it('stands cymbals above the floor among the others, and keeps the set large', () => {
    const size = (stage: Stage, n: number, box: { w: number; h: number }): number => {
      const { bounds: b, placed } = arrange(stage, items(SETS.cymbals.slice(0, n)), box);
      for (const p of placed) expect(p.y).toBeLessThan(ROOM[stage].ground - 150);
      return Math.min(box.w / (b.r - b.l), box.h / (b.b - b.t));
    };
    // a phone has room above the set, a wide screen has room beside it
    expect(size('small', MAX_EXTRA, BOXES.phone)).toBeCloseTo(size('small', 0, BOXES.phone));
    expect(size('full', 4, BOXES.desktop)).toBeGreaterThan(size('full', 0, BOXES.desktop) * 0.97);
    expect(size('full', 1, BOXES.tablet)).toBeGreaterThan(size('full', 0, BOXES.tablet) * 0.9);
  });
  it('never moves what is there when another is added', () => {
    for (const stage of STAGES)
      for (const box of Object.values(BOXES)) {
        const all = arrange(stage, items(SETS.mixed), box).placed;
        for (let n = 1; n < all.length; n++) expect(arrange(stage, items(SETS.mixed.slice(0, n)), box).placed).toEqual(all.slice(0, n));
      }
  });
  it('puts a cymbal in the place of one that was taken off before', () => {
    const gear = { crash: false, cowbell: true, china20: true, splash: false };
    const has = (p: Piece): boolean => (gear as Record<string, boolean>)[p] !== false;
    const { free, own } = vacancies('full', gear, has, (id) => id in PLATES);
    expect(free('china20')?.piece).toBe('crash');
    expect(free('cowbell')).toBeUndefined();
    expect(own('crash18')).toBe(true);
    const crash = CYMBALS.full.find((c) => c.piece === 'crash')!;
    const { placed, bounds } = arrange('full', [{ id: 'china20', kind: 'cymbal', at: free('china20') }], BOXES.tablet);
    expect(placed[0]).toMatchObject({ x: crash.x, y: crash.y });
    expect(bounds).toEqual({ l: 0, t: 0, r: ROOM.full.w, b: ROOM.full.h });
    // one that was there before the place became empty stays where it is
    expect(
      vacancies(
        'full',
        { china20: true, crash: false },
        (p) => p !== 'crash',
        () => true,
      ).free('china20'),
    ).toBeUndefined();
  });
});
