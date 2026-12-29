'use client';
import { useMemo, useRef } from 'react';
import { lfoValue, LFO_SHAPES } from '@/audio/dsp/polysynth';
import { WAVES, waveTables, type Wave } from '@/audio/dsp/wavetable';
import { divisionBeats, proDefs } from '@/audio/instruments/proParams';
import { b, formatParam, fromUnit, n, s, toUnit, type NumberParam } from '@/model/params';
import type { Params } from '@/model/types';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { useFrame } from '@/ui/frame';
import { color } from '@/ui/theme';
import { useEffect } from 'react';

/** Pictures of the settings of the pro synth. Each one is drawn from the same numbers the audio thread works with. */
const D = new Map(proDefs.map((d) => [d.key, d]));
export const nd = (key: string): NumberParam => D.get(key) as NumberParam;
export const val = (p: Params, key: string): number => n(p, key, nd(key).default);

function Canvas({
  draw,
  deps,
  label,
  className,
}: {
  draw: (g: CanvasRenderingContext2D, w: number, h: number) => void;
  deps: unknown[];
  label: string;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const dpr = useDpr();
  useEffect(() => {
    if (cv.current && w && h) draw(fit(cv.current, w, h), w, h);
  }, [w, h, dpr, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={box} role="img" aria-label={label} className={className}>
      <canvas ref={cv} className="block size-full" />
    </div>
  );
}

/** two cycles of an oscillator, with the voices of its unison behind it */
export function WaveView({ params, i, className }: { params: Params; i: number; className?: string }) {
  const wave = s(params, `osc${i}Wave`, 'sawtooth') as Wave;
  const on = b(params, `osc${i}On`);
  const level = val(params, `osc${i}Level`) / 100;
  const phase = val(params, `osc${i}Phase`) / 360;
  const voices = val(params, `osc${i}Unison`);
  const detune = val(params, `osc${i}Detune`);
  return (
    <Canvas
      className={className}
      label={`รูปคลื่น ${wave}`}
      deps={[wave, on, level, phase, voices, detune]}
      draw={(g, w, h) => {
        const mid = h / 2;
        const amp = (h / 2 - 5) * (0.25 + 0.75 * level);
        g.strokeStyle = color('line');
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(0, mid + 0.5);
        g.lineTo(w, mid + 0.5);
        g.stroke();
        const table = wave === 'noise' ? null : waveTables(WAVES.includes(wave) ? wave : 'sawtooth')[0];
        // any steady picture of noise will do, as long as it is noise
        let seed = 7;
        const noise = (): number => {
          seed = (seed * 16807) % 2147483647;
          return (seed / 1073741823.5 - 1) * 0.8;
        };
        const line = (shift: number, style: string, width: number, fill?: string): void => {
          g.beginPath();
          const step = table ? 0.5 : 1.5;
          for (let x = 0; x <= w; x += step) {
            const at = (((x / w) * 2 + phase + shift * (x / w + 0.4)) % 1) + 1;
            const v = table ? table[Math.floor((at % 1) * 4096)] : noise();
            const y = mid - v * amp;
            if (x) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.strokeStyle = style;
          g.lineWidth = width;
          g.lineJoin = 'round';
          g.stroke();
          if (fill) {
            g.lineTo(w, mid);
            g.lineTo(0, mid);
            g.closePath();
            g.fillStyle = fill;
            g.fill();
          }
        };
        if (table && voices > 1)
          for (let v = 0; v < voices; v++) {
            const k = (v / (voices - 1)) * 2 - 1;
            if (k) line((k * detune) / 260, color('accent', on ? 0.24 : 0.1, g.canvas), 1);
          }
        line(0, on ? color('accent', 1, g.canvas) : color('edge'), 1.8, on ? color('accent', 0.13, g.canvas) : undefined);
      }}
    />
  );
}

/* ---- envelopes ---- */

interface Handle {
  id: string;
  x: number;
  y: number;
  label: string;
  value: string;
}
/** points on a graph that can be dragged, or moved with the arrow keys */
function Handles({
  list,
  onMove,
  onEnd,
  w,
  h,
}: {
  list: Handle[];
  onMove: (id: string, x: number, y: number) => void;
  onEnd: () => void;
  w: number;
  h: number;
}) {
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  return list.map((p) => (
    <span
      key={p.id}
      role="slider"
      tabIndex={0}
      aria-label={p.label}
      aria-valuenow={Math.round((p.x / Math.max(1, w)) * 100)}
      aria-valuetext={p.value}
      data-tip={`${p.label} ${p.value}`}
      className="group/p absolute flex size-6 -translate-1/2 cursor-grab touch-none items-center justify-center rounded-full outline-none active:cursor-grabbing"
      style={{ left: p.x, top: p.y }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus({ preventScroll: true });
        const r = e.currentTarget.parentElement!.getBoundingClientRect();
        drag.current = { id: p.id, dx: p.x - (e.clientX - r.left), dy: p.y - (e.clientY - r.top) };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.id !== p.id) return;
        const r = e.currentTarget.parentElement!.getBoundingClientRect();
        onMove(p.id, Math.min(w, Math.max(0, e.clientX - r.left + d.dx)), Math.min(h, Math.max(0, e.clientY - r.top + d.dy)));
      }}
      onPointerUp={() => {
        drag.current = null;
        onEnd();
      }}
      onPointerCancel={() => {
        drag.current = null;
        onEnd();
      }}
      onKeyDown={(e) => {
        const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        const dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!dx && !dy) return;
        e.preventDefault();
        e.stopPropagation();
        onMove(p.id, Math.min(w, Math.max(0, p.x + dx * w * 0.02)), Math.min(h, Math.max(0, p.y + dy * h * 0.05)));
        onEnd();
      }}
    >
      <i className="size-2.5 rounded-full border-2 border-accent-high bg-well transition-transform group-hover/p:scale-130 group-focus-visible/p:scale-130 group-focus-visible/p:bg-accent-high" />
    </span>
  ));
}
type Set = (patch: Params) => void;
const PAD = 9;

/** attack, decay, sustain and release; each time stretches its own quarter of the picture */
export function EnvView({
  params,
  keys,
  onChange,
  onEnd,
  className,
}: {
  params: Params;
  keys: [string, string, string, string];
  onChange: Set;
  onEnd: () => void;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [a, d, sus, r] = keys;
  const u = (k: string): number => toUnit(nd(k), val(params, k));
  const part = Math.max(1, (w - 2 * PAD) / 4);
  const top = PAD;
  const low = h - PAD;
  const xa = PAD + part * (0.03 + 0.97 * u(a));
  const xd = xa + part * (0.03 + 0.97 * u(d));
  const xs = xd + part * 0.75;
  const xr = Math.min(w - PAD, xs + part * (0.03 + 0.97 * u(r)));
  const ys = low - (low - top) * (val(params, sus) / 100);
  const show = (k: string): string => formatParam(nd(k), val(params, k));
  const time = (k: string, x: number, from: number): number => fromUnit(nd(k), Math.min(1, Math.max(0, ((x - from) / part - 0.03) / 0.97)));
  const level = (y: number): number => Math.round(Math.min(1, Math.max(0, (low - y) / (low - top))) * 100);
  return (
    <div ref={box} className={className} style={{ position: 'relative' }}>
      <Canvas
        className="absolute inset-0"
        label={`Envelope: Attack ${show(a)}, Decay ${show(d)}, Sustain ${show(sus)}, Release ${show(r)}`}
        deps={[xa, xd, xs, xr, ys, low]}
        draw={(g) => {
          g.beginPath();
          g.moveTo(PAD, low);
          g.lineTo(xa, top);
          // decay and release fall fast at first and then more slowly, like the envelope that is heard
          g.quadraticCurveTo(xa + (xd - xa) * 0.28, ys, xd, ys);
          g.lineTo(xs, ys);
          g.quadraticCurveTo(xs + (xr - xs) * 0.28, low, xr, low);
          g.strokeStyle = color('accent', 1, g.canvas);
          g.lineWidth = 2;
          g.lineJoin = 'round';
          g.stroke();
          g.closePath();
          g.fillStyle = color('accent', 0.13, g.canvas);
          g.fill();
        }}
      />
      {w > 0 && (
        <Handles
          w={w}
          h={h}
          onEnd={onEnd}
          list={[
            { id: 'a', x: xa, y: top, label: 'Attack', value: show(a) },
            { id: 'd', x: xd, y: ys, label: 'Decay และ Sustain', value: `${show(d)}, ${show(sus)}` },
            { id: 'r', x: xr, y: low, label: 'Release', value: show(r) },
          ]}
          onMove={(id, x, y) => {
            if (id === 'a') onChange({ [a]: time(a, x, PAD) });
            else if (id === 'd') onChange({ [d]: time(d, x, xa), [sus]: level(y) });
            else onChange({ [r]: time(r, x, xs) });
          }}
        />
      )}
    </div>
  );
}

/* ---- filter ---- */

const F0 = Math.log2(20);
const F1 = Math.log2(20000);
/** the response of the filter that runs on the audio thread, at one frequency */
export function filterGain(type: string, steep: boolean, cutoff: number, resonance: number, f: number): number {
  const w = f / cutoff;
  const res = Math.min(1, resonance);
  const k = 1.42 - 1.34 * Math.pow(res, 0.75);
  const stage = (q: number, band: number): number => {
    const m = Math.hypot(1 - w * w, q * w);
    return type === 'lowpass' ? 1 / m : type === 'highpass' ? (w * w) / m : (band * w) / m;
  };
  const pre = 1 / (1 + res * 0.7);
  return pre * stage(k, (0.4 + 0.6 * k) * 1.4) * (steep ? stage(1.3, 1.3) : 1);
}
export function FilterView({
  params,
  onChange,
  onEnd,
  className,
}: {
  params: Params;
  onChange: Set;
  onEnd: () => void;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const type = s(params, 'filterType', 'lowpass');
  const steep = s(params, 'slope', '12') === '24';
  const cutoff = val(params, 'cutoff');
  const res = val(params, 'resonance') / 100;
  const env = val(params, 'envAmount') / 100;
  const x = (f: number): number => ((Math.log2(f) - F0) / (F1 - F0)) * w;
  const y = (db: number): number => ((21 - db) / 57) * h;
  const show = formatParam(nd('cutoff'), cutoff);
  return (
    <div ref={box} className={className} style={{ position: 'relative' }}>
      <Canvas
        className="absolute inset-0"
        label={`Filter ${type} ที่ ${show}`}
        deps={[type, steep, cutoff, res, env]}
        draw={(g) => {
          g.strokeStyle = color('line');
          g.lineWidth = 1;
          for (const f of [100, 1000, 10000]) {
            g.beginPath();
            g.moveTo(Math.round(x(f)) + 0.5, 0);
            g.lineTo(Math.round(x(f)) + 0.5, h);
            g.stroke();
          }
          const curve = (fc: number): void => {
            g.beginPath();
            for (let i = 0; i <= w; i += 1.5) {
              const f = Math.pow(2, F0 + (i / w) * (F1 - F0));
              const v = Math.max(-60, 20 * Math.log10(filterGain(type, steep, fc, res, f) + 1e-9));
              if (i) g.lineTo(i, y(v));
              else g.moveTo(i, y(v));
            }
          };
          if (Math.abs(env) > 0.01) {
            // where the envelope takes it at the start of a note
            curve(Math.min(20000, Math.max(20, cutoff * Math.pow(2, env * 7))));
            g.strokeStyle = color('copper', 0.75);
            g.setLineDash([4, 4]);
            g.lineWidth = 1.4;
            g.stroke();
            g.setLineDash([]);
          }
          curve(cutoff);
          g.strokeStyle = color('accent', 1, g.canvas);
          g.lineWidth = 2;
          g.lineJoin = 'round';
          g.stroke();
          g.lineTo(w + 2, h + 4);
          g.lineTo(-2, h + 4);
          g.closePath();
          g.fillStyle = color('accent', 0.13, g.canvas);
          g.fill();
        }}
      />
      {w > 0 && (
        <Handles
          w={w}
          h={h}
          onEnd={onEnd}
          list={[
            {
              id: 'f',
              x: x(cutoff),
              y: h * (0.78 - 0.62 * res),
              label: 'Cutoff และ Resonance',
              value: `${show}, ${Math.round(res * 100)}%`,
            },
          ]}
          onMove={(_, px, py) =>
            onChange({
              cutoff: Math.round(Math.min(20000, Math.max(20, Math.pow(2, F0 + (px / w) * (F1 - F0))))),
              resonance: Math.round(Math.min(1, Math.max(0, (0.78 - py / h) / 0.62)) * 100),
            })
          }
        />
      )}
    </div>
  );
}

/* ---- LFO ---- */

/** two turns of the wave and a dot that runs along it at the speed that is heard */
export function LfoView({ params, i, bpm, className }: { params: Params; i: 1 | 2; bpm: number; className?: string }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const dot = useRef<HTMLElement>(null);
  const shape = Math.max(0, (LFO_SHAPES as readonly string[]).indexOf(s(params, `lfo${i}Shape`, 'sine')));
  const on = s(params, `lfo${i}To`, 'off') !== 'off';
  const depth = val(params, `lfo${i}Depth`) / 100;
  const hz = b(params, `lfo${i}Sync`) ? bpm / 60 / divisionBeats(s(params, `lfo${i}Div`, '1/4')) : val(params, `lfo${i}Rate`);
  // steps of the random shape stay the same from one drawing to the next
  const steps = useMemo(() => [0.55, -0.7], []);
  const at = (u: number): number => lfoValue(shape, u % 1, steps[Math.floor(u) % 2]);
  const amp = (h / 2 - 7) * (0.18 + 0.82 * depth);
  const run = useRef({ t: 0, u: 0 });
  useFrame(
    (now) => {
      const r = run.current;
      r.u = (r.u + (Math.min(100, now - r.t) / 1000) * hz) % 2;
      r.t = now;
      if (dot.current) dot.current.style.transform = `translate(${(r.u / 2) * w - 4.5}px, ${h / 2 - at(r.u) * amp - 4.5}px)`;
    },
    on && w > 0,
  );
  return (
    <div ref={box} className={className} style={{ position: 'relative' }}>
      <Canvas
        className="absolute inset-0"
        label={`LFO ${i} ${hz.toFixed(2)} Hz`}
        deps={[shape, on, depth]}
        draw={(g, W, H) => {
          g.beginPath();
          for (let x = 0; x <= W; x++) {
            const y = H / 2 - at(Math.min(1.9999, (x / W) * 2)) * amp;
            if (x) g.lineTo(x, y);
            else g.moveTo(x, y);
          }
          g.strokeStyle = on ? color('accent', 1, g.canvas) : color('edge');
          g.lineWidth = 1.8;
          g.lineJoin = 'round';
          g.stroke();
        }}
      />
      {on && <i ref={dot} aria-hidden className="absolute top-0 left-0 size-[9px] rounded-full bg-ink" />}
    </div>
  );
}
