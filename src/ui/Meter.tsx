'use client';
import { useEffect, useRef } from 'react';
import { onLevel, resetPeak, type Level } from '@/studio/meters';
import { fit, useDpr, useSize } from './canvas';
import { formatDb, meterUnit } from './level';
import { color } from './theme';

/** Stereo level meter with peak hold, fed by the real signal. */
export function Meter({ source, vertical, className, label }: { source: string; vertical?: boolean; className?: string; label: string }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const dpr = useDpr();
  useEffect(() => {
    const c = cv.current;
    if (!c || !w || !h) return;
    const g0 = fit(c, w, h);
    const len = vertical ? h : w;
    const thick = vertical ? w : h;
    const bar = Math.max(1.5, (thick - 1) / 2);
    const grad = vertical ? g0.createLinearGradient(0, h, 0, 0) : g0.createLinearGradient(0, 0, w, 0);
    const y = meterUnit(-12);
    const r = meterUnit(-3);
    grad.addColorStop(0, color('accent'));
    grad.addColorStop(y - 0.04, color('accent'));
    grad.addColorStop(y + 0.06, color('warn'));
    grad.addColorStop(r - 0.02, color('warn'));
    grad.addColorStop(r + 0.02, color('rec'));
    grad.addColorStop(1, color('rec'));
    const back = color('well');
    const draw = (s: Level): void => {
      const g = fit(c, w, h);
      [
        [s.l, s.holdL],
        [s.r, s.holdR],
      ].forEach(([v, hold], i) => {
        const at = i * (bar + 1);
        const n = meterUnit(v) * len;
        const p = meterUnit(hold) * len;
        g.fillStyle = back;
        if (vertical) g.fillRect(at, 0, bar, h);
        else g.fillRect(0, at, w, bar);
        g.fillStyle = grad;
        if (vertical) g.fillRect(at, h - n, bar, n);
        else g.fillRect(0, at, n, bar);
        if (p > 2) {
          if (vertical) g.fillRect(at, h - p, bar, 1.5);
          else g.fillRect(p - 1.5, at, 1.5, bar);
        }
      });
    };
    return onLevel(source, draw);
  }, [source, vertical, w, h, dpr]);
  return (
    <div ref={box} role="img" aria-label={label} className={className}>
      <canvas ref={cv} className="block size-full" />
    </div>
  );
}

/** highest level so far; red after clipping, click to reset */
export function PeakReadout({ source, className }: { source: string; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(
    () =>
      onLevel(source, (s) => {
        const el = ref.current;
        if (!el) return;
        const t = s.max <= -60 ? '−∞' : formatDb(Math.min(s.max, 12));
        if (el.textContent !== t) el.textContent = t;
        el.style.background = s.clip ? 'var(--color-rec)' : '';
        el.style.color = s.clip ? 'var(--color-ink)' : '';
      }),
    [source],
  );
  return (
    <button
      ref={ref}
      type="button"
      aria-label="Peak สูงสุด (dBFS) คลิกเพื่อรีเซ็ต"
      data-tip="Peak สูงสุด คลิกเพื่อรีเซ็ต"
      onClick={() => resetPeak(source)}
      className={className}
    >
      −∞
    </button>
  );
}
