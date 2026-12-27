'use client';
import { useEffect, useRef, useState } from 'react';
import { byKeyboard } from './focus';

interface Drag {
  from: number;
  to: number;
  dy: number;
  height: number;
}
const scrollerOf = (el: HTMLElement | null): HTMLElement | null => {
  for (let e = el?.parentElement; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  return null;
};
/** what the user can press inside a row keeps working; everything else of the row can be dragged with the mouse */
const BUSY = 'button, a, input, textarea, select, [role="button"], [contenteditable]';

/** A list that is put in order by dragging its rows, with the mouse, a finger on the handle, or the arrow keys. */
export function useSortable(onMove: (from: number, to: number) => void) {
  const list = useRef<HTMLElement>(null);
  const [drag, set] = useState<Drag | null>(null);
  const [said, say] = useState('');
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const rows = (): HTMLElement[] => [...(list.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? [])];

  const begin = (e: React.PointerEvent, from: number): void => {
    if (e.button || stop.current) return;
    const el = e.currentTarget as HTMLElement;
    const id = e.pointerId;
    const boxes = rows().map((r) => ({ top: r.offsetTop, height: r.offsetHeight }));
    const own = boxes[from];
    if (!own) return;
    const scroller = scrollerOf(list.current);
    const y0 = e.clientY;
    const s0 = scroller?.scrollTop ?? 0;
    let y = y0;
    let to = from;
    let on = false;
    let frame = 0;
    const update = (): void => {
      const dy = y - y0 + (scroller?.scrollTop ?? 0) - s0;
      const mid = own.top + own.height / 2 + dy;
      to = boxes.reduce((n, b, i) => n + Number(i !== from && b.top + b.height / 2 < mid), 0);
      set({ from, to, dy, height: own.height });
    };
    /** rows beyond the edge come into view while something is held there */
    const roll = (): void => {
      const r = scroller?.getBoundingClientRect();
      if (scroller && r) {
        const by = y < r.top + 48 ? y - r.top - 48 : y > r.bottom - 48 ? y - r.bottom + 48 : 0;
        if (by) {
          scroller.scrollTop += Math.max(-14, Math.min(14, by / 3));
          update();
        }
      }
      frame = requestAnimationFrame(roll);
    };
    const move = (x: PointerEvent): void => {
      if (x.pointerId !== id) return;
      y = x.clientY;
      if (!on) {
        if (Math.abs(y - y0) < 5) return;
        on = true;
        el.setPointerCapture(id);
        frame = requestAnimationFrame(roll);
      }
      update();
    };
    const end = (x?: PointerEvent): void => {
      if (x && x.pointerId !== id) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stop.current = null;
      set(null);
      if (on && x?.type === 'pointerup' && to !== from) onMove(from, to);
    };
    stop.current = end;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  return {
    list,
    dragging: drag?.from ?? null,
    /** spread on every row */
    row: (i: number) => ({
      'data-row': i,
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === 'mouse' && !(e.target as HTMLElement).closest(BUSY)) begin(e, i);
      },
      style: drag
        ? drag.from === i
          ? { transform: `translateY(${drag.dy}px)`, position: 'relative' as const, zIndex: 5 }
          : {
              transform: `translateY(${i > drag.from && i <= drag.to ? -drag.height : i < drag.from && i >= drag.to ? drag.height : 0}px)`,
              transition: 'transform 0.16s',
            }
        : undefined,
    }),
    /** spread on the button that a finger drags, and that the arrow keys move */
    handle: (i: number, count: number, name: string) => ({
      'aria-label': `ย้าย ${name}`,
      'data-tip': byKeyboard() ? 'กดลูกศรขึ้นหรือลงเพื่อย้าย' : 'ลากเพื่อเรียงลำดับ',
      onPointerDown: (e: React.PointerEvent) => begin(e, i),
      onKeyDown: (e: React.KeyboardEvent) => {
        const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        if (i + d < 0 || i + d >= count) return;
        const b = e.currentTarget as HTMLElement;
        onMove(i, i + d);
        say(`${name} อยู่ลำดับที่ ${i + d + 1}`);
        // the row keeps its key, so the button is the same one in another place
        requestAnimationFrame(() => b.focus());
      },
    }),
    status: (
      <span role="status" className="sr-only">
        {said}
      </span>
    ),
  };
}
