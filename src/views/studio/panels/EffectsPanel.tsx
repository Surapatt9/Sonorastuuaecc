'use client';
import { clsx } from 'clsx';
import {
  ArrowUpDown,
  AudioWaveform,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Gauge,
  Music4,
  Orbit,
  Plane,
  Plus,
  Power,
  Repeat2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Waves,
  DoorClosed,
  CloudSun,
  Users,
  Wind,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { EFFECTS, EFFECT_ORDER } from '@/audio/effects/defs';
import { defaults, type NumberParam } from '@/model/params';
import type { EffectInstance, EffectType, Id, Params, Project, Track } from '@/model/types';
import { addEffect, moveEffect, removeEffect, setEffectParams, toggleEffect } from '@/studio/actions/tracks';
import { engineNow } from '@/studio/engine';
import { endGesture } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { HighPassIcon, LowPassIcon, type Icon } from '@/ui/icons';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { EffectPresets } from '../../shared/EffectPresets';
import { ParamControl } from '../../shared/ParamControls';
import { ChainMenu, CompareSwitch, SignalFlow } from './ChainBar';
import { EFFECT_TONE } from './effectTone';
import { EqGraph } from './EqGraph';

type Owner = Id | 'master';
export const EFFECT_ICON: Record<EffectType, Icon> = {
  pitch: ArrowUpDown,
  harmony: Music4,
  eq: SlidersHorizontal,
  lowpass: LowPassIcon,
  highpass: HighPassIcon,
  compressor: Gauge,
  reverb: Waves,
  shimmer: CloudSun,
  delay: Repeat2,
  chorus: Sparkles,
  ensemble: Users,
  motion: Wind,
  phaser: Orbit,
  flanger: Plane,
  distortion: AudioWaveform,
  gate: DoorClosed,
  limiter: ShieldCheck,
};
export const effectItems = (owner: Owner): MenuEntry[] =>
  EFFECT_ORDER.map((t) => {
    const I = EFFECT_ICON[t];
    return {
      label: EFFECTS[t].name,
      note: EFFECTS[t].about,
      icon: <I size={15} data-tone={EFFECT_TONE[t]} className="text-accent" />,
      run: () => {
        addEffect(owner, t);
      },
    };
  });

/** how far a compressor, gate or limiter is turning the sound down */
function Reduction({ owner, id }: { owner: Owner; id: Id }) {
  const bar = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  useFrame(() => {
    const g = engineNow()?.graph;
    const v = Math.min(0, g?.rack(owner)?.node(id)?.reduction?.() ?? 0);
    shown.current = v < shown.current ? v : shown.current + (v - shown.current) * 0.12;
    const s = Math.max(-24, shown.current);
    if (bar.current) bar.current.style.transform = `scaleX(${-s / 24})`;
    if (text.current) {
      const t = s > -0.05 ? '0.0' : s.toFixed(1).replace('-', '−');
      if (text.current.textContent !== t) text.current.textContent = t;
    }
  });
  return (
    <div className="flex items-center gap-2 text-2xs text-dim" data-tip="ลดเสียงลงกี่ dB ในตอนนี้">
      <span className="shrink-0">ลดเสียง</span>
      <span className="relative h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-well">
        <span ref={bar} className="absolute inset-0 origin-right bg-copper" style={{ transform: 'scaleX(0)' }} />
      </span>
      <span ref={text} className="w-14 text-right text-ink tabular-nums">
        0.0
      </span>
    </div>
  );
}

/** one column per band: frequency, gain, width; the cuts and the output stand in the last one */
const EQ_ORDER = [
  'lowFreq',
  'mid1Freq',
  'mid2Freq',
  'highFreq',
  'lowCut',
  'lowGain',
  'mid1Gain',
  'mid2Gain',
  'highGain',
  'highCut',
  'level',
  'mid1Q',
  'mid2Q',
];
const Device = memo(function Device({
  effect,
  owner,
  index,
  count,
  track,
}: {
  effect: EffectInstance;
  owner: Owner;
  track?: Track;
  index: number;
  count: number;
}) {
  const def = EFFECTS[effect.type];
  const I = EFFECT_ICON[effect.type];
  const auto = track && { track, prefix: `fx:${effect.id}` };
  const params = { ...defaults(def.params), ...effect.params };
  const set = (patch: Params): void => setEffectParams(owner, effect.id, patch);
  const ref = useRef<HTMLElement>(null);
  const open = useUi((s) => s.openEffect === effect.id);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(false), 900);
    return () => clearTimeout(t);
  }, [shown]);
  useEffect(() => {
    if (open) {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      // it may be in view already: a ring shows which one is meant
      setShown(true);
      ref.current?.focus({ preventScroll: true });
      setUi({ openEffect: null });
    }
  }, [open]);
  const dynamic = effect.type === 'compressor' || effect.type === 'gate' || effect.type === 'limiter';
  const eq = effect.type === 'eq';
  // a small unit has its name above the list of presets, so that it can be read
  const small = !eq && def.params.length <= 6;
  const presets = (
    <EffectPresets
      type={effect.type}
      params={params}
      enabled={effect.enabled}
      onPick={(p) => setEffectParams(owner, effect.id, p, false)}
      className={small ? 'h-6! min-w-0 flex-1 pointer-coarse:h-8!' : undefined}
    />
  );
  const name = <h3 className={clsx('legend truncate', effect.enabled ? 'text-ink!' : 'text-faint!', !small && 'flex-1')}>{def.name}</h3>;
  const limits = Object.fromEntries(
    def.params.filter((d): d is NumberParam => d.kind === 'number').map((d) => [d.key, [d.min, d.max] as [number, number]]),
  );
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={def.name}
      data-tone={EFFECT_TONE[effect.type]}
      className={clsx(
        'module flex shrink-0 outline-none flex-col border transition-colors duration-300 max-md:w-full',
        shown ? 'border-accent' : 'border-transparent',
        eq ? 'w-[43rem]' : !small ? 'w-[26rem]' : def.params.length > 4 ? 'w-[21rem]' : 'w-[17.5rem]',
      )}
    >
      <header className={clsx('flex shrink-0 items-center gap-1.5 border-b border-line pr-1 pl-1.5', small ? 'py-1.5' : 'h-9')}>
        <IconButton
          label={effect.enabled ? `ปิด ${def.name}` : `เปิด ${def.name}`}
          size={26}
          active={effect.enabled}
          onClick={() => toggleEffect(owner, effect.id)}
        >
          <Power size={14} strokeWidth={2.4} />
        </IconButton>
        {small ? (
          <div className="min-w-0 flex-1">
            {name}
            <div className="mt-0.5 flex items-center gap-1">{presets}</div>
          </div>
        ) : (
          <>
            <I size={15} className={effect.enabled ? 'text-accent' : 'text-faint'} />
            {name}
            {presets}
          </>
        )}
        <IconButton label="เลื่อนไปก่อนหน้า" size={24} disabled={index === 0} onClick={() => moveEffect(owner, effect.id, index - 1)}>
          <ChevronLeft size={14} />
        </IconButton>
        <IconButton label="เลื่อนไปถัดไป" size={24} disabled={index === count - 1} onClick={() => moveEffect(owner, effect.id, index + 1)}>
          <ChevronRight size={14} />
        </IconButton>
        <Menu
          align="end"
          items={[
            { label: 'คืนค่าเริ่มต้น', run: () => setEffectParams(owner, effect.id, defaults(def.params), false) },
            {
              label: 'เพิ่มอีกตัวแบบเดียวกัน',
              run: () => {
                addEffect(owner, effect.type, effect.params);
              },
            },
            'sep',
            { label: `ลบ ${def.name}`, danger: true, run: () => removeEffect(owner, effect.id) },
          ]}
        >
          <IconButton label={`เมนูของ ${def.name}`} size={24}>
            <Ellipsis size={15} />
          </IconButton>
        </Menu>
      </header>
      <div
        className={clsx(
          'flex min-h-0 flex-1 gap-3 overflow-y-auto p-2.5',
          eq ? 'max-md:flex-col' : 'flex-col justify-between',
          !effect.enabled && 'opacity-55',
        )}
      >
        {eq && (
          <div className="min-h-28 min-w-0 flex-1">
            <EqGraph params={params} enabled={effect.enabled} limits={limits} onChange={set} onEnd={endGesture} />
          </div>
        )}
        <div
          className={clsx(
            eq ? 'grid w-[23.75rem] shrink-0 grid-cols-5 content-start gap-y-2 max-md:w-full' : 'flex flex-wrap content-start gap-y-2',
          )}
        >
          {(eq ? EQ_ORDER.map((k) => def.params.find((d) => d.key === k)!) : def.params).map((d) => (
            <ParamControl key={d.key} def={d} params={params} auto={auto} onChange={(k, v) => set({ [k]: v })} onEnd={endGesture} />
          ))}
        </div>
        {dynamic && <Reduction owner={owner} id={effect.id} />}
      </div>
    </section>
  );
});

/** the signal runs from left to right through every device that is switched on */
export function EffectsPanel({ project }: { project: Project }) {
  const { effectsOf, track } = useUi();
  const owner: Owner = effectsOf === 'master' ? 'master' : (project.tracks.find((t) => t.id === (track ?? effectsOf))?.id ?? 'master');
  const t = project.tracks.find((x) => x.id === owner);
  const effects = owner === 'master' ? project.master.effects : (t?.effects ?? []);
  return (
    <div className="flex min-h-0 flex-1 bg-base max-md:flex-col">
      <div className="flex w-44 shrink-0 flex-col gap-2 border-r border-line bg-panel p-3 max-md:w-full max-md:flex-row max-md:flex-wrap max-md:items-center max-md:border-r-0 max-md:border-b">
        <label className="min-w-0 text-xs text-dim max-md:basis-full">
          เอฟเฟกต์ของ
          <Select
            label="เอฟเฟกต์ของ"
            value={owner}
            onChange={(e) => {
              const v = e.target.value;
              setUi(v === 'master' ? { effectsOf: 'master' } : { effectsOf: v, track: v });
            }}
            className="mt-1 w-full text-ink"
          >
            {project.tracks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
            <option value="master">Master (ทั้งเพลง)</option>
          </Select>
        </label>
        <Menu items={() => effectItems(owner)}>
          <Button look={effects.length ? 'normal' : 'primary'} icon={<Plus size={16} />}>
            เพิ่มเอฟเฟกต์
          </Button>
        </Menu>
        <ChainMenu owner={owner} effects={effects} name={t?.name ?? 'Master'} />
        <CompareSwitch key={owner} owner={owner} disabled={!effects.some((e) => e.enabled)} />
      </div>
      {effects.length ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <SignalFlow owner={owner} effects={effects} />
          <div className="flex min-h-0 min-w-0 flex-1 gap-2 overflow-x-auto p-2 max-md:flex-col max-md:overflow-y-auto">
            {effects.map((e, i) => (
              <Device key={e.id} effect={e} owner={owner} index={i} count={effects.length} track={t} />
            ))}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 p-4">
          <p className="text-sm text-dim">{owner === 'master' ? 'ยังไม่มีเอฟเฟกต์รวมทั้งเพลง' : `“${t?.name}” ยังเป็นเสียงดิบ เริ่มจากตัวที่ใช้บ่อย`}</p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {EFFECT_ORDER.map((x) => {
              const I = EFFECT_ICON[x];
              return (
                <Button
                  key={x}
                  size="sm"
                  icon={<I size={14} data-tone={EFFECT_TONE[x]} className="text-accent" />}
                  data-tip={EFFECTS[x].about}
                  onClick={() => {
                    addEffect(owner, x);
                  }}
                >
                  {EFFECTS[x].name}
                </Button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
