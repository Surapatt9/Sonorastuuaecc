'use client';
import { clsx } from 'clsx';
import { useRef } from 'react';
import { pitchClassName } from '@/model/theory';
import { rangeOf } from '@/model/tuning';
import type { Id } from '@/model/types';
import { useTrackTuner, type TunerView } from '@/studio/tuner';
import { useSettings } from '@/store/settings';
import { useFrame } from '@/ui/frame';
import { Dial, FINE, hertz, judge, Strings } from '../tools/TunerTool';

const IDLE = 'เปิดไมค์ แล้วดีดหรือสีทีละสาย';

/** the display of a pedal tuner: a note and a line, for a panel that is not high enough for the dial */
function Line({ on, read, strings, a4 }: { on: boolean; read: () => TunerView; strings?: number[]; a4: number }) {
  const box = useRef<HTMLDivElement>(null);
  const name = useRef<HTMLParagraphElement>(null);
  const figures = useRef<HTMLParagraphElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const mark = useRef<HTMLElement>(null);
  const place = useRef(0);
  const text = (el: HTMLElement | null, t: string): void => {
    if (el && el.textContent !== t) el.textContent = t;
  };
  useFrame(() => {
    const v = read();
    const { tuned } = v;
    if (!box.current) return;
    const verdict = judge(v, strings, a4);
    box.current.dataset.state = !tuned ? 'none' : verdict.fine ? 'fine' : 'off';
    text(name.current, tuned ? `${pitchClassName(tuned.note)}${Math.floor(tuned.note / 12) - 1}` : '–');
    const c = tuned ? Math.round(tuned.cents) : 0;
    text(figures.current, tuned ? `${hertz(tuned.hz)} Hz · ${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} เซนต์` : '– Hz');
    text(words.current, verdict.words);
    place.current += ((tuned?.cents ?? 0) - place.current) * 0.25;
    if (mark.current) mark.current.style.left = `${(50 + Math.min(50, Math.max(-50, place.current))).toFixed(2)}%`;
  }, on);
  return (
    <div ref={box} data-state="none" className="group w-full">
      <div className="flex items-center gap-4">
        <p
          ref={name}
          aria-label="โน้ตที่ได้ยิน"
          className="w-20 shrink-0 text-center text-[40px] leading-none font-semibold text-faint tabular-nums group-data-[state=fine]:text-accent-high group-data-[state=off]:text-ink"
        >
          –
        </p>
        <div className="min-w-0 flex-1">
          <div aria-hidden className="relative h-7 px-1.5">
            <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-control" />
            <span
              className="absolute top-1/2 h-3.5 -translate-1/2 rounded-full bg-accent-low transition-colors group-data-[state=fine]:bg-accent"
              style={{ left: '50%', width: `${FINE * 2}%` }}
            />
            <i
              ref={mark}
              className="absolute top-1/2 left-1/2 h-7 w-1 -translate-1/2 rounded-full bg-ink transition-opacity group-data-[state=none]:opacity-30"
            />
          </div>
          <p ref={figures} aria-label="ความถี่และเซนต์" className="mt-1 text-center text-xs text-dim tabular-nums">
            – Hz
          </p>
        </div>
      </div>
      <p ref={words} aria-label="ผลการจูน" className="mt-1.5 min-h-5 text-center text-xs text-dim group-data-[state=fine]:text-accent-high">
        {on ? 'กำลังฟัง' : IDLE}
      </p>
    </div>
  );
}

/** The tuner next to a recording. It listens to the microphone of the track, so there is nothing to open or choose a second time. */
export function StringTuner({ track, range, big, className }: { track: Id | undefined; range: string; big?: boolean; className?: string }) {
  const { on, read } = useTrackTuner(track, range);
  const a4 = useSettings((s) => s.tunerPitch);
  const strings = rangeOf(range)?.strings;
  const show = { on, read, strings: strings?.notes, a4 };
  return (
    <section aria-label="Tuner ของแทร็กนี้" className={className}>
      <h3 className="legend mb-2 flex items-baseline justify-between">
        Tuner <span className="font-normal tracking-normal normal-case tabular-nums">A4 {a4} Hz</span>
      </h3>
      <div className="@container flex flex-col items-center gap-3">
        <div className={clsx('readout w-full rounded-md', big ? 'p-4' : 'px-4 pt-3 pb-2')}>
          {big ? <Dial key={String(on)} {...show} idle={IDLE} /> : <Line key={String(on)} {...show} />}
        </div>
        {strings && <Strings {...strings} on={on} read={read} a4={a4} />}
      </div>
    </section>
  );
}
