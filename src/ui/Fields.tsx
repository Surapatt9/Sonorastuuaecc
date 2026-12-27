'use client';
import { clsx } from 'clsx';
import { useEffect, useRef, useState, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { byKeyboard } from './focus';

/** number that can be typed, stepped with the arrow keys or scrubbed by dragging its label */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  step = 1,
  digits = 0,
  label,
  className,
  ...p
}: { value: number; onCommit: (v: number) => void; min: number; max: number; step?: number; digits?: number; label: string } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'min' | 'max' | 'step'
>) {
  const show = (v: number): string => String(Number(v.toFixed(digits)));
  const [text, set] = useState<string | null>(null);
  const commit = (): void => {
    if (text === null) return;
    const v = Number.parseFloat(text.replace(',', '.'));
    if (Number.isFinite(v)) onCommit(Math.min(max, Math.max(min, v)));
    set(null);
  };
  return (
    <input
      {...p}
      type="text"
      inputMode="decimal"
      role="spinbutton"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      value={text ?? show(value)}
      className={className}
      onFocus={(e) => {
        set(show(value));
        const el = e.currentTarget;
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.select();
        });
      }}
      onChange={(e) => set(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          set(null);
          const el = e.currentTarget;
          requestAnimationFrame(() => el.blur());
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const base = Number.parseFloat(text ?? '') || value;
          const v = Math.min(max, Math.max(min, base + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)));
          onCommit(v);
          set(show(v));
        }
      }}
    />
  );
}

/** a list to choose from; after choosing with the mouse the keyboard goes back to the song */
export function Select({ label, className, children, onChange, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <select
      aria-label={label}
      {...p}
      onChange={(e) => {
        const el = e.currentTarget;
        onChange?.(e);
        if (!byKeyboard()) el.blur();
      }}
      onKeyDown={(e) => {
        if (e.code !== 'Space' || byKeyboard()) e.stopPropagation();
      }}
      className={clsx('field pick', className)}
    >
      {children}
    </select>
  );
}

/** text that turns into a field on double-click or Enter */
export function EditableText({
  value,
  onCommit,
  label,
  className,
  editing,
  onEditing,
}: {
  value: string;
  onCommit: (v: string) => void;
  label: string;
  className?: string;
  editing?: boolean;
  onEditing?: (on: boolean) => void;
}) {
  const [own, setOwn] = useState(false);
  const on = editing ?? own;
  const set = (v: boolean): void => {
    setOwn(v);
    onEditing?.(v);
  };
  const [text, setText] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (on) {
      setText(value);
      done.current = false;
      const t = setTimeout(() => {
        ref.current?.focus();
        ref.current?.select();
      });
      return () => clearTimeout(t);
    }
    return undefined;
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps
  const end = (save: boolean): void => {
    if (done.current) return;
    done.current = true;
    if (save && text.trim() && text.trim() !== value) onCommit(text.trim());
    set(false);
  };
  if (!on)
    return (
      <span
        role="button"
        tabIndex={0}
        aria-label={`${label}: ${value}`}
        data-tip={`${value} · ดับเบิลคลิกเพื่อเปลี่ยนชื่อ`}
        className={clsx('truncate', className)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          set(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'F2') {
            e.preventDefault();
            e.stopPropagation();
            set(true);
          }
        }}
      >
        {value}
      </span>
    );
  return (
    <input
      ref={ref}
      value={text}
      aria-label={label}
      maxLength={60}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') end(true);
        if (e.key === 'Escape') end(false);
      }}
      className={clsx('min-w-0 rounded-xs bg-well px-1 outline-1 outline-accent', className)}
    />
  );
}
