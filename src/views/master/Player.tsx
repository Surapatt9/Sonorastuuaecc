'use client';
import { clsx } from 'clsx';
import { Pause, Play, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTime } from '@/model/time';
import { engineNow } from '@/studio/engine';
import { hear, seekPlayer, setLevel, setVolume, stopPlayer, togglePlayer, useMastering, useSongMastering } from '@/studio/mastering';
import { IconButton, Segmented, Switch } from '@/ui/Button';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { useFrame } from '@/ui/frame';
import { color } from '@/ui/theme';
import { drawWave } from '@/ui/waveform';
import { useDuration, usePlaying, useUnderway } from './bits';

export function PlayButton({ size = 52 }: { size?: number }) {
  const playing = usePlaying();
  const ready = useMastering((s) => s.phase === 'ready');
  return (
    <button
      type="button"
      aria-label={playing ? 'หยุดชั่วคราว' : 'เล่น'}
      data-tip={playing ? 'หยุดชั่วคราว' : 'เล่น'}
      data-keys="Space"
      disabled={!ready}
      onClick={() => void togglePlayer()}
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-control transition-colors enabled:hover:bg-hover disabled:opacity-45"
    >
      {playing ? (
        <Pause size={size * 0.44} fill="currentColor" strokeWidth={0} />
      ) : (
        <Play size={size * 0.44} fill="currentColor" strokeWidth={0} className="ml-[8%]" />
      )}
    </button>
  );
}
export function StopButton() {
  const underway = useUnderway();
  return (
    <IconButton label="หยุดและกลับไปต้นเพลง" size={36} disabled={!underway} onClick={stopPlayer} className="rounded-full!">
      <Square size={15} fill="currentColor" strokeWidth={0} />
    </IconButton>
  );
}

/** Mix or result. Both run side by side, so the change is heard at the very moment it is made. */
export function CompareButtons({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  const mastered = useMastering((s) => s.mastered);
  const { on } = useSongMastering();
  return (
    <Segmented
      label="เทียบเสียงก่อนและหลัง Mastering"
      size={size === 'sm' ? 'bar' : 'md'}
      className="rounded-full! [&>button]:rounded-full!"
      value={on && mastered ? 'after' : 'before'}
      onChange={(v) => hear(v === 'after')}
      options={[
        { value: 'before', label: 'Original' },
        { value: 'after', label: 'Mastered' },
      ]}
    />
  );
}
export function LevelSwitch() {
  const level = useMastering((s) => s.level);
  return (
    <Switch
      label="เทียบที่ความดังเท่ากัน"
      hint="ลดตัวที่ดังกว่าลงมาให้เท่ากัน จะได้ไม่เผลอเลือกเพราะดังกว่า มีผลกับการฟังเท่านั้น"
      checked={level}
      onChange={setLevel}
    />
  );
}
export function VolumeSlider({ className }: { className?: string }) {
  const volume = useMastering((s) => s.volume);
  return (
    <input
      type="range"
      aria-label="ระดับเสียงที่ฟัง"
      min={0}
      max={100}
      value={Math.round(volume * 100)}
      aria-valuetext={`${Math.round(volume * 100)}%`}
      onChange={(e) => setVolume(Number(e.target.value) / 100)}
      className={className}
    />
  );
}

/** The whole mix to look at and to move through. */
export function SeekWave({ height, thumb }: { height: number; thumb?: boolean }) {
  const mix = useMastering((s) => s.mix);
  const { phase, progress } = useMastering();
  const duration = useDuration();
  const playing = usePlaying();
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLElement>(null);
  const dpr = useDpr();
  /** seconds under the finger while it moves */
  const [drag, setDrag] = useState<number | null>(null);
  const at = useRef(0);
  const peaks = mix?.peaks;
  useEffect(() => {
    for (const [c, name] of [
      [back.current, 'faint'],
      [front.current, 'accent'],
    ] as const) {
      if (!c || !w || !h) continue;
      const g = fit(c, w, h);
      if (mix && peaks)
        drawWave(g, {
          source: { buffer: mix.buffer, peaks },
          sampleRate: mix.buffer.sampleRate,
          channels: 2,
          offset: 0,
          secPerPx: mix.buffer.duration / w,
          x0: 0,
          x1: w,
          top: 1,
          height: h - 2,
          color: color(name, name === 'faint' ? 0.6 : 1, c),
        });
      else {
        g.fillStyle = color('edge');
        g.fillRect(0, h / 2 - 0.5, w, 1);
      }
    }
  }, [mix, peaks, w, h, dpr]);
  const show = (): void => {
    const s = drag ?? engineNow()?.player.position ?? 0;
    at.current = s;
    const u = duration ? s / duration : 0;
    if (front.current) front.current.style.clipPath = `inset(0 ${100 - u * 100}% 0 0)`;
    if (line.current) line.current.style.transform = `translateX(${u * w}px)`;
    box.current?.setAttribute('aria-valuenow', String(Math.round(s)));
    box.current?.setAttribute('aria-valuetext', `${formatTime(s, 0)} จาก ${formatTime(duration, 0)}`);
  };
  useFrame(show, playing || drag !== null);
  useEffect(show);
  // stop and seek while nothing plays
  useEffect(() => engineNow()?.player.on(show));
  const from = (x: number): number => {
    const r = box.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * duration;
  };
  const busy = phase === 'mixing' || phase === 'measuring';
  return (
    <div
      ref={box}
      role="slider"
      tabIndex={mix ? 0 : -1}
      aria-label="ตำแหน่งเพลง"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={0}
      aria-disabled={!mix}
      style={{ height }}
      className={clsx('relative w-full touch-none', mix && 'cursor-pointer')}
      onPointerDown={(e) => {
        if (e.button || !mix) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(from(e.clientX));
      }}
      onPointerMove={(e) => {
        if (drag !== null) setDrag(from(e.clientX));
      }}
      onPointerUp={(e) => {
        if (drag === null) return;
        seekPlayer(from(e.clientX));
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 15, PageDown: -15 }[e.key];
        const to = e.key === 'Home' ? 0 : e.key === 'End' ? duration : d === undefined ? null : at.current + d;
        if (to === null || !mix) return;
        e.preventDefault();
        e.stopPropagation();
        seekPlayer(to);
      }}
    >
      <canvas ref={back} aria-hidden className={clsx('absolute inset-0 size-full', busy && 'opacity-0')} />
      <canvas ref={front} aria-hidden className={clsx('absolute inset-0 size-full', busy && 'opacity-0')} />
      {mix && (
        <i ref={line} aria-hidden className="absolute inset-y-0 left-0 w-0">
          <b className="absolute inset-y-0 -left-px w-0.5 rounded-full bg-ink" />
          {thumb && <b className="absolute top-1/2 -left-1.5 size-3 -translate-y-1/2 rounded-full bg-ink" />}
        </i>
      )}
      {busy && (
        <div className="absolute inset-0 flex flex-col justify-center gap-1.5">
          <div
            role="progressbar"
            aria-label="เตรียมเสียงมิกซ์"
            aria-valuenow={Math.round(progress * 100)}
            className="h-1 overflow-hidden rounded-full bg-control"
          >
            <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${progress * 100}%` }} />
          </div>
          <p role="status" className="truncate text-xs text-dim">
            {phase === 'mixing' ? 'กำลังรวมเสียงมิกซ์จากโปรเจกต์' : 'กำลังวัดความดังและโทนเสียง'}
          </p>
        </div>
      )}
    </div>
  );
}

export function Clock({ total, className }: { total?: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const playing = usePlaying();
  const duration = useDuration();
  const show = (): void => {
    const t = formatTime(engineNow()?.player.position ?? 0, 0);
    if (ref.current && ref.current.textContent !== t) ref.current.textContent = t;
  };
  useFrame(show, playing && !total);
  useEffect(() => {
    if (total) return;
    show();
    return engineNow()?.player.on(show);
  });
  return total ? (
    <span className={className}>{formatTime(duration, 0)}</span>
  ) : (
    <span ref={ref} aria-label="เวลาปัจจุบัน" className={className}>
      00:00
    </span>
  );
}
