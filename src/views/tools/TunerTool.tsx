'use client';
import { clsx } from 'clsx';
import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { hzToNote } from '@/audio/dsp/tuning';
import { INPUT_MESSAGES } from '@/audio/recording/inputs';
import { noteName, pitchClassName } from '@/model/theory';
import { bandOf, fitBand, nearestString, rangeOf, TUNER_HIGH, TUNER_LOW, TUNER_RANGES, type Band } from '@/model/tuning';
import { useAudition } from '@/studio/audition';
import { useRecording } from '@/studio/recording';
import { playString, stopString, stopTuner, toggleTuner, tunerNow, useTuner, type TunerView } from '@/studio/tuner';
import { useInputs } from '@/studio/useInputs';
import { setSettings, useSettings } from '@/store/settings';
import { Button, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { NumberInput, Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';

/** cents that still count as in tune */
export const FINE = 5;
/** degrees of the needle at 50 cents */
const SWING = 62;
const at = (deg: number, r: number): string => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(160 + r * Math.cos(a)).toFixed(2)} ${(170 + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (from: number, to: number, r: number): string => `M${at((from / 50) * SWING, r)}A${r} ${r} 0 0 1 ${at((to / 50) * SWING, r)}`;
const TICKS = Array.from({ length: 11 }, (_, i) => (i - 5) * 10);
export const hertz = (hz: number): string => (hz >= 1000 ? hz.toFixed(0) : hz.toFixed(1));

interface Verdict {
  fine: boolean;
  words: string;
}
/** in tune or not; with open strings the string that is meant counts, not just the nearest note */
export function judge({ tuned, outside, level }: TunerView, strings: number[] | undefined, a4: number): Verdict {
  if (tuned) {
    const near = strings ? nearestString(tuned.hz, strings, a4) : null;
    const off = near === null ? tuned.cents : (tuned.note - strings![near]) * 100 + tuned.cents;
    const string = near === null ? '' : `สาย ${noteName(strings![near])} `;
    if (Math.abs(off) <= FINE) return { fine: true, words: `${string}ตรงแล้ว` };
    if (off < 0) return { fine: false, words: string ? `${string}ต่ำไป ขันให้ตึงขึ้น` : 'ต่ำไป' };
    return { fine: false, words: string ? `${string}สูงไป ผ่อนลง` : 'สูงไป' };
  }
  if (outside) return { fine: false, words: `ได้ยิน ${noteName(hzToNote(outside, a4).note)} ${hertz(outside)} Hz อยู่นอกย่านที่เลือก` };
  return { fine: false, words: level < -62 ? 'กำลังฟัง เล่นทีละโน้ตใกล้ไมค์' : 'กำลังหาโน้ต เล่นทีละโน้ตให้เสียงยาว' };
}

export function Dial({
  on,
  read = tunerNow,
  strings,
  a4,
  idle = 'กดเปิดไมค์ แล้วเล่นหรือร้องทีละโน้ต',
}: {
  on: boolean;
  /** the microphone it looks at; its own if not said */
  read?: () => TunerView;
  strings?: number[];
  a4: number;
  idle?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const needle = useRef<SVGGElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const sharp = useRef<HTMLSpanElement>(null);
  const octave = useRef<HTMLSpanElement>(null);
  const figures = useRef<HTMLParagraphElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const level = useRef<HTMLElement>(null);
  const angle = useRef(0);
  const text = (el: HTMLElement | null, t: string): void => {
    if (el && el.textContent !== t) el.textContent = t;
  };
  useFrame(() => {
    const v = read();
    const { tuned } = v;
    const el = box.current;
    if (!el) return;
    const verdict = judge(v, strings, a4);
    el.dataset.state = !tuned ? 'none' : verdict.fine ? 'fine' : 'off';
    el.dataset.now = String(!!tuned?.now);
    const pc = tuned ? pitchClassName(tuned.note) : '–';
    text(name.current, pc[0]);
    text(sharp.current, pc.slice(1));
    text(octave.current, tuned ? String(Math.floor(tuned.note / 12) - 1) : '');
    const c = tuned ? Math.round(tuned.cents) : 0;
    text(figures.current, tuned ? `${hertz(tuned.hz)} Hz · ${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)} เซนต์` : '– Hz');
    text(words.current, verdict.words);
    angle.current += ((tuned ? (tuned.cents / 50) * SWING : 0) - angle.current) * 0.25;
    needle.current?.setAttribute('transform', `rotate(${angle.current.toFixed(2)} 160 170)`);
    if (level.current) level.current.style.transform = `scaleX(${Math.min(1, Math.max(0, (v.level + 72) / 66)).toFixed(3)})`;
  }, on);
  return (
    <div ref={box} data-state="none" className="group flex w-full flex-col items-center">
      <div className="relative w-full max-w-[380px]">
        <svg viewBox="0 0 320 190" className="block w-full" aria-hidden>
          <path d={arc(-50, 50, 140)} fill="none" stroke="var(--color-control)" strokeWidth="6" strokeLinecap="round" />
          <path
            d={arc(-FINE, FINE, 140)}
            fill="none"
            strokeWidth="14"
            className="stroke-accent-low transition-[stroke] duration-150 group-data-[state=fine]:stroke-accent"
          />
          {TICKS.map((t) => (
            <path
              key={t}
              d={`M${at((t / 50) * SWING, 128)}L${at((t / 50) * SWING, t % 50 ? 119 : 112)}`}
              stroke="var(--color-edge)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          ))}
          <g ref={needle} className="text-ink transition-opacity duration-150 group-data-[state=none]:opacity-35">
            <circle cx="160" cy="30" r="8" fill="currentColor" />
            <path d="M160 38V62" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </g>
        </svg>
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center">
          <p
            aria-label="โน้ตที่ได้ยิน"
            className="relative text-[clamp(72px,26cqw,104px)] leading-none font-semibold text-faint transition-colors duration-150 group-data-[now=false]:opacity-55 group-data-[state=fine]:text-accent-high group-data-[state=off]:text-ink"
          >
            <span ref={name}>–</span>
            <span className="absolute top-[0.08em] left-full ml-1 flex flex-col text-[0.36em] leading-[1.15]">
              <span ref={sharp} className="min-h-[1.15em]" />
              <span ref={octave} className="text-dim" />
            </span>
          </p>
        </div>
      </div>
      <p ref={figures} aria-label="ความถี่และเซนต์" className="mt-3 text-md text-ink tabular-nums">
        – Hz
      </p>
      <p ref={words} role="status" className="mt-0.5 min-h-6 text-center text-sm text-dim group-data-[state=fine]:text-accent-high">
        {on ? 'กำลังฟัง' : idle}
      </p>
      <span aria-hidden className="mt-3 block h-1 w-40 overflow-hidden rounded-full bg-control">
        <i ref={level} className="block h-full origin-left rounded-full bg-accent" style={{ transform: 'scaleX(0)' }} />
      </span>
    </div>
  );
}

/** the open strings: the one that is heard lights up, and pressing one plays how it should sound */
export function Strings({
  notes,
  preset,
  on,
  read = tunerNow,
  a4,
}: {
  notes: number[];
  preset: string;
  on: boolean;
  read?: () => TunerView;
  a4: number;
}) {
  const row = useRef<HTMLDivElement>(null);
  const playing = useAudition();
  useFrame(() => {
    const t = read().tuned;
    const near = t ? nearestString(t.hz, notes, a4) : null;
    row.current?.childNodes.forEach((c, i) => {
      const el = c as HTMLElement;
      const state = i !== near ? '' : t!.note === notes[i] && Math.abs(t!.cents) <= FINE ? 'fine' : 'near';
      if (el.dataset.near !== state) el.dataset.near = state;
    });
  }, on);
  return (
    <div ref={row} role="group" aria-label="สายเปล่า" className="flex w-full max-w-md justify-center gap-2">
      {notes.map((n) => {
        const sounds = playing === `tuner-${preset}-${n}`;
        return (
          <button
            key={n}
            type="button"
            data-near=""
            aria-label={`ฟังสาย ${noteName(n)}`}
            data-tip={`ฟังเสียงที่ถูกต้องของสาย ${noteName(n)}`}
            aria-pressed={sounds}
            onClick={() => void playString(n, preset)}
            className={clsx(
              'h-11 max-w-14 min-w-0 flex-1 rounded-sm text-sm font-semibold transition-colors data-[near=fine]:bg-accent data-[near=fine]:text-on-accent data-[near=near]:bg-hover data-[near=near]:text-ink',
              sounds ? 'bg-accent-low text-accent-high' : 'face bg-control text-dim hover:bg-hover hover:text-ink',
            )}
          >
            {noteName(n)}
          </button>
        );
      })}
    </div>
  );
}

const SPAN = Math.log(TUNER_HIGH / TUNER_LOW);
const toPart = (hz: number): number => Math.log(hz / TUNER_LOW) / SPAN;
const toHz = (part: number): number => TUNER_LOW * Math.exp(Math.min(1, Math.max(0, part)) * SPAN);

/** the chosen range on a line where every octave is equally wide; both ends can be dragged */
function BandLine({ band, on, onChange }: { band: Band; on: boolean; onChange: (b: Band, moved: 'low' | 'high') => void }) {
  const line = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLElement>(null);
  const drag = useRef<'low' | 'high' | null>(null);
  useFrame(() => {
    const v = tunerNow();
    const hz = v.tuned?.now ? v.tuned.hz : v.outside;
    if (!dot.current) return;
    dot.current.style.opacity = hz ? '1' : '0';
    if (hz) dot.current.style.left = `${Math.min(1, Math.max(0, toPart(hz))) * 100}%`;
  }, on);
  const move = (end: 'low' | 'high', hz: number): void => onChange({ ...band, [end]: hz }, end);
  const handle = (end: 'low' | 'high') => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={end === 'low' ? 'ปลายล่างของย่าน' : 'ปลายบนของย่าน'}
      aria-valuemin={TUNER_LOW}
      aria-valuemax={TUNER_HIGH}
      aria-valuenow={band[end]}
      aria-valuetext={`${band[end]} Hz ${noteName(hzToNote(band[end]).note)}`}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = end;
      }}
      onPointerMove={(e) => {
        const r = line.current?.getBoundingClientRect();
        if (drag.current === end && r) move(end, toHz((e.clientX - r.left) / r.width));
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 12, PageDown: -12 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        move(end, band[end] * 2 ** (step / 12));
      }}
      style={{ left: `${toPart(band[end]) * 100}%` }}
      className="absolute top-1/2 z-1 flex h-11 w-8 -translate-1/2 cursor-ew-resize touch-none items-center justify-center rounded-sm"
    >
      <i className="h-6 w-2.5 rounded-xs bg-linear-to-r from-dim via-ink to-dim shadow-[0_0_0_1px_oklch(0_0_0/0.45)]" />
    </div>
  );
  return (
    <div className="px-2">
      <div ref={line} className="relative h-11">
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-control" />
        <span
          aria-hidden
          style={{ left: `${toPart(band.low) * 100}%`, right: `${(1 - toPart(band.high)) * 100}%` }}
          className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-accent-low"
        />
        <i
          ref={dot}
          aria-hidden
          style={{ opacity: 0 }}
          className="absolute top-1/2 z-2 size-3 -translate-1/2 rounded-full bg-ink transition-opacity duration-150"
        />
        {handle('low')}
        {handle('high')}
      </div>
    </div>
  );
}

const RANGES = TUNER_RANGES.slice(0, 4).map((r) => ({ value: r.id, label: r.label }));
const PLAYERS = TUNER_RANGES.slice(4).map((r) => ({ value: r.id, label: r.label }));

function Range({ band, on }: { band: Band; on: boolean }) {
  const chosen = useSettings((s) => s.tunerRange);
  const choose = (tunerRange: string): void => {
    stopString();
    setSettings({ tunerRange });
  };
  const own = (b: Band, moved: 'low' | 'high'): void => {
    const f = fitBand(b, moved);
    setSettings({ tunerRange: 'own', tunerLow: f.low, tunerHigh: f.high });
  };
  const field = (end: 'low' | 'high') => (
    <label className="flex items-center gap-1.5 text-xs text-dim">
      <NumberInput
        label={end === 'low' ? 'ความถี่ต่ำสุด' : 'ความถี่สูงสุด'}
        value={band[end]}
        min={TUNER_LOW}
        max={TUNER_HIGH}
        onCommit={(v) => {
          if (v !== band[end]) own({ ...band, [end]: v }, end);
        }}
        className="field h-9! w-16 text-center text-sm! tabular-nums"
      />
      Hz
    </label>
  );
  return (
    <section aria-label="ย่านความถี่" className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">ย่านความถี่</h2>
        <span className="text-xs text-dim tabular-nums">
          {noteName(hzToNote(band.low).note)} ถึง {noteName(hzToNote(band.high).note)}
        </span>
      </div>
      <Segmented size="bar" label="ย่าน" className="w-full" value={chosen} onChange={choose} options={RANGES} />
      <Segmented size="bar" label="ย่านของเครื่องดนตรี" className="w-full" value={chosen} onChange={choose} options={PLAYERS} />
      <BandLine band={band} on={on} onChange={own} />
      <div className="flex items-center justify-between">
        {field('low')}
        {field('high')}
      </div>
    </section>
  );
}

function Listening({ on }: { on: boolean }) {
  const { devices } = useInputs();
  const s = useSettings();
  const busy = useRecording((x) => x.status !== 'idle');
  const lost = !!s.tunerDevice && !devices.some((d) => d.id === s.tunerDevice);
  return (
    <section aria-label="ตั้งค่าการฟัง" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <span className="text-xs text-dim" data-tip="ความถี่ของโน้ต A4 วงส่วนใหญ่ใช้ 440 Hz">
          เสียงมาตรฐาน A4
        </span>
        <label className="flex items-center gap-1.5 text-xs text-dim">
          <NumberInput
            label="เสียงมาตรฐาน A4"
            value={s.tunerPitch}
            min={400}
            max={480}
            digits={1}
            onCommit={(tunerPitch) => setSettings({ tunerPitch })}
            className="field h-9! w-16 text-center text-sm! tabular-nums"
          />
          Hz
        </label>
      </div>
      {(devices.length > 1 || lost) && (
        <div className="flex items-center justify-between gap-4">
          <span className="shrink-0 text-xs text-dim">อุปกรณ์รับเสียง</span>
          <Select
            label="อุปกรณ์รับเสียง"
            value={s.tunerDevice}
            onChange={(e) => setSettings({ tunerDevice: e.target.value })}
            className="h-9! min-w-0 flex-1 text-ink"
          >
            {!devices.some((d) => d.id === '') && <option value="">ไมค์เริ่มต้นของเครื่อง</option>}
            {devices.map((d) => (
              <option key={d.id || 'default'} value={d.id}>
                {d.label}
              </option>
            ))}
            {lost && <option value={s.tunerDevice}>อุปกรณ์ที่เคยเลือก (ไม่ได้เสียบอยู่)</option>}
          </Select>
        </div>
      )}
      {on && s.inputProcessing && (
        <p className="text-xs text-dim">
          ตัวลดเสียงรบกวนของเบราว์เซอร์เปิดอยู่ อาจทำให้โน้ตยาวขาดหาย{' '}
          <button
            type="button"
            disabled={busy}
            onClick={() => setSettings({ inputProcessing: false })}
            className="font-medium text-accent-high underline underline-offset-2 disabled:opacity-45"
          >
            ปิดตัวลดเสียงรบกวน
          </button>
        </p>
      )}
    </section>
  );
}

/** listens to the microphone and says which note it hears, and how far it is from being in tune */
export function TunerTool() {
  const [box, { w }] = useSize<HTMLDivElement>();
  const { status, error } = useTuner();
  const s = useSettings();
  const band = bandOf(s.tunerRange, { low: s.tunerLow, high: s.tunerHigh });
  const strings = rangeOf(s.tunerRange)?.strings;
  const on = status === 'on';
  const wide = w >= 700;
  // the microphone is open only while the tuner is in sight
  useEffect(
    () => () => {
      stopTuner();
      stopString();
    },
    [],
  );
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto bg-base">
      <div
        className={clsx(
          'mx-auto flex max-w-5xl gap-x-6 gap-y-5 p-5 max-sm:p-3',
          wide ? 'items-start justify-center py-8' : 'flex-col items-center',
        )}
      >
        <section aria-label="หน้าปัดจูนเสียง" className={clsx('@container flex w-full flex-col items-center gap-5', wide && 'max-w-md')}>
          <div className="readout w-full rounded-md p-5 max-sm:p-4">
            <Dial key={status} on={on} strings={strings?.notes} a4={s.tunerPitch} />
          </div>
          {strings && <Strings key={s.tunerRange} {...strings} on={on} a4={s.tunerPitch} />}
          <Button
            look={on ? 'normal' : 'primary'}
            size="lg"
            className="w-full max-w-md"
            busy={status === 'opening'}
            icon={on ? <MicOff size={17} /> : <Mic size={17} />}
            onClick={toggleTuner}
          >
            {on ? 'ปิดไมค์' : 'เปิดไมค์เพื่อจูน'}
          </Button>
          {error && (
            <p role="alert" className="max-w-md text-center text-sm text-rec-high">
              {error === 'lost' ? 'อุปกรณ์เสียงถูกถอดออก เสียบกลับแล้วเปิดไมค์อีกครั้ง' : INPUT_MESSAGES[error]}
            </p>
          )}
        </section>
        <div className="module flex w-full max-w-md flex-col gap-6 p-5 max-sm:p-4">
          <Range band={band} on={on} />
          <Listening on={on} />
        </div>
      </div>
    </div>
  );
}
