'use client';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight, Keyboard as KeyboardIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { targetKey, type Target } from '@/audio/engine/performer';
import { kitOf, type Gear } from '@/audio/instruments/gear';
import { engineNow, getEngine } from '@/studio/engine';
import { keyLetter, shiftOctave, shiftVelocity } from '@/studio/keys';
import { padKeyMap } from '@/studio/padKeys';
import { useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { BAR_BUTTON, IconButton } from '@/ui/Button';
import { mainTime } from '@/ui/focus';
import { useLatest } from '@/ui/frame';
import { padTone } from '../tools/padTone';

const play = (pitch: number, velocity: number, source: string, time: number, to?: Target): void => {
  const e = engineNow();
  if (e) {
    void e.resume();
    e.performer.noteOn(pitch, velocity, source, time, to);
  } else
    void getEngine()
      .then(async (x) => {
        await x.resume();
        x.performer.noteOn(pitch, velocity, source, undefined, to);
        setTimeout(() => x.performer.noteOff(pitch, source), 350);
      })
      .catch(() => {});
};
const stop = (pitch: number, source: string, time: number): void => engineNow()?.performer.noteOff(pitch, source, time);

/** how hard a pen or finger presses, where the screen can tell; null where it cannot, or when every hit is to be equal */
export function pressed(e: React.PointerEvent): number | null {
  if (useSettings.getState().evenTouch || e.pointerType === 'mouse') return null;
  // screens without a sensor report a constant
  if (!(e.pressure > 0) || e.pressure === 0.5 || e.pressure === 1) return null;
  return Math.round(24 + 103 * Math.min(1, Math.pow(e.pressure, 0.7)));
}

/** fingers, mouse and pen: each pointer holds one key and may slide on to others */
export function usePointers(find: (x: number, y: number) => { pitch: number; velocity: number } | null, to?: Target) {
  const held = useRef(new Map<number, number>());
  // nothing rings on when the instrument goes away under a finger
  useEffect(() => {
    const keys = held.current;
    return () => {
      for (const [id, pitch] of keys) stop(pitch, `ptr${id}`, performance.now());
      keys.clear();
    };
  }, []);
  const time = (e: React.PointerEvent): number => mainTime(e.timeStamp, e.currentTarget.ownerDocument.defaultView);
  const enter = (e: React.PointerEvent): void => {
    const k = find(e.clientX, e.clientY);
    const old = held.current.get(e.pointerId);
    if (k?.pitch === old) return;
    const src = `ptr${e.pointerId}`;
    if (old !== undefined) stop(old, src, time(e));
    if (k) {
      held.current.set(e.pointerId, k.pitch);
      play(k.pitch, pressed(e) ?? k.velocity, src, time(e), to);
    } else held.current.delete(e.pointerId);
  };
  const leave = (e: React.PointerEvent): void => {
    const old = held.current.get(e.pointerId);
    if (old !== undefined) {
      stop(old, `ptr${e.pointerId}`, time(e));
      held.current.delete(e.pointerId);
    }
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      enter(e);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (held.current.has(e.pointerId)) enter(e);
    },
    onPointerUp: leave,
    onPointerCancel: leave,
  };
}
/** light up keys that are down, whichever way they were pressed; `to` watches one instrument instead of the one in focus */
export function useDown(
  box: React.RefObject<HTMLElement | null>,
  dep: unknown,
  to?: Target,
  hit?: (pitch: number, velocity: number, el: HTMLElement) => void,
  /** which element shows a note, where there are several */
  locate?: (root: HTMLElement, pitch: number) => HTMLElement | null,
): void {
  const f = useLatest(hit);
  const where = useLatest(locate);
  const key = to ? targetKey(to) : '';
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        const own = (): string => key || targetKey(e.target);
        const root = box.current;
        const at = (pitch: number): HTMLElement | null | undefined =>
          root && (where.current ? where.current(root, pitch) : root.querySelector<HTMLElement>(`[data-key="${pitch}"]`));
        off = e.performer.on((x) => {
          if (x.type !== 'key' || x.target !== own()) return;
          const el = at(x.pitch);
          if (!el) return;
          if (x.on) {
            el.dataset.down = '';
            f.current?.(x.pitch, x.velocity, el);
          } else if (!e.performer.downOn(x.target).has(x.pitch)) delete el.dataset.down;
        });
        for (const pitch of e.performer.downOn(own()).keys()) {
          const el = at(pitch);
          if (el) el.dataset.down = '';
        }
      })
      .catch(() => {});
    const root = box.current;
    return () => {
      gone = true;
      off?.();
      root?.querySelectorAll<HTMLElement>('[data-down]').forEach((el) => delete el.dataset.down);
    };
  }, [box, dep, key, f, where]);
}

/** keys that are down on an instrument right now, lowest first */
export function useHeld(to?: Target): number[] {
  const key = to ? targetKey(to) : '';
  const [held, set] = useState<number[]>([]);
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        const read = (): void => set([...e.performer.downOn(key || targetKey(e.target)).keys()].sort((a, b) => a - b));
        read();
        off = e.performer.on((x) => {
          if (x.type === 'key') read();
        });
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
      set([]);
    };
  }, [key]);
  return held;
}

/** the pads of a drum kit */
export function DrumPads({
  preset,
  gear,
  selected,
  onSelect,
  className,
  to,
  notes,
}: {
  preset: InstrumentPreset;
  /** what was put on the set or taken away */
  gear?: Gear;
  selected?: number | null;
  onSelect?: (note: number) => void;
  className?: string;
  to?: Target;
  /** only these pads */
  notes?: number[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const typing = useUi((s) => s.typing);
  const kit = kitOf(preset.source!, gear);
  const pads = (kit?.pads ?? []).filter((p) => !p.off && (!notes || notes.includes(p.note)));
  const chosen = useSettings((s) => s.padKeys);
  const keys = useMemo(() => (kit ? padKeyMap(kit, chosen) : new Map<number, string>()), [kit, chosen]);
  useDown(box, preset.id, to);
  const find = (x: number, y: number): { pitch: number; velocity: number } | null => {
    const el = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-key]');
    if (!el || !box.current?.contains(el)) return null;
    const b = el.getBoundingClientRect();
    onSelect?.(Number(el.dataset.key));
    return { pitch: Number(el.dataset.key), velocity: Math.round(66 + 58 * Math.min(1, Math.max(0, (y - b.top) / b.height))) };
  };
  const pointers = usePointers(find, to);
  return (
    <div
      ref={box}
      role="group"
      aria-label={`แผ่นกลอง ${preset.name}`}
      className={clsx('grid touch-none auto-rows-fr grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5 select-none', className)}
      {...pointers}
    >
      {pads.map((p) => (
        <div
          key={p.note}
          data-key={p.note}
          data-tone={padTone(p)}
          className={clsx(
            'flex min-h-11 flex-col justify-between rounded-sm bg-accent-low p-2 transition-colors duration-75 data-down:bg-accent data-down:text-on-accent',
            selected === p.note ? 'outline-[1.5px] outline-ink outline-solid' : 'hover:brightness-125',
          )}
        >
          <span className="truncate text-xs font-medium">{p.name}</span>
          {typing && keys.has(p.note) && (
            <span className="text-2xs leading-none opacity-65 pointer-coarse:hidden">{keyLetter(keys.get(p.note)!)}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/** octave, velocity and the switch for playing with the computer keyboard */
export function PlayControls({
  drum,
  plain,
}: {
  drum: boolean;
  /** without velocity, where it has a control of its own */ plain?: boolean;
}) {
  const { typing, octave } = useUi();
  const velocity = useSettings((s) => s.typingVelocity);
  const row = useSettings((s) => s.keyLayout === 'row');
  return (
    <div className="flex shrink-0 items-center gap-x-3 text-xs text-dim">
      <button
        type="button"
        role="switch"
        aria-checked={typing}
        aria-label="เล่นด้วยคีย์บอร์ดคอม"
        data-tip={`${typing ? 'ปิด' : 'เปิด'}การเล่นด้วยคีย์บอร์ดคอม ${drum ? 'ปุ่ม A S D F… ตีกลอง' : row ? 'ปุ่ม A W S E D… เล่นโน้ต' : 'เปลี่ยนผังปุ่มได้ในตัวเลือกการเล่น'}`}
        onClick={() => setUi({ typing: !typing })}
        className={clsx(
          BAR_BUTTON,
          'w-9 px-0! max-md:hidden',
          typing ? 'bg-accent-low text-accent-high' : 'hover:bg-control hover:text-ink',
        )}
      >
        <KeyboardIcon size={17} />
      </button>
      {!drum && (
        <span className="flex items-center gap-0.5">
          <IconButton label="ลดคู่แปด" keys={row ? 'Z' : '↓'} size={30} className="pointer-coarse:size-10!" onClick={() => shiftOctave(-1)}>
            <ChevronLeft size={15} />
          </IconButton>
          <span className="w-16 text-center whitespace-nowrap tabular-nums max-sm:w-14">Octave {octave}</span>
          <IconButton label="เพิ่มคู่แปด" keys={row ? 'X' : '↑'} size={30} className="pointer-coarse:size-10!" onClick={() => shiftOctave(1)}>
            <ChevronRight size={15} />
          </IconButton>
        </span>
      )}
      {typing && !plain && (row || drum) && (
        <span className="flex items-center gap-0.5 max-md:hidden">
          <IconButton label="เบาลง" keys="C" size={26} onClick={() => shiftVelocity(-10)}>
            <ChevronLeft size={15} />
          </IconButton>
          <span className="w-20 text-center tabular-nums">Velocity {velocity}</span>
          <IconButton label="ดังขึ้น" keys="V" size={26} onClick={() => shiftVelocity(10)}>
            <ChevronRight size={15} />
          </IconButton>
        </span>
      )}
    </div>
  );
}
