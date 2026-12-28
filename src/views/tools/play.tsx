'use client';
import { clsx } from 'clsx';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { targetKey, type Target, type Wheel } from '@/audio/engine/performer';
import { chordName, diatonicChords, keyShort, noteName, usesFlats } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { Button, IconButton } from '@/ui/Button';
import { mainTime } from '@/ui/focus';
import { Pop } from '@/ui/Overlay';
import { KeyGrid } from '../studio/bar/KeyPicker';
import { KeyButton } from '../studio/bar/Transport';
import { useHeld } from '../shared/Keyboard';

/* ---- pitch bend and modulation ---- */

/** The pitch wheel jumps back to the middle, the modulation wheel stays where it is left. */
function WheelStrip({ wheel, to, name }: { wheel: Wheel; to: Target; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [v, set] = useState(() => engineNow()?.performer.wheelOf(wheel, to) ?? 0);
  const drag = useRef<{ y: number; v: number } | null>(null);
  const key = targetKey(to);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        off = e.performer.on((x) => {
          if (x.type === 'wheel' && x.wheel === wheel && x.target === key) set(x.value);
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, [wheel, key]);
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
        data-tip={wheel === 'pitch' ? 'ลากขึ้นลงเพื่อดัดเสียง ปล่อยแล้วกลับมาตรงกลาง' : 'ลากขึ้นเพื่อเพิ่มการสั่นของเสียง'}
        className="relative min-h-10 w-8 flex-1 cursor-ns-resize touch-none overflow-hidden rounded-md bg-well"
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
        onDoubleClick={() => move(0)}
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
        {wheel === 'pitch' && <i aria-hidden className="absolute inset-x-1.5 top-1/2 h-px bg-edge" />}
        {wheel === 'mod' && <i aria-hidden className="absolute inset-x-0 bottom-0 bg-accent-low" style={{ height: `${v * 100}%` }} />}
        <i
          aria-hidden
          className={clsx('absolute inset-x-1 h-3 rounded-xs', Math.abs(v) > 0.001 ? 'bg-accent' : 'bg-hover')}
          style={{ bottom: `calc(${u * 100}% - ${2 + u * 8}px)` }}
        >
          <i className="absolute inset-x-1 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-well/60" />
        </i>
      </div>
      <span className="text-2xs leading-none text-dim">{wheel === 'pitch' ? 'Pitch' : 'Mod'}</span>
    </div>
  );
}
export const Wheels = ({ to, className }: { to: Target; className?: string }) => (
  <div className={clsx('flex shrink-0 gap-1 bg-panel px-1.5 py-1.5', className)}>
    <WheelStrip key={`p.${targetKey(to)}`} wheel="pitch" to={to} name="Pitch Bend" />
    <WheelStrip key={`m.${targetKey(to)}`} wheel="mod" to={to} name="Modulation Wheel" />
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
      className={clsx(
        'flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs font-medium transition-colors',
        on ? 'bg-accent text-on-accent' : 'bg-control text-dim hover:bg-hover hover:text-ink',
      )}
    >
      Sustain
    </button>
  );
}
export function TransposeControl() {
  const v = useSettings((s) => s.transpose);
  const set = (x: number): void => {
    engineNow()?.performer.releaseKeys();
    setSettings({ transpose: Math.min(12, Math.max(-12, x)) });
  };
  return (
    <span className="flex items-center gap-0.5 text-xs text-dim">
      <IconButton label="ลด Transpose ครึ่งเสียง" size={26} disabled={v <= -12} onClick={() => set(v - 1)}>
        <Minus size={14} />
      </IconButton>
      <button
        type="button"
        data-tip="ย้ายคีย์ที่เล่น กดเพื่อกลับเป็น 0"
        onClick={() => set(0)}
        className={clsx('w-[5.6rem] rounded-xs text-center tabular-nums hover:text-ink', v !== 0 && 'font-semibold text-accent-high')}
      >
        Transpose {v > 0 ? `+${v}` : v < 0 ? `−${-v}` : 0}
      </button>
      <IconButton label="เพิ่ม Transpose ครึ่งเสียง" size={26} disabled={v >= 12} onClick={() => set(v + 1)}>
        <Plus size={14} />
      </IconButton>
    </span>
  );
}
/** loudness of the keys: by where they are hit, or always the same */
export function TouchControl() {
  const even = useSettings((s) => s.evenTouch);
  const v = useSettings((s) => s.typingVelocity);
  return (
    <span className="flex items-center gap-2 text-xs text-dim">
      <button
        type="button"
        role="switch"
        aria-checked={even}
        data-tip={even ? 'ทุกคีย์ดังเท่ากันตามค่า Velocity' : 'กดคีย์ใกล้ขอบล่างดังกว่า ใกล้ขอบบนเบากว่า'}
        onClick={() => setSettings({ evenTouch: !even })}
        className={clsx(
          'flex h-7 items-center rounded-sm px-2 font-medium transition-colors',
          even ? 'bg-accent-low text-accent-high' : 'bg-control hover:bg-hover hover:text-ink',
        )}
      >
        ดังเท่ากันทุกคีย์
      </button>
      <label className="flex items-center gap-1.5">
        Velocity
        <input
          type="range"
          aria-label="Velocity ของคีย์"
          min={1}
          max={127}
          value={v}
          onChange={(e) => setSettings({ typingVelocity: Number(e.target.value) })}
          className="w-20"
        />
        <span className="w-6 text-ink tabular-nums">{v}</span>
      </label>
    </span>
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
export function KeyChoice({ size }: { size?: 'sm' }) {
  const project = useProject((s) => s.project);
  const free = useSettings((s) => s.freeKey);
  if (project) return <KeyButton project={project} />;
  return (
    <Pop
      className="w-[19rem]"
      trigger={
        <Button size="sm" className={size ? undefined : 'h-9!'} aria-label={`คีย์ ${keyShort(free)}`} data-tip="คีย์ของปุ่มคอร์ด">
          {keyShort(free)}
        </Button>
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
            className="flex h-11 min-w-0 touch-none flex-col items-center justify-center rounded-sm bg-control leading-tight transition-colors select-none hover:bg-hover active:bg-accent active:text-on-accent"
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
          seventh ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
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
      ) : (
        <span className="text-faint">กดคีย์เพื่อเล่น</span>
      )}
    </p>
  );
}
