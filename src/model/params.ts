import type { Params } from './types';

/** One automatable control. Instruments and effects describe themselves with these; the UI is generated from them. */
export interface NumberParam {
  kind: 'number';
  key: string;
  label: string;
  min: number;
  max: number;
  default: number;
  step?: number;
  /** log = frequency/time style taper */
  curve?: 'lin' | 'log';
  unit?: string;
  /** centre detent, e.g. 0 for a gain that goes both ways */
  origin?: number;
  hint?: string;
}
export interface SelectParam {
  kind: 'select';
  key: string;
  label: string;
  default: string;
  options: { value: string; label: string }[];
  hint?: string;
}
export interface ToggleParam {
  kind: 'toggle';
  key: string;
  label: string;
  default: boolean;
  hint?: string;
}
export type ParamDef = NumberParam | SelectParam | ToggleParam;

export const num = (key: string, label: string, min: number, max: number, def: number, extra: Partial<NumberParam> = {}): NumberParam => ({
  kind: 'number',
  key,
  label,
  min,
  max,
  default: def,
  ...extra,
});
export const select = (key: string, label: string, def: string, options: [string, string][], hint?: string): SelectParam => ({
  kind: 'select',
  key,
  label,
  default: def,
  options: options.map(([value, l]) => ({ value, label: l })),
  hint,
});
export const toggle = (key: string, label: string, def: boolean, hint?: string): ToggleParam => ({
  kind: 'toggle',
  key,
  label,
  default: def,
  hint,
});

export const defaults = (defs: ParamDef[]): Params => Object.fromEntries(defs.map((d) => [d.key, d.default]));

export const n = (p: Params, key: string, fallback = 0): number => (typeof p[key] === 'number' ? (p[key] as number) : fallback);
export const s = (p: Params, key: string, fallback = ''): string => (typeof p[key] === 'string' ? (p[key] as string) : fallback);
export const b = (p: Params, key: string, fallback = false): boolean => (typeof p[key] === 'boolean' ? (p[key] as boolean) : fallback);

/** value ↔ knob position (0–1) */
export function toUnit(d: NumberParam, v: number): number {
  const x = Math.min(d.max, Math.max(d.min, v));
  if (d.curve === 'log') return Math.log(x / d.min) / Math.log(d.max / d.min);
  return (x - d.min) / (d.max - d.min);
}
export function fromUnit(d: NumberParam, u: number): number {
  const t = Math.min(1, Math.max(0, u));
  const raw = d.curve === 'log' ? d.min * Math.pow(d.max / d.min, t) : d.min + (d.max - d.min) * t;
  if (d.step) return Math.min(d.max, Math.max(d.min, Number((Math.round(raw / d.step) * d.step).toFixed(6))));
  return raw;
}

export function formatParam(d: NumberParam, v: number): string {
  const u = d.unit ?? '';
  if (u === 'Hz')
    return v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2)} kHz` : `${v < 10 ? Number(v.toFixed(v < 1 ? 2 : 1)) : Math.round(v)} Hz`;
  if (u === 'ms') return v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;
  if (u === 's') return `${v.toFixed(v < 1 ? 2 : 1)} s`;
  if (u === 'dB') return `${v > 0 && d.min < 0 ? '+' : ''}${v.toFixed(1)} dB`;
  if (u === ':1') return `${v.toFixed(1)}:1`;
  if (u === '%') return `${Math.round(v)}%`;
  if (u === 'st') return `${v > 0 ? '+' : ''}${v.toFixed(d.step && d.step < 1 ? 1 : 0)} st`;
  if (u === 'ct') return `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
  const digits = d.step && d.step >= 1 ? 0 : 2;
  return `${v.toFixed(digits)}${u ? ` ${u}` : ''}`;
}
