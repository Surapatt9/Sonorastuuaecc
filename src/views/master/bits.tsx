'use client';
import { clsx } from 'clsx';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SILENCE_LUFS } from '@/model/mastering';
import { engineNow, useEngine } from '@/studio/engine';

const onResize = (l: () => void): (() => void) => {
  window.addEventListener('resize', l);
  return () => window.removeEventListener('resize', l);
};
/** the window is at least this wide */
export const useWide = (px: number): boolean =>
  useSyncExternalStore(
    onResize,
    () => window.innerWidth >= px,
    () => true,
  );

const subscribe = (l: () => void): (() => void) => {
  let off = engineNow()?.player.on(l);
  const un = useEngine.subscribe((s) => {
    off?.();
    off = s.engine?.player.on(l);
    l();
  });
  return () => {
    off?.();
    un();
  };
};
export const usePlaying = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => engineNow()?.player.playing ?? false,
    () => false,
  );
/** somewhere in the song, playing or not: there is a beginning to go back to */
export const useUnderway = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => {
      const p = engineNow()?.player;
      return !!p && (p.playing || p.position > 0);
    },
    () => false,
  );
/** seconds of the mix that is loaded; 0 while there is none */
export const useDuration = (): number =>
  useSyncExternalStore(
    subscribe,
    () => engineNow()?.player.duration ?? 0,
    () => 0,
  );

export const Card = ({ className, children, ...p }: React.ComponentProps<'section'>) => (
  <section {...p} className={clsx('rounded-lg bg-panel', className)}>
    {children}
  </section>
);

/** Something to scroll in that shows that there is more below. */
export function Scroll({
  className,
  children,
  onScrolled,
}: {
  className?: string;
  children: React.ReactNode;
  onScrolled?: (on: boolean) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setMore(!e.isIntersecting), { root: box.current });
    o.observe(end.current!);
    return () => o.disconnect();
  }, []);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        onScroll={onScrolled && ((e) => onScrolled(e.currentTarget.scrollTop > 2))}
        className={clsx('min-h-0 flex-1 overflow-y-auto', className)}
      >
        {children}
        <i ref={end} aria-hidden className="block h-px" />
      </div>
      <i
        aria-hidden
        className={clsx(
          'pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-panel to-transparent transition-opacity',
          !more && 'opacity-0',
        )}
      />
    </div>
  );
}

/** From light to heavy in steps of one per cent, on a scale with eleven marks. */
export function Slide({
  value,
  onChange,
  onEnd,
  label,
  valueText,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  onEnd: () => void;
  label: string;
  valueText?: string;
  disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; v: number } | null>(null);
  const at = (x: number): number => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(100, ((x - r.left - 4) / Math.max(1, r.width - 8)) * 100));
  };
  const set = (v: number): void => {
    const n = Math.round(Math.max(0, Math.min(100, v)));
    if (n !== value) onChange(n);
  };
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={valueText ?? `${value}%`}
      aria-disabled={disabled}
      className={clsx('relative h-9 w-full cursor-ew-resize touch-none rounded-xs', disabled && 'pointer-events-none opacity-45')}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const v = at(e.clientX);
        // taking hold of the handle does not move it
        const held = Math.abs(v - value) < 4;
        drag.current = { x: e.clientX, v: held ? value : v };
        if (!held) set(v);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const w = Math.max(1, box.current!.clientWidth - 8);
        d.v = Math.max(0, Math.min(100, d.v + ((e.clientX - d.x) / w) * 100 * (e.shiftKey ? 0.2 : 1)));
        d.x = e.clientX;
        set(d.v);
      }}
      onPointerUp={() => {
        if (drag.current) onEnd();
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
        onEnd();
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        const to: Record<string, number> = {
          ArrowRight: value + step,
          ArrowUp: value + step,
          ArrowLeft: value - step,
          ArrowDown: value - step,
          PageUp: value + 10,
          PageDown: value - 10,
          Home: 0,
          End: 100,
        };
        if (!(e.key in to)) return;
        e.preventDefault();
        e.stopPropagation();
        set(to[e.key]);
      }}
    >
      <i aria-hidden className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-edge" />
      {Array.from({ length: 11 }, (_, i) => (
        <i
          key={i}
          aria-hidden
          className="absolute top-1/2 h-2.5 w-0.5 -translate-1/2 rounded-full bg-faint"
          style={{ left: `calc(4px + (100% - 8px) * ${i / 10})` }}
        />
      ))}
      <i
        aria-hidden
        className="absolute top-1/2 h-6 w-2 -translate-1/2 rounded-full bg-accent ring-4 ring-panel"
        style={{ left: `calc(4px + (100% - 8px) * ${value / 100})` }}
      />
    </div>
  );
}

export const lufs = (v: number | null | undefined): string =>
  v === null || v === undefined || !(v > SILENCE_LUFS) ? '−∞' : v.toFixed(1).replace('-', '−');
