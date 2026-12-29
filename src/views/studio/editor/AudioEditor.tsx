'use client';
import { clsx } from 'clsx';
import { Crop, FlipHorizontal2, Gauge, Layers, ListPlus, Repeat, Scissors, SquareSplitHorizontal } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { num } from '@/model/params';
import { clamp, dbToGain, formatTime, secondsToBeats } from '@/model/time';
import type { AudioClip, Project, Track } from '@/model/types';
import { selectTake, setClip, splitAt, toggleLoop, trimmed, updateClips } from '@/studio/actions/clips';
import { assetManager } from '@/studio/assets';
import { clipSeconds, cropRange, cutRange, normalizeClip, reverseClip, takeToTrack } from '@/studio/audioTools';
import { useKeyArea } from '@/studio/keys';
import { position, seek } from '@/studio/transport';
import { useAssetVersion } from '@/studio/useAsset';
import { endGesture } from '@/store/project';
import { Button, IconButton } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { useFrame, useLatest } from '@/ui/frame';
import { Knob } from '@/ui/Knob';
import { color, FONT, mix } from '@/ui/theme';
import { drawWave } from '@/ui/waveform';
import { fadeShape } from '../timeline/clipArt';

const RULER = 22;
const HANDLE = 9;
const GAIN = num('gain', 'ระดับเสียงคลิป', -30, 30, 0, { unit: 'dB', step: 0.1, origin: 0 });
const NICE = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60, 300];

/** The real samples of a clip: trim, fade, choose a part and cut it out, pick another take. */
export function AudioEditor({ clip, track, project }: { clip: AudioClip; track: Track; project: Project }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const dpr = useDpr();
  const version = useAssetVersion(clip.assetId);
  const { bpm } = project;
  const buffer = assetManager.buffer(clip.assetId);
  const missing = assetManager.missing(clip.assetId);
  /** what is shown: the whole file, or for loops the clip as it plays */
  const total = clip.loop ? clip.duration : (buffer?.duration ?? clip.offset + clip.duration);
  const lead = clip.loop ? 0 : clip.offset;
  const [zoom, setZoom] = useState(1);
  const pps = (Math.max(50, w - 2) / Math.max(0.05, total)) * zoom;
  const [range, setRange] = useState<[number, number] | null>(null);
  const [draft, setDraft] = useState<AudioClip | null>(null);
  const shown = draft ?? clip;
  const showLead = clip.loop ? 0 : shown.offset;
  useEffect(() => {
    setZoom(1);
    setRange(null);
  }, [clip.id, clip.assetId]);

  const paint = (): void => {
    const c = cv.current;
    const s = scroller.current;
    if (!c || !s || !w || !h) return;
    const g = fit(c, w, h);
    const sl = s.scrollLeft;
    const X = (t: number): number => t * pps - sl;
    const body = h - RULER;
    const a = X(showLead);
    const z = X(showLead + shown.duration);
    g.fillStyle = color('raised');
    g.fillRect(0, 0, w, RULER);
    const unit = NICE.find((u) => u * pps >= 70) ?? 600;
    g.font = `400 12px ${FONT}`;
    g.textBaseline = 'middle';
    // seconds counted from the beginning of the clip
    for (let i = Math.floor((sl / pps - showLead) / unit); (i * unit + showLead) * pps < sl + w; i++) {
      const x = Math.round(X(i * unit + showLead));
      g.fillStyle = color('edge');
      g.fillRect(x, 8, 1, h - 8);
      g.fillStyle = i < 0 ? color('faint') : color('dim');
      g.fillText(`${i < 0 ? '−' : ''}${formatTime(Math.abs(i * unit), unit < 1 ? (unit < 0.1 ? 3 : 1) : 0)}`, x + 4, 11);
    }
    if (range) {
      const [r0, r1] = [X(lead + Math.min(...range)), X(lead + Math.max(...range))];
      g.fillStyle = color('accent', 0.2, g.canvas);
      g.fillRect(r0, RULER, r1 - r0, body);
    }
    if (buffer) {
      const peaks = assetManager.peaks(clip.assetId);
      const base = {
        source: { buffer, peaks },
        sampleRate: buffer.sampleRate,
        channels: buffer.numberOfChannels,
        secPerPx: 1 / pps,
        top: RULER + 2,
        height: body - 4,
        split: body > 120,
        gain: dbToGain(shown.gain),
      };
      const left = Math.max(0, a);
      const right = Math.min(w, z);
      if (!clip.loop) {
        g.globalAlpha = 0.3;
        drawWave(g, { ...base, offset: sl / pps, x0: Math.max(0, X(0)), x1: Math.max(0, Math.min(w, a)), color: color('faint') });
        drawWave(g, { ...base, offset: sl / pps, x0: Math.max(0, Math.min(w, z)), x1: Math.min(w, X(total)), color: color('faint') });
        g.globalAlpha = 1;
      }
      if (right > left)
        drawWave(g, {
          ...base,
          offset: clip.loop ? shown.offset + sl / pps : sl / pps,
          loop: clip.loop,
          x0: left,
          x1: right,
          color: mix(track.color, 'white', 0.82),
          shape: (x) => fadeShape(shown, (x + sl) / pps - showLead),
        });
      g.fillStyle = color('ink', 0.16);
      g.fillRect(left, RULER + body / 2 - 0.5, right - left, 1);
    }
    if (clip.loop) {
      g.fillStyle = color('ink', 0.35);
      const every = clip.loop.length;
      for (let t = every - (clip.offset - clip.loop.start); t < clip.duration - 0.001; t += every)
        g.fillRect(Math.round(X(t)), RULER, 1, body);
    }
    /* edges and fades */
    g.fillStyle = color('ink');
    g.fillRect(a, RULER, 2, body);
    g.fillRect(z - 2, RULER, 2, body);
    g.beginPath();
    g.roundRect(a, RULER + body / 2 - 13, 6, 26, 2);
    g.roundRect(z - 6, RULER + body / 2 - 13, 6, 26, 2);
    g.fill();
    g.strokeStyle = color('ink', 0.75);
    g.lineWidth = 1.25;
    const fi = X(showLead + shown.fadeIn);
    const fo = X(showLead + shown.duration - shown.fadeOut);
    g.beginPath();
    if (shown.fadeIn > 0.004) {
      g.moveTo(a, h);
      g.lineTo(fi, RULER + 1);
    }
    if (shown.fadeOut > 0.004) {
      g.moveTo(fo, RULER + 1);
      g.lineTo(z, h);
    }
    g.stroke();
    g.fillRect(fi - (shown.fadeIn > 0.004 ? 4 : 0), RULER, 8, 8);
    g.fillRect(fo - (shown.fadeOut > 0.004 ? 4 : 8), RULER, 8, 8);
  };
  const latest = useLatest(paint);
  useLayoutEffect(() => {
    latest.current();
  }, [clip, draft, range, w, h, pps, dpr, version, track.color, latest]);
  useFrame(() => {
    const l = line.current;
    const s = scroller.current;
    if (!l || !s) return;
    const t = clipSeconds(clip, position(), bpm);
    const x = (lead + t) * pps - s.scrollLeft;
    const on = t >= 0 && t <= clip.duration && x >= 0 && x <= w;
    l.style.visibility = on ? '' : 'hidden';
    if (on) l.style.transform = `translateX(${x}px)`;
  });
  const anchor = useRef<{ t: number; x: number } | null>(null);
  const zoomBy = (f: number, x = w / 2): void => {
    const s = scroller.current;
    if (!s) return;
    anchor.current = { t: (s.scrollLeft + x) / pps, x };
    setZoom((z) => clamp(z * f, 1, Math.max(1, (total * 4000) / Math.max(1, w))));
  };
  const zoomNow = useLatest(zoomBy);
  useLayoutEffect(() => {
    const k = anchor.current;
    const s = scroller.current;
    if (k && s) {
      s.scrollLeft = k.t * pps - k.x;
      anchor.current = null;
      latest.current();
    }
  }, [pps, latest]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const f = (e: WheelEvent): void => {
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      if (e.shiftKey) scroller.current!.scrollLeft += e.deltaY;
      else zoomNow.current(Math.exp(-clamp(e.deltaY, -60, 60) * (e.deltaMode ? 0.05 : 0.005)), e.clientX - el.getBoundingClientRect().left);
    };
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, [box, zoomNow]);

  const zoneAt = (x: number, y: number): 'start' | 'end' | 'fadeIn' | 'fadeOut' | 'wave' | 'ruler' => {
    const s = scroller.current!;
    const a = lead * pps - s.scrollLeft;
    const z = (lead + clip.duration) * pps - s.scrollLeft;
    if (y < RULER) return 'ruler';
    if (y < RULER + 14) {
      if (Math.abs(x - (a + clip.fadeIn * pps + (clip.fadeIn > 0.004 ? 0 : 4))) < 9) return 'fadeIn';
      if (Math.abs(x - (z - clip.fadeOut * pps - (clip.fadeOut > 0.004 ? 0 : 4))) < 9) return 'fadeOut';
    }
    return Math.abs(x - a - 2) < HANDLE ? 'start' : Math.abs(x - z + 2) < HANDLE ? 'end' : 'wave';
  };
  const down = (e: React.PointerEvent): void => {
    if (e.button) return;
    const el = e.currentTarget as HTMLElement;
    const b = el.getBoundingClientRect();
    const s = scroller.current!;
    const time = (x: number): number => (x - b.left + s.scrollLeft) / pps - lead;
    const zone = zoneAt(e.clientX - b.left, e.clientY - b.top);
    el.setPointerCapture(e.pointerId);
    const t0 = time(e.clientX);
    let next = clip;
    let moved = false;
    const beatAt = (t: number): number => clip.start + secondsToBeats(t, bpm);
    const move = (x: PointerEvent): void => {
      const t = time(x.clientX);
      if (!moved && Math.abs(t - t0) * pps < 3) return;
      moved = true;
      if (zone === 'ruler') {
        void seek(Math.max(0, beatAt(clamp(t, 0, clip.duration))));
        return;
      }
      if (zone === 'wave') {
        setRange([clamp(t0, 0, clip.duration), clamp(t, 0, clip.duration)]);
        return;
      }
      next =
        zone === 'fadeIn'
          ? { ...clip, fadeIn: clamp(t, 0, clip.duration - clip.fadeOut) }
          : zone === 'fadeOut'
            ? { ...clip, fadeOut: clamp(clip.duration - t, 0, clip.duration - clip.fadeIn) }
            : (trimmed(clip, zone, beatAt(zone === 'start' ? Math.min(t, clip.duration - 0.02) : Math.max(t, 0.02)), bpm) as AudioClip);
      setDraft(next);
    };
    const up = (x: PointerEvent): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      setDraft(null);
      if (!moved) {
        if (zone === 'wave' || zone === 'ruler') {
          setRange(null);
          if (t0 >= 0 && t0 <= clip.duration) void seek(Math.max(0, beatAt(t0)));
        }
        return;
      }
      if (x.type === 'pointercancel' || next === clip) return;
      updateClips([clip.id], () => next, zone === 'start' || zone === 'end' ? 'ย่อขยายคลิป' : 'ปรับ Fade');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const span: [number, number] | null = range && Math.abs(range[1] - range[0]) > 0.005 ? [Math.min(...range), Math.max(...range)] : null;
  const cut = (close: boolean): void => {
    if (span) {
      cutRange(clip.id, span[0], span[1], close);
      setRange(null);
    }
  };
  const keys = useKeyArea('notes', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if ((e.code === 'Delete' || e.code === 'Backspace') && span) {
      cut(false);
      return true;
    }
    if (e.code === 'Escape' && range) {
      setRange(null);
      return true;
    }
    return false;
  });
  const inside = (): boolean => {
    const t = clipSeconds(clip, position(), bpm);
    return t > 0.01 && t < clip.duration - 0.01;
  };
  return (
    <div {...keys} className="flex min-h-0 min-w-0 flex-1 max-md:flex-col">
      <div className="flex w-[15.5rem] shrink-0 flex-col gap-2.5 overflow-y-auto border-r border-line bg-panel p-3 max-md:w-full max-md:flex-row max-md:flex-wrap max-md:border-r-0 max-md:border-b">
        <div className="flex items-start gap-1">
          <Knob
            def={GAIN}
            value={clip.gain}
            onChange={(gain) => setClip(clip.id, { gain }, 'ปรับระดับเสียงคลิป', `gain.${clip.id}`)}
            onEnd={endGesture}
            className="w-24!"
          />
          <dl className="min-w-0 flex-1 pt-0.5 text-2xs leading-relaxed text-dim [&_dd]:text-ink">
            <div className="flex justify-between">
              <dt>ยาว</dt>
              <dd>{formatTime(shown.duration, 2)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Fade in</dt>
              <dd>{shown.fadeIn.toFixed(2)} s</dd>
            </div>
            <div className="flex justify-between">
              <dt>Fade out</dt>
              <dd>{shown.fadeOut.toFixed(2)} s</dd>
            </div>
          </dl>
        </div>
        <div className="grid grid-cols-2 gap-1.5 max-md:flex max-md:flex-wrap [&>button]:justify-start [&>button]:px-2">
          <Button size="sm" icon={<Gauge size={14} />} data-tip="ขยายเสียงให้จุดดังสุดอยู่ที่ −1 dB" onClick={() => void normalizeClip(clip.id)}>
            Normalize
          </Button>
          <Button size="sm" icon={<FlipHorizontal2 size={14} />} onClick={() => void reverseClip(clip.id)}>
            กลับหลัง
          </Button>
          <Button
            size="sm"
            icon={<SquareSplitHorizontal size={14} />}
            onClick={() => {
              if (inside()) splitAt([clip.id], position());
              else splitAt([clip.id], clip.start + secondsToBeats(clip.duration / 2, bpm));
            }}
          >
            แบ่งคลิป
          </Button>
          <Button
            size="sm"
            icon={<Repeat size={14} className={clip.loop ? 'text-copper' : ''} />}
            aria-pressed={!!clip.loop}
            onClick={() => toggleLoop([clip.id])}
          >
            {clip.loop ? 'เลิกวนซ้ำ' : 'วนซ้ำ'}
          </Button>
        </div>
        {(clip.takes?.length ?? 0) > 1 && (
          <div className="max-md:w-full">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold">
              <Layers size={14} />
              เทคที่อัดไว้
            </h3>
            <ul className="mt-1 max-h-32 overflow-y-auto">
              {clip.takes!.map((t) => (
                <li key={t.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={t.id === clip.activeTake}
                    onClick={() => selectTake(clip.id, t.id)}
                    className={clsx(
                      'h-7 min-w-0 flex-1 truncate rounded-sm px-2 text-left text-xs',
                      t.id === clip.activeTake ? 'bg-accent-low font-medium text-accent-high' : 'text-dim hover:bg-control hover:text-ink',
                    )}
                  >
                    {t.name} <span className="tabular-nums">{formatTime(t.duration, 1)}</span>
                  </button>
                  <IconButton label={`แยก ${t.name} เป็นแทร็กใหม่`} size={26} onClick={() => takeToTrack(clip.id, t.id)}>
                    <ListPlus size={14} />
                  </IconButton>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div ref={box} className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-well select-none max-md:min-h-40">
        <canvas ref={cv} aria-label="รูปคลื่นเสียงของคลิป" role="img" className="absolute inset-0" style={{ width: w, height: h }} />
        <div
          ref={scroller}
          className="absolute inset-0 touch-pan-x overflow-x-auto overflow-y-hidden"
          onScroll={() => latest.current()}
          onPointerDown={down}
          onDoubleClick={() => setRange([0, clip.duration])}
          onPointerMove={(e) => {
            if (e.buttons) return;
            const b = e.currentTarget.getBoundingClientRect();
            const zone = zoneAt(e.clientX - b.left, e.clientY - b.top);
            e.currentTarget.style.cursor = zone === 'wave' || zone === 'ruler' ? 'text' : 'ew-resize';
          }}
        >
          <div style={{ width: total * pps, height: '100%' }} />
        </div>
        <div
          ref={line}
          aria-hidden
          className="pointer-events-none absolute left-0 w-0.5 bg-accent"
          style={{ top: RULER - 6, bottom: 0, visibility: 'hidden' }}
        />
        {!buffer && (
          <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-dim">
            {missing ? 'ไม่พบไฟล์เสียงนี้ในเครื่อง คลิปจะเงียบ' : 'กำลังโหลดเสียง…'}
          </p>
        )}
        {span ? (
          <div className="absolute bottom-3 left-1/2 flex max-w-[96%] -translate-x-1/2 animate-pop flex-wrap items-center justify-center gap-1.5 rounded-md border border-line bg-raised p-1.5 shadow-pop">
            <span className="px-1.5 text-2xs text-dim tabular-nums">{(span[1] - span[0]).toFixed(2)} วินาที</span>
            <Button size="sm" icon={<Scissors size={14} />} onClick={() => cut(false)}>
              ตัดออก
            </Button>
            <Button size="sm" onClick={() => cut(true)}>
              ตัดแล้วดึงชิด
            </Button>
            <Button
              size="sm"
              icon={<Crop size={14} />}
              onClick={() => {
                cropRange(clip.id, span[0], span[1]);
                setRange(null);
              }}
            >
              เก็บเฉพาะช่วงนี้
            </Button>
          </div>
        ) : (
          buffer && (
            <p className="pointer-events-none absolute right-3 bottom-3 text-2xs text-faint max-md:hidden">
              ลากบนคลื่นเสียงเพื่อเลือกช่วง ลากขอบเพื่อตัดหัวท้าย หมุนล้อเมาส์เพื่อซูม
            </p>
          )
        )}
      </div>
    </div>
  );
}
