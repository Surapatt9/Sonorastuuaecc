'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Tip {
  text: string;
  keys?: string;
  box: DOMRect;
}

/** One tooltip for the whole app: any element with data-tip (and data-keys for its shortcut) gets it. */
export function Tips() {
  const [tip, set] = useState<Tip | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, place] = useState({ x: 0, y: 0 });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let at: Element | null = null;
    let warm = 0;
    const hide = (): void => {
      clearTimeout(timer);
      at = null;
      set((t) => {
        if (t) warm = performance.now();
        return null;
      });
    };
    const show = (el: Element, wait: number): void => {
      if (el === at) return;
      clearTimeout(timer);
      at = el;
      timer = setTimeout(
        () => {
          const text = el.getAttribute('data-tip');
          if (text && el.isConnected) set({ text, keys: el.getAttribute('data-keys') ?? undefined, box: el.getBoundingClientRect() });
        },
        performance.now() - warm < 400 ? 60 : wait,
      );
    };
    const over = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const el = (e.target as Element).closest?.('[data-tip]');
      if (el) show(el, 450);
      else if (at) hide();
    };
    const focus = (e: FocusEvent): void => {
      const el = (e.target as Element).closest?.('[data-tip]');
      if (el?.matches(':focus-visible')) show(el, 250);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    for (const t of ['pointerdown', 'focusout', 'keydown', 'wheel'] as const)
      document.addEventListener(t, hide, { capture: true, passive: true });
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      for (const t of ['pointerdown', 'focusout', 'keydown', 'wheel'] as const) document.removeEventListener(t, hide, { capture: true });
    };
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const { box } = tip;
    const x = Math.min(window.innerWidth - w - 6, Math.max(6, box.left + box.width / 2 - w / 2));
    const below = box.bottom + 7;
    place({ x, y: below + h > window.innerHeight - 6 ? box.top - h - 7 : below });
  }, [tip]);
  if (!tip) return null;
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-100 flex max-w-72 items-center gap-2 rounded-sm bg-ink px-2 py-1 text-2xs font-medium text-well shadow-pop"
      style={{ left: pos.x, top: pos.y }}
    >
      <span>{tip.text}</span>
      {tip.keys && <kbd className="rounded-xs bg-well/12 px-1 font-sans text-2xs font-semibold">{tip.keys}</kbd>}
    </div>,
    document.body,
  );
}
