import { create } from 'zustand';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  text: string;
  action?: { label: string; run: () => void };
}
export const useToasts = create<{ items: Toast[] }>(() => ({ items: [] }));

let next = 1;
export function toast(kind: Toast['kind'], text: string, o: { action?: Toast['action']; ms?: number } = {}): number {
  const id = next++;
  // the same message twice is one message
  useToasts.setState((s) => ({ items: [...s.items.filter((t) => t.text !== text).slice(-3), { id, kind, text, action: o.action }] }));
  const ms = o.ms ?? (kind === 'error' ? 9000 : o.action ? 7000 : 4000);
  if (ms > 0) setTimeout(() => dismiss(id), ms);
  return id;
}
export const dismiss = (id: number): void => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));
