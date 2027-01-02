'use client';
import { useEffect, useRef } from 'react';
import { onLevel, resetPeak, type Level } from '@/studio/meters';
import { fit, useDpr, useSize } from './canvas';
import { formatDb, meterUnit } from './level';
import { color } from './theme';

/** px of one lamp of the ladder, and of the dark between two */
const LAMP = 3;
const STEP = LAMP + 1;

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
    grad.addColorStop(0, color('brand'));
    grad.addColorStop(y, color('brand'));
    grad.addColorStop(y, color('warn'));
    grad.addColorStop(r, color('warn'));
    grad.addColorStop(r, color('rec-lamp'));
    grad.addColorStop(1, color('rec-lamp'));
    const back = color('well');
    const dark = new Path2D();
    for (let p = LAMP; p < len; p += STEP)
      if (vertical) dark.rect(0, h - p - 1, w, 1);
      else dark.rect(p, 0, 1, h);
    const draw = (s: Level): void => {
      const g = fit(c, w, h);
      [
        [s.l, s.holdL],
        [s.r, s.holdR],
      ].forEach(([v, hold], i) => {
        const at = i * (bar + 1);
        // lamps are on or off, never half
        const n = Math.round((meterUnit(v) * len) / STEP) * STEP;
        const p = Math.floor((meterUnit(hold) * len) / STEP) * STEP;
        g.fillStyle = back;
        if (vertical) g.fillRect(at, 0, bar, h);
        else g.fillRect(0, at, w, bar);
        g.fillStyle = grad;
        if (vertical) g.fillRect(at, h - n, bar, n);
        else g.fillRect(0, at, n, bar);
        if (p > 2) {
          if (vertical) g.fillRect(at, h - p - LAMP, bar, LAMP);
          else g.fillRect(p, at, LAMP, bar);
        }
      });
      g.fillStyle = back;
      g.fill(dark);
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
