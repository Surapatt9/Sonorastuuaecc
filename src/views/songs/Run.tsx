'use client';
import { clsx } from 'clsx';
import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { sectionAt, sectionBars, type Setlist, type SetlistItem, type Song } from '@/model/songs';
import { keyShort } from '@/model/theory';
import { barLength } from '@/model/time';
import type { Id } from '@/model/types';
import { clickPosition, useTempo } from '@/studio/metronome';
import { useStage } from '@/studio/songLink';
import { position, useTransport } from '@/studio/transport';
import { useProject } from '@/store/project';
import { useFrame } from '@/ui/frame';
import { FormStrip, songLength } from './bits';

/** which song of the setlist is on: the one that was chosen, or the one whose project is open */
export function useCurrent(list: Setlist | undefined): { index: number; item: SetlistItem | undefined } {
  const stage = useStage();
  const open = useProject((s) => s.project?.songId);
  if (!list) return { index: -1, item: undefined };
  const chosen = stage.list === list.id ? list.items.findIndex((i) => i.id === stage.item) : -1;
  const right = chosen >= 0 && (stage.busy || !open || list.items[chosen].songId === open);
  const index = right ? chosen : open ? list.items.findIndex((i) => i.songId === open) : -1;
  return { index: index < 0 ? chosen : index, item: list.items[index < 0 ? chosen : index] };
}

/** the songs of a setlist in order, with what has been played, what is on and what comes next */
export function RunList({
  list,
  songs,
  onPick,
  className,
}: {
  list: Setlist;
  songs: Map<Id, Song>;
  onPick: (item: SetlistItem) => void;
  className?: string;
}) {
  const stage = useStage();
  const { index } = useCurrent(list);
  const here = useRef<HTMLLIElement>(null);
  useEffect(() => {
    here.current?.scrollIntoView({ block: 'nearest' });
  }, [index]);
  return (
    <ol aria-label="รายชื่อเพลงในเซต" className={clsx('flex flex-col', className)}>
      {list.items.map((it, i) => {
        const s = songs.get(it.songId);
        const on = i === index;
        const done = !on && stage.list === list.id && stage.played.includes(it.id);
        return (
          <li key={it.id} ref={on ? here : undefined}>
            <button
              type="button"
              disabled={!s}
              aria-current={on ? 'true' : undefined}
              onClick={() => onPick(it)}
              className={clsx(
                'flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left transition-colors disabled:opacity-45',
                on ? 'bg-accent-low' : 'hover:bg-control/70',
              )}
            >
              <span
                className={clsx(
                  'flex w-6 shrink-0 justify-center text-sm tabular-nums',
                  on ? 'font-semibold text-accent-high' : 'text-dim',
                )}
              >
                {on && stage.busy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : done ? (
                  <Check size={15} aria-label="เล่นแล้ว" />
                ) : (
                  i + 1
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className={clsx('block truncate text-sm', on ? 'font-semibold' : done ? 'text-dim' : 'font-medium')}>
                  {s?.title ?? 'เพลงที่ถูกลบ'}
                </span>
                <span className="block truncate text-2xs text-dim tabular-nums">
                  {s && `${keyShort(s.key)} · ${s.bpm} BPM`}
                  {i === index + 1 && index >= 0 && <span className="text-copper"> · ถัดไป</span>}
                </span>
              </span>
              <span className="shrink-0 text-xs text-dim tabular-nums">{s && songLength(s)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** follows the song: calls back with the section that is playing, −1 outside of them */
export function useSection(song: Song | undefined, on: boolean, f: (i: number, beat: number) => void): void {
  useFrame(() => {
    if (song) f(on ? sectionAt(song, position()) : -1, on ? position() : 0);
  });
}

/** form of the song with a line that runs through it */
export function LiveForm({
  song,
  active,
  onPick,
  className,
}: {
  song: Song;
  active: number;
  onPick: (i: number) => void;
  className?: string;
}) {
  const line = useRef<HTMLSpanElement>(null);
  const rolling = useTransport((s) => s.state !== 'stopped');
  const beats = sectionBars(song) * barLength(song.timeSignature);
  useFrame(() => {
    if (line.current) line.current.style.left = `${Math.min(100, (position() / Math.max(1, beats)) * 100)}%`;
  });
  return (
    <FormStrip song={song} active={active} still={!rolling} onPick={onPick} className={className}>
      <span ref={line} aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-px bg-ink" />
    </FormStrip>
  );
}

/** one lamp per beat, bright on the beat that sounds */
export function BeatRow({ className }: { className?: string }) {
  const { ts } = useTempo();
  const row = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const now = clickPosition()?.index ?? -1;
    row.current?.childNodes.forEach((c, i) => {
      const el = c as HTMLElement;
      const v = i === now ? (i ? 'on' : 'first') : '';
      if (el.dataset.beat !== v) el.dataset.beat = v;
    });
  });
  return (
    <div ref={row} role="img" aria-label={`${ts.beats} จังหวะต่อห้อง`} className={clsx('flex gap-1.5', className)}>
      {Array.from({ length: ts.beats }, (_, i) => (
        <span key={i} className="h-3 min-w-3 flex-1 rounded-xs bg-control data-[beat=first]:bg-accent-high data-[beat=on]:bg-accent" />
      ))}
    </div>
  );
}

/** chords as they were typed; a stroke begins a new line */
export const Chords = ({ text, className }: { text: string; className?: string }) =>
  text.trim() ? (
    <p className={clsx('font-semibold', className)}>
      {text.split('|').map((l, i) => (
        <span key={i} className="mr-6 inline-block">
          {l
            .trim()
            .split(/\s+/)
            .map((c, k) => (
              <span key={k} className="mr-[0.9em] inline-block last:mr-0">
                {c}
              </span>
            ))}
        </span>
      ))}
    </p>
  ) : null;
