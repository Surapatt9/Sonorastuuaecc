'use client';
import { clsx } from 'clsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EQ_PRESETS } from '@/audio/master/presets';
import { bandCurve, cutCurve } from '@/audio/master/resolve';
import { OPEN_HIGH, OPEN_LOW } from '@/audio/master/stages';
import { toneCurve } from '@/audio/master/tone';
import { n, num, type NumberParam } from '@/model/params';
import { clamp } from '@/model/time';
import type { EqBand } from '@/model/mastering';
import { engineNow } from '@/studio/engine';
import { hearWithoutEq, pickEq, resetEq, setBand, setCut, setEqOn, useMastering, useSongMastering } from '@/studio/mastering';
import { endGesture } from '@/store/project';
import { Button, Switch } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { useFrame } from '@/ui/frame';
import { Knob } from '@/ui/Knob';
import { color, FONT } from '@/ui/theme';
import { usePlaying } from './bits';

const F0 = 20;
const F1 = 20000;
const RANGE = 15;
const PAD = 16;
const GAIN = 12;

const FREQ = num('freq', 'Frequency', 20, 20000, 1000, { unit: 'Hz', curve: 'log', step: 1 });
const DB = num('gain', 'Gain', -GAIN, GAIN, 0, { unit: 'dB', step: 0.1, origin: 0 });
const Q = num('q', 'Q Factor', 0.3, 8, 1, { curve: 'log', step: 0.01, hint: 'มากขึ้นย่านแคบลง' });
const LOW: NumberParam = num('low', 'High Pass', 20, 400, 20, { unit: 'Hz', curve: 'log', step: 1, hint: 'ตัดเสียงที่ต่ำกว่านี้' });
const HIGH: NumberParam = num('high', 'Low Pass', 2000, 20000, 20000, { unit: 'Hz', curve: 'log', step: 10, hint: 'ตัดเสียงที่สูงกว่านี้' });
const KIND: Record<EqBand['kind'], string> = { lowshelf: 'Low Shelf', bell: 'Parametric', highshelf: 'High Shelf' };

/** the filter at either end, or the number of a band */
type Dot = 'low' | 'high' | number;
const same = (a: Dot | null, b: Dot): boolean => a === b;

/** What the equaliser does, computed by the filters that process the sound, over the spectrum that is heard. */
function Graph({
  bands,
  cut,
  tone,
  enabled,
  picked,
  onPick,
}: {
  bands: EqBand[];
  cut: { low: number; high: number };
  tone: number[] | null;
  enabled: boolean;
  picked: Dot;
  onPick: (d: Dot) => void;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Dot | null>(null);
  const dpr = useDpr();
  const playing = usePlaying();
  const x = (f: number): number => PAD + (Math.log(f / F0) / Math.log(F1 / F0)) * (w - PAD * 2);
  const hz = (px: number): number => F0 * (F1 / F0) ** ((px - PAD) / Math.max(1, w - PAD * 2));
  const y = (db: number): number => h / 2 - (db / RANGE) * (h / 2 - 6);
  const dots: { id: Dot; label: string; at: [number, number] }[] = [
    { id: 'low', label: 'HP', at: [x(cut.low), y(0)] },
    ...bands.map((b, i) => ({ id: i, label: String(i + 1), at: [x(b.freq), y(b.on ? b.gain : 0)] as [number, number] })),
    { id: 'high', label: 'LP', at: [x(cut.high), y(0)] },
  ];
  useEffect(() => {
    const c = cv.current;
    if (!c || !w || !h) return;
    const g = fit(c, w, h);
    g.font = `400 12px ${FONT}`;
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const q = Math.round(x(f)) + 0.5;
      g.fillStyle = color('line', 0.7);
      g.fillRect(q, 0, 1, h);
      if (f === 100 || f === 1000 || f === 10000) {
        g.fillStyle = color('faint');
        g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), q + 4, h - 5);
      }
    }
    for (const d of [-12, -6, 0, 6, 12]) {
      g.fillStyle = color(d ? 'line' : 'edge', d ? 0.7 : 1);
      g.fillRect(0, Math.round(y(d)), w, 1);
      if (d) {
        g.fillStyle = color('faint');
        g.fillText(d > 0 ? `+${d}` : `−${-d}`, 4, Math.round(y(d)) - 3);
      }
    }
    const count = Math.max(2, Math.ceil(w / 1.5));
    const freqs = Array.from({ length: count }, (_, i) => clamp(hz((i / (count - 1)) * w), 10, 23000));
    const low = cutCurve(cut, freqs);
    const own = bandCurve(bands, freqs).map((v, i) => v + low[i]);
    const path = (v: number[]): void => {
      g.beginPath();
      v.forEach((d, i) => g[i ? 'lineTo' : 'moveTo']((i / (count - 1)) * w, clamp(y(d), -4, h + 4)));
    };
    if (tone) {
      path(toneCurve(tone, freqs));
      g.setLineDash([3, 4]);
      g.strokeStyle = color('dim', enabled ? 0.8 : 0.4);
      g.lineWidth = 1.5;
      g.stroke();
      g.setLineDash([]);
    }
    path(own);
    g.lineTo(w, y(0));
    g.lineTo(0, y(0));
    g.closePath();
    g.fillStyle = color('accent', enabled ? 0.18 : 0.05, c);
    g.fill();
    path(own);
    g.strokeStyle = enabled ? color('accent', 1, c) : color('faint');
    g.lineWidth = 2;
    g.stroke();
    for (const d of dots) {
      const [px, py] = d.at;
      const now = same(picked, d.id);
      const off = typeof d.id === 'number' ? !bands[d.id].on : d.id === 'low' ? cut.low <= OPEN_LOW : cut.high >= OPEN_HIGH;
      g.beginPath();
      g.arc(px, clamp(py, 12, h - 12), now ? 13 : 11, 0, 7);
      g.fillStyle = now ? color('accent', 1, c) : off || !enabled ? color('control') : color('ink');
      g.fill();
      if (!now && (off || !enabled)) {
        g.strokeStyle = color('edge');
        g.lineWidth = 1;
        g.stroke();
      }
      g.fillStyle = now ? color('on-accent', 1, c) : off || !enabled ? color('dim') : color('well');
      g.font = `600 ${d.label.length > 1 ? 11 : 13}px ${FONT}`;
      g.textAlign = 'center';
      g.fillText(d.label, px, clamp(py, 12, h - 12) + 4.5);
      g.textAlign = 'left';
    }
  }, [bands, cut.low, cut.high, tone, enabled, picked, w, h, dpr]); // eslint-disable-line react-hooks/exhaustive-deps

  /* the spectrum of what is heard right now */
  const ear = useRef<{ node: AnalyserNode; data: Float32Array<ArrayBuffer>; shown: Float32Array } | null>(null);
  useEffect(() => {
    const e = engineNow();
    const c = live.current;
    if (!playing || !e) return;
    const node = e.ctx.createAnalyser();
    node.fftSize = 4096;
    node.smoothingTimeConstant = 0.75;
    e.player.output.connect(node);
    ear.current = { node, data: new Float32Array(node.frequencyBinCount), shown: new Float32Array(160).fill(-100) };
    return () => {
      e.player.output.disconnect(node);
      ear.current = null;
      c?.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    };
  }, [playing]);
  useFrame(() => {
    const c = live.current;
    const a = ear.current;
    if (!c || !a || !w || !h) return;
    const g = fit(c, w, h);
    a.node.getFloatFrequencyData(a.data);
    const bin = a.node.context.sampleRate / a.node.fftSize;
    const { shown } = a;
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i < shown.length; i++) {
      const f0 = hz(((i - 0.5) / (shown.length - 1)) * w);
      const f1 = hz(((i + 0.5) / (shown.length - 1)) * w);
      const from = Math.max(1, Math.floor(f0 / bin));
      const to = Math.min(a.data.length - 1, Math.max(from, Math.ceil(f1 / bin)));
      let top = -120;
      for (let k = from; k <= to; k++) if (a.data[k] > top) top = a.data[k];
      // music falls by about 4 dB per octave; lifted by as much it lies level
      const v = top + 4 * Math.log2(Math.max(f0, 20) / 1000);
      shown[i] = Math.max(v, shown[i] - 1.6);
      g.lineTo((i / (shown.length - 1)) * w, h - clamp((shown[i] + 92) / 66, 0, 1) * h * 0.92);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fillStyle = color('ink', 0.09);
    g.fill();
  }, playing);

  const nearest = (e: { clientX: number; clientY: number }, reach: number): Dot | null => {
    const r = box.current!.getBoundingClientRect();
    let best: Dot | null = null;
    let near = reach;
    for (const d of dots) {
      // the one that is chosen lies on top of its neighbours
      const q = Math.hypot(d.at[0] - (e.clientX - r.left), clamp(d.at[1], 12, h - 12) - (e.clientY - r.top)) - (same(picked, d.id) ? 6 : 0);
      if (q < near) {
        near = q;
        best = d.id;
      }
    }
    return best;
  };
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheel.current = (e) => {
      const d = nearest(e, 20);
      if (typeof d !== 'number') return;
      e.preventDefault();
      onPick(d);
      setBand(d, { q: Math.round(clamp(bands[d].q * Math.exp(-Math.sign(e.deltaY) * 0.09), Q.min, Q.max) * 100) / 100 });
    };
  });
  useEffect(() => {
    const el = box.current;
    const f = (e: WheelEvent): void => wheel.current(e);
    el?.addEventListener('wheel', f, { passive: false });
    return () => el?.removeEventListener('wheel', f);
  }, [box]);
  return (
    <div
      ref={box}
      role="img"
      aria-label="กราฟ EQ ลากจุดเพื่อปรับความถี่และ Gain"
      className="relative min-h-48 w-full flex-1 touch-none overflow-hidden rounded-md bg-well"
      onPointerDown={(e) => {
        if (e.button) return;
        const d = nearest(e, e.pointerType === 'mouse' ? 20 : 30);
        if (d === null) return;
        drag.current = d;
        onPick(d);
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d === null) {
          e.currentTarget.style.cursor = nearest(e, 20) === null ? '' : 'grab';
          return;
        }
        const r = e.currentTarget.getBoundingClientRect();
        const f = hz(clamp(e.clientX - r.left, PAD, w - PAD));
        if (d === 'low') setCut('low', clamp(f, LOW.min, LOW.max));
        else if (d === 'high') setCut('high', clamp(f, HIGH.min, HIGH.max));
        else {
          const db = ((h / 2 - (e.clientY - r.top)) / (h / 2 - 6)) * RANGE;
          setBand(d, {
            freq: Math.round(clamp(f, FREQ.min, FREQ.max)),
            gain: Math.abs(db) < 0.35 ? 0 : Math.round(clamp(db, -GAIN, GAIN) * 10) / 10,
          });
        }
      }}
      onPointerUp={() => {
        if (drag.current !== null) endGesture();
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
        endGesture();
      }}
      onDoubleClick={(e) => {
        const d = nearest(e, 24);
        if (d === null) return;
        if (d === 'low') setCut('low', LOW.min);
        else if (d === 'high') setCut('high', HIGH.max);
        else setBand(d, { gain: 0 });
        endGesture();
      }}
    >
      <canvas ref={live} aria-hidden className="absolute inset-0 size-full" />
      <canvas ref={cv} aria-hidden className="absolute inset-0 size-full" />
    </div>
  );
}

export function EqPanel() {
  const { settings } = useSongMastering();
  const { resolved, withoutEq } = useMastering();
  const [picked, pick] = useState<Dot>(1);
  const { bands } = settings.eq;
  const cut = useMemo(() => {
    const p = resolved?.chain.values.cut ?? settings.stages.cut?.params ?? {};
    return { low: n(p, 'low', 20), high: n(p, 'high', 20000) };
  }, [resolved, settings.stages.cut]);
  const on = settings.stages.eq?.on !== false || settings.stages.cut?.on !== false;
  const band = typeof picked === 'number' ? bands[picked] : null;
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chips.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [settings.eq.preset]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        ref={chips}
        role="radiogroup"
        aria-label="EQ Preset"
        className="-mx-1 flex shrink-0 gap-1 overflow-x-auto px-1 py-0.5 [scrollbar-width:none]"
      >
        {EQ_PRESETS.map((p) => {
          const chosen = p.id === settings.eq.preset;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              data-tip={p.about}
              onClick={() => pickEq(p.id)}
              className={clsx(
                'h-9 shrink-0 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-colors',
                chosen ? 'bg-accent-low text-accent-high' : 'text-dim hover:bg-control hover:text-ink',
              )}
            >
              {p.name}
            </button>
          );
        })}
      </div>
      <Graph bands={bands} cut={cut} tone={resolved?.chain.tone ?? null} enabled={on && !withoutEq} picked={picked} onPick={pick} />
      <div className="flex shrink-0 flex-wrap items-center gap-x-5 gap-y-3">
        <div role="radiogroup" aria-label="ย่าน EQ" className="flex gap-1">
          {(['low', 0, 1, 2, 3, 4, 5, 'high'] as Dot[]).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={same(picked, d)}
              aria-label={
                d === 'low' ? 'High Pass' : d === 'high' ? 'Low Pass' : `ย่าน ${(d as number) + 1} ${KIND[bands[d as number].kind]}`
              }
              onClick={() => pick(d)}
              className={clsx(
                'flex h-9 w-8 items-center justify-center rounded-sm text-xs font-semibold tabular-nums transition-colors',
                same(picked, d) ? 'bg-accent text-on-accent' : 'bg-control text-dim hover:text-ink',
              )}
            >
              {d === 'low' ? 'HP' : d === 'high' ? 'LP' : (d as number) + 1}
            </button>
          ))}
        </div>
        <div className="flex min-h-[4.75rem] items-center gap-1">
          {band ? (
            <>
              <Knob def={FREQ} value={band.freq} onChange={(freq) => setBand(picked as number, { freq })} onEnd={endGesture} />
              <Knob def={DB} value={band.gain} onChange={(gain) => setBand(picked as number, { gain })} onEnd={endGesture} />
              <Knob def={Q} value={band.q} onChange={(q) => setBand(picked as number, { q })} onEnd={endGesture} />
              <button
                type="button"
                role="switch"
                aria-checked={band.on}
                aria-label={`ใช้ย่าน ${(picked as number) + 1}`}
                onClick={() => setBand(picked as number, { on: !band.on })}
                className={clsx('h-9 rounded-sm px-2.5 text-xs font-medium', band.on ? 'text-accent-high' : 'bg-control text-dim')}
              >
                {band.on ? 'เปิดอยู่' : 'ปิดอยู่'}
              </button>
            </>
          ) : (
            <>
              <Knob
                def={picked === 'low' ? LOW : HIGH}
                value={picked === 'low' ? cut.low : cut.high}
                onChange={(v) => setCut(picked as 'low' | 'high', v)}
                onEnd={endGesture}
                format={(v) =>
                  (picked === 'low' ? v <= OPEN_LOW : v >= OPEN_HIGH)
                    ? 'ไม่ตัด'
                    : v >= 1000
                      ? `${(v / 1000).toFixed(1)} kHz`
                      : `${Math.round(v)} Hz`
                }
              />
              <p className="max-w-52 pl-2 text-xs text-dim">
                {picked === 'low' ? 'ตัดเสียงต่ำที่ลำโพงเล่นไม่ออกแต่กินความดัง' : 'ตัดเสียงแหลมที่สูงเกินไป ปกติไม่ต้องใช้'}
              </p>
            </>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="mr-auto w-40">
          <Switch label="เปิด EQ" checked={on} onChange={setEqOn} />
        </div>
        <Button
          size="sm"
          className="h-9!"
          aria-pressed={withoutEq}
          disabled={!on}
          look={withoutEq ? 'primary' : 'normal'}
          onClick={() => hearWithoutEq(!withoutEq)}
        >
          {withoutEq ? 'กำลังฟังก่อน EQ' : 'ฟังก่อน EQ'}
        </Button>
        <Button size="sm" className="h-9!" look="quiet" onClick={resetEq}>
          Reset EQ
        </Button>
      </div>
      <p className="-mt-1 text-xs text-dim max-sm:hidden">
        เส้นทึบคือ EQ ของคุณ เส้นประคือโทนที่ Preset ใส่ให้ พื้นหลังคือเสียงที่กำลังฟัง เลื่อนล้อเมาส์บนจุดเพื่อปรับ Q
      </p>
    </div>
  );
}
