import { describe, expect, it } from 'vitest';
import { buildChain, FACTORY_CHAINS } from '@/audio/effects/chains';
import { EFFECTS, presetIndex, presetOf } from '@/audio/effects/defs';
import { defaults } from '@/model/params';

describe('effect chains', () => {
  it('are built from presets that exist', () => {
    for (const c of FACTORY_CHAINS) {
      const chain = buildChain(c);
      expect(chain.map((e) => e.type)).toEqual(c.steps.map(([t]) => t));
      expect(new Set(chain.map((e) => e.id)).size).toBe(chain.length);
    }
  });
  it('leave key and scale to the song when a harmony preset is chosen', () => {
    const now = { ...defaults(EFFECTS.harmony.params), key: '7', scale: 'minor' };
    const next = presetOf('harmony', EFFECTS.harmony.presets[1], now);
    expect(next).toMatchObject({ key: '7', scale: 'minor', h1Interval: 'thirdDown' });
    expect(presetIndex('harmony', next)).toBe(1);
  });
});
