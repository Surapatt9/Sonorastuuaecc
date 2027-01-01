import { CATEGORIES, getPreset, presetsIn, type InstrumentCategory } from '@/audio/instruments/presets';
import { LIVE } from '@/model/live';
import type { Id, LiveKind } from '@/model/types';
import { getProject, undo, useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { openPanel, setUi } from '@/store/ui';
import { addTrack } from './actions/tracks';
import { LIVE_OF, setWay, useDraft } from './live';
import { go, pageNow } from './route';
import { reopenProject } from './session';
import { focusSource, kindOf, sourceOf, type SourceKind } from './sources';
import { addToolTrack } from './toolRecord';

/** What the search for instruments finds: an instrument to play, one of its sounds, or a real one to record. */
export type Found =
  | { type: 'tool'; id: SourceKind; name: string; about: string; tone: InstrumentCategory }
  | { type: 'sound'; id: Id; name: string; about: string; tone: InstrumentCategory }
  | { type: 'live'; id: LiveKind; name: string; about: string; tone: InstrumentCategory | 'voice' };

/* ---- the words an instrument is known by, also in the other language ---- */

const TOOLS: [id: SourceKind, name: string, tone: InstrumentCategory, words: string][] = [
  ['keys', 'คีย์บอร์ด', 'keys', 'virtual keyboard keys piano เปียโน ออร์แกน'],
  ['glass', 'Glass Keys', 'glass', 'glass crystal keys bell แก้ว คริสตัล ระฆัง'],
  ['pad', 'Synth Pad', 'pad', 'live band ซินธ์ แพด'],
  ['synth', 'Pro Synth', 'pro', 'synthesizer ซินธ์ ซินธิไซเซอร์'],
  ['drums', 'กลอง', 'drums', 'virtual drum kit drums pad percussion ชุดกลอง ฉาบ ตีกลอง'],
  ['bass', 'เบส', 'bass', 'virtual bass เบสไฟฟ้า'],
  ['guitar', 'กีตาร์', 'guitar', 'virtual guitar กีต้าร์ โปร่ง ไฟฟ้า'],
];
const LIVE_WORDS: Record<LiveKind, [tone: InstrumentCategory | 'voice', words: string]> = {
  voice: ['voice', 'voice vocal sing ร้องเพลง ไมค์'],
  guitar: ['guitar', 'guitar'],
  bass: ['bass', 'bass'],
  ukulele: ['guitar', 'ukulele uke อูคูเลเล'],
  violin: ['strings', 'violin fiddle ซอ'],
  strings: ['strings', 'strings cello viola เชลโล วิโอลา ซอ พิณ'],
  drums: ['drums', 'drums'],
  keys: ['keys', 'keyboard piano เปียโน'],
  synth: ['synth', 'synth synthesizer'],
};
const CATEGORY_WORDS: Record<InstrumentCategory, string> = {
  keys: 'keyboard',
  glass: 'bell แก้ว คริสตัล',
  drums: 'drum kit percussion กลอง',
  bass: 'bass',
  guitar: 'guitar',
  synth: 'synthesizer ซินธ์',
  pro: 'synthesizer ซินธ์',
  pad: 'แพด ซินธ์ synth',
  strings: 'strings สาย',
  more: '',
};
/** words in the name of a sound, and what they are called in Thai */
const THAI: [RegExp, string][] = [
  [/piano|grand|upright|rhodes|wurlitzer|\bep\b/i, 'เปียโน'],
  [/electric piano|rhodes|wurlitzer|\bep\b|dx/i, 'เปียโนไฟฟ้า'],
  [/organ/i, 'ออร์แกน'],
  [/church|cathedral|pipe/i, 'โบสถ์'],
  [/bell|glocken|celesta/i, 'ระฆัง'],
  [/music box/i, 'กล่องดนตรี'],
  [/marimba|mallet|vibraphone/i, 'มาริมบา ระนาด ไวบราโฟน'],
  [/violin/i, 'ไวโอลิน ซอ'],
  [/cello/i, 'เชลโล'],
  [/string|pizzicato/i, 'เครื่องสาย สตริง'],
  [/brass/i, 'แตร ทรัมเป็ต ทรอมโบน trumpet trombone horn'],
  [/sax/i, 'แซกโซโฟน แซ็กโซโฟน saxophone'],
  [/flute/i, 'ฟลูต ขลุ่ย'],
  [/brass|sax|flute/i, 'wind เครื่องเป่า'],
  [/choir|vocal/i, 'คอรัส ประสานเสียง นักร้อง voice'],
  [/dulcimer/i, 'ขิม'],
  [/orchestra/i, 'ออร์เคสตรา'],
  [/nylon/i, 'คลาสสิก classical'],
  [/upright|acoustic bass/i, 'double bass'],
  [/acoustic/i, 'โปร่ง อะคูสติก'],
  [/electric|distortion|overdrive|crunch/i, 'ไฟฟ้า'],
  [/jazz/i, 'แจ๊ส'],
  [/rock/i, 'ร็อก'],
  [/brush/i, 'แส้ แปรง'],
  [/hip-hop|trap/i, 'ฮิปฮอป'],
];

/** case, accents of Thai that are often left out or doubled, and signs between words do not matter */
export const plain = (s: string): string =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\u0e47-\u0e4e]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();

interface Entry {
  item: Found;
  name: string;
  /** what it is called elsewhere, its family */ words: string;
  about: string;
}
let entries: Entry[] | null = null;
function all(): Entry[] {
  if (entries) return entries;
  const label = (c: InstrumentCategory): string => CATEGORIES.find((x) => x.id === c)!.label;
  entries = [
    ...TOOLS.map(([id, name, tone, words]): Entry => {
      const about = id === 'keys' || id === 'glass' ? 'เล่นบนคีย์' : id === 'bass' || id === 'guitar' ? 'เล่นบนคอ' : 'เล่นบนหน้าจอ';
      return { item: { type: 'tool', id, name, tone, about }, name: plain(name), words: plain(words), about: '' };
    }),
    ...CATEGORIES.flatMap((c) =>
      presetsIn(c.id).map((p): Entry => ({
        item: { type: 'sound', id: p.id, name: p.name, tone: c.id, about: label(c.id) },
        name: plain(p.name),
        words: plain(
          [
            p.name.replace(/[^a-z0-9]/gi, ''),
            p.group,
            c.label,
            CATEGORY_WORDS[c.id],
            ...THAI.filter(([r]) => r.test(`${p.name} ${p.id}`)).map(([, w]) => w),
          ].join(' '),
        ),
        about: plain(p.about),
      })),
    ),
    ...LIVE.map(({ id, label: l }): Entry => {
      const name = `อัด${l}เอง`;
      const [tone, words] = LIVE_WORDS[id];
      const item: Found = { type: 'live', id, name, tone, about: 'อัดจากไมค์หรือ Audio Interface' };
      return { item, name: plain(name), words: plain(`${l} ${words} record mic`), about: '' };
    }),
  ];
  return entries;
}

/* ---- looking for them ---- */

const starts = (text: string, w: string): boolean => text.startsWith(w) || text.includes(` ${w}`);
/** how well one word fits, 0 best; null: not at all */
function fit(e: Entry, w: string): number | null {
  if (starts(e.name, w)) return e.name.startsWith(w) ? 0 : 1;
  if (starts(e.words, w)) return 2;
  if (e.name.includes(w)) return 3;
  if (e.words.includes(w)) return 4;
  return e.about.includes(w) ? 6 : null;
}
/** the same with one letter wrong, missing, doubled or swapped with the next */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
function fitNear(e: Entry, w: string): number | null {
  const sure = fit(e, w);
  if (sure !== null || w.length < 4) return sure;
  return `${e.name} ${e.words}`.split(' ').some((x) => near(x, w) || (x.length > w.length && near(x.slice(0, w.length), w))) ? 5 : null;
}
function match(query: string, how: (e: Entry, w: string) => number | null): Found[] {
  const q = plain(query);
  if (!q) return [];
  const words = q.split(' ');
  return all()
    .flatMap((e, i) => {
      if (e.name === q) return [{ e, i, n: -1 }];
      let n = 0;
      for (const w of words) {
        const x = how(e, w);
        if (x === null) return [];
        n += x;
      }
      return [{ e, i, n: n / words.length }];
    })
    .sort((a, b) => a.n - b.n || a.i - b.i)
    .map((x) => x.e.item);
}
/** the same keys of the keyboard, once in English and once in Thai (Kedmanee) */
const EN = "1234567890-=qwertyuiop[]\\asdfghjkl;'zxcvbnm,./" + '!@#$%^&*()_+QWERTYUIOP{}|ASDFGHJKL:"ZXCVBNM<>?';
const TH = 'ๅ/-ภถุึคตจขชๆไำพะัีรนยบลฃฟหกดเ้่าสวงผปแอิืทมใฝ' + '+๑๒๓๔ู฿๕๖๗๘๙๐"ฎฑธํ๊ณฯญฐ,ฅฤฆฏโฌ็๋ษศซ.()ฉฮฺ์?ฒฬฦ';
export function otherLayout(s: string): string {
  const [from, to] = /[\u0e00-\u0e7f]/.test(s) ? [TH, EN] : [EN, TH];
  return [...s].map((c) => (from.includes(c) ? to[from.indexOf(c)] : c)).join('');
}
/** every instrument and sound that fits, best first; typed with the wrong layout or one wrong letter it is found as well */
export function findInstruments(query: string): Found[] {
  const other = otherLayout(query);
  for (const list of [match(query, fit), match(other, fit), match(query, fitNear), match(other, fitNear)]) if (list.length) return list;
  return [];
}
/** before anything is typed: the instruments, and the sounds with a star */
export const firstInstruments = (stars: readonly string[]): Found[] => {
  const items = all().map((e) => e.item);
  return [...items.filter((x) => x.type === 'tool'), ...items.filter((x) => x.type === 'sound' && stars.includes(x.id))];
};

/* ---- and taking one ---- */

const liveHome = (live: LiveKind): SourceKind | undefined => (Object.keys(LIVE_OF) as SourceKind[]).find((k) => LIVE_OF[k].includes(live));
/** In the studio what was found becomes a new track, everywhere else its page opens with the sound in place. */
export async function takeFound(x: Found): Promise<void> {
  if (pageNow() === 'studio') {
    if (!getProject()) return;
    if (x.type === 'tool') {
      addToolTrack(x.id);
      focusSource(x.id);
    } else if (x.type === 'live') addTrack({ type: 'audio', live: x.id });
    else addTrack({ type: getPreset(x.id).engine === 'drum' ? 'drum' : 'instrument', presetId: x.id });
    openPanel('instrument');
    return;
  }
  // a song that is about to open again brings its own tracks along: the sound has to go to them
  await reopenProject();
  const kind = x.type === 'tool' ? x.id : x.type === 'sound' ? kindOf(x.id) : (liveHome(x.id) ?? 'keys');
  setWay(kind, x.type === 'live' ? 'own' : 'virtual');
  if (x.type === 'live') useDraft.setState((s) => ({ live: { ...s.live, [kind]: x.id } }));
  if (x.type === 'sound') {
    const has = getProject()?.tracks.find((t) => t.instrument?.presetId === x.id);
    if (has) setUi({ track: has.id, effectsOf: has.id });
    const src = sourceOf(kind);
    if (src.preset.id !== x.id) {
      src.pick(x.id);
      const now = useProject.getState().project;
      if (src.track)
        toast('info', `เปลี่ยนเสียงของแทร็ก “${src.track.name}” เป็น ${x.name}`, {
          action: {
            label: 'เลิกทำ',
            // only while it is still the last change
            run: () => void (useProject.getState().project === now && undo()),
          },
        });
    }
  }
  go({ page: kind });
}
