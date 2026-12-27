import { useEffect, useLayoutEffect, useRef } from 'react';

type Draw = (now: number) => void;
const tasks = new Set<Draw>();
let running = 0;
const loop = (now: number): void => {
  for (const t of tasks) t(now);
  running = tasks.size ? requestAnimationFrame(loop) : 0;
};

/** one shared animation loop for playheads, meters and live waveforms; it stops when nobody listens */
export function onFrame(f: Draw): () => void {
  tasks.add(f);
  if (!running) running = requestAnimationFrame(loop);
  return () => {
    tasks.delete(f);
  };
}

export function useLatest<T>(v: T): { readonly current: T } {
  const r = useRef(v);
  useLayoutEffect(() => {
    r.current = v;
  });
  return r;
}
export function useFrame(f: Draw, on = true): void {
  const r = useLatest(f);
  useEffect(() => (on ? onFrame((t) => r.current(t)) : undefined), [on, r]);
}
