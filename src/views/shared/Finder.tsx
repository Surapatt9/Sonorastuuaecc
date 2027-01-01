'use client';
import { clsx } from 'clsx';
import { Search } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { findInstruments, firstInstruments, takeFound, type Found } from '@/studio/finder';
import { MOD } from '@/studio/keys';
import { pageNow } from '@/studio/route';
import { useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { AudioIcon, CATEGORY_ICON } from '@/ui/icons';
import { Modal } from '@/ui/Overlay';

export const openFinder = (): void => setUi({ dialog: 'find' });
/** opens the search; its words have room only in a wide window */
export function FinderButton({ words, size = 34 }: { words?: boolean; size?: number }) {
  if (!words)
    return (
      <IconButton label="ค้นหาเครื่องดนตรี" keys={`${MOD} K`} size={size} onClick={openFinder}>
        <Search size={size > 30 ? 17 : 16} />
      </IconButton>
    );
  return (
    <button
      type="button"
      onClick={openFinder}
      data-tip="ค้นหาเครื่องดนตรีและเสียงทั้งหมด"
      data-keys={`${MOD} K`}
      className="flex h-8 shrink-0 items-center gap-2 rounded-sm bg-control/60 px-2.5 text-xs text-dim transition-colors hover:bg-control hover:text-ink"
    >
      <Search size={14} />
      ค้นหาเครื่องดนตรี
    </button>
  );
}

const keyOf = (x: Found): string => `${x.type}-${x.id}`;
function Row({ x, id, on, onPick, onPoint }: { x: Found; id: string; on: boolean; onPick: () => void; onPoint: () => void }) {
  const Icon = x.type === 'live' ? AudioIcon : CATEGORY_ICON[x.tone];
  return (
    <li
      id={id}
      role="option"
      aria-selected={on}
      data-tone={x.tone}
      onClick={onPick}
      onPointerMove={onPoint}
      className={clsx('flex h-11 cursor-default items-center gap-3 rounded-sm px-2.5', on && 'bg-accent-low')}
    >
      <Icon size={17} className="shrink-0 text-accent" />
      <span className={clsx('min-w-0 flex-1 truncate text-sm', x.type === 'tool' && 'font-semibold')}>{x.name}</span>
      <span className="max-w-[50%] shrink-0 truncate text-2xs text-dim">{x.about}</span>
    </li>
  );
}
function Body() {
  const [text, setText] = useState('');
  const query = useDeferredValue(text);
  const stars = useSettings((s) => s.favorites);
  const list = useMemo(() => (query.trim() ? findInstruments(query) : firstInstruments(stars)), [query, stars]);
  const [at, setAt] = useState(0);
  const id = useId();
  const box = useRef<HTMLUListElement>(null);
  const studio = pageNow() === 'studio';
  useEffect(() => {
    box.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at, list]);
  const take = (x: Found | undefined): void => {
    if (!x) return;
    setUi({ dialog: null });
    void takeFound(x);
  };
  const move = (d: number): void => setAt((i) => (list.length ? (i + d + list.length) % list.length : 0));
  return (
    <>
      <label className="relative block">
        <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
        <input
          autoFocus
          type="search"
          role="combobox"
          aria-label="ค้นหาเครื่องดนตรีทั้งหมด"
          aria-expanded
          aria-controls={`${id}-list`}
          aria-activedescendant={list[at] && `${id}-${at}`}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          value={text}
          placeholder="พิมพ์ชื่อไทยหรืออังกฤษ เช่น เปียโน, sax"
          onChange={(e) => {
            setText(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') move(e.key === 'ArrowDown' ? 1 : -1);
            // what was typed last counts, also when the list on the screen is a moment behind
            else if (e.key === 'Enter') take(query === text ? list[at] : findInstruments(text)[0]);
            else return;
            e.preventDefault();
          }}
          className="field h-11! w-full pl-10! text-[16px]!"
        />
      </label>
      <ul
        ref={box}
        id={`${id}-list`}
        role="listbox"
        aria-label="เครื่องดนตรีที่พบ"
        className="mt-2 -mr-3 h-[min(24rem,48dvh)] overflow-y-auto pr-3"
      >
        {list.map((x, i) => (
          <Row key={keyOf(x)} id={`${id}-${i}`} x={x} on={i === at} onPick={() => take(x)} onPoint={() => i !== at && setAt(i)} />
        ))}
        {!list.length && (
          <li role="presentation" className="px-2.5 py-6 text-center text-sm text-dim">
            ไม่พบเครื่องดนตรีที่ตรงกับ “{query.trim()}” ลองพิมพ์ให้สั้นลง
          </li>
        )}
      </ul>
      <p className="mt-2 flex justify-between gap-3 text-2xs text-faint">
        <span>{studio ? 'เลือกแล้วเพิ่มเป็นแทร็กใหม่' : 'เลือกแล้วเปิดเล่นได้ทันที'}</span>
        <span className="pointer-coarse:hidden">↑ ↓ เลื่อน · Enter เลือก · Esc ปิด</span>
      </p>
      <span role="status" className="sr-only">
        {query.trim() && `พบ ${list.length} รายการ`}
      </span>
    </>
  );
}
/** the search for every instrument and sound, one key away */
export function Finder() {
  const open = useUi((s) => s.dialog === 'find');
  return (
    <Modal open={open} onClose={() => setUi({ dialog: null })} title="ค้นหาเครื่องดนตรี" top>
      <Body />
    </Modal>
  );
}
