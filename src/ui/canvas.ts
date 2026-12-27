import { useEffect, useLayoutEffect, useState } from 'react';

/** size a canvas for the screen's pixel density and clear it; coordinates stay in CSS pixels */
export function fit(c: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = Math.max(1, Math.round(w * dpr));
  const H = Math.max(1, Math.round(h * dpr));
  if (c.width !== W) c.width = W;
  if (c.height !== H) c.height = H;
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return g;
}

/** redraws everything when the window moves to a screen with another density or the page is zoomed */
export function useDpr(): number {
  const [dpr, set] = useState(() => (typeof window === 'undefined' ? 1 : window.devicePixelRatio));
  useEffect(() => {
    const f = (): void => set(window.devicePixelRatio);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  return dpr;
}

/** the size of an element, also when it appears later than the component that measures it */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const [el, setEl] = useState<T | null>(null);
  const [size, set] = useState({ w: 0, h: 0 });
  const [ref] = useState<React.RefObject<T | null>>(() => {
    let now: T | null = null;
    return {
      get current() {
        return now;
      },
      set current(v) {
        now = v;
        setEl(v);
      },
    };
  });
  useLayoutEffect(() => {
    if (!el) return;
    const measure = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      set((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [ref, size];
}
