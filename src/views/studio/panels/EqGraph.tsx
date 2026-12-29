'use client';
import { useEffect, useMemo, useRef } from 'react';
import { eqFilters, setEqFilters } from '@/audio/effects/nodes';
import { n } from '@/model/params';
import { clamp } from '@/model/time';
import type { Params } from '@/model/types';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { color, FONT } from '@/ui/theme';

const F0 = 20;
const F1 = 20000;
const RANGE = 18;
const PAD = 13;
interface Band {
  id: string;
  label: string;
  freq: string;
  gain?: string;
  q?: string;
}
const BANDS: Band[] = [
  { id: 'cut', label: 'LC', freq: 'lowCut' },
  { id: 'low', label: '1', freq: 'lowFreq', gain: 'lowGain' },
  { id: 'mid1', label: '2', freq: 'mid1Freq', gain: 'mid1Gain', q: 'mid1Q' },
  { id: 'mid2', label: '3', freq: 'mid2Freq', gain: 'mid2Gain', q: 'mid2Q' },
  { id: 'high', label: '4', freq: 'highFreq', gain: 'highGain' },
  { id: 'hcut', label: 'HC', freq: 'highCut' },
];

/** The curve is computed by the same filters that process the sound. Drag the dots; scroll over one to change its width. */
export function EqGraph({
  params,
  enabled,
  limits,
  onChange,
  onEnd,
}: {
  params: Params;
  enabled: boolean;
  limits: Record<string, [number, number]>;
  onChange: (patch: Params) => void;
  onEnd: () => void;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const dpr = useDpr();
  const drag = useRef<Band | null>(null);
  const last = useRef(params);
  last.current = params;
  const filters = useMemo(() => {
    const ctx = new OfflineAudioContext(1, 1, 48000);
    return { ctx, list: eqFilters(ctx) };
  }, []);
  const x = (f: number): number => PAD + (Math.log(f / F0) / Math.log(F1 / F0)) * (w - PAD * 2);
  const hz = (px: number): number => F0 * Math.pow(F1 / F0, (px - PAD) / Math.max(1, w - PAD * 2));
  const y = (db: number): number => h / 2 - (db / RANGE) * (h / 2 - 8);
  const dot = (b: Band): [number, number] => [x(clamp(n(params, b.freq, 1000), F0, F1)), y(b.gain ? n(params, b.gain) : 0)];
  useEffect(() => {
    const c = cv.current;
    if (!c || !w || !h) return;
    const g = fit(c, w, h);
    setEqFilters(filters.ctx, filters.list, params, true);
    g.font = `400 12px ${FONT}`;
    g.textBaseline = 'alphabetic';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const q = Math.round(x(f)) + 0.5;
      g.fillStyle = color('line');
      g.fillRect(q, 0, 1, h);
      if ([100, 1000, 10000].includes(f)) {
        g.fillStyle = color('faint');
        g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), q + 3, h - 4);
      }
    }
    for (const d of [-12, -6, 0, 6, 12]) {
      g.fillStyle = color(d ? 'line' : 'edge');
      g.fillRect(0, Math.round(y(d)), w, 1);
    }
    const count = Math.max(2, Math.ceil(w));
    const freqs = new Float32Array(count);
    for (let i = 0; i < count; i++) freqs[i] = Math.min(23990, Math.max(8, hz(i)));
    const total = new Float32Array(count);
    const mag = new Float32Array(count);
    const phase = new Float32Array(count);
    for (const k of filters.list) {
      k.getFrequencyResponse(freqs, mag, phase);
      for (let i = 0; i < count; i++) total[i] += 20 * Math.log10(Math.max(1e-6, mag[i]));
    }
    const path = (): void => {
      g.beginPath();
      for (let i = 0; i < count; i++) {
        const v = clamp(y(total[i]), -4, h + 4);
        if (i) g.lineTo(i, v);
        else g.moveTo(i, v);
      }
    };
    path();
    g.lineTo(w, y(0));
    g.lineTo(0, y(0));
    g.closePath();
    g.fillStyle = color('accent', enabled ? 0.16 : 0.05, g.canvas);
    g.fill();
    path();
    g.strokeStyle = enabled ? color('accent', 1, g.canvas) : color('faint');
    g.lineWidth = 2;
    g.stroke();
    for (const b of BANDS) {
      const [bx, by] = dot(b);
      g.beginPath();
      g.arc(bx, by, 9, 0, 7);
      g.fillStyle = enabled ? color('ink') : color('faint');
      g.fill();
      g.fillStyle = color('well');
      g.textAlign = 'center';
      g.font = `600 ${b.label.length > 1 ? 10 : 12}px ${FONT}`;
      g.fillText(b.label, bx, by + 4);
      g.textAlign = 'left';
    }
  }, [params, enabled, w, h, dpr, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const nearest = (e: { clientX: number; clientY: number }): Band | null => {
    const b = box.current!.getBoundingClientRect();
    const px = e.clientX - b.left;
    const py = e.clientY - b.top;
    let best: Band | null = null;
    let d = 18;
    for (const k of BANDS) {
      const [bx, by] = dot(k);
      const q = Math.hypot(bx - px, by - py);
      if (q < d) {
        d = q;
        best = k;
      }
    }
    return best;
  };
  const lim = (k: string, v: number): number => clamp(v, ...(limits[k] ?? [-Infinity, Infinity]));
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    const b = nearest(e);
    if (!b?.q) return;
    e.preventDefault();
    onChange({ [b.q]: lim(b.q, n(last.current, b.q, 1) * Math.exp(-Math.sign(e.deltaY) * 0.09)) });
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = (e: WheelEvent): void => wheel.current(e);
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, [box]);
  return (
    <div
      ref={box}
      role="img"
      aria-label="กราฟ EQ ลากจุดเพื่อปรับ"
      className="relative h-full min-h-24 w-full touch-none overflow-hidden rounded-sm bg-well"
      onPointerDown={(e) => {
        if (e.button) return;
        const b = nearest(e);
        if (!b) return;
        drag.current = b;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const b = drag.current;
        if (!b) {
          e.currentTarget.style.cursor = nearest(e) ? 'grab' : '';
          return;
        }
        const r = e.currentTarget.getBoundingClientRect();
        const f = hz(clamp(e.clientX - r.left, 0, w));
        const patch: Params = { [b.freq]: Math.round(lim(b.freq, f)) };
        if (b.gain) {
          const db = ((h / 2 - (e.clientY - r.top)) / (h / 2 - 8)) * RANGE;
          patch[b.gain] = Math.abs(db) < 0.4 ? 0 : Math.round(lim(b.gain, db) * 10) / 10;
        }
        onChange(patch);
      }}
      onPointerUp={() => {
        if (drag.current) {
          drag.current = null;
          onEnd();
        }
      }}
      onPointerCancel={() => {
        drag.current = null;
        onEnd();
      }}
      onDoubleClick={(e) => {
        const b = nearest(e);
        if (b?.gain) {
          onChange({ [b.gain]: 0 });
          onEnd();
        }
      }}
    >
      <canvas ref={cv} aria-hidden className="block size-full" />
    </div>
  );
}
