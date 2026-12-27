'use client';
import { num } from '@/model/params';
import { clamp } from '@/model/time';
import type { Track } from '@/model/types';
import { setTrack } from '@/studio/actions/tracks';
import { isWriting, moveControl, releaseControl, useCurveValue } from '@/studio/automation';
import { endGesture } from '@/store/project';
import { Fader } from '@/ui/Fader';
import { Knob } from '@/ui/Knob';
import { formatDb, formatPan } from '@/ui/level';
import { RightClick } from '@/ui/Menu';
import { autoItems } from './ParamControls';

/** Curves of volume and pan add to the fader and the knob: these show the sum, which is what is heard. */
const PAN = num('pan', 'Pan', -100, 100, 0, { origin: 0, step: 1 });
const done = (): void => {
  releaseControl();
  endGesture();
};

export function TrackFader({
  track,
  ...p
}: { track: Track } & Omit<React.ComponentProps<typeof Fader>, 'db' | 'onChange' | 'onEnd' | 'label'>) {
  const curve = useCurveValue(track, 'volume') ?? 0;
  return (
    <RightClick items={() => autoItems(track, 'volume')}>
      <span className="contents">
        <Fader
          {...p}
          label={`ระดับเสียง ${track.name}`}
          db={clamp(track.volume + curve, -60, 6)}
          onChange={(v) => {
            if (isWriting()) moveControl(track.id, 'volume', v - track.volume);
            else setTrack(track.id, { volume: clamp(Math.round((v - curve) * 10) / 10, -60, 6) });
          }}
          onEnd={done}
        />
      </span>
    </RightClick>
  );
}
export function TrackPan({ track, ...p }: { track: Track } & Pick<React.ComponentProps<typeof Knob>, 'size' | 'bare' | 'className'>) {
  const curve = useCurveValue(track, 'pan') ?? 0;
  return (
    <RightClick items={() => autoItems(track, 'pan')}>
      <span className="inline-flex">
        <Knob
          {...p}
          def={PAN}
          value={clamp(track.pan * 100 + curve, -100, 100)}
          marked={!!track.automation?.some((l) => l.target === 'pan' && l.enabled)}
          onChange={(v) => {
            if (isWriting()) moveControl(track.id, 'pan', v - track.pan * 100);
            else setTrack(track.id, { pan: clamp((v - curve) / 100, -1, 1) });
          }}
          onEnd={done}
          format={(v) => formatPan(v / 100)}
        />
      </span>
    </RightClick>
  );
}
export function TrackDb({ track }: { track: Track }) {
  const curve = useCurveValue(track, 'volume') ?? 0;
  return formatDb(clamp(track.volume + curve, -60, 6));
}
