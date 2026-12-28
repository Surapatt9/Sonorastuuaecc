'use client';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight, Hand } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { targetKey, type Target } from '@/audio/engine/performer';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { chordShape, diatonicChords, noteName, scalePitchClasses, usesFlats, type Chord } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import { useSettings } from '@/store/settings';
import { setUi } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { useDown, usePointers } from '../shared/Keyboard';

/** open strings, lowest first */
export const TUNING = { guitar: [40, 45, 50, 55, 59, 64], bass: [28, 33, 38, 43] } as const;
export type Fretted = keyof typeof TUNING;
const DOTS = new Set([3, 5, 7, 9, 12, 15, 17, 19, 21]);
const FRETS = 21;

/** The neck of a guitar or bass. Every place on it plays its own note; a finger may slide along a string or across them. */
export function Fretboard({
  kind,
  preset,
  songKey,
  to,
  velocity,
  className,
}: {
  kind: Fretted;
  preset: InstrumentPreset;
  songKey: MusicalKey;
  to: Target;
  /** every note equally loud; otherwise the place where the string is hit decides */
  velocity?: number;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [from, setFrom] = useState(0);
  const strings = TUNING[kind];
  const flats = usesFlats(songKey);
  const pcs = scalePitchClasses(songKey);
  const shown = Math.max(5, Math.min(FRETS, Math.floor((w - 44) / 52)));
  const first = Math.min(from, FRETS - shown);
  const frets = Array.from({ length: shown }, (_, i) => first + i + 1);
  const smooth = preset.id === 'fretless-bass';
  // a note exists in several places: light up the one that was touched, else the one nearest to the nut
  const touched = useRef(new Map<number, string>());
  const locate = (root: HTMLElement, pitch: number): HTMLElement | null =>
    root.querySelector<HTMLElement>(`[data-at="${touched.current.get(pitch) ?? ''}"]`) ??
    root.querySelector<HTMLElement>(`[data-key="${pitch}"]`);
  useDown(box, `${preset.id}.${first}.${shown}`, to, undefined, locate);
  const find = (x: number, y: number): { pitch: number; velocity: number } | null => {
    const el = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-key]');
    if (!el || !box.current?.contains(el)) return null;
    const pitch = Number(el.dataset.key);
    const b = el.getBoundingClientRect();
    if (!engineNow()?.performer.downOn(targetKey(to)).has(pitch)) touched.current.set(pitch, el.dataset.at!);
    return { pitch, velocity: velocity ?? Math.round(70 + 50 * (1 - Math.min(1, Math.abs((y - b.top) / b.height - 0.5) * 2))) };
  };
  const pointers = usePointers(find, to);
  const cell = (s: number, fret: number) => {
    const p = strings[s] + fret;
    const inKey = pcs.has(p % 12);
    return (
      <div
        key={`${s}.${fret}`}
        data-key={p}
        data-at={`${s}.${fret}`}
        role="button"
        aria-label={`สาย ${strings.length - s} เฟรต ${fret} ${noteName(p, flats)}`}
        className={clsx(
          'group/f relative flex min-w-0 items-center justify-center',
          fret === 0 ? 'w-11 shrink-0 bg-panel' : clsx('flex-1 border-r', smooth ? 'border-ink/8' : 'border-[#b9b4aa]/55'),
        )}
      >
        <i
          aria-hidden
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 bg-[#cfc9bd] shadow-[0_1px_2px_#000]"
          style={{ height: 1 + (strings.length - s) * (kind === 'bass' ? 0.9 : 0.45) }}
        />
        <span
          className={clsx(
            'relative flex h-6 min-w-7 items-center justify-center rounded-full px-1 text-2xs font-semibold transition-[background-color,transform] duration-75 group-hover/f:bg-hover group-hover/f:text-ink group-data-down/f:scale-110 group-data-down/f:bg-accent! group-data-down/f:text-on-accent!',
            fret === 0 ? 'bg-control text-ink' : inKey ? 'bg-[#24160d] text-[#e9e2d3]' : 'text-transparent',
          )}
        >
          {noteName(p, flats)}
        </span>
      </div>
    );
  };
  return (
    <div className={clsx('flex min-w-0', className)}>
      <div ref={box} className="flex min-w-0 flex-1 touch-none flex-col bg-well select-none" {...pointers}>
        <div
          role="group"
          aria-label={`คอ ${preset.name}`}
          className="relative flex min-h-0 flex-1 flex-col"
          style={{ minHeight: strings.length * 22 }}
        >
          <div aria-hidden className="absolute inset-y-0 right-0 left-11 flex bg-[#3b2719]">
            {frets.map((f) => (
              <span key={f} className="flex flex-1 flex-col items-center justify-around">
                {DOTS.has(f) &&
                  Array.from({ length: f === 12 ? 2 : 1 }, (_, i) => <i key={i} className="size-3 rounded-full bg-[#d9cfba]/45" />)}
              </span>
            ))}
          </div>
          {[...strings.keys()].reverse().map((s) => (
            <div key={s} className="relative flex min-h-0 flex-1">
              {cell(s, 0)}
              {frets.map((f) => cell(s, f))}
            </div>
          ))}
        </div>
        {h > 120 && (
          <div aria-hidden className="flex h-5 shrink-0 bg-panel pl-11 text-2xs text-dim tabular-nums">
            {frets.map((f) => (
              <span key={f} className="flex-1 text-center leading-5">
                {f}
              </span>
            ))}
          </div>
        )}
      </div>
      {shown < FRETS && (
        <div className="flex shrink-0 flex-col justify-center gap-1 bg-panel px-1">
          <IconButton
            label="เลื่อนไปเฟรตสูงขึ้น"
            size={30}
            disabled={first >= FRETS - shown}
            onClick={() => setFrom(Math.min(FRETS - shown, first + 3))}
          >
            <ChevronRight size={16} />
          </IconButton>
          <IconButton label="เลื่อนกลับทางหัวกีตาร์" size={30} disabled={first === 0} onClick={() => setFrom(Math.max(0, first - 3))}>
            <ChevronLeft size={16} />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** at the touch, not when the finger is lifted again; Enter and Space arrive as a click without a pointer */
const onPress = (f: () => void) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (!e.button) f();
  },
  onClick: (e: React.MouseEvent) => {
    if (!e.detail) f();
  },
});
const STRUM = 'strum';
/** Chords of the key, strummed across the strings one after the other. They ring until the next one or until the hand is laid on. */
export function Strummer({ to, songKey }: { to: Target; songKey: MusicalKey }) {
  const v = useSettings((s) => s.typingVelocity);
  const [seventh, setSeventh] = useState(false);
  const [picked, pick] = useState(0);
  const ringing = useRef<number[]>([]);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const chords = diatonicChords(songKey, seventh);
  const mute = (): void => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    for (const p of ringing.current) engineNow()?.performer.noteOff(p, STRUM);
    ringing.current = [];
  };
  useEffect(() => mute, []);
  const strum = (c: Chord, up: boolean): void => {
    const notes = chordShape(c.pitches, TUNING.guitar).filter((p): p is number => p !== null);
    if (up) notes.reverse();
    mute();
    void getEngine()
      .then(async (e) => {
        await e.resume();
        // an upstroke catches the thin strings first and hits the thick ones less
        notes.forEach((p, i) => {
          const hit = (): void => {
            ringing.current.push(p);
            e.performer.noteOn(p, Math.max(1, Math.round(v * (up ? 0.92 - i * 0.06 : 1 - i * 0.02))), STRUM, undefined, to);
          };
          if (i) timers.current.push(setTimeout(hit, i * 13));
          else hit();
        });
        timers.current.push(setTimeout(mute, 7000));
      })
      .catch(() => {});
  };
  const now = chords[picked];
  return (
    <div role="group" aria-label="ตีคอร์ด" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
      <div className="grid min-w-0 flex-1 basis-80 grid-cols-7 gap-1">
        {chords.map((c, i) => (
          <button
            key={i}
            type="button"
            aria-label={`ตีคอร์ด ${c.name}`}
            aria-pressed={picked === i}
            {...onPress(() => {
              pick(i);
              strum(c, false);
            })}
            className={clsx(
              'flex h-11 min-w-0 flex-col items-center justify-center rounded-sm leading-tight transition-colors select-none active:bg-accent active:text-on-accent',
              picked === i ? 'bg-accent-low text-accent-high' : 'bg-control hover:bg-hover',
            )}
          >
            <span className="max-w-full truncate px-0.5 text-sm font-semibold max-sm:text-xs">{c.name}</span>
            <span className="text-2xs opacity-65">{c.roman}</span>
          </button>
        ))}
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          aria-pressed={seventh}
          data-tip="เติมเสียงที่ 7 ให้ทุกคอร์ด"
          onClick={() => setSeventh(!seventh)}
          className={clsx(
            'h-11 w-10 rounded-sm text-sm font-semibold transition-colors',
            seventh ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          +7
        </button>
        {[false, true].map((up) => (
          <button
            key={String(up)}
            type="button"
            aria-label={up ? `ตีขึ้น ${now.name}` : `ตีลง ${now.name}`}
            {...onPress(() => strum(now, up))}
            className="h-11 rounded-sm bg-control px-3 text-sm font-semibold transition-colors hover:bg-hover active:bg-accent active:text-on-accent"
          >
            {up ? 'ขึ้น' : 'ลง'}
          </button>
        ))}
        <IconButton label="อุดสาย" size={44} className="bg-control" onClick={mute}>
          <Hand size={17} />
        </IconButton>
      </div>
    </div>
  );
}
/** the letters of the computer keyboard begin where the instrument does */
export function useLowOctave(kind: Fretted | null): void {
  useLayoutEffect(() => {
    if (kind) setUi({ octave: kind === 'bass' ? 2 : 3 });
  }, [kind]);
}
