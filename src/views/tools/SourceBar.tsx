'use client';
import { clsx } from 'clsx';
import { ChevronDown, Circle, LoaderCircle, Pencil, Plus, Square } from 'lucide-react';
import { Children } from 'react';
import { useOwn } from '@/studio/live';
import { useRecording } from '@/studio/recording';
import { addToolTrack, lastClip, openInStudio, toggleToolRecord } from '@/studio/toolRecord';
import { tracksOf, useSource, type Source, type SourceKind } from '@/studio/sources';
import { useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { BAR_BUTTON, Button } from '@/ui/Button';
import { Menu } from '@/ui/Menu';
import { LiveTrackMenu, WaySwitch } from '../shared/WaySwitch';
import { RecordOptions } from '../shared/RecordOptions';

/** records what is played on this instrument; it stays in its place when a recording brings a new song along */
export function RecordButton({ kind, className }: { kind: SourceKind; className?: string }) {
  const status = useRecording((s) => s.status);
  const song = useProject((s) => !!s.project);
  const recording = status === 'recording';
  const busy = status === 'preparing' || status === 'saving';
  return (
    <Button
      size="sm"
      look={recording ? 'record' : 'normal'}
      className={className}
      disabled={busy}
      data-tip={song || recording ? undefined : 'สร้างเพลงใหม่ให้และเริ่มอัด'}
      data-keys="R"
      icon={
        busy ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : recording ? (
          <Square size={11} fill="currentColor" className="animate-rec" />
        ) : (
          <Circle size={12} fill="currentColor" strokeWidth={0} className="text-rec-lamp" />
        )
      }
      onClick={() => void toggleToolRecord(kind)}
    >
      {recording ? 'หยุดบันทึก' : 'บันทึก'}
    </Button>
  );
}

/** the track of the song that the instrument plays, and what can be done with it */
export function TrackMenu({ kind, src }: { kind: SourceKind; src: Source }) {
  const song = useProject((s) => s.project);
  const idle = useRecording((s) => s.status === 'idle');
  useUi((s) => s.editing);
  const { track } = src;
  const clip = lastClip(track);
  if (!song) return null;
  const add = (): unknown => addToolTrack(kind, src.state);
  if (!track)
    return (
      <Button size="sm" className="h-8! pointer-coarse:h-9!" icon={<Plus size={15} />} onClick={add}>
        เพิ่มลงเพลง
      </Button>
    );
  return (
    <>
      <Menu
        items={() => [
          { heading: 'เล่นและบันทึกลงแทร็ก' },
          ...tracksOf(kind, song).map((t) => ({
            label: t.name,
            checked: t.id === track.id,
            run: () => setUi({ track: t.id, effectsOf: t.id }),
          })),
          'sep',
          { label: 'เพิ่มแทร็กใหม่ด้วยเสียงนี้', icon: <Plus size={15} />, run: add },
          !!clip && { label: 'แก้ไขใน Piano Roll', icon: <Pencil size={14} />, disabled: !idle, run: () => openInStudio(track, 'piano') },
        ]}
      >
        <button
          type="button"
          aria-label={`แทร็กที่เล่น: ${track.name}`}
          data-tip="แทร็กที่เล่นและบันทึกลง"
          className={clsx(BAR_BUTTON, 'max-w-44 min-w-0 shrink! gap-1.5 px-2! text-ink hover:bg-control data-[state=open]:bg-control')}
        >
          <i aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: track.color }} />
          <span className="truncate">{track.name}</span>
          <ChevronDown size={13} strokeWidth={2.4} className="shrink-0 text-dim" />
        </button>
      </Menu>
      {clip && (
        <Button
          size="sm"
          look="quiet"
          className="h-8! max-lg:hidden"
          icon={<Pencil size={13} />}
          disabled={!idle}
          onClick={() => openInStudio(track, 'piano')}
        >
          แก้ไขใน Piano Roll
        </Button>
      )}
    </>
  );
}
/** the same for an instrument on a page of its own */
export function PageTrack({ kind }: { kind: SourceKind }) {
  const src = useSource(kind);
  return useOwn(kind) ? <LiveTrackMenu kind={kind} /> : <TrackMenu kind={kind} src={src} />;
}

/** the choices of one instrument; in a window also the track and the recording, which have a bar of their own on a page */
export function SourceBar({ kind, src, page, children }: { kind: SourceKind; src: Source; page?: boolean; children?: React.ReactNode }) {
  const own = useOwn(kind);
  // on a wide page the switch stands in the bar of the song, and an empty row is left out
  const only = page && !Children.toArray(children).length;
  return (
    <div
      className={clsx(
        'flex shrink-0 flex-wrap items-center gap-2 bg-panel px-3 pb-2 text-xs not-has-[button,select]:hidden max-sm:px-2',
        !page && 'pt-2',
        only && 'min-[1200px]:hidden',
      )}
    >
      {children}
      <WaySwitch kind={kind} className={clsx(page ? 'max-sm:ml-auto min-[1200px]:hidden' : 'order-first', only && 'max-sm:flex-1')} />
      {!page && (
        <span className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          {own ? <LiveTrackMenu kind={kind} /> : <TrackMenu kind={kind} src={src} />}
          <RecordOptions named={!own} />
          <RecordButton kind={kind} className="h-[30px]!" />
        </span>
      )}
    </div>
  );
}
