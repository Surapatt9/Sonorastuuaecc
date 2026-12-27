'use client';
import { clsx } from 'clsx';
import { ChevronDown, CloudCheck, Hand, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  DIFFICULTY,
  SECTION_KINDS,
  SECTION_NAMES,
  sectionBars,
  songSeconds,
  lengthText,
  type SectionKind,
  type Song,
  type SongSection,
} from '@/model/songs';
import { keyShort } from '@/model/theory';
import { MAX_BPM, MIN_BPM, type MusicalKey } from '@/model/types';
import { TapTempo } from '@/studio/actions/project';
import { flushRepertoire, loadRepertoire, useRepertoire } from '@/studio/songs';
import { Button } from '@/ui/Button';
import { NumberInput } from '@/ui/Fields';
import { Pop } from '@/ui/Overlay';
import { AppHeader } from '../shared/AppHeader';
import { KeyGrid } from '../studio/bar/KeyPicker';

/** the pages of the band: header, one scrolling column, and the title of the window */
export function BandPage({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  useEffect(() => {
    document.title = `${title} · SONORA STUDIO`;
    void loadRepertoire();
    return () => {
      document.title = 'SONORA STUDIO';
      void flushRepertoire();
    };
  }, [title]);
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-base">
      <AppHeader />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <div
          className={clsx(
            'mx-auto max-w-[84rem] px-6 py-6 max-sm:px-3 max-sm:py-4',
            !!aside && 'grid grid-cols-[minmax(0,1fr)_23rem] gap-8 max-lg:grid-cols-1',
          )}
        >
          <main className="min-w-0">{children}</main>
          {aside && <aside className="max-lg:hidden">{aside}</aside>}
        </div>
      </div>
    </div>
  );
}

/** says whether the last change has reached the storage */
export function BandSave() {
  const save = useRepertoire((s) => s.save);
  if (save === 'error')
    return (
      <button
        type="button"
        onClick={() => void flushRepertoire()}
        className="flex items-center gap-1 rounded-xs text-2xs text-rec-high hover:underline"
      >
        <TriangleAlert size={13} />
        บันทึกไม่สำเร็จ ลองใหม่
      </button>
    );
  return (
    <span role="status" className="flex items-center gap-1 text-2xs whitespace-nowrap text-faint">
      {save === 'saved' ? <CloudCheck size={14} /> : <LoaderCircle size={13} className="animate-spin" />}
      {save === 'saved' ? 'บันทึกแล้ว' : 'กำลังบันทึก'}
    </span>
  );
}

export const meter = (s: Pick<Song, 'timeSignature'>): string => `${s.timeSignature.beats}/${s.timeSignature.unit}`;
export const songLength = (s: Song): string => {
  const n = songSeconds(s);
  return n ? lengthText(n) : '–';
};
export const songFacts = (s: Song): string =>
  [keyShort(s.key), `${Math.round(s.bpm * 100) / 100} BPM`, meter(s), songSeconds(s) ? songLength(s) : ''].filter(Boolean).join(' · ');

export const Labelled = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <label className={clsx('block text-xs text-dim', className)}>
    {label}
    {children}
  </label>
);

/** text that is written as it is typed, without losing the caret to a newer version of the song */
export function Text({
  value,
  onChange,
  label,
  rows,
  className,
  ...p
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  rows?: number;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'className'>) {
  const [draft, set] = useState<string | null>(null);
  const change = (v: string): void => {
    set(v);
    onChange(v);
  };
  if (rows)
    return (
      <textarea
        aria-label={label}
        rows={rows}
        maxLength={4000}
        placeholder={p.placeholder}
        value={draft ?? value}
        onChange={(e) => change(e.target.value)}
        onBlur={() => set(null)}
        className={clsx('field h-auto! resize-y py-2! text-sm!', className)}
      />
    );
  return (
    <input
      autoComplete="off"
      maxLength={120}
      {...p}
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => change(e.target.value)}
      onBlur={() => set(null)}
      className={clsx('field', className)}
    />
  );
}

export function KeyField({
  value,
  onChange,
  children,
  className,
}: {
  value: MusicalKey;
  onChange: (k: MusicalKey) => void;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <Pop
      className="w-[19rem]"
      trigger={
        <button
          type="button"
          aria-label={`คีย์ ${keyShort(value)}`}
          className={clsx('field flex items-center justify-between gap-1 text-sm! font-semibold', className)}
        >
          {keyShort(value)}
          <ChevronDown size={13} strokeWidth={2.4} className="text-dim" />
        </button>
      }
    >
      <KeyGrid value={value} onChange={onChange} />
      {children}
    </Pop>
  );
}
export function BpmField({ value, onChange, className }: { value: number; onChange: (v: number) => void; className?: string }) {
  const tap = useRef(new TapTempo());
  const [n, set] = useState(0);
  const hit = (): void => {
    const v = tap.current.tap(performance.now());
    set((x) => x + 1);
    if (v) onChange(v);
  };
  return (
    <span className={clsx('flex gap-1.5', className)}>
      <NumberInput
        label="BPM"
        value={value}
        min={MIN_BPM}
        max={MAX_BPM}
        digits={2}
        onCommit={(v) => onChange(Math.round(v * 100) / 100)}
        className="field h-9! w-full min-w-14 text-sm! font-semibold"
      />
      <Button
        aria-label="เคาะหา BPM"
        data-tip="เคาะตามจังหวะเพลงเพื่อหา BPM"
        className="px-2.5!"
        onPointerDown={hit}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (!e.repeat) hit();
        }}
      >
        <Hand key={n} size={15} className={n ? 'animate-pop' : ''} />
      </Button>
    </span>
  );
}

/** 1–5, or 0 when nobody has said */
export function DifficultyField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div role="radiogroup" aria-label="ระดับความยาก" className="mt-1 flex h-9 items-center gap-1">
      {DIFFICULTY.map((name, i) =>
        i ? (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={value === i}
            aria-label={name}
            data-tip={name}
            onClick={() => onChange(value === i ? 0 : i)}
            className="group flex h-9 w-6 items-center"
          >
            <span
              className={clsx('h-3 w-full rounded-xs transition-colors', i <= value ? 'bg-accent' : 'bg-control group-hover:bg-hover')}
            />
          </button>
        ) : null,
      )}
      <span className="ml-1.5 text-xs text-ink">{DIFFICULTY[value]}</span>
    </div>
  );
}
export const Difficulty = ({ value }: { value: number }) =>
  value ? (
    <span role="img" aria-label={DIFFICULTY[value]} data-tip={DIFFICULTY[value]} className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={clsx('h-2 w-1.5 rounded-[1px]', i <= value ? 'bg-dim' : 'bg-control')} />
      ))}
    </span>
  ) : (
    <span className="text-faint">–</span>
  );

/** the parts that carry the song stand out, everything between them stays quiet */
export const SECTION_TONE: Record<SectionKind, string> = {
  intro: 'bg-control text-dim',
  verse: 'bg-hover text-ink',
  prechorus: 'bg-edge text-ink',
  chorus: 'bg-accent-low text-accent-high',
  bridge: 'bg-edge text-ink',
  solo: 'bg-copper-low text-copper',
  outro: 'bg-control text-dim',
};
export const sectionName = (s: SongSection): string => s.name || SECTION_NAMES[s.kind];
/** the whole form at a glance, every part as wide as it is long */
export function FormStrip({
  song,
  active = -1,
  still,
  onPick,
  children,
  className,
}: {
  song: Pick<Song, 'sections'>;
  active?: number;
  /** nothing plays: say where the song stands, but do not dim the rest */
  still?: boolean;
  onPick?: (i: number) => void;
  children?: React.ReactNode;
  className?: string;
}) {
  const total = Math.max(1, sectionBars(song));
  return (
    <div className={clsx('relative flex gap-px overflow-hidden rounded-sm', className)}>
      {song.sections.map((s, i) => {
        const look = clsx(
          'flex min-w-0 flex-col justify-center overflow-hidden px-1.5 text-left leading-tight transition-[opacity]',
          SECTION_TONE[s.kind],
          !still && active >= 0 && active !== i && 'opacity-55',
        );
        const inside = (
          <>
            <span className={clsx('truncate text-2xs', active === i && 'font-semibold')}>{sectionName(s)}</span>
            <span className="truncate text-2xs opacity-75 tabular-nums">{s.bars}</span>
          </>
        );
        const width = { width: `${(s.bars / total) * 100}%` };
        return onPick ? (
          <button
            key={s.id}
            type="button"
            aria-label={`ไปที่ ${sectionName(s)} ${s.bars} ห้อง`}
            aria-current={active === i || undefined}
            onClick={() => onPick(i)}
            style={width}
            className={clsx(look, 'hover:opacity-100')}
          >
            {inside}
          </button>
        ) : (
          <span key={s.id} data-tip={`${sectionName(s)} ${s.bars} ห้อง`} style={width} className={look}>
            {inside}
          </span>
        );
      })}
      {children}
    </div>
  );
}
export const kinds = SECTION_KINDS;

const day = new Intl.DateTimeFormat('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
/** yyyy-mm-dd as people write it */
export function dateText(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? day.format(new Date(y, m - 1, d)) : '';
}
const added = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
export const addedText = (t: number): string => added.format(t);
