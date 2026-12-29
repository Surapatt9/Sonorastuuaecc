'use client';
import { clsx } from 'clsx';
import { SlidersVertical } from 'lucide-react';
import { useRef } from 'react';
import { create } from 'zustand';
import { kitOf } from '@/audio/instruments/gear';
import type { PadDef } from '@/audio/instruments/kits';
import { num, type NumberParam } from '@/model/params';
import type { PadState } from '@/model/types';
import { engineNow, getEngine } from '@/studio/engine';
import type { Source } from '@/studio/sources';
import { openInStudio } from '@/studio/toolRecord';
import { useSettings } from '@/store/settings';
import { openPanel } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { Fader } from '@/ui/Fader';
import { Knob } from '@/ui/Knob';
import { formatDb, formatPan } from '@/ui/level';
import { Meter } from '@/ui/Meter';
import { useDown } from '../shared/Keyboard';
import { TrackDb, TrackFader, TrackPan } from '../shared/TrackLevel';
import { MuteSolo } from '../studio/timeline/TrackHeader';
import { padTone } from './padTone';

/** what the drum tool shows; kept here so that the main mixer can open the drum mixer */
export const useDrumView = create<{ view: 'kit' | 'steps' | 'mixer' | 'cymbals'; lower: 'steps' | 'mixer' | 'cymbals' }>(() => ({
  view: 'kit',
  lower: 'steps',
}));

type StripKey = 'low' | 'mid' | 'high' | 'comp' | 'reverb' | 'pan';
/** the controls of one drum's channel */
export const STRIP_KNOBS: (NumberParam & { key: StripKey })[] = [
  { ...num('high', 'แหลม', -15, 15, 0, { unit: 'dB', step: 0.5, origin: 0 }), key: 'high' },
  { ...num('mid', 'กลาง', -15, 15, 0, { unit: 'dB', step: 0.5, origin: 0 }), key: 'mid' },
  { ...num('low', 'ทุ้ม', -15, 15, 0, { unit: 'dB', step: 0.5, origin: 0 }), key: 'low' },
  { ...num('comp', 'Comp', 0, 100, 0, { unit: '%', step: 1 }), key: 'comp' },
  { ...num('reverb', 'Reverb', 0, 100, 0, { unit: '%', step: 1 }), key: 'reverb' },
];
const PAN = num('pan', 'Pan', -1, 1, 0, { step: 0.02, origin: 0 });

export function PadMuteSolo({
  name,
  pad,
  onChange,
  onEnd,
  size = 24,
}: {
  name: string;
  pad?: PadState;
  onChange: (p: Partial<PadState>) => void;
  onEnd?: () => void;
  size?: number;
}) {
  const cls = 'text-2xs font-bold bg-ink/7';
  const flip = (k: 'mute' | 'solo'): void => {
    onChange({ [k]: !pad?.[k] });
    onEnd?.();
  };
  return (
    <>
      <IconButton
        label={`Mute ${name}`}
        size={size}
        active={!!pad?.mute}
        tone="ink"
        className={clsx(cls, pad?.mute && 'bg-ink! text-well!')}
        onClick={() => flip('mute')}
      >
        M
      </IconButton>
      <IconButton
        label={`Solo ${name}`}
        size={size}
        active={!!pad?.solo}
        className={clsx(cls, pad?.solo && 'bg-copper! text-well!')}
        onClick={() => flip('solo')}
      >
        S
      </IconButton>
    </>
  );
}

function Strip({
  def,
  pad,
  selected,
  silent,
  src,
  onSelect,
}: {
  def: PadDef;
  pad?: PadState;
  selected: boolean;
  silent: boolean;
  src: Source;
  onSelect: (note: number) => void;
}) {
  const set = (p: Partial<PadState>): void => src.setPad(def.note, p);
  const play = (): void => {
    onSelect(def.note);
    void getEngine()
      .then(async (e) => {
        await e.resume();
        e.performer.noteOn(def.note, useSettings.getState().typingVelocity, 'mixer', undefined, src.to);
      })
      .catch(() => {});
  };
  const lift = (): void => engineNow()?.performer.noteOff(def.note, 'mixer');
  return (
    <div
      role="group"
      aria-label={`ช่อง ${def.name}`}
      data-tone={padTone(def)}
      className={clsx(
        'flex w-[5.25rem] shrink-0 flex-col items-center gap-1 border-r border-line px-1 pt-1.5 pb-1.5',
        selected ? 'bg-raised' : 'bg-panel',
        silent && 'text-faint',
      )}
      onPointerDown={() => onSelect(def.note)}
    >
      <div className="grid w-full grid-cols-2 justify-items-center gap-y-1">
        {[...STRIP_KNOBS, PAN].map((d) => {
          const k = d.key as StripKey;
          return (
            <span key={k} className="flex flex-col items-center gap-0.5">
              <Knob
                bare
                def={{ ...d, label: `${d.label} ${def.name}` }}
                value={pad?.[k] ?? 0}
                onChange={(v) => set({ [k]: v })}
                onEnd={src.end}
                size={26}
                format={k === 'pan' ? formatPan : undefined}
              />
              <span aria-hidden className="text-2xs leading-none text-dim">
                {d.label}
              </span>
            </span>
          );
        })}
      </div>
      <div className="flex min-h-24 w-full flex-1 justify-center gap-1.5">
        <Fader
          vertical
          db={Math.min(6, pad?.gain ?? 0)}
          onChange={(gain) => set({ gain })}
          onEnd={src.end}
          label={`ระดับเสียง ${def.name}`}
          color="var(--color-accent)"
          className="h-full w-7"
        />
        <div className="flex flex-col justify-end gap-1">
          <PadMuteSolo name={def.name} pad={pad} onChange={set} onEnd={src.end} />
        </div>
      </div>
      <span className="text-2xs text-dim tabular-nums">{formatDb(pad?.gain ?? 0)}</span>
      <button
        type="button"
        data-key={def.note}
        aria-label={`ฟัง ${def.name}`}
        onPointerDown={play}
        onPointerUp={lift}
        onPointerLeave={lift}
        onKeyDown={(e) => {
          if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return;
          e.preventDefault();
          play();
        }}
        onKeyUp={lift}
        className="h-7 w-full truncate rounded-xs bg-accent-low px-1 text-2xs font-medium transition-colors duration-75 hover:brightness-125 data-down:bg-accent data-down:text-on-accent"
      >
        {def.name}
      </button>
    </div>
  );
}

/** One channel for every drum and cymbal of the kit. They come together in the channel of the track, which is the one in the main mixer. */
export function DrumMixer({ src, selected, onSelect }: { src: Source; selected: number; onSelect: (note: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { preset, state, track } = src;
  useDown(box, preset.id, src.to);
  const pads = state.pads ?? {};
  const solo = Object.values(pads).some((p) => p.solo);
  return (
    <div className="flex min-h-0 flex-1 bg-base">
      <div ref={box} role="group" aria-label="Drum Mixer" className="flex min-w-0 flex-1 overflow-auto">
        {kitOf(preset.source!, state.gear)
          .pads.filter((def) => !def.off)
          .map((def) => (
            <Strip
              key={def.note}
              def={def}
              pad={pads[def.note]}
              selected={selected === def.note}
              silent={!!pads[def.note]?.mute || (solo && !pads[def.note]?.solo)}
              src={src}
              onSelect={onSelect}
            />
          ))}
      </div>
      <div
        role="group"
        aria-label="ช่องของแทร็กกลอง"
        className="flex w-[7rem] shrink-0 flex-col items-center gap-1.5 border-l border-edge bg-raised px-2 py-1.5"
      >
        {track ? (
          <>
            <p className="w-full truncate text-center text-2xs font-semibold">{track.name}</p>
            <TrackPan track={track} size={29} className="[&>span]:hidden" />
            <div className="flex gap-1">
              <MuteSolo track={track} />
            </div>
            <div className="flex min-h-24 flex-1 gap-1.5">
              <TrackFader track={track} vertical color={track.color} className="h-full w-7" />
              <Meter vertical source={track.id} label={`มิเตอร์ ${track.name}`} className="my-[13px] w-[11px] overflow-hidden rounded-xs" />
            </div>
            <span className="text-2xs tabular-nums">
              <TrackDb track={track} />
            </span>
            <Button
              size="sm"
              icon={<SlidersVertical size={13} />}
              onClick={() => {
                openInStudio(track);
                openPanel('mixer');
              }}
            >
              Mixer
            </Button>
          </>
        ) : (
          <p className="my-auto text-center text-2xs text-dim">เมื่ออัดหรือสร้าง Pattern ชุดนี้จะมีช่องของตัวเองใน Mixer หลัก</p>
        )}
      </div>
    </div>
  );
}
