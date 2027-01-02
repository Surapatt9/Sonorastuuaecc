'use client';
import { clsx } from 'clsx';
import { Drum, Plus } from 'lucide-react';
import { memo, useState } from 'react';
import { EFFECTS } from '@/audio/effects/defs';
import type { EffectInstance, Id, Project, Track } from '@/model/types';
import { activeMaster } from '@/model/mastering';
import { setMasterVolume, setTrack, toggleEffect } from '@/studio/actions/tracks';
import { openMaster } from '@/studio/keys';
import { roleOf } from '@/studio/roles';
import { kindOf } from '@/studio/sources';
import { openTool } from '@/studio/tools';
import { endGesture } from '@/store/project';
import { openPanel, setUi, useUi } from '@/store/ui';
import { Fader } from '@/ui/Fader';
import { EditableText } from '@/ui/Fields';
import { formatDb, METER_FLOOR } from '@/ui/level';
import { Menu, RightClick } from '@/ui/Menu';
import { Meter, PeakReadout } from '@/ui/Meter';
import { trackTone } from '@/ui/tone';
import { trackMenu } from '../menus';
import { TrackDb, TrackFader, TrackPan } from '../../shared/TrackLevel';
import { ArmButton, MuteSolo, TrackIcon } from '../timeline/TrackHeader';
import { useDrumView } from '../../tools/DrumMixer';
import { effectItems } from './EffectsPanel';
import { EFFECT_TONE } from './effectTone';

/** insert slots: click the name to edit, the dot to switch it off */
function Slots({ owner, effects }: { owner: Id | 'master'; effects: EffectInstance[] }) {
  const edit = (id: Id): void => {
    setUi(owner === 'master' ? { effectsOf: 'master', openEffect: id } : { effectsOf: owner, track: owner, openEffect: id });
    openPanel('effects');
  };
  return (
    <div className="flex min-h-[3.25rem] w-full flex-1 flex-col gap-0.5 overflow-y-auto [scrollbar-width:none]">
      {effects.map((e) => (
        <div key={e.id} className="flex h-6 shrink-0 items-center rounded-xs bg-control/70">
          <button
            type="button"
            role="switch"
            aria-checked={e.enabled}
            aria-label={`${EFFECTS[e.type].name} เปิดอยู่`}
            onClick={() => toggleEffect(owner, e.id)}
            className="flex h-full w-5 items-center justify-center"
          >
            <i data-tone={EFFECT_TONE[e.type]} className={clsx('size-1.5 rounded-full', e.enabled ? 'bg-accent' : 'bg-edge')} />
          </button>
          <button
            type="button"
            onClick={() => edit(e.id)}
            className={clsx(
              'h-full min-w-0 flex-1 truncate rounded-xs pr-1 text-left text-2xs hover:text-accent-high',
              e.enabled ? 'text-ink' : 'text-faint',
            )}
          >
            {EFFECTS[e.type].name}
          </button>
        </div>
      ))}
      <Menu
        items={() =>
          effectItems(owner).map((i) =>
            i && typeof i === 'object' && 'label' in i
              ? {
                  ...i,
                  run: () => {
                    i.run?.();
                    setUi(owner === 'master' ? { effectsOf: 'master' } : { effectsOf: owner, track: owner });
                    openPanel('effects');
                  },
                }
              : i,
          )
        }
      >
        <button
          type="button"
          aria-label="เพิ่มเอฟเฟกต์"
          className="flex h-6 shrink-0 items-center justify-center gap-1 rounded-xs text-2xs text-dim outline-1 -outline-offset-1 outline-line outline-dashed hover:bg-control hover:text-ink"
        >
          <Plus size={12} />
          FX
        </button>
      </Menu>
    </div>
  );
}
const SCALE = [0, -6, -12, -24, -36, -48];
const Scale = () => (
  <div aria-hidden className="relative w-5 text-right text-[11px] leading-none text-faint tabular-nums">
    {SCALE.map((d) => (
      <span key={d} className="absolute right-0 translate-y-1/2" style={{ bottom: `${((d - METER_FLOOR) / -METER_FLOOR) * 100}%` }}>
        {-d}
      </span>
    ))}
  </div>
);

const Strip = memo(function Strip({ track }: { track: Track }) {
  const selected = useUi((s) => s.track === track.id);
  const [renaming, rename] = useState(false);
  const pick = (): void => {
    if (!selected) setUi({ track: track.id, effectsOf: track.id });
  };
  return (
    <RightClick items={() => trackMenu(track.id, () => rename(true))}>
      <div
        role="group"
        aria-label={`ช่อง ${track.name}`}
        {...trackTone(track)}
        onPointerDown={pick}
        className={clsx(
          'flex h-full min-h-[15.5rem] w-[7.25rem] shrink-0 flex-col items-center gap-1.5 border-r border-line px-1.5 pt-1.5 pb-1.5 transition-colors',
          selected ? 'bg-raised' : 'bg-panel',
        )}
      >
        <Slots owner={track.id} effects={track.effects} />
        {track.instrument && kindOf(track.instrument.presetId) === 'drums' && (
          <button
            type="button"
            data-tip="ปรับเสียงกลองแยกชิ้น"
            onClick={() => {
              useDrumView.setState({ view: 'mixer', lower: 'mixer' });
              openTool('drums');
            }}
            className="face flex h-6 w-full shrink-0 items-center justify-center gap-1 rounded-xs bg-control text-2xs font-medium hover:bg-hover"
          >
            <Drum size={12} />
            Drum Mixer
          </button>
        )}
        <div className="flex h-[52%] min-h-[9.25rem] w-full shrink-0 justify-between">
          <div className="flex gap-1">
            <TrackFader track={track} vertical color={track.color} className="h-full w-7" />
            <Meter vertical source={track.id} label={`มิเตอร์ ${track.name}`} className="my-[13px] w-[9px] overflow-hidden rounded-xs" />
            <div className="my-[13px] flex">
              <Scale />
            </div>
          </div>
          <div className="flex w-8 flex-col items-center gap-1">
            <TrackPan track={track} size={29} className="w-8! [&>span]:hidden" />
            <MuteSolo track={track} size={26} />
            <ArmButton track={track} size={26} />
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center justify-between text-2xs tabular-nums">
          <span className="pl-0.5 text-ink">
            <TrackDb track={track} />
          </span>
          <PeakReadout source={track.id} className="readout h-[18px] min-w-10 rounded-xs px-1 text-dim" />
        </div>
        {/* the name below a channel of a console; the chosen one is lit */}
        <div
          className={clsx(
            'relative flex h-7 w-full shrink-0 items-center gap-1.5 overflow-hidden rounded-xs px-1.5',
            selected ? 'bg-accent text-on-accent' : 'readout',
          )}
        >
          {!selected && <i aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />}
          <span data-tip={roleOf(track)} className={clsx('shrink-0', !selected && 'text-accent')}>
            <TrackIcon track={track} size={13} />
          </span>
          <EditableText
            value={track.name}
            onCommit={(name) => setTrack(track.id, { name })}
            label="ชื่อแทร็ก"
            editing={renaming}
            onEditing={rename}
            className={clsx('min-w-0 flex-1 text-2xs font-semibold', renaming && 'text-ink')}
          />
        </div>
      </div>
    </RightClick>
  );
});

export function MixerPanel({ project }: { project: Project }) {
  const { master, tracks } = project;
  const mastered = !!activeMaster(project);
  return (
    <div className="flex min-h-0 flex-1 bg-base">
      <div className="flex min-w-0 flex-1 overflow-auto">
        {tracks.map((t) => (
          <Strip key={t.id} track={t} />
        ))}
        {!tracks.length && <p className="m-auto p-4 text-sm text-dim">เพิ่มแทร็กแล้วช่องมิกซ์จะขึ้นที่นี่</p>}
      </div>
      <div
        role="group"
        aria-label="ช่อง Master"
        className="flex w-[7.5rem] shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-l border-edge bg-raised px-2 py-1.5"
      >
        <Slots owner="master" effects={master.effects} />
        <div className="flex h-[52%] min-h-[9.25rem] w-full shrink-0 justify-center gap-1.5">
          <Fader
            vertical
            db={master.volume}
            onChange={setMasterVolume}
            onEnd={endGesture}
            label="ระดับเสียง Master"
            color="var(--color-accent)"
            className="h-full w-7"
          />
          <Meter vertical source="master" label="มิเตอร์ Master" className="my-[13px] w-[15px] overflow-hidden rounded-xs" />
          <div className="my-[13px] flex">
            <Scale />
          </div>
        </div>
        <div className="flex w-full shrink-0 items-center justify-between text-2xs tabular-nums">
          <span>{formatDb(master.volume)}</span>
          <PeakReadout source="master" className="readout h-[18px] min-w-10 rounded-xs px-1 text-dim" />
        </div>
        <button
          type="button"
          data-tip="เปิดเอฟเฟกต์ของ Master"
          onClick={() => {
            setUi({ effectsOf: 'master' });
            openPanel('effects');
          }}
          className="face flex h-7 w-full shrink-0 items-center justify-center rounded-xs bg-control text-2xs font-semibold hover:bg-hover"
        >
          Master
        </button>
        <button
          type="button"
          data-tip={mastered ? 'ใช้ Mastering อยู่ เปิดหน้า Mastering' : 'เปิดหน้า Mastering'}
          onClick={openMaster}
          className="face flex h-7 w-full shrink-0 items-center justify-center gap-1.5 rounded-xs bg-control text-2xs font-semibold hover:bg-hover"
        >
          <i aria-hidden className={clsx('size-1.5 rounded-full', mastered ? 'bg-accent' : 'bg-faint')} />
          Mastering
        </button>
      </div>
    </div>
  );
}
