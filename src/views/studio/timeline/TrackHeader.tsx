'use client';
import { clsx } from 'clsx';
import { Circle, Ellipsis, Headphones, LoaderCircle, TriangleAlert } from 'lucide-react';
import { memo, useState } from 'react';
import { getPreset } from '@/audio/instruments/presets';
import type { Track } from '@/model/types';
import { exclusive, moveTrack, setTrack } from '@/studio/actions/tracks';
import { roleOf } from '@/studio/roles';
import { toggleArm, toggleMonitor, useRecording } from '@/studio/recording';
import { retrySound, useSoundState } from '@/studio/useSound';
import { openPanel, setUi, useUi } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { EditableText } from '@/ui/Fields';
import { AudioIcon, CATEGORY_ICON, LIVE_ICON, MidiIcon } from '@/ui/icons';
import { Menu, RightClick } from '@/ui/Menu';
import { Meter } from '@/ui/Meter';
import { trackTone } from '@/ui/tone';
import { TrackFader, TrackPan } from '../../shared/TrackLevel';
import { trackMenu } from '../menus';
import { rowAt } from './pointer';
import { setTl } from './state';

export function TrackIcon({ track, size = 17 }: { track: Pick<Track, 'type' | 'instrument' | 'live'>; size?: number }) {
  const Icon =
    track.type === 'audio'
      ? track.live
        ? LIVE_ICON[track.live].icon
        : AudioIcon
      : track.type === 'midi'
        ? MidiIcon
        : CATEGORY_ICON[getPreset(track.instrument?.presetId ?? '').category];
  return <Icon size={size} strokeWidth={2.1} />;
}

/** letters M, S and R; Alt-click makes Mute and Solo exclusive */
export function MuteSolo({ track, size = 24 }: { track: Track; size?: number }) {
  const cls = 'text-2xs font-bold bg-ink/7';
  return (
    <>
      <IconButton
        label={`Mute ${track.name}`}
        size={size}
        active={track.mute}
        tone="ink"
        className={clsx(cls, track.mute && 'bg-ink! text-well!')}
        onClick={(e) => (e.altKey ? exclusive(track.id, 'mute') : setTrack(track.id, { mute: !track.mute }))}
      >
        M
      </IconButton>
      <IconButton
        label={`Solo ${track.name}`}
        size={size}
        active={track.solo}
        className={clsx(cls, track.solo && 'bg-copper! text-well!')}
        onClick={(e) => (e.altKey ? exclusive(track.id, 'solo') : setTrack(track.id, { solo: !track.solo }))}
      >
        S
      </IconButton>
    </>
  );
}
export function ArmButton({ track, size = 24 }: { track: Track; size?: number }) {
  const armed = useUi((s) => s.armed.includes(track.id));
  const busy = useRecording((s) => s.status !== 'idle');
  return (
    <IconButton
      label={armed ? `เลิกเตรียมบันทึก ${track.name}` : `เตรียมบันทึก ${track.name}`}
      size={size}
      active={armed}
      tone="rec"
      disabled={busy}
      onClick={() => toggleArm(track.id)}
      className={clsx('bg-ink/7', !armed && 'text-rec-lamp')}
    >
      <Circle size={11} fill="currentColor" strokeWidth={0} />
    </IconButton>
  );
}
export function MonitorButton({ track, size = 24 }: { track: Track; size?: number }) {
  const on = useUi((s) => s.monitoring.includes(track.id));
  return (
    <IconButton
      label="ฟังเสียงตัวเองจากไมค์ของแทร็กนี้ (Monitor)"
      size={size}
      active={on}
      tone="copper"
      onClick={() => toggleMonitor(track.id)}
      className="bg-ink/7"
    >
      <Headphones size={13} />
    </IconButton>
  );
}

interface Props {
  track: Track;
  height: number;
  width: number;
  compact: boolean;
}
export const TrackHeader = memo(function TrackHeader({ track, height, width, compact }: Props) {
  const selected = useUi((s) => s.track === track.id);
  const armed = useUi((s) => s.armed.includes(track.id));
  const [renaming, rename] = useState(false);
  const sound = useSoundState(track.type === 'midi' && track.midiOut?.type !== 'internal' ? undefined : track.instrument?.presetId);
  const select = (): void => {
    if (!selected) setUi({ track: track.id, effectsOf: useUi.getState().effectsOf === 'master' ? 'master' : track.id });
  };
  const small = height < 60;
  const large = height > 100;
  const icon = (
    <span
      data-tip={compact ? roleOf(track) : `${roleOf(track)} ลากเพื่อเรียงแทร็ก`}
      className={clsx(
        'flex shrink-0 items-center justify-center rounded-sm',
        selected ? 'bg-accent text-on-accent' : 'readout text-accent',
        compact ? 'size-6' : 'size-7 cursor-grab touch-none active:cursor-grabbing',
      )}
      onPointerDown={compact ? undefined : (e) => reorder(e, track.id)}
    >
      {sound === 'loading' ? <LoaderCircle size={15} className="animate-spin" /> : <TrackIcon track={track} size={compact ? 14 : 16} />}
    </span>
  );
  const menu = (
    <Menu items={() => trackMenu(track.id, () => rename(true))} align="start">
      <IconButton label={`เมนูของ ${track.name}`} size={24}>
        <Ellipsis size={16} />
      </IconButton>
    </Menu>
  );
  return (
    <RightClick items={() => trackMenu(track.id, () => rename(true))}>
      <div
        data-track={track.id}
        data-tone="track"
        role="group"
        aria-label={`แทร็ก ${track.name}`}
        onPointerDown={select}
        onFocus={(e) => {
          if (e.target.matches(':focus-visible')) select();
        }}
        className={clsx(
          'sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-1.5 border-r border-b border-line transition-colors duration-100',
          compact ? 'pr-1.5 pl-2.5' : 'pr-2.5 pl-3.5',
          selected ? 'bg-control' : 'bg-panel',
        )}
        style={{ width, height, ...trackTone(track).style }}
      >
        <i aria-hidden className="absolute inset-y-0 left-0 w-1 bg-accent" />
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <EditableText
            value={track.name}
            onCommit={(name) => setTrack(track.id, { name })}
            label="ชื่อแทร็ก"
            editing={renaming}
            onEditing={rename}
            className={clsx('min-w-0 flex-1 text-xs', selected ? 'font-semibold' : 'font-medium', compact && 'text-2xs')}
          />
          {sound === 'error' && (
            <IconButton
              label="โหลดเสียงไม่สำเร็จ คลิกเพื่อลองใหม่"
              size={22}
              className="text-warn"
              onClick={() => retrySound(track.instrument!.presetId)}
            >
              <TriangleAlert size={14} />
            </IconButton>
          )}
          {small && !compact && (
            <>
              <MuteSolo track={track} size={22} />
              <ArmButton track={track} size={22} />
            </>
          )}
          {!compact && menu}
        </div>
        {!small && (
          <div className="flex min-w-0 items-center gap-1">
            <MuteSolo track={track} />
            <ArmButton track={track} />
            {!compact && track.type === 'audio' && (armed || large) && <MonitorButton track={track} />}
            {!compact && (
              <>
                <TrackFader track={track} className="ml-1 flex h-6 min-w-0 flex-1 items-center px-1.5">
                  <Meter
                    source={armed && track.type === 'audio' ? `input:${track.id}` : track.id}
                    label={`มิเตอร์ ${track.name}`}
                    className="h-[7px] w-full overflow-hidden rounded-xs"
                  />
                </TrackFader>
                <TrackPan track={track} bare size={25} />
              </>
            )}
          </div>
        )}
        {large && !compact && (
          <div className="flex min-w-0 items-center justify-between gap-2 text-2xs text-dim">
            <button
              type="button"
              className="min-w-0 truncate rounded-xs px-1 hover:bg-hover hover:text-ink"
              onClick={() => {
                select();
                openPanel('instrument');
              }}
            >
              <span className="text-faint">{roleOf(track)} · </span>
              {track.type === 'audio'
                ? track.input?.deviceLabel || 'ไมค์เริ่มต้น'
                : track.type === 'midi' && track.midiOut?.type !== 'internal'
                  ? 'ส่งโน้ตออก'
                  : getPreset(track.instrument!.presetId).name}
            </button>
            <button
              type="button"
              className="shrink-0 rounded-xs px-1 hover:bg-hover hover:text-ink"
              onClick={() => {
                setUi({ track: track.id, effectsOf: track.id });
                openPanel('effects');
              }}
            >
              {track.effects.length ? `${track.effects.length} เอฟเฟกต์` : 'ใส่เอฟเฟกต์'}
            </button>
          </div>
        )}
      </div>
    </RightClick>
  );
});

function reorder(e: React.PointerEvent, id: string): void {
  if (e.button) return;
  e.preventDefault();
  const el = e.currentTarget as HTMLElement;
  el.setPointerCapture(e.pointerId);
  const y0 = e.clientY;
  const from = rowAt(e.clientY);
  let to = from;
  let on = false;
  const move = (x: PointerEvent): void => {
    if (!on && Math.abs(x.clientY - y0) < 5) return;
    on = true;
    to = Math.max(0, rowAt(x.clientY));
    setTl({ reorder: { id, from, to } });
  };
  const up = (x: PointerEvent): void => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    setTl({ reorder: null });
    if (on && x.type === 'pointerup' && to !== from) moveTrack(id, to);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}
