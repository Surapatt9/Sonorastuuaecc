'use client';
import { clsx } from 'clsx';
import { Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Target } from '@/audio/engine/performer';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { keyWidth, nextKeySize, whiteAt, whiteIndex } from '@/model/keyboard';
import { isBlackKey, noteName, pitchClassName, scalePitchClasses, usesFlats } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { keyLetter } from '@/studio/keys';
import { noteKeyMap } from '@/studio/noteKeys';
import { setSettings, useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { useDown, usePointers } from './Keyboard';

/** the keys of a sound, from white key to white key */
function keysOf(p: InstrumentPreset): number[] {
  const lo = p.low - (isBlackKey(p.low) ? 1 : 0);
  const hi = p.high + (isBlackKey(p.high) ? 1 : 0);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}
export const whitesOf = (p: InstrumentPreset): number => keysOf(p).filter((k) => !isBlackKey(k)).length;

/** A piano that can be played with the mouse, several fingers or the computer keyboard. */
export function PianoKeys({
  preset,
  songKey,
  className,
  to,
  velocity,
  range,
}: {
  preset: InstrumentPreset;
  songKey: MusicalKey;
  className?: string;
  to?: Target;
  /** every key equally loud; otherwise the place where a key is hit decides */
  velocity?: number;
  /** with the whole keyboard in small above it, to move to other octaves and to change the size of the keys */
  range?: boolean;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const octave = useUi((s) => s.octave);
  const typing = useUi((s) => s.typing);
  const chosen = useSettings((s) => s.noteKeys);
  const size = useSettings((s) => s.keySize);
  const flats = usesFlats(songKey);
  // the notes of the key are marked, unless they are simply all white keys
  const pcs = useMemo(() => {
    const scale = scalePitchClasses(songKey);
    return [...scale].some(isBlackKey) ? scale : new Set<number>();
  }, [songKey]);
  const keys = useMemo(() => keysOf(preset), [preset]);
  const white = keys.filter((p) => !isBlackKey(p));
  const kw = keyWidth(w, white.length, size);
  const base = (octave + 1) * 12;
  const letters = noteKeyMap(chosen);
  const letter = (p: number): string => (typing && letters.has(p - base) ? keyLetter(letters.get(p - base)!) : '');
  // what is in the middle of the view, in white keys from the lowest C: it stays there when the keys or the sound change
  const first = whiteIndex(keys[0]);
  const middle = useRef(0);
  const place = useCallback(
    (at: number) => {
      const b = box.current;
      if (!b) return;
      middle.current = at;
      b.scrollLeft = (at - first) * kw - w / 2;
    },
    [box, first, kw, w],
  );
  // the hand that plays with the computer keyboard finds its octave there
  const seen = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!w) return;
    if (seen.current !== octave) {
      seen.current = octave;
      middle.current = whiteIndex(base) + (w > kw * 11 ? 5.5 : w / kw / 2);
    }
    place(middle.current);
  }, [octave, base, w, kw, place]);
  const moved = (): void => {
    const b = box.current;
    if (b && w) middle.current = first + (b.scrollLeft + w / 2) / kw;
  };
  useDown(box, preset.id, to);
  const find = (x: number, y: number): { pitch: number; velocity: number } | null => {
    const el = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-key]');
    if (!el || !box.current?.contains(el)) return null;
    const b = el.getBoundingClientRect();
    return {
      pitch: Number(el.dataset.key),
      velocity: velocity ?? Math.round(58 + 66 * Math.min(1, Math.max(0, (y - b.top) / b.height))),
    };
  };
  const pointers = usePointers(find, to);
  const piano = (
    <div
      ref={box}
      onScroll={moved}
      className={clsx(
        'relative overflow-x-auto overflow-y-hidden overscroll-x-contain bg-well select-none',
        range ? 'min-h-0 flex-1 [scrollbar-width:none]' : className,
      )}
    >
      <div
        role="group"
        aria-label={`คีย์บอร์ด ${preset.name}`}
        className="relative h-full touch-pan-x"
        style={{ width: Math.max(w, white.length * kw), touchAction: 'none' }}
        {...pointers}
      >
        {white.map((p, i) => {
          const pc = p % 12;
          return (
            <div
              key={p}
              data-key={p}
              aria-label={noteName(p)}
              className="group/k absolute top-0 bottom-0 flex flex-col items-center justify-end gap-0.5 rounded-b-sm border-x border-b border-[#8d877d] bg-[#dedad2] pb-1 text-[#3b3732] transition-colors duration-75 data-down:bg-accent data-down:text-on-accent"
              style={{ left: i * kw, width: kw }}
            >
              {letter(p) && <span className="text-2xs leading-none font-semibold pointer-coarse:hidden">{letter(p)}</span>}
              {h > 74 &&
                (pc === 0 ? (
                  <span className="text-2xs leading-none">{noteName(p)}</span>
                ) : (
                  <span className={clsx('mb-1 size-1.5 rounded-full', pcs.has(pc) ? 'bg-[#8d877d]' : 'bg-transparent')} />
                ))}
            </div>
          );
        })}
        {keys.filter(isBlackKey).map((p) => {
          const left = (whiteIndex(p) + 1 - first) * kw;
          return (
            <div
              key={p}
              data-key={p}
              aria-label={noteName(p, flats)}
              className="absolute top-0 z-1 flex h-[61%] items-end justify-center rounded-b-xs bg-[#1d1b19] pb-1 text-[#e9e5dd] transition-colors duration-75 data-down:bg-accent data-down:text-on-accent"
              style={{ left: left - kw * 0.31, width: kw * 0.62 }}
            >
              {letter(p) ? (
                <span className="text-2xs leading-none font-semibold pointer-coarse:hidden">{letter(p)}</span>
              ) : h > 110 && pcs.has(p % 12) ? (
                <span className="text-2xs leading-none text-[#a8a196]">{pitchClassName(p, flats)}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
  if (!range) return piano;
  return (
    <div className={clsx('flex flex-col', className)}>
      <KeyRange keys={keys} kw={kw} view={w} box={box} place={place} to={to} dep={preset.id} />
      {piano}
    </div>
  );
}

const mini = (root: HTMLElement, pitch: number): HTMLElement | null => root.querySelector(`[data-mini="${pitch}"]`);
/** The whole keyboard in small: the bright part is what is seen below. Drag it to play higher or lower. */
function KeyRange({
  keys,
  kw,
  view,
  box,
  place,
  to,
  dep,
}: {
  keys: number[];
  kw: number;
  /** px that are seen of the keyboard */
  view: number;
  box: React.RefObject<HTMLDivElement | null>;
  /** brings a white key to the middle */
  place: (at: number) => void;
  to?: Target;
  dep: string;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const grip = useRef<number | null>(null);
  const first = whiteIndex(keys[0]);
  const whites = whiteIndex(keys[keys.length - 1]) - first + 1;
  const shown = Math.min(whites, view / kw);
  const all = shown > whites - 0.05;
  useDown(strip, dep, to, undefined, mini);
  // follows the keyboard below without drawing the page again
  const follow = useCallback((): void => {
    const b = box.current;
    const f = frame.current;
    const s = strip.current;
    if (!b || !f || !s) return;
    const left = b.scrollLeft / kw;
    f.style.left = `${(left / whites) * 100}%`;
    f.style.width = `${(shown / whites) * 100}%`;
    const from = whiteAt(first + Math.ceil(left - 0.3));
    const last = whiteAt(first + Math.min(whites, Math.floor(left + shown + 0.3)) - 1);
    s.setAttribute('aria-valuenow', String(from));
    s.setAttribute('aria-valuetext', `${noteName(from)} ถึง ${noteName(last)}`);
  }, [box, kw, shown, whites, first]);
  useLayoutEffect(follow);
  useEffect(() => {
    const b = box.current;
    b?.addEventListener('scroll', follow, { passive: true });
    return () => b?.removeEventListener('scroll', follow);
  }, [box, follow]);
  const at = (e: React.PointerEvent): number => {
    const r = strip.current!.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * whites;
  };
  const now = (): number => (box.current!.scrollLeft + view / 2) / kw;
  const go = (white: number): void => place(first + Math.min(whites - shown / 2, Math.max(shown / 2, white)));
  const [less, more] = [nextKeySize(kw, -1, view, whites), nextKeySize(kw, 1, view, whites)];
  const button = (label: string, to: number | null, icon: React.ReactNode): React.ReactNode => (
    <IconButton
      label={label}
      size={26}
      className="pointer-coarse:h-9! pointer-coarse:w-10!"
      disabled={to === null}
      onClick={() => to !== null && setSettings({ keySize: to })}
    >
      {icon}
    </IconButton>
  );
  return (
    <div className="flex shrink-0 items-center gap-1 bg-panel px-1 pb-1 pointer-coarse:pb-0.5">
      {button('ลดขนาดคีย์', less, <Minus size={14} />)}
      <div
        ref={strip}
        role="slider"
        tabIndex={all ? -1 : 0}
        aria-label="เลื่อนช่วงเสียงของคีย์บอร์ด"
        aria-valuemin={keys[0]}
        aria-valuemax={keys[keys.length - 1]}
        aria-disabled={all}
        data-tip={all ? undefined : 'ลากเพื่อเลื่อนไปเล่นช่วงเสียงอื่น'}
        className={clsx(
          'relative h-5 min-w-0 flex-1 touch-none overflow-hidden rounded-xs bg-well pointer-coarse:h-7',
          !all && 'cursor-grab active:cursor-grabbing',
        )}
        onPointerDown={(e) => {
          if (e.button || all) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          const x = at(e);
          // outside of the bright part it comes to the finger first
          if (Math.abs(x - now()) > shown / 2) go(x);
          grip.current = x - now();
        }}
        onPointerMove={(e) => {
          if (grip.current !== null) go(at(e) - grip.current);
        }}
        onPointerUp={() => {
          grip.current = null;
        }}
        onPointerCancel={() => {
          grip.current = null;
        }}
        onKeyDown={(e) => {
          const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7, Home: -99, End: 99 }[e.key];
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          go(now() + d);
        }}
      >
        {keys.map((p) => {
          const black = isBlackKey(p);
          const x = whiteIndex(p) - first + (black ? 0.69 : 0);
          return (
            <i
              key={p}
              aria-hidden
              data-mini={p}
              className={clsx(
                'absolute top-0 data-down:bg-accent',
                black ? 'z-1 h-[58%] bg-well' : 'h-full border-r border-well bg-control',
              )}
              style={{ left: `${(x / whites) * 100}%`, width: `${((black ? 0.62 : 1) / whites) * 100}%` }}
            />
          );
        })}
        <div
          ref={frame}
          aria-hidden
          className={clsx('pointer-events-none absolute inset-y-0 z-2 rounded-xs', !all && 'bg-accent/20 ring-1 ring-accent ring-inset')}
        />
      </div>
      {button('เพิ่มขนาดคีย์', more, <Plus size={14} />)}
    </div>
  );
}
