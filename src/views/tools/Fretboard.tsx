'use client';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SLIDE, targetKey, type Target } from '@/audio/engine/performer';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { TUNING, type Fretted } from '@/model/fretting';
import { noteName, scalePitchClasses, usesFlats } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import { dampString, pluck, setFinger, useHands } from '@/studio/guitar';
import { keyLetter } from '@/studio/keys';
import { noteKeyMap } from '@/studio/noteKeys';
import { useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { mainTime } from '@/ui/focus';
import { pressed, useDown } from '../shared/Keyboard';

const DOTS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);
export const FRETS = 21;
/** frets get narrower towards the body; less than on wood, so that the high ones can still be hit */
const width = (fret: number): number => Math.pow(2, -fret / 30);
const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export type NeckMode = 'single' | 'chord' | 'strum';
interface Finger {
  source: string;
  /** what was plucked */
  pitch: number;
  string: number;
  x: number;
  /** where a slide has got to */
  shown: HTMLElement | null;
}

/**
 * The neck of a guitar or bass. Every place on it plays its own note. A finger may slide along a string or across them.
 * With a chord mode it shows the hand that holds the chord instead, and a touch moves a finger of it.
 */
export function Fretboard({
  kind,
  preset,
  songKey,
  to,
  velocity,
  className,
  mode = 'single',
}: {
  kind: Fretted;
  preset: InstrumentPreset;
  songKey: MusicalKey;
  to: Target;
  /** every note equally loud; otherwise the place where the string is hit decides */
  velocity?: number;
  className?: string;
  mode?: NeckMode;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const neck = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(0);
  const names = useSettings((s) => s.neckNames);
  const wanted = useSettings((s) => s.neckFrets);
  const slide = useSettings((s) => s.slide);
  const typing = useUi((s) => s.typing);
  const octave = useUi((s) => s.octave);
  const chosen = useSettings((s) => s.noteKeys);
  const frets_ = useHands((s) => s.frets);
  const strings = TUNING[kind];
  const flats = usesFlats(songKey);
  const pcs = scalePitchClasses(songKey);
  const zone = mode === 'strum' ? Math.round(Math.min(280, Math.max(84, w * 0.24))) : 0;
  const shown = wanted || Math.max(4, Math.min(FRETS, Math.floor((w - zone - 60) / (w < 520 ? 42 : 58))));
  const first = Math.min(from, FRETS - shown);
  const frets = Array.from({ length: shown }, (_, i) => first + i + 1);
  const smooth = preset.id === 'fretless-bass';
  const row = (h - 20) / strings.length;

  // a chord that is held higher up brings its part of the neck into view
  const held = frets_.filter((f): f is number => !!f);
  const low = held.length ? Math.min(...held) : 0;
  const high = held.length ? Math.max(...held) : 0;
  useLayoutEffect(() => {
    if (mode === 'single' || !high) return;
    setFrom((f) => (low > f && high <= f + shown ? f : high <= shown ? 0 : Math.min(FRETS - shown, low - 1)));
  }, [low, high, shown, mode]);

  // a note exists in several places: light up the one that was touched, else the one nearest to the nut
  const touched = useRef(new Map<number, string>());
  const locate = (root: HTMLElement, pitch: number): HTMLElement | null => {
    const string = mode === 'single' ? -1 : frets_.findIndex((f, s) => f !== null && strings[s] + f === pitch);
    return (
      root.querySelector<HTMLElement>(`[data-at="${touched.current.get(pitch) ?? ''}"]`) ??
      (string >= 0 ? root.querySelector<HTMLElement>(`[data-at="${string}.${frets_[string]}"]`) : null) ??
      root.querySelector<HTMLElement>(`[data-key="${pitch}"]`)
    );
  };
  useDown(box, `${preset.id}.${first}.${shown}.${mode}`, to, (_pitch, v, el) => swing(el.dataset.at!.split('.')[0], v), locate);
  const swing = (string: string, v: number): void => {
    if (calm()) return;
    const d = 0.8 + (v / 127) * 1.8;
    for (const el of box.current?.querySelectorAll(`[data-string="${string}"]`) ?? [])
      el.animate(
        Array.from({ length: 13 }, (_, i) => ({ transform: `translateY(${(i % 2 ? -1 : 1) * d * (1 - i / 12)}px)` })),
        { duration: 420, easing: 'linear' },
      );
  };

  /* ---- fingers ---- */

  const fingers = useRef(new Map<number, Finger>());
  const back = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cellAt = (x: number, y: number): HTMLElement | null => {
    const el = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-at]');
    return el && box.current?.contains(el) ? el : null;
  };
  const place = (el: HTMLElement): { string: number; fret: number; pitch: number } => {
    const [string, fret] = el.dataset.at!.split('.').map(Number);
    return { string, fret, pitch: strings[string] + fret };
  };
  const force = (e: React.PointerEvent, el: HTMLElement): number => {
    if (velocity) return velocity;
    const b = el.getBoundingClientRect();
    return pressed(e) ?? Math.round(70 + 50 * (1 - Math.min(1, Math.abs((e.clientY - b.top) / b.height - 0.5) * 2)));
  };
  const time = (e: React.PointerEvent): number => mainTime(e.timeStamp, e.currentTarget.ownerDocument.defaultView);
  const down = (e: React.PointerEvent, el: HTMLElement): void => {
    const { string, pitch } = place(el);
    const f: Finger = { source: `ptr${e.pointerId}`, pitch, string, x: e.clientX, shown: null };
    if (!engineNow()?.performer.downOn(targetKey(to)).has(pitch)) touched.current.set(pitch, el.dataset.at!);
    fingers.current.set(e.pointerId, f);
    clearTimeout(back.current);
    const v = force(e, el);
    const at = time(e);
    const id = e.pointerId;
    const ready = engineNow();
    if (ready) {
      void ready.resume();
      ready.performer.noteOn(pitch, v, f.source, at, to);
    } else
      void getEngine()
        .then(async (x) => {
          await x.resume();
          x.performer.noteOn(pitch, v, f.source, undefined, to);
          // the very first touch may be over before there is sound
          if (fingers.current.get(id) !== f) setTimeout(() => x.performer.noteOff(pitch, f.source), 350);
        })
        .catch(() => {});
  };
  const show = (f: Finger, el: HTMLElement | null): void => {
    if (f.shown === el) return;
    if (f.shown) delete f.shown.dataset.down;
    f.shown = el;
    if (!el) return;
    box.current?.querySelector<HTMLElement>(`[data-at="${touched.current.get(f.pitch) ?? ''}"]`)?.removeAttribute('data-down');
    el.dataset.down = '';
  };
  const up = (e: React.PointerEvent): void => {
    const f = fingers.current.get(e.pointerId);
    if (!f) return;
    fingers.current.delete(e.pointerId);
    show(f, null);
    const p = engineNow()?.performer;
    if (mode === 'strum') return;
    p?.noteOff(f.pitch, f.source, time(e));
    // the string is let go where the slide ended; the pitch goes home once nothing is heard any more
    if (p && !fingers.current.size) {
      const tail = typeof preset.params.release === 'number' ? preset.params.release : 250;
      back.current = setTimeout(() => p.slide(0, undefined, to), tail * 1.4 + 60);
    }
  };
  const move = (e: React.PointerEvent): void => {
    const f = fingers.current.get(e.pointerId);
    if (!f || mode !== 'single') return;
    const el = cellAt(e.clientX, e.clientY);
    const p = engineNow()?.performer;
    if (!el || !p) {
      if (!el) up(e);
      return;
    }
    const { string, pitch, fret } = place(el);
    const by = pitch - f.pitch;
    if (slide && string === f.string && fret > 0 && Math.abs(by) <= SLIDE) {
      let st = by;
      // without frets the pitch follows the finger, not the nearest line
      if (smooth) {
        const b = el.getBoundingClientRect();
        st += Math.max(-0.5, Math.min(0.5, (e.clientX - b.left) / b.width - 0.5));
        if (Math.abs(e.clientX - f.x) < 6) st = by;
      }
      p.slide(st, time(e), to);
      if (by || f.shown) show(f, el);
      return;
    }
    if (string === f.string && pitch === f.pitch) return;
    show(f, null);
    p.noteOff(f.pitch, f.source, time(e));
    p.slide(0, time(e), to);
    down(e, el);
  };
  /** chord modes: a touch puts a finger there and lets the string be heard */
  const finger = (e: React.PointerEvent, el: HTMLElement): void => {
    const { string, fret, pitch } = place(el);
    const now = frets_[string];
    if (fret === 0 && now === 0) {
      setFinger(string, null);
      dampString(string);
      return;
    }
    const next = fret > 0 && now === fret ? 0 : fret;
    setFinger(string, next);
    const p = next === fret ? pitch : strings[string];
    touched.current.delete(p);
    pluck(string, force(e, el), to, p, time(e));
    if (mode === 'chord') fingers.current.set(e.pointerId, { source: '', pitch: p, string, x: e.clientX, shown: null });
  };
  useEffect(
    () => () => {
      const p = engineNow()?.performer;
      for (const f of fingers.current.values()) p?.noteOff(f.pitch, f.source);
      clearTimeout(back.current);
      p?.slide(0, undefined, to);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const pointers = {
    onPointerDown: (e: React.PointerEvent) => {
      const el = cellAt(e.clientX, e.clientY);
      if (e.button || !el) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (mode === 'single') down(e, el);
      else finger(e, el);
    },
    onPointerMove: move,
    onPointerUp: (e: React.PointerEvent) => {
      if (mode !== 'chord') return up(e);
      const f = fingers.current.get(e.pointerId);
      fingers.current.delete(e.pointerId);
      if (f) dampString(f.string);
    },
    onPointerCancel: up,
  };

  /* ---- drawing ---- */

  const keys = noteKeyMap(chosen);
  const base = (octave + 1) * 12;
  const lettered = new Set<number>();
  const cell = (s: number, fret: number) => {
    const p = strings[s] + fret;
    const on = mode !== 'single' && frets_[s] === fret;
    const silent = mode !== 'single' && fret === 0 && frets_[s] === null;
    const named = fret === 0 || names === 'all' || (names === 'key' && pcs.has(p % 12));
    let letter = '';
    if (typing && mode === 'single' && !lettered.has(p) && keys.has(p - base)) {
      lettered.add(p);
      letter = keyLetter(keys.get(p - base)!);
    }
    return (
      <div
        key={`${s}.${fret}`}
        data-key={p}
        data-at={`${s}.${fret}`}
        data-finger={on || undefined}
        role="button"
        aria-label={`สาย ${strings.length - s} เฟรต ${fret} ${noteName(p, flats)}`}
        aria-pressed={mode === 'single' ? undefined : on}
        className={clsx(
          'group/f relative flex min-w-0 cursor-pointer items-center justify-center',
          fret === 0
            ? 'w-12 shrink-0 bg-panel'
            : clsx('border-r-2', smooth ? 'border-ink/8' : 'border-[#c9c3b6]/60 shadow-[inset_-3px_0_2px_-2px_#0006]'),
        )}
        style={fret ? { flex: `${width(fret)} 1 0` } : undefined}
      >
        <i
          aria-hidden
          data-string={s}
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-[linear-gradient(#efe9dc,#a59d8d)] shadow-[0_2px_3px_#000a]"
          style={{ height: 1 + (strings.length - s) * (kind === 'bass' ? 1 : 0.5), marginInlineEnd: fret ? -2 : 0 }}
        />
        <span
          className={clsx(
            'relative flex h-6 min-w-7 items-center justify-center gap-1 rounded-full px-1 text-2xs font-semibold transition-[background-color,transform] duration-75 group-hover/f:bg-hover group-hover/f:text-ink group-data-down/f:scale-110 group-data-down/f:bg-accent! group-data-down/f:text-on-accent!',
            on
              ? 'h-7! min-w-8! bg-ink text-well! ring-2 ring-well/60'
              : silent
                ? 'bg-control text-faint'
                : fret === 0
                  ? 'bg-control text-ink'
                  : letter
                    ? 'bg-[#24160d] text-[#f5efe1] ring-1 ring-[#f5efe1]/35'
                    : named
                      ? pcs.has(p % 12)
                        ? 'bg-[#24160d]/90 text-[#e9e2d3]'
                        : 'bg-[#24160d]/45 text-[#e9e2d3]/55'
                      : 'text-transparent',
          )}
        >
          {silent ? '✕' : noteName(p, flats)}
          {letter && (
            <small
              className={clsx(
                'text-[0.95em] font-bold text-accent-high group-data-down/f:text-on-accent pointer-coarse:hidden',
                row > 40 && 'absolute top-full mt-px rounded-xs bg-well/80 px-1 leading-tight group-data-down/f:text-accent-high',
              )}
            >
              {letter}
            </small>
          )}
        </span>
      </div>
    );
  };
  const nut = (
    <i aria-hidden className={clsx('relative z-1 w-1.5 shrink-0', first === 0 ? 'bg-[#e9e2cf] shadow-[2px_0_4px_#0008]' : 'bg-line')} />
  );
  const flex = (f: number) => ({ flex: `${width(f)} 1 0` });
  return (
    <div className={clsx('flex min-w-0', className)}>
      <div ref={box} className="flex min-w-0 flex-1 bg-well select-none">
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            ref={neck}
            role="group"
            aria-label={`คอ ${preset.name}`}
            className="relative flex min-h-0 flex-1 touch-none flex-col"
            style={{ minHeight: strings.length * 22 }}
            {...pointers}
          >
            <div
              aria-hidden
              className="absolute inset-y-0 right-0 left-[3.375rem] flex bg-[#3b2719] bg-[repeating-linear-gradient(178deg,#0000_0_7px,#0000001f_7px_9px,#0000_9px_16px,#ffffff08_16px_17px)]"
            >
              {frets.map((f) => (
                <span key={f} style={flex(f)} className="flex flex-col items-center justify-around">
                  {DOTS.has(f) &&
                    Array.from({ length: f === 12 ? 2 : 1 }, (_, i) => (
                      <i key={i} className="rounded-full bg-[#d9cfba]/50" style={{ width: Math.min(18, 8 + row / 5), aspectRatio: 1 }} />
                    ))}
                </span>
              ))}
            </div>
            {[...strings.keys()].reverse().map((s) => (
              <div key={s} className="relative flex min-h-0 flex-1">
                {cell(s, 0)}
                {nut}
                {frets.map((f) => cell(s, f))}
              </div>
            ))}
          </div>
          {h > 120 && (
            <div aria-hidden className="flex h-5 shrink-0 bg-panel pl-[3.375rem] text-2xs text-dim tabular-nums">
              {frets.map((f) => (
                <span key={f} style={flex(f)} className={clsx('text-center leading-5', DOTS.has(f) && 'font-semibold text-ink')}>
                  {f}
                </span>
              ))}
            </div>
          )}
        </div>
        {zone > 0 && <StrumZone width={zone} preset={preset} to={to} velocity={velocity} tall={h > 120} />}
      </div>
      {shown < FRETS && (
        <div className="flex shrink-0 flex-col justify-center gap-1 bg-panel px-1">
          <IconButton
            label="เลื่อนไปเฟรตสูงขึ้น"
            size={32}
            disabled={first >= FRETS - shown}
            onClick={() => setFrom(Math.min(FRETS - shown, first + 3))}
          >
            <ChevronRight size={17} />
          </IconButton>
          <IconButton label="เลื่อนกลับทางหัวกีตาร์" size={32} disabled={first === 0} onClick={() => setFrom(Math.max(0, first - 3))}>
            <ChevronLeft size={17} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** The body, where the right hand is: drag across the strings to strum the chord that is held, tap one to pluck it. */
function StrumZone({
  width: size,
  preset,
  to,
  velocity,
  tall,
}: {
  width: number;
  preset: InstrumentPreset;
  to: Target;
  velocity?: number;
  tall: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frets = useHands((s) => s.frets);
  const strings = TUNING.guitar;
  const n = strings.length;
  const hand = useRef(new Map<number, { row: number; y: number; at: number }>());
  const acoustic = preset.group === 'Acoustic Guitar';
  const rowAt = (y: number): number => {
    const b = box.current!.getBoundingClientRect();
    return Math.floor(((y - b.top) / b.height) * n);
  };
  /** rows count from the top, where the thinnest string is */
  const hit = (row: number, v: number, at: number): void => {
    if (row < 0 || row >= n) return;
    const string = n - 1 - row;
    pluck(string, v, to, undefined, at);
    const el = box.current?.children[row]?.firstElementChild;
    if (frets[string] !== null && !calm())
      el?.animate(
        Array.from({ length: 13 }, (_, i) => ({ transform: `translateY(${(i % 2 ? -1 : 1) * 3 * (1 - i / 12)}px)` })),
        { duration: 420 },
      );
  };
  const time = (e: React.PointerEvent): number => mainTime(e.timeStamp, e.currentTarget.ownerDocument.defaultView);
  const typed = useSettings((s) => s.typingVelocity);
  return (
    <div className="flex shrink-0 flex-col border-l border-well" style={{ width: size }}>
      <div
        ref={box}
        role="group"
        aria-label="ลากผ่านสายเพื่อตีคอร์ด"
        className={clsx(
          'relative flex min-h-0 flex-1 cursor-grab touch-none flex-col active:cursor-grabbing',
          acoustic
            ? 'bg-[radial-gradient(circle_at_45%_50%,#120b06_0_24%,#d8bd88_24.5%_26%,#5c3a1e_26.5%_28%,#c08a4c_28.5%)]'
            : 'bg-[linear-gradient(90deg,#1b1d20_0_22%,#0c0d0e_22%_34%,#1b1d20_34%_66%,#0c0d0e_66%_78%,#1b1d20_78%)]',
        )}
        onPointerDown={(e) => {
          if (e.button) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const row = rowAt(e.clientY);
          hand.current.set(e.pointerId, { row, y: e.clientY, at: e.timeStamp });
          hit(row, velocity ?? pressed(e) ?? Math.round(typed * 0.85), time(e));
        }}
        onPointerMove={(e) => {
          const from = hand.current.get(e.pointerId);
          if (!from) return;
          const row = rowAt(e.clientY);
          if (row === from.row) return;
          // the faster the hand, the harder it hits
          const speed = Math.abs(e.clientY - from.y) / Math.max(4, e.timeStamp - from.at);
          const v = velocity ?? Math.round(Math.min(127, Math.max(40, typed * (0.62 + Math.min(0.62, speed * 0.42)))));
          const d = Math.sign(row - from.row);
          const crossed = Math.abs(row - from.row);
          const gap = Math.min(40, Math.max(0, e.timeStamp - from.at)) / crossed;
          for (let i = 1; i <= crossed; i++) {
            const r = from.row + d * i;
            // strings that were passed between two reports of the pointer sound one after the other
            if (i === 1 || gap < 2) hit(r, v, time(e));
            else setTimeout(() => hit(r, v, performance.now()), (i - 1) * gap);
          }
          hand.current.set(e.pointerId, { row, y: e.clientY, at: e.timeStamp });
        }}
        onPointerUp={(e) => hand.current.delete(e.pointerId)}
        onPointerCancel={(e) => hand.current.delete(e.pointerId)}
      >
        {[...strings.keys()].reverse().map((s) => (
          <div key={s} data-strum={s} className="relative min-h-0 flex-1 hover:bg-ink/6">
            <i
              aria-hidden
              className={clsx(
                'absolute inset-x-0 top-1/2 -translate-y-1/2 bg-[linear-gradient(#efe9dc,#a59d8d)] shadow-[0_2px_3px_#000a]',
                frets[s] === null && 'opacity-35',
              )}
              style={{ height: 1 + (n - s) * 0.5 }}
            />
          </div>
        ))}
      </div>
      {tall && <p className="h-5 shrink-0 truncate bg-panel px-1 text-center text-2xs leading-5 text-dim">ลากผ่านสายเพื่อดีด</p>}
    </div>
  );
}

/** the letters of the computer keyboard begin where the instrument does */
export function useLowOctave(kind: Fretted | null): void {
  useLayoutEffect(() => {
    if (!kind) return;
    setUi({ octave: kind === 'bass' ? 2 : 3 });
    return () => setUi({ octave: 4 });
  }, [kind]);
}
