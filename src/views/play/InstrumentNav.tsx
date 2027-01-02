'use client';
import { clsx } from 'clsx';
import type { Id, Project } from '@/model/types';
import { focusSource, kindOf, trackFor, tracksOf, type SourceKind } from '@/studio/sources';
import { addToolTrack } from '@/studio/toolRecord';
import { openPanel, setUi, useUi } from '@/store/ui';
import { toolInfo } from '../tools/registry';

const KINDS: [SourceKind, string][] = [
  ['drums', 'กลอง'],
  ['bass', 'เบส'],
  ['guitar', 'กีตาร์'],
  ['keys', 'คีย์บอร์ด'],
  ['glass', 'Glass'],
  ['pad', 'Pad'],
  ['synth', 'Synth'],
];
/** From one virtual instrument to the next: the track that plays it, or a new track where the song has none. */
export function InstrumentNav({ project, track, large }: { project: Project; track?: Id | null; large?: boolean }) {
  const selected = useUi((s) => s.track);
  const now = project.tracks.find((t) => t.id === (track ?? selected))?.instrument;
  const open = (kind: SourceKind): void => {
    const t = tracksOf(kind, project).filter((x) => kindOf(x.instrument!.presetId) === kind).length ? trackFor(kind, project, null) : null;
    if (t) setUi({ track: t.id, effectsOf: t.id });
    else addToolTrack(kind);
    focusSource(kind);
    openPanel('instrument');
  };
  return (
    <div
      role="group"
      aria-label="เลือกเครื่องดนตรีเสมือน"
      className={clsx('flex min-w-0', large ? 'flex-wrap justify-center gap-2' : 'gap-0.5')}
    >
      {KINDS.map(([kind, label]) => {
        const { icon: Icon, label: full, tone } = toolInfo(kind);
        const on = !!now && kindOf(now.presetId) === kind;
        const has = project.tracks.some((t) => t.instrument && kindOf(t.instrument.presetId) === kind);
        return (
          <button
            key={kind}
            data-tone={tone}
            type="button"
            aria-label={full}
            aria-pressed={on}
            data-tip={on ? full : has ? `ไปที่แทร็ก ${full}` : `เพิ่มแทร็ก ${full}`}
            onClick={() => open(kind)}
            className={clsx(
              'flex items-center justify-center rounded-sm font-medium transition-colors',
              large ? 'face h-20 w-28 flex-col gap-1.5 bg-control text-sm hover:bg-hover' : 'h-7 gap-1.5 px-2 text-xs',
              !large && (on ? 'bg-accent-low text-accent-high' : 'text-dim hover:bg-control/60 hover:text-ink'),
            )}
          >
            <Icon size={large ? 26 : 15} className={large || on ? 'text-accent' : undefined} />
            <span className={clsx(!large && 'max-xl:hidden max-lg:inline max-sm:hidden')}>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
