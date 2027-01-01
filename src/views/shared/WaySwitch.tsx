'use client';
import { clsx } from 'clsx';
import { ChevronDown, Plus } from 'lucide-react';
import type { Track } from '@/model/types';
import { addLiveTrack, changeWay, liveTrackFor, liveTracks, setWay, useOwn, type Way } from '@/studio/live';
import { useRecording } from '@/studio/recording';
import type { SourceKind } from '@/studio/sources';
import { useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { BAR_BUTTON, Segmented } from '@/ui/Button';
import { LiveIcon } from '@/ui/icons';
import { Menu } from '@/ui/Menu';

/** played on the screen, or recorded from the real instrument */
function Ways({ value, onChange, className }: { value: Way; onChange: (w: Way) => void; className?: string }) {
  const busy = useRecording((s) => s.status !== 'idle');
  return (
    <span inert={busy} className={clsx('flex shrink-0', busy && 'opacity-50', className)}>
      <Segmented
        size="bar"
        label="เล่น Virtual หรืออัดเอง"
        className="flex-1"
        value={value}
        onChange={onChange}
        options={[
          { value: 'virtual', label: 'Virtual' },
          { value: 'own', label: 'อัดเอง' },
        ]}
      />
    </span>
  );
}
/** the choice on the page or in the window of an instrument */
export const WaySwitch = ({ kind, className }: { kind: SourceKind; className?: string }) => (
  <Ways value={useOwn(kind) ? 'own' : 'virtual'} onChange={(w) => setWay(kind, w)} className={className} />
);
/** the same for a track of the studio: it leads to the track that holds the instrument the other way */
export const TrackWay = ({ track, className }: { track: Track; className?: string }) => (
  <Ways value={track.type === 'audio' ? 'own' : 'virtual'} onChange={(w) => changeWay(track, w)} className={className} />
);

/** the audio track that a real instrument is recorded on */
export function LiveTrackMenu({ kind }: { kind: SourceKind }) {
  const song = useProject((s) => s.project);
  const selected = useUi((s) => s.track);
  const idle = useRecording((s) => s.status === 'idle');
  const track = liveTrackFor(kind, song, selected);
  if (!song || !track) return null;
  return (
    <Menu
      items={() => [
        { heading: 'บันทึกลงแทร็ก' },
        ...liveTracks(kind, song).map((t) => ({
          label: t.name,
          icon: <LiveIcon live={t.live} size={15} />,
          checked: t.id === track.id,
          disabled: !idle,
          run: () => setUi({ track: t.id, effectsOf: t.id }),
        })),
        'sep',
        { label: 'เพิ่มแทร็กใหม่', icon: <Plus size={15} />, disabled: !idle, run: () => addLiveTrack(kind) },
      ]}
    >
      <button
        type="button"
        aria-label={`แทร็กที่บันทึกลง: ${track.name}`}
        data-tip="แทร็กที่บันทึกลง"
        className={clsx(BAR_BUTTON, 'max-w-44 min-w-0 shrink! gap-1.5 px-2! text-ink hover:bg-control data-[state=open]:bg-control')}
      >
        <LiveIcon live={track.live} size={15} />
        <span className="truncate">{track.name}</span>
        <ChevronDown size={13} strokeWidth={2.4} className="shrink-0 text-dim" />
      </button>
    </Menu>
  );
}
