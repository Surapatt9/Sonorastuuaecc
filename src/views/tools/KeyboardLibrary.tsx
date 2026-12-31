'use client';
import { clsx } from 'clsx';
import { ChevronDown, ChevronLeft, ChevronRight, Search, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { familyOf, KEYBOARD_LIBRARY } from '@/audio/instruments/keyboardLibrary';
import { PAD_LIBRARY, PAD_SOUNDS, padFamily } from '@/audio/instruments/padPresets';
import { CATEGORIES, getPreset, KEYBOARD_SOUNDS, presetsIn } from '@/audio/instruments/presets';
import type { UserPreset } from '@/model/userPresets';
import { loadPresets, toggleFavorite, updatePreset, useFavorite, useUserPresets } from '@/studio/presets';
import { kindOf, plays, type Source, type SourceKind } from '@/studio/sources';
import { useSettings } from '@/store/settings';
import { IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Modal } from '@/ui/Overlay';
import { PreviewButton } from '../shared/PreviewButton';
import { categoriesOf, SavePreset, StarButton, UserPresetRow } from '../shared/PresetShelf';
import { SoundRow } from './SoundColumn';

type Own = UserPreset<'sound'>;
/** a sound that comes with the app, or one the user made */
type Entry = string | Own;
type Filter = 'all' | 'star' | 'mine' | (string & {});
/** a library of sounds in families, and what its parts are called */
export interface Catalog {
  kind: SourceKind;
  title: string;
  find: string;
  groups: string;
  list: string;
  sounds: string[];
  families: { id: string; label: string; short: string; about: string; sounds: string[] }[];
  /** instruments of every other kind can be chosen, too */
  others?: boolean;
}
const KEYBOARDS: Catalog = {
  kind: 'keys',
  title: 'Keyboard Sound Library',
  find: 'ค้นหาเสียงคีย์บอร์ด',
  groups: 'หมวดเสียงคีย์บอร์ด',
  list: 'เสียงคีย์บอร์ด',
  sounds: KEYBOARD_SOUNDS,
  families: KEYBOARD_LIBRARY.map((c) => ({ ...c, sounds: [...c.sounds, ...c.more] })),
  others: true,
};
export const PAD_CATALOG: Catalog = {
  kind: 'pad',
  title: 'Synth Pad Library',
  find: 'ค้นหาเสียง Pad',
  groups: 'หมวดเสียง Pad',
  list: 'เสียง Pad',
  sounds: PAD_SOUNDS,
  families: PAD_LIBRARY.map((c) => ({ ...c, sounds: c.sounds.map((s) => s.id) })),
};
const isNow = (src: Source, x: Entry): boolean =>
  typeof x === 'string'
    ? src.state.presetId === x && !src.state.label
    : src.state.presetId === x.data.presetId && src.state.label === x.name;

interface Section {
  id: string;
  title: string;
  /** name of its list */
  label: string;
  items: Entry[];
}

/** What is looked for in the library, what is found, and the way from one sound to the next. */
export function useKeyboardLibrary(src: Source, catalog = KEYBOARDS) {
  const { sounds, families: all } = catalog;
  const familyOf = (id: string): Catalog['families'][number] | undefined => all.find((f) => f.sounds.includes(id));
  const [filter, setFilter] = useState<Filter>('all');
  const [text, setText] = useState('');
  const stars = useSettings((s) => s.favorites);
  const saved = useUserPresets('sound');
  useEffect(() => {
    void loadPresets();
  }, []);
  const words = text.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const has = (s: string): boolean => words.every((w) => s.toLocaleLowerCase().includes(w));
  const named = (x: Entry): boolean =>
    typeof x === 'string'
      ? has(`${getPreset(x).name} ${familyOf(x)?.label ?? ''}`)
      : has(`${x.name} ${x.category} ${getPreset(x.data.presetId).name}`);
  // by name; only if nothing is called that, by what is said about the sounds
  const byName = sounds.filter(named);
  const hits = new Set(byName.length ? byName : sounds.filter((id) => has(getPreset(id).about)));
  const mine = saved.filter((p) => plays(catalog.kind, p.data.presetId));
  const starred: Entry[] = [
    ...mine.filter((p) => p.favorite),
    ...stars.filter((id) => getPreset(id).id === id && (familyOf(id) || kindOf(id) === catalog.kind)),
  ];
  const families: Section[] = all
    .filter((c) => filter === 'all' || filter === c.id)
    .map((c) => ({
      id: c.id,
      title: c.label,
      label: `${catalog.list} ${c.label}`,
      items: c.sounds.filter((id) => hits.has(id)),
    }));
  const own: Section = {
    id: 'mine',
    title: 'Preset ของฉัน',
    label: 'Preset ของฉัน',
    items: mine.filter((p) => named(p) && (filter === 'all' || filter === 'mine' || familyOf(p.data.presetId)?.id === filter)),
  };
  const favorites: Section = { id: 'star', title: 'เสียงโปรด', label: 'เสียงโปรด', items: starred.filter(named) };
  const found = (filter === 'star' ? [favorites] : [own, ...families]).filter((s) => s.items.length > 0);
  const choose = (x: Entry): void => (typeof x === 'string' ? src.pick(x) : src.load({ ...x.data, label: x.name }));
  const step = (d: 1 | -1): void => {
    const shown = found.flatMap((s) => s.items);
    const list: Entry[] = shown.length ? shown : sounds;
    const at = list.findIndex((x) => isNow(src, x));
    choose(list[at < 0 ? (d > 0 ? 0 : list.length - 1) : (at + d + list.length) % list.length]);
  };
  return {
    catalog,
    filter,
    setFilter,
    text,
    /** a search starts in the whole library; a family chosen after it narrows it down */
    setText: (v: string): void => {
      if (v && !text) setFilter('all');
      setText(v);
    },
    searching: words.length > 0,
    mine,
    starred,
    found,
    /** a way to the favourites above the whole list */
    top: filter === 'all' && !words.length && starred.length ? favorites : null,
    choose,
    step,
  };
}
export type KeyboardLibrary = ReturnType<typeof useKeyboardLibrary>;

/** instruments of every other kind that is played with keys */
function Others({
  value,
  onPick,
  short,
}: {
  value: string;
  onPick: (id: string) => void;
  /** as the last of the families */ short?: boolean;
}) {
  const groups = CATEGORIES.filter((c) => !['drums', 'pro', 'pad'].includes(c.id)).map((c) => ({
    ...c,
    list: presetsIn(c.id).filter((p) => !KEYBOARD_SOUNDS.includes(p.id)),
  }));
  const own = groups.some((g) => g.list.some((p) => p.id === value));
  return (
    <Select
      label="เครื่องดนตรีอื่น"
      value={own ? value : ''}
      onChange={(e) => onPick(e.target.value)}
      className={short ? 'mt-1 h-[26px]! w-full shrink-0 border-transparent! bg-transparent! px-2! pr-5!' : 'h-[30px]! w-full'}
    >
      <option value="" disabled>
        {short ? 'อื่น ๆ…' : 'เครื่องดนตรีอื่น…'}
      </option>
      {groups
        .filter((g) => g.list.length)
        .map((g) => (
          <optgroup key={g.id} label={g.label}>
            {g.list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        ))}
    </Select>
  );
}

function Finder({ lib }: { lib: KeyboardLibrary }) {
  return (
    <label className="relative block shrink-0">
      <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
      <input
        type="search"
        value={lib.text}
        onChange={(e) => lib.setText(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={lib.catalog.find}
        placeholder="ค้นหาชื่อเสียง"
        className="field w-full pl-8! pointer-coarse:h-10!"
      />
    </label>
  );
}
const filtersOf = (c: Catalog): { id: Filter; label: string; tip?: string }[] => [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'star', label: 'โปรด' },
  { id: 'mine', label: 'ของฉัน' },
  ...c.families.map((f) => ({ id: f.id, label: f.short, tip: `${f.label} · ${f.about}` })),
];
/** the families: a list of its own where the window is low, or else a few rows of buttons above the sounds */
function Families({ lib, list, children }: { lib: KeyboardLibrary; list?: boolean; children?: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={lib.catalog.groups}
      className={list ? 'flex w-24 shrink-0 flex-col overflow-y-auto pb-2 [scrollbar-width:none]' : 'grid shrink-0 grid-cols-3 gap-1'}
    >
      {filtersOf(lib.catalog).map((f) => (
        <button
          key={f.id}
          type="button"
          aria-pressed={lib.filter === f.id}
          data-tip={f.tip}
          onClick={() => lib.setFilter(f.id)}
          className={clsx(
            'shrink-0 transition-colors pointer-coarse:h-9',
            list ? 'h-[26px] rounded-sm px-2 text-left text-xs' : 'h-7 rounded-xs px-1 text-2xs font-medium',
            lib.filter === f.id
              ? 'bg-accent-low font-semibold text-accent-high'
              : list
                ? 'text-dim hover:bg-control/60 hover:text-ink'
                : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          {f.label}
        </button>
      ))}
      {children}
    </div>
  );
}
function Found({ lib, src, onPicked }: { lib: KeyboardLibrary; src: Source; onPicked?: () => void }) {
  const pick = (x: Entry): void => {
    lib.choose(x);
    onPicked?.();
  };
  const row = (x: Entry) =>
    typeof x === 'string' ? (
      <SoundRow key={x} id={x} active={isNow(src, x)} onPick={pick} />
    ) : (
      <UserPresetRow
        key={x.id}
        p={x}
        active={isNow(src, x)}
        categories={categoriesOf(lib.mine)}
        detail={getPreset(x.data.presetId).name}
        current={() => src.state}
        onLoad={pick}
        extra={
          <PreviewButton id={x.data.presetId} name={x.name} state={x.data} tag={`own-${x.id}`} calm className="pointer-coarse:size-10!" />
        }
      />
    );
  return (
    <>
      {[...(lib.top ? [lib.top] : []), ...lib.found].map((s) => (
        <section key={s.id} aria-label={s.title}>
          <h3 className="px-2 pt-2 pb-1 text-xs font-semibold text-dim">{s.title}</h3>
          <ul aria-label={s.label}>{s.items.map(row)}</ul>
        </section>
      ))}
      {!lib.found.length && (
        <p className="px-2 py-4 text-xs text-dim">
          {lib.searching
            ? `ไม่พบเสียงที่มีคำว่า “${lib.text.trim()}”`
            : lib.filter === 'mine'
              ? 'ปรับเสียงจนถูกใจแล้วกด “บันทึก Preset” เสียงจะมาอยู่ตรงนี้ เรียกใช้ได้ในทุกเพลง'
              : 'กดดาวหลังชื่อเสียงเพื่อเก็บไว้ตรงนี้'}
        </p>
      )}
    </>
  );
}

/** the library beside the keyboard; a low window has the families beside the sounds instead of above them */
export function LibraryColumn({ lib, src, low }: { lib: KeyboardLibrary; src: Source; low: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  // the sound that is played stays in sight when it was changed from somewhere else
  useEffect(() => {
    const box = list.current;
    const rows = [...(box?.querySelectorAll<HTMLElement>('li > [aria-pressed="true"]:first-child') ?? [])];
    if (!box || !rows.length) return;
    const b = box.getBoundingClientRect();
    const seen = (x: HTMLElement): boolean => {
      const r = x.getBoundingClientRect();
      return r.top >= b.top && r.bottom <= b.bottom;
    };
    if (!rows.some(seen)) rows[rows.length - 1].scrollIntoView({ block: 'nearest' });
  }, [src.state.presetId, src.state.label]);
  const { title, sounds } = lib.catalog;
  const others = lib.catalog.others && <Others value={src.preset.id} onPick={src.pick} short={low} />;
  return (
    <section aria-label={title} className={clsx('flex min-h-0 shrink-0 flex-col bg-panel', low ? 'w-[21rem]' : 'w-68')}>
      <div className="flex shrink-0 flex-col gap-2 px-2.5 pt-1 pb-1">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 className="text-md font-semibold">{title}</h2>
          <span className="text-2xs text-faint tabular-nums">{sounds.length} เสียง</span>
        </div>
        <Finder lib={lib} />
        {!low && <Families lib={lib} />}
      </div>
      <div className="flex min-h-0 flex-1 gap-1 pl-1.5">
        {low && (
          <Families lib={lib} list>
            {others}
          </Families>
        )}
        <div ref={list} className="min-h-0 min-w-0 flex-1 overflow-y-auto pr-1.5 pb-2">
          <Found lib={lib} src={src} />
        </div>
      </div>
      {!low && others && <div className="shrink-0 border-t border-line p-2">{others}</div>}
    </section>
  );
}

/** the same on a small screen: the name of the sound opens it over the page */
export function LibraryButton({
  lib,
  src,
  short,
  className,
}: {
  lib: KeyboardLibrary;
  src: Source;
  /** written on it instead of the name of the sound */ short?: string;
  className?: string;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`เลือกเสียง: ${src.name}`}
        onClick={() => set(true)}
        className={clsx(
          'flex h-10 min-w-0 items-center gap-2 rounded-sm bg-control px-3 text-left text-md font-semibold transition-colors hover:bg-hover',
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">{short ?? src.name}</span>
        <ChevronDown size={16} strokeWidth={2.4} className="shrink-0 text-dim" />
      </button>
      <Modal open={open} onClose={() => set(false)} title={lib.catalog.title}>
        <div className="sticky top-0 z-1 -mx-1 flex flex-col gap-2 bg-panel px-1 pb-2">
          <Finder lib={lib} />
          <Families lib={lib} />
        </div>
        <div className="-mx-2 min-h-[56dvh]">
          <Found lib={lib} src={src} onPicked={() => set(false)} />
          {lib.catalog.others && (
            <div className="px-2 pt-3">
              <Others
                value={src.preset.id}
                onPick={(id) => {
                  src.pick(id);
                  set(false);
                }}
              />
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}

/** what can be done with the sound that is played: hear it, go to the next one, mark it */
export function SoundButtons({ lib, src, size = 32 }: { lib: KeyboardLibrary; src: Source; size?: number }) {
  const own = lib.mine.find((p) => isNow(src, p));
  const plain = useFavorite(src.preset.id);
  const on = own ? own.favorite : plain;
  return (
    <div className="flex shrink-0 items-center">
      <PreviewButton id={src.preset.id} name={src.name} state={src.state} tag="now" size={size} />
      <IconButton label="เสียงก่อนหน้า" size={size} onClick={() => lib.step(-1)}>
        <ChevronLeft size={18} />
      </IconButton>
      <IconButton label="เสียงถัดไป" size={size} onClick={() => lib.step(1)}>
        <ChevronRight size={18} />
      </IconButton>
      <StarButton
        on={on}
        name={src.name}
        size={size}
        onClick={() => (own ? void updatePreset(own.id, { favorite: !own.favorite }) : toggleFavorite(src.preset.id))}
      />
    </div>
  );
}
/** the favourites as a row of buttons, where the list is not in view */
export function FavoriteRow({ lib, src }: { lib: KeyboardLibrary; src: Source }) {
  if (!lib.starred.length) return null;
  return (
    <div
      role="group"
      aria-label="เสียงโปรด"
      className="-mx-3 flex shrink-0 items-center gap-1.5 overflow-x-auto px-3 [scrollbar-width:none]"
    >
      <Star size={14} fill="currentColor" className="shrink-0 text-copper" aria-hidden />
      {lib.starred.map((x) => (
        <button
          key={typeof x === 'string' ? x : x.id}
          type="button"
          aria-pressed={isNow(src, x)}
          onClick={() => lib.choose(x)}
          className={clsx(
            'h-9 shrink-0 rounded-sm px-3 text-xs font-medium transition-colors',
            isNow(src, x) ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          {typeof x === 'string' ? getPreset(x).name : x.name}
        </button>
      ))}
    </div>
  );
}
export const SaveKeyboard = ({ src, look }: { src: Source; look?: 'normal' | 'quiet' }) => (
  <SavePreset
    kind="sound"
    label="บันทึก Preset"
    look={look}
    name={src.state.label ? `${src.state.label} 2` : `${src.preset.name} ของฉัน`}
    category={(familyOf(src.preset.id) ?? padFamily(src.preset.id))?.label ?? ''}
    current={() => src.state}
    onSaved={(label) => src.load({ ...src.state, label }, 'บันทึกพรีเซ็ต')}
  />
);
