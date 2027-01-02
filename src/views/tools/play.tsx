'use client';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { targetKey, type Target, type Wheel } from '@/audio/engine/performer';
import { chordName, diatonicChords, keyShort, noteName, usesFlats } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { BAR_BUTTON } from '@/ui/Button';
import { mainTime } from '@/ui/focus';
import { Pop } from '@/ui/Overlay';
import { KeyGrid } from '../studio/bar/KeyPicker';
import { KeyButton } from '../studio/bar/Transport';
import { useHeld } from '../shared/Keyboard';

/* ---- pitch bend and modulation ---- */

/** where a wheel of an instrument stands, whoever moves it */
export function useWheel(wheel: Wheel, to: Target): number {
  const [v, set] = useState(() => engineNow()?.performer.wheelOf(wheel, to) ?? (wheel === 'expression' ? 1 : 0));
  const key = targetKey(to);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        set(e.performer.wheelOf(wheel, to));
        off = e.performer.on((x) => {
          if (x.type === 'wheel' && x.wheel === wheel && x.target === key) set(x.value);
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [wheel, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}
const WHEELS: Record<Wheel, { short: string; tip: string }> = {
  pitch: { short: 'Pitch', tip: 'ลากขึ้นลงเพื่อดัดเสียง ปล่อยแล้วกลับมาตรงกลาง' },
  mod: { short: 'Mod', tip: 'ลากขึ้นเพื่อเพิ่มการสั่นของเสียง' },
  expression: { short: 'Expr', tip: 'ความดังขณะเล่น ลากลงให้แผ่ว ลากขึ้นให้เต็ม แตะสองครั้งเพื่อดังเต็ม' },
};
/** The pitch wheel jumps back to the middle, the others stay where they are left. */
function WheelStrip({ wheel, to, name }: { wheel: Wheel; to: Target; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const v = useWheel(wheel, to);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const min = wheel === 'pitch' ? -1 : 0;
  const move = (x: number, e?: { timeStamp: number; view: unknown }): void =>
    engineNow()?.performer.wheel(wheel, Math.min(1, Math.max(min, x)), e && mainTime(e.timeStamp, e.view as Window), to);
  const back = (): void => {
    if (wheel === 'pitch') move(0);
  };
  const u = wheel === 'pitch' ? (v + 1) / 2 : v;
  return (
    <div className="flex w-9 flex-col items-center gap-1">
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label={name}
        aria-valuemin={min * 100}
        aria-valuemax={100}
        aria-valuenow={Math.round(v * 100)}
        data-tip={WHEELS[wheel].tip}
        className="relative min-h-10 w-8 flex-1 cursor-ns-resize touch-none overflow-hidden readout rounded-sm"
        onPointerDown={(e) => {
          if (e.button) return;
          e.preventDefault();
          e.currentTarget.focus({ preventScroll: true });
          e.currentTarget.setPointerCapture(e.pointerId);
          void getEngine().then((x) => x.resume());
          drag.current = { y: e.clientY, v };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !box.current) return;
          move(d.v + ((d.y - e.clientY) / (box.current.clientHeight - 14)) * (wheel === 'pitch' ? 2 : 1), e.nativeEvent);
        }}
        onPointerUp={() => {
          drag.current = null;
          back();
        }}
        onPointerCancel={() => {
          drag.current = null;
          back();
        }}
        onDoubleClick={() => move(wheel === 'expression' ? 1 : 0)}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowUp' ? 0.1 : e.key === 'ArrowDown' ? -0.1 : 0;
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          move(v + d);
        }}
        onKeyUp={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') back();
        }}
      >
        {/* a metal cap on a rail, which is lit as far as the wheel is turned up */}
        <i aria-hidden className="absolute inset-y-1.5 left-1/2 w-0.5 -translate-x-1/2 bg-control" />
        {wheel === 'pitch' ? (
          <i aria-hidden className="absolute inset-x-1.5 top-1/2 h-px bg-edge" />
        ) : (
          <i
            aria-hidden
            className="absolute bottom-1.5 left-1/2 w-0.5 -translate-x-1/2 bg-accent"
            style={{ height: `calc((100% - 12px) * ${v})` }}
          />
        )}
        <i
          aria-hidden
          className="absolute inset-x-1 h-3.5 rounded-xs bg-linear-to-b from-edge to-control shadow-[inset_0_1px_0_oklch(1_0_0/0.14),0_2px_4px_oklch(0_0_0/0.5)]"
          style={{ bottom: `calc(${u * 100}% - ${2 + u * 10}px)` }}
        >
          <i className={clsx('absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2', Math.abs(v) > 0.001 ? 'bg-accent' : 'bg-dim')} />
        </i>
      </div>
      <span className="text-2xs leading-none text-dim">{WHEELS[wheel].short}</span>
    </div>
  );
}
export const Wheels = ({ to, expression, className }: { to: Target; expression?: boolean; className?: string }) => (
  <div className={clsx('flex shrink-0 gap-1 bg-panel px-1.5 py-1.5', className)}>
    <WheelStrip key={`p.${targetKey(to)}`} wheel="pitch" to={to} name="Pitch Bend" />
    <WheelStrip key={`m.${targetKey(to)}`} wheel="mod" to={to} name="Modulation Wheel" />
    {expression && <WheelStrip key={`e.${targetKey(to)}`} wheel="expression" to={to} name="Expression" />}
  </div>
);

/* ---- hands ---- */

export function SustainButton() {
  const [on, set] = useState(() => engineNow()?.performer.pedal ?? false);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        off = e.performer.on((x) => {
          if (x.type === 'pedal') set(x.on);
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
      engineNow()?.performer.sustain(false);
    };
  }, []);
  return (
    <button
      type="button"
      aria-pressed={on}
      data-tip="เสียงค้างต่อหลังปล่อยคีย์ เหมือนเหยียบ Pedal"
      onClick={() => void getEngine().then((e) => e.performer.sustain(!e.performer.pedal))}
      className={clsx(BAR_BUTTON, on ? 'bg-accent-low text-accent-high' : 'text-dim hover:bg-control hover:text-ink')}
    >
      Sustain
    </button>
  );
}
export const useTouch = (): number | undefined => {
  const even = useSettings((s) => s.evenTouch);
  const v = useSettings((s) => s.typingVelocity);
  return even ? v : undefined;
};

/* ---- chords ---- */

export function useKey(): MusicalKey {
  const song = useProject((s) => s.project?.key);
  const free = useSettings((s) => s.freeKey);
  return song ?? free;
}
export function KeyChoice({ tall }: { /** as high as the chords beside it */ tall?: boolean }) {
  const project = useProject((s) => s.project);
  const free = useSettings((s) => s.freeKey);
  if (project) return <KeyButton project={project} className={clsx('min-w-11! px-2!', tall && 'h-11! bg-control')} />;
  return (
    <Pop
      className="w-[19rem]"
      trigger={
        <button
          type="button"
          aria-label={`คีย์ ${keyShort(free)}`}
          data-tip="คีย์ของชื่อโน้ตและปุ่มคอร์ด"
          className={clsx(
            BAR_BUTTON,
            'min-w-11 gap-1 px-2! font-semibold! text-ink hover:bg-control',
            tall && 'h-11! bg-control hover:bg-hover',
          )}
        >
          {keyShort(free)}
          <ChevronDown size={13} strokeWidth={2.4} className="text-dim" />
        </button>
      }
    >
      <KeyGrid value={free} onChange={(freeKey) => setSettings({ freeKey })} />
    </Pop>
  );
}
/** the seven chords of the key, a button each; they are played and recorded like keys */
export function ChordRow({ to, low }: { to: Target; low: number }) {
  const key = useKey();
  const v = useSettings((s) => s.typingVelocity);
  const [seventh, setSeventh] = useState(false);
  const chords = diatonicChords(key, seventh);
  const down = useRef<Map<number, number[]>>(new Map());
  const press = (i: number, time?: number): void => {
    if (down.current.has(i)) return;
    let p = chords[i].pitches;
    while (p[0] < low) p = p.map((x) => x + 12);
    down.current.set(i, p);
    void getEngine()
      .then(async (e) => {
        await e.resume();
        if (down.current.get(i) !== p) return;
        for (const x of p) e.performer.noteOn(x, v, `chord${i}`, time, to);
      })
      .catch(() => {});
  };
  const lift = (i: number, time?: number): void => {
    const p = down.current.get(i);
    if (!p) return;
    down.current.delete(i);
    for (const x of p) engineNow()?.performer.noteOff(x, `chord${i}`, time);
  };
  useEffect(() => {
    const held = down.current;
    return () => {
      for (const [i, p] of held) for (const x of p) engineNow()?.performer.noteOff(x, `chord${i}`);
      held.clear();
    };
  }, []);
  return (
    <div role="group" aria-label="คอร์ดในคีย์" className="flex min-w-0 flex-1 items-center gap-1.5">
      <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
        {chords.map((c, i) => (
          <button
            key={i}
            type="button"
            aria-label={`เล่นคอร์ด ${c.name}`}
            onPointerDown={(e) => {
              if (e.button) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              press(i, mainTime(e.timeStamp, e.view as unknown as Window));
            }}
            onPointerUp={(e) => lift(i, mainTime(e.timeStamp, e.view as unknown as Window))}
            onPointerCancel={() => lift(i)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              e.stopPropagation();
              if (!e.repeat) press(i);
            }}
            onKeyUp={(e) => {
              if (e.key === 'Enter' || e.key === ' ') lift(i);
            }}
            onBlur={() => lift(i)}
            className="flex h-11 min-w-0 touch-none flex-col items-center justify-center rounded-sm bg-control lamp leading-tight transition-colors select-none hover:bg-hover active:bg-accent active:text-on-accent"
          >
            <span className="max-w-full truncate px-0.5 text-sm font-semibold max-sm:px-0 max-sm:text-xs">{c.name}</span>
            <span className="text-2xs opacity-65">{c.roman}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-pressed={seventh}
        data-tip="เติมเสียงที่ 7 ให้ทุกคอร์ด"
        onClick={() => setSeventh(!seventh)}
        className={clsx(
          'h-11 w-10 shrink-0 rounded-sm text-sm font-semibold transition-colors',
          seventh ? 'bg-accent-low text-accent-high' : 'face bg-control text-dim hover:bg-hover hover:text-ink',
        )}
      >
        +7
      </button>
    </div>
  );
}

/** what is being played right now, by name */
export function Playing({ to, big, className }: { to: Target; big?: boolean; className?: string }) {
  const key = useKey();
  const flats = usesFlats(key);
  const by = useSettings((s) => s.transpose);
  const held = useHeld(to).map((p) => p + by);
  const chord = held.length > 1 ? chordName(held, flats) : null;
  if (big)
    return (
      <div data-playing className={clsx('flex flex-col items-center justify-center gap-1 text-center', className)}>
        <p
          className={clsx('font-semibold tracking-tight', held.length ? 'text-ink' : 'text-faint')}
          style={{ fontSize: held.length ? 52 : 15, lineHeight: 1.15 }}
        >
          {held.length ? (chord ?? held.map((p) => noteName(p, flats)).join('  ')) : 'กดคีย์หรือคอร์ด ชื่อโน้ตจะขึ้นที่นี่'}
        </p>
        {chord && <p className="text-md text-dim tabular-nums">{held.map((p) => noteName(p, flats)).join('  ')}</p>}
      </div>
    );
  return (
    <p aria-live="off" data-playing className={clsx('flex min-w-0 items-baseline gap-2 text-xs text-dim', className)}>
      {held.length ? (
        <>
          {chord && <span className="text-md font-semibold text-ink">{chord}</span>}
          <span className="truncate tabular-nums">{held.map((p) => noteName(p, flats)).join(' ')}</span>
        </>
      ) : null}
    </p>
  );
}
