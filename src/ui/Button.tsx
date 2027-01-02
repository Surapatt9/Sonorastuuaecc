'use client';
import { clsx } from 'clsx';
import { LoaderCircle } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

type Base = ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> };

const LOOK = {
  primary: 'face bg-key text-on-key font-semibold hover:bg-key-high active:bg-dim',
  normal: 'face bg-control text-ink font-medium hover:bg-hover active:bg-raised',
  quiet: 'text-dim font-medium hover:bg-control hover:text-ink active:bg-raised',
  danger: 'bg-rec-low text-rec-high font-medium hover:bg-rec hover:text-ink',
  record: 'face bg-rec text-ink font-semibold hover:brightness-110',
} as const;

export function Button({
  look = 'normal',
  size = 'md',
  busy,
  icon,
  children,
  className,
  disabled,
  ...p
}: Base & { look?: keyof typeof LOOK; size?: 'sm' | 'md' | 'lg'; busy?: boolean; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...p}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-sm whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45',
        LOOK[look],
        size === 'sm' ? 'h-7 px-2.5 text-xs' : size === 'lg' ? 'h-11 px-5 text-md' : 'h-9 px-3.5 text-sm',
        className,
      )}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

/** a button in the bar above an instrument; a finger gets more of it than a mouse */
export const BAR_BUTTON =
  'inline-flex h-8 shrink-0 items-center justify-center rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-150 pointer-coarse:h-10';

const TONE = {
  accent: 'bg-accent-low text-accent-high',
  copper: 'bg-copper-low text-copper',
  rec: 'bg-rec text-ink',
  ink: 'bg-hover text-ink',
} as const;

/** square button that shows only an icon; the label is read aloud and shown as a tooltip */
export function IconButton({
  label,
  keys,
  active,
  tone = 'accent',
  size = 32,
  className,
  children,
  ...p
}: Base & { label: string; keys?: string; active?: boolean; tone?: keyof typeof TONE; size?: number }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-keys={keys}
      aria-pressed={active}
      {...p}
      style={{ width: size, height: size, ...p.style }}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-sm transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-35',
        active ? TONE[tone] : 'text-dim enabled:hover:bg-control enabled:hover:text-ink enabled:active:bg-raised',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** a choice between a few options, all visible */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; tip?: string }[];
  label: string;
  /** `bar` stands next to the buttons above an instrument */
  size?: 'sm' | 'bar' | 'md';
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={clsx('readout inline-flex rounded-sm p-0.5', className)}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.tip}
          data-tip={o.tip}
          tabIndex={o.value === value || (i === 0 && !options.some((x) => x.value === value)) ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            const n = options[(i + d + options.length) % options.length];
            onChange(n.value);
            (e.currentTarget.parentElement?.children[(i + d + options.length) % options.length] as HTMLElement).focus();
          }}
          className={clsx(
            'flex flex-1 items-center justify-center gap-1.5 rounded-xs whitespace-nowrap transition-colors duration-150',
            size === 'sm' ? 'h-6 px-2 text-2xs' : size === 'bar' ? 'h-7 px-2.5 text-xs pointer-coarse:h-9 max-sm:px-2' : 'h-8 px-3 text-xs',
            o.value === value ? 'face bg-control font-semibold text-ink' : 'font-medium text-dim hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group flex w-full items-start gap-3 rounded-sm text-left disabled:opacity-45"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-dim">{hint}</span>}
      </span>
      <span
        aria-hidden
        className={clsx(
          'mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150',
          checked ? 'bg-accent' : 'bg-control group-hover:bg-hover',
        )}
      >
        <span
          className={clsx(
            'size-4 rounded-full transition-transform duration-150 ease-out',
            checked ? 'translate-x-4 bg-on-accent' : 'bg-dim',
          )}
        />
      </span>
    </button>
  );
}
