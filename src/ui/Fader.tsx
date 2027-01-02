'use client';
import { clsx } from 'clsx';
import { useRef } from 'react';
import { dbToFader, faderToDb, formatDb } from './level';

interface Props {
  db: number;
  onChange: (db: number) => void;
  onEnd?: () => void;
  label: string;
  vertical?: boolean;
  className?: string;
  children?: React.ReactNode;
  color?: string;
}

/** Volume control in dB, lying down in track headers and standing up in the mixer. Double-click for 0 dB. */
export function Fader({ db, onChange, onEnd, label, vertical, className, children, color = 'var(--color-dim)' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ p: number; u: number } | null>(null);
  const u = dbToFader(db);
  const pos = (e: React.PointerEvent): number => (vertical ? -e.clientY : e.clientX);
  const span = (): number => {
    const b = ref.current!;
    return Math.max(1, vertical ? b.clientHeight - 26 : b.clientWidth - 12);
  };
  const step = (d: number): void => {
    onChange(Math.min(6, Math.max(-60, Math.round((db + d) * 10) / 10)));
    onEnd?.();
  };
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={-60}
      aria-valuemax={6}
      aria-valuenow={db}
      aria-valuetext={`${formatDb(db)} dB`}
      data-tip={vertical ? undefined : `${label} ${formatDb(db)} dB`}
      className={clsx('relative touch-none rounded-xs', vertical ? 'cursor-ns-resize' : 'cursor-ew-resize', className)}
      onPointerDown={(e) => {
        if (e.button) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        const b = ref.current!.getBoundingClientRect();
        let at = u;
        // a click far from the handle jumps there; grabbing the handle does not move it
        const click = vertical ? 1 - (e.clientY - b.top - 13) / (b.height - 26) : (e.clientX - b.left - 6) / (b.width - 12);
        if (Math.abs(click - u) * span() > (vertical ? 16 : 10) && !e.shiftKey) {
          at = Math.min(1, Math.max(0, click));
          onChange(faderToDb(at));
        }
        drag.current = { p: pos(e), u: at };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.u = Math.min(1, Math.max(0, d.u + ((pos(e) - d.p) / span()) * (e.shiftKey ? 0.15 : 1)));
        d.p = pos(e);
        const v = faderToDb(d.u);
        if (v !== db) onChange(v);
      }}
      onPointerUp={() => {
        if (drag.current) {
          drag.current = null;
          onEnd?.();
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        onEnd?.();
      }}
      onDoubleClick={() => {
        onChange(0);
        onEnd?.();
      }}
      onKeyDown={(e) => {
        const k: Record<string, () => void> = {
          ArrowUp: () => step(0.5),
          ArrowRight: () => step(0.5),
          ArrowDown: () => step(-0.5),
          ArrowLeft: () => step(-0.5),
          PageUp: () => step(3),
          PageDown: () => step(-3),
          Home: () => step(-120),
          End: () => step(120),
          Delete: () => {
            onChange(0);
            onEnd?.();
          },
          Backspace: () => {
            onChange(0);
            onEnd?.();
          },
        };
        if (k[e.key]) {
          e.preventDefault();
          e.stopPropagation();
          k[e.key]();
        }
      }}
    >
      {children}
      {vertical ? (
        <>
          <span aria-hidden className="absolute inset-y-3 left-1/2 w-1 -translate-x-1/2 rounded-full bg-well" />
          <span
            aria-hidden
            className="absolute bottom-3 left-1/2 w-1 -translate-x-1/2 rounded-full opacity-80"
            style={{ height: `calc((100% - 26px) * ${u})`, background: color }}
          />
          <span
            aria-hidden
            className="absolute left-1/2 flex h-[26px] w-[22px] -translate-x-1/2 items-center rounded-xs bg-[linear-gradient(var(--color-edge),var(--color-hover)_32%,var(--color-raised)_47%,var(--color-raised)_53%,var(--color-hover)_68%,var(--color-control))] shadow-[inset_0_1px_0_oklch(1_0_0/0.16),0_0_0_1px_oklch(0_0_0/0.45),0_3px_6px_oklch(0_0_0/0.5)]"
            style={{ bottom: `calc((100% - 26px) * ${u})` }}
          >
            <span className="h-0.5 w-full bg-ink" />
          </span>
        </>
      ) : (
        <span
          aria-hidden
          className="absolute top-1/2 h-4 w-2 -translate-y-1/2 rounded-xs bg-linear-to-r from-dim via-ink to-dim shadow-[0_0_0_1px_oklch(0_0_0/0.45),0_1px_3px_oklch(0_0_0/0.5)]"
          style={{ left: `calc(2px + (100% - 12px) * ${u})` }}
        />
      )}
    </div>
  );
}
