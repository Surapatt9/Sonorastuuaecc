'use client';
import { clsx } from 'clsx';
import { ChevronRight, Power } from 'lucide-react';
import { useState } from 'react';
import { createEffect, EFFECTS } from '@/audio/effects/defs';
import type { FxSlot } from '@/audio/effects/slots';
import { SYNC_DIVISIONS } from '@/audio/instruments/proParams';
import { defaults, num, type NumberParam } from '@/model/params';
import type { ArpMode, EffectInstance, EffectType, Params } from '@/model/types';
import type { Source } from '@/studio/sources';
import { IconButton, Segmented } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Knob } from '@/ui/Knob';
import { EffectPresets } from '../shared/EffectPresets';
import { ParamControl } from '../shared/ParamControls';
import { EFFECT_ICON } from '../studio/panels/EffectsPanel';
import { EFFECT_TONE } from '../studio/panels/effectTone';
import { EqGraph } from '../studio/panels/EqGraph';

/** in the order in which the sound runs through them */
const CHAIN: EffectType[] = ['pitch', 'harmony', 'distortion', 'eq', 'compressor', 'phaser', 'flanger', 'chorus', 'delay', 'reverb'];
const SLOTS: FxSlot[] = CHAIN.map((type) => ({ id: `own-${type}`, type, name: EFFECTS[type].name }));

/** The effects inside the sound. They are saved with it, unlike those of the track. */
export function FxPanel({ src, slots = SLOTS, className }: { src: Source; slots?: FxSlot[]; className?: string }) {
  const twice = (t: EffectType): boolean => slots.filter((s) => s.type === t).length > 1;
  // an effect that was put in by hand belongs to the first place for its kind
  const at = (e: EffectInstance): number => {
    const i = slots.findIndex((s) => s.id === e.id);
    return i >= 0 ? i : slots.findIndex((s) => s.type === e.type && !twice(s.type));
  };
  const placeOf = (list: readonly EffectInstance[], s: FxSlot): EffectInstance | undefined => list.find((e) => slots[at(e)] === s);
  const [chosen, setOpen] = useState(() => {
    const mine = src.fx.filter((e) => at(e) >= 0);
    const first = mine.find((e) => e.enabled) ?? mine[0];
    // a sound may come without any effect
    return (first ? slots[at(first)] : slots[slots.length - 1]).id;
  });
  const slot = slots.find((s) => s.id === chosen) ?? slots[slots.length - 1];
  const open = slot.type;
  const find = (s: FxSlot) => placeOf(src.fx, s);
  const toggle = (s: FxSlot): void => {
    setOpen(s.id);
    const on = !!find(s)?.enabled;
    src.setFx(`${on ? 'ปิด' : 'เปิด'} ${s.name} ในตัวเสียง`, (fx) => {
      const e = placeOf(fx, s);
      if (e) e.enabled = !on;
      else {
        const next = fx.findIndex((x) => at(x) > slots.indexOf(s));
        fx.splice(next < 0 ? fx.length : next, 0, { ...createEffect(s.type, s.params), id: s.id });
      }
    });
  };
  const e = find(slot);
  const def = EFFECTS[open];
  const params: Params = { ...defaults(def.params), ...e?.params };
  const set = (patch: Params): void =>
    src.setFx(
      `ปรับ ${slot.name} ในตัวเสียง`,
      (fx) => {
        const x = placeOf(fx, slot);
        if (x) Object.assign(x.params, patch);
      },
      `sfx.${slot.id}.${Object.keys(patch).join()}`,
    );
  const limits = Object.fromEntries(
    def.params.filter((d): d is NumberParam => d.kind === 'number').map((d) => [d.key, [d.min, d.max] as [number, number]]),
  );
  return (
    <div className={clsx('flex min-h-0 flex-1 gap-3 max-sm:flex-col', className)}>
      <ul aria-label="เอฟเฟกต์ในตัวเสียง" className="grid w-40 shrink-0 auto-rows-min gap-0.5 max-sm:w-full max-sm:grid-cols-2">
        {slots.map((s) => {
          const I = EFFECT_ICON[s.type];
          const on = !!find(s)?.enabled;
          return (
            <li
              key={s.id}
              data-tone={EFFECT_TONE[s.type]}
              className={clsx('flex items-center rounded-sm', slot === s ? 'bg-control' : 'hover:bg-control/60')}
            >
              <IconButton label={on ? `ปิด ${s.name}` : `เปิด ${s.name}`} size={28} active={on} onClick={() => toggle(s)}>
                <Power size={13} strokeWidth={2.4} />
              </IconButton>
              <button
                type="button"
                aria-pressed={slot === s}
                aria-label={`ปรับ ${s.name}`}
                onClick={() => setOpen(s.id)}
                className={clsx('flex h-7 min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left text-xs', on ? 'font-medium' : 'text-dim')}
              >
                <I size={13} className="shrink-0 text-accent" />
                <span className="flex-1 truncate">{s.name}</span>
                {slot === s && <ChevronRight size={12} className="text-faint" />}
              </button>
            </li>
          );
        })}
      </ul>
      <div data-tone={EFFECT_TONE[open]} className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex h-7 items-center justify-between gap-2">
          <p className="truncate text-2xs text-dim">{slot.about ?? def.about}</p>
          {e && (
            <EffectPresets
              type={open}
              params={params}
              enabled={e.enabled}
              onPick={(p) => {
                set(p);
                src.end();
              }}
            />
          )}
        </div>
        {e ? (
          <div className={clsx('flex flex-col gap-2 transition-opacity', !e.enabled && 'opacity-55')}>
            {open === 'eq' && (
              <div className="h-32">
                <EqGraph params={params} enabled={e.enabled} limits={limits} onChange={set} onEnd={src.end} />
              </div>
            )}
            <div className="flex flex-wrap gap-y-2">
              {def.params.map((d) => (
                <ParamControl
                  key={d.key}
                  def={d}
                  params={params}
                  onChange={(k, v) => set({ [k]: v })}
                  onEnd={src.end}
                  auto={src.track ? { track: src.track, prefix: `ifx:${e.id}` } : undefined}
                />
              ))}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => toggle(slot)}
            className="flex min-h-24 flex-1 items-center justify-center rounded-md border border-dashed border-edge text-sm text-dim transition-colors hover:border-accent hover:text-ink"
          >
            เปิด {slot.name}
          </button>
        )}
      </div>
    </div>
  );
}

const MODES: { value: ArpMode; label: string }[] = [
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
  { value: 'updown', label: 'Up & Down' },
  { value: 'random', label: 'Random' },
  { value: 'played', label: 'As Played' },
];
const HZ = num('hz', 'Rate', 0.5, 20, 8, { unit: 'Hz', curve: 'log' });
const OCT = num('octaves', 'Octave Range', 1, 4, 1, { step: 1 });
const GATE = num('gate', 'Gate', 5, 100, 60, { unit: '%', step: 1, hint: 'ความยาวของแต่ละโน้ตเทียบกับช่องจังหวะ' });
const SWING = num('swing', 'Swing', 0, 100, 0, { unit: '%', step: 1 });
export function ArpPanel({ src }: { src: Source }) {
  const a = src.arp;
  const flag = (on: boolean, label: string, tip: string, run: () => void) => (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      data-tip={tip}
      onClick={run}
      className={clsx(
        'h-7 rounded-sm px-2.5 text-xs font-medium transition-colors',
        on ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
      )}
    >
      {label}
    </button>
  );
  return (
    <div className={clsx('flex flex-col gap-3 transition-opacity', !a.enabled && 'opacity-60')}>
      <Segmented size="sm" label="ลำดับโน้ต" className="w-full" value={a.mode} onChange={(mode) => src.setArp({ mode })} options={MODES} />
      <div className="flex flex-wrap items-center gap-2">
        {flag(a.sync, 'Sync BPM', 'เล่นตามจังหวะของเพลง', () => src.setArp({ sync: !a.sync }))}
        {a.sync && (
          <label className="flex items-center gap-1.5 text-xs text-dim">
            Rate
            <Select
              label="ความเร็ว Arpeggiator"
              value={a.division}
              onChange={(e) => src.setArp({ division: e.target.value })}
              className="h-7! w-24"
            >
              {SYNC_DIVISIONS.filter(([, , beats]) => beats <= 4).map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </Select>
          </label>
        )}
        {flag(a.hold, 'Hold', 'เล่นต่อหลังปล่อยคีย์ จนกว่าจะกดคอร์ดใหม่', () => src.setArp({ hold: !a.hold }))}
      </div>
      <div className="-ml-2 flex flex-wrap gap-y-2">
        {!a.sync && <Knob def={HZ} value={a.hz} onChange={(hz) => src.setArp({ hz })} onEnd={src.end} />}
        <Knob def={OCT} value={a.octaves} onChange={(octaves) => src.setArp({ octaves })} onEnd={src.end} />
        <Knob def={GATE} value={a.gate} onChange={(gate) => src.setArp({ gate })} onEnd={src.end} />
        <Knob def={SWING} value={a.swing} onChange={(swing) => src.setArp({ swing })} onEnd={src.end} />
      </div>
      <p className="text-2xs text-faint">ตอนบันทึก โน้ตที่ Arpeggiator เล่นจะถูกเก็บลงแทร็กทีละตัว แก้ต่อใน Piano Roll ได้</p>
    </div>
  );
}
