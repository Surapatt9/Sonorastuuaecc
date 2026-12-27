'use client';
import { clsx } from 'clsx';
import { Spline } from 'lucide-react';
import { targetOf } from '@/audio/automation/targets';
import type { NumberParam, ParamDef } from '@/model/params';
import { b, n, s } from '@/model/params';
import type { Params, ParamValue, Track } from '@/model/types';
import { addLane, removeLane, toggleLane } from '@/studio/actions/automation';
import { moveControl, releaseControl, useCurveValue } from '@/studio/automation';
import { openPanel, setUi } from '@/store/ui';
import { Select } from '@/ui/Fields';
import { Knob } from '@/ui/Knob';
import { RightClick, type MenuEntry } from '@/ui/Menu';

/** the track a control belongs to, and where on it, e.g. `inst` or `fx:<id>` */
export interface Auto {
  track: Track;
  prefix: string;
}
export const autoItems = (track: Track, target: string): MenuEntry[] => {
  const lane = track.automation?.find((l) => l.target === target);
  const show = (): void => {
    setUi({ track: track.id, autoTarget: target });
    openPanel('automation');
  };
  return lane
    ? [
        { label: 'แก้เส้น Automation', icon: <Spline size={15} />, run: show },
        { label: 'ทำตามเส้น Automation', checked: lane.enabled, run: () => toggleLane(track.id, lane.id) },
        'sep',
        { label: 'ลบเส้น Automation', danger: true, run: () => removeLane(track.id, lane.id) },
      ]
    : [
        {
          label: 'สร้างเส้น Automation',
          icon: <Spline size={15} />,
          run: () => {
            addLane(track.id, target);
            show();
          },
        },
      ];
};

type KnobProps = React.ComponentProps<typeof Knob>;
/** A knob that shows the curve that moves it, and writes one while automation is being recorded. */
export function AutoKnob({ track, target, value, onChange, onEnd, ...p }: KnobProps & { track: Track; target: string }) {
  const lane = track.automation?.find((l) => l.target === target);
  const curve = useCurveValue(track, target);
  return (
    <RightClick items={() => autoItems(track, target)}>
      <span className="inline-flex">
        <Knob
          {...p}
          value={curve ?? value}
          marked={!!lane?.enabled}
          onChange={(v) => {
            if (!moveControl(track.id, target, v)) onChange(v);
          }}
          onEnd={() => {
            releaseControl();
            onEnd?.();
          }}
        />
      </span>
    </RightClick>
  );
}
export function ParamKnob({ auto, def, ...p }: KnobProps & { def: NumberParam; auto?: Auto }) {
  const target = auto && `${auto.prefix}:${def.key}`;
  if (!target || !targetOf(auto.track, target)) return <Knob def={def} {...p} />;
  return <AutoKnob track={auto.track} target={target} def={def} {...p} />;
}

/** the right control for each kind of parameter */
export function ParamControl({
  def,
  params,
  onChange,
  onEnd,
  disabled,
  color,
  auto,
}: {
  def: ParamDef;
  params: Params;
  onChange: (key: string, v: ParamValue) => void;
  onEnd?: () => void;
  disabled?: boolean;
  color?: string;
  auto?: Auto;
}) {
  if (def.kind === 'number')
    return (
      <ParamKnob
        auto={auto}
        def={def}
        value={n(params, def.key, def.default)}
        onChange={(v) => onChange(def.key, v)}
        onEnd={onEnd}
        disabled={disabled}
        color={color}
      />
    );
  if (def.kind === 'select')
    return (
      <label className="flex w-[6.25rem] flex-col gap-1">
        <span className="truncate text-center text-2xs text-dim" data-tip={def.hint}>
          {def.label}
        </span>
        <Select
          label={def.label}
          disabled={disabled}
          value={s(params, def.key, def.default)}
          onChange={(e) => {
            onChange(def.key, e.target.value);
            onEnd?.();
          }}
          className="h-7! w-full text-2xs!"
        >
          {def.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </label>
    );
  const on = b(params, def.key, def.default);
  return (
    <div className="flex w-[4.75rem] flex-col items-center gap-1">
      <span className="truncate text-2xs text-dim" data-tip={def.hint}>
        {def.label}
      </span>
      <button
        type="button"
        role="switch"
        aria-label={def.label}
        aria-checked={on}
        disabled={disabled}
        onClick={() => {
          onChange(def.key, !on);
          onEnd?.();
        }}
        className={clsx(
          'h-7 w-14 rounded-sm text-2xs font-semibold transition-colors disabled:opacity-40',
          on ? 'bg-accent text-on-accent' : 'bg-control text-dim hover:bg-hover',
        )}
      >
        {on ? 'เปิด' : 'ปิด'}
      </button>
    </div>
  );
}
