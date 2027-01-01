import { describe, expect, it } from 'vitest';
import { CATEGORIES, presetsIn } from '@/audio/instruments/presets';
import { findInstruments, firstInstruments, otherLayout } from '@/studio/finder';
import { kindOf, plays } from '@/studio/sources';

const SOUNDS = CATEGORIES.flatMap((c) => presetsIn(c.id));
const ids = (q: string, n = 3): string[] =>
  findInstruments(q)
    .slice(0, n)
    .map((x) => x.id);
const every = (q: string): string[] => findInstruments(q).map((x) => x.id);

describe('the search for instruments', () => {
  it('finds every sound by its own name, and a page that can play it', () => {
    for (const p of SOUNDS) {
      expect(every(p.name), p.name).toContain(p.id);
      // other sounds may have the same name, but nothing with another name comes first
      expect(findInstruments(p.name)[0].name.toLowerCase(), p.id).toBe(p.name.toLowerCase());
      expect(plays(kindOf(p.id), p.id), p.id).toBe(true);
    }
  });
  it('knows them in Thai and in English', () => {
    expect(ids('กีตาร์', 1)).toEqual(['guitar']);
    expect(ids('กีต้าร์', 1)).toEqual(['guitar']);
    for (const [q, id] of [
      ['เปียโน', 'grand-piano'],
      ['เปียโนไฟฟ้า', 'rhodes-piano'],
      ['แซก', 'alto-sax'],
      ['แซ็กโซโฟน', 'alto-sax'],
      ['saxophone', 'alto-sax'],
      ['ไวโอลิน', 'violin'],
      ['ขลุ่ย', 'flute'],
      ['ขิม', 'dulcimer'],
      ['trumpet', 'brass-section'],
      ['กลอง แจ๊ส', 'kit-jazz'],
      ['drum', 'drums'],
      ['lofi', 'kit-lofi'],
      ['hip hop', 'kit-hiphop'],
      ['808', 'kit-808'],
      ['อูคูเลเล่', 'ukulele'],
      ['juno', 'pad-juno'],
    ])
      expect(every(q), q).toContain(id);
  });
  it('puts the instrument itself first, its sounds next and the real one to record after them', () => {
    for (const [q, tool, live] of [
      ['เบส', 'bass', 'bass'],
      ['กลอง', 'drums', 'drums'],
    ]) {
      const list = findInstruments(q);
      expect(list[0]).toMatchObject({ type: 'tool', id: tool });
      expect(list.some((x) => x.type === 'live' && x.id === live)).toBe(true);
    }
    expect(ids('violin', 2)).toEqual(['violin', 'violin']);
  });
  it('forgives a wrong layout and one wrong letter', () => {
    expect(otherLayout('piano')).toBe('ยรฟืน');
    expect(otherLayout('ยรฟืน')).toBe('piano');
    expect(ids('แำสสน', 1)).toEqual(['cello']);
    expect(every('violn')).toContain('violin');
    expect(every('pinao')).toContain('grand-piano');
    expect(every('marimbaa')).toContain('marimba');
    expect(findInstruments('zzzz')).toEqual([]);
    expect(findInstruments('   ')).toEqual([]);
  });
  it('shows the instruments and the starred sounds before anything is typed', () => {
    expect(firstInstruments(['flute']).map((x) => x.id)).toEqual(['keys', 'glass', 'pad', 'synth', 'drums', 'bass', 'guitar', 'flute']);
  });
});
