'use client';
import { clsx } from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { formatParam, fromUnit, toUnit, type NumberParam } from '@/model/params';
import { useLatest } from './frame';

const A0 = 135;
const SWEEP = 270;
const polar = (c: number, r: number, deg: number): string => {
  const a = (deg * Math.PI) / 180;
  return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (c: number, r: number, from: number, to: number): string =>
  Math.abs(to - from) < 0.4
    ? ''
    : `M${polar(c, r, Math.min(from, to))}A${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} 1 ${polar(c, r, Math.max(from, to))}`;

interface Props {
  def: NumberParam;
  value: number;
  onChange: (v: number) => void;
  onEnd?: () => void;
  size?: number;
  color?: string;
  disabled?: boolean;
  /** a curve moves this control during the song */ marked?: boolean;
  /** hide label and number, for tight places */ bare?: boolean;
  format?: (v: number) => string;
  className?: string;
}

/** Drag up and down, scroll while focused, use the arrow keys, type a number, or double-click for the default. */
export function Knob({
  def,
  value,
  onChange,
  onEnd,
  size = 38,
  color = 'var(--color-accent)',
  disabled,
  marked,
  bare,
  format,
  className,
}: Props) {
  const dial = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; x: number; u: number } | null>(null);
  const [typing, setTyping] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const live = useLatest({ value, onChange, def });
  const u = toUnit(def, value);
  const text = format ? format(value) : formatParam(def, value);
  const set = (x: number): void => {
    const v = fromUnit(def, x);
    if (v !== live.current.value) onChange(v);
  };
  const nudge = (d: number): void => {
    const step = def.step && def.step / (def.max - def.min) > 0.01 && def.curve !== 'log' ? def.step / (def.max - def.min) : 0.01;
    set(toUnit(def, value) + d * step);
    onEnd?.();
  };
  useEffect(() => {
    const el = dial.current;
    if (!el || disabled) return;
    // turning by wheel only after the knob was picked, so scrolling past a panel changes nothing
    const wheel = (e: WheelEvent): void => {
      if (document.activeElement !== el) return;
      e.preventDefault();
      const { def: d, value: v, onChange: f } = live.current;
      const n = fromUnit(d, toUnit(d, v) - Math.sign(e.deltaY) * (e.shiftKey ? 0.004 : 0.02));
      if (n !== v) f(n);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [disabled, live]);
  const commit = (): void => {
    const raw = Number.parseFloat((typing ?? '').replace(',', '.').replace('−', '-'));
    if (Number.isFinite(raw)) {
      const k = /k/i.test(typing ?? '') && def.unit === 'Hz' ? 1000 : 1;
      onChange(Math.min(def.max, Math.max(def.min, raw * k)));
      onEnd?.();
    }
    setTyping(null);
  };
  const c = size / 2;
  const r = c - 2;
  const origin = def.origin === undefined ? 0 : toUnit(def, def.origin);
  const at = A0 + SWEEP * u;
  const knob = (
    <div
      ref={dial}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={def.label}
      aria-valuemin={def.min}
      aria-valuemax={def.max}
      aria-valuenow={Math.round(value * 100) / 100}
      aria-valuetext={text}
      aria-disabled={disabled}
      data-tip={bare ? `${def.label} ${text}` : def.hint}
      className={clsx('relative shrink-0 cursor-ns-resize touch-none rounded-full', disabled && 'cursor-not-allowed opacity-40')}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        if (disabled || e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
        drag.current = { y: e.clientY, x: e.clientX, u };
        setActive(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const fine = e.shiftKey ? 0.12 : 1;
        d.u = Math.min(1, Math.max(0, d.u + ((d.y - e.clientY + (e.clientX - d.x) * 0.5) / 170) * fine));
        d.y = e.clientY;
        d.x = e.clientX;
        set(d.u);
      }}
      onPointerUp={() => {
        if (drag.current) {
          drag.current = null;
          setActive(false);
          onEnd?.();
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        setActive(false);
        onEnd?.();
      }}
      onDoubleClick={() => {
        if (!disabled) {
          onChange(def.default);
          onEnd?.();
        }
      }}
      onKeyDown={(e) => {
        const k: Record<string, () => void> = {
          ArrowUp: () => nudge(1),
          ArrowRight: () => nudge(1),
          ArrowDown: () => nudge(-1),
          ArrowLeft: () => nudge(-1),
          PageUp: () => nudge(10),
          PageDown: () => nudge(-10),
          Home: () => set(0),
          End: () => set(1),
          Backspace: () => onChange(def.default),
          Delete: () => onChange(def.default),
          Enter: () => setTyping(String(Math.round(value * 100) / 100)),
        };
        if (disabled || !k[e.key]) return;
        e.preventDefault();
        e.stopPropagation();
        k[e.key]();
      }}
    >
      {marked && <i aria-hidden data-marked className="absolute -top-0.5 -right-0.5 z-1 size-2 rounded-full bg-copper" />}
      {/* the turned cap, lit from above */}
      <i
        aria-hidden
        className={clsx(
          'absolute inset-[6.5px] rounded-full bg-linear-to-b shadow-[inset_0_1px_0_oklch(1_0_0/0.13),0_2px_3px_oklch(0_0_0/0.5)]',
          active ? 'from-edge to-hover' : 'from-hover to-raised',
        )}
      />
      <svg width={size} height={size} className="relative block" aria-hidden>
        <path d={arc(c, r, A0, A0 + SWEEP)} fill="none" stroke="var(--color-well)" strokeWidth={2.5} />
        <path d={arc(c, r, A0 + SWEEP * origin, at)} fill="none" stroke={color} strokeWidth={2.5} />
        <path
          d={`M${polar(c, size < 30 ? 2 : 5, at)}L${polar(c, r - 4.5, at)}`}
          stroke="var(--color-ink)"
          strokeWidth={size < 30 ? 1.5 : 2}
        />
      </svg>
    </div>
  );
  if (bare) return knob;
  return (
    <div className={clsx('flex w-[4.75rem] flex-col items-center gap-0.5', className)}>
      <span className="w-full truncate text-center text-2xs text-dim" data-tip={def.hint}>
        {def.label}
      </span>
      {knob}
      {typing === null ? (
        <button
          type="button"
          disabled={disabled}
          tabIndex={-1}
          aria-label={`พิมพ์ค่า ${def.label}`}
          onClick={() => setTyping(String(Math.round(value * 100) / 100))}
          className="max-w-full truncate rounded-xs px-1 text-2xs text-ink hover:bg-control disabled:opacity-40"
        >
          {text}
        </button>
      ) : (
        <input
          autoFocus
          value={typing}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setTyping(null);
          }}
          aria-label={def.label}
          inputMode="decimal"
          className="h-[1.1rem] w-14 rounded-xs bg-well text-center text-2xs outline-1 outline-accent"
        />
      )}
    </div>
  );
}
