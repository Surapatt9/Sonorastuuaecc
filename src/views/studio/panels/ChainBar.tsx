'use client';
import { clsx } from 'clsx';
import { ArrowRight, Layers } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { buildChain, FACTORY_CHAINS } from '@/audio/effects/chains';
import { EFFECTS } from '@/audio/effects/defs';
import { activeMaster } from '@/model/mastering';
import type { EffectInstance, Id } from '@/model/types';
import { moveEffect, setChain } from '@/studio/actions/tracks';
import { engineNow } from '@/studio/engine';
import { openMaster } from '@/studio/keys';
import { useProject } from '@/store/project';
import { setUi } from '@/store/ui';
import { toast } from '@/store/toasts';
import { Button, Segmented } from '@/ui/Button';
import { Pop } from '@/ui/Overlay';
import { PresetShelf } from '../../shared/PresetShelf';
import { EFFECT_TONE } from './effectTone';

type Owner = Id | 'master';

/** The order in which the sound runs, as a row that can be dragged into another order. */
export function SignalFlow({ owner, effects }: { owner: Owner; effects: EffectInstance[] }) {
  const row = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ id: Id; to: number } | null>(null);
  const mastered = useProject((s) => !!s.project && !!activeMaster(s.project));
  const press = useRef<{ id: Id; x: number; moved: boolean } | null>(null);
  const slot = (x: number): number => {
    const chips = [...(row.current?.querySelectorAll<HTMLElement>('[data-chip]') ?? [])];
    const from = effects.findIndex((e) => e.id === press.current?.id);
    const before = chips.filter((c, i) => {
      const r = c.getBoundingClientRect();
      return i !== from && x > r.left + r.width / 2;
    });
    return before.length;
  };
  const shown = drag ? effects.filter((e) => e.id !== drag.id) : effects;
  if (drag)
    shown.splice(
      drag.to,
      0,
      effects.find((e) => e.id === drag.id)!,
    );
  return (
    <ol
      ref={row}
      aria-label="ลำดับเอฟเฟกต์ ลากเพื่อเรียงใหม่"
      className="flex h-9 shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-2 text-2xs text-dim"
    >
      <li className="shrink-0">Input</li>
      {shown.map((e) => (
        <Fragment key={e.id}>
          <li aria-hidden className="shrink-0 text-faint">
            <ArrowRight size={12} />
          </li>
          <li className="shrink-0">
            <button
              type="button"
              data-chip={e.id}
              data-tone={EFFECT_TONE[e.type]}
              aria-label={`ไปที่ ${EFFECTS[e.type].name}`}
              onPointerDown={(p) => {
                if (p.button) return;
                press.current = { id: e.id, x: p.clientX, moved: false };
                p.currentTarget.setPointerCapture(p.pointerId);
              }}
              onPointerMove={(p) => {
                const s = press.current;
                if (!s || (!s.moved && Math.abs(p.clientX - s.x) < 5)) return;
                s.moved = true;
                setDrag({ id: s.id, to: slot(p.clientX) });
              }}
              onPointerUp={() => {
                const s = press.current;
                press.current = null;
                if (s?.moved && drag) moveEffect(owner, drag.id, drag.to);
                setDrag(null);
              }}
              onPointerCancel={() => {
                press.current = null;
                setDrag(null);
              }}
              onClick={() => setUi({ openEffect: e.id })}
              className={clsx(
                'h-6 cursor-grab touch-none rounded-xs border px-2 whitespace-nowrap transition-colors active:cursor-grabbing',
                drag?.id === e.id
                  ? 'border-accent bg-accent-low text-ink'
                  : e.enabled
                    ? 'border-transparent bg-accent-low text-accent-high hover:border-accent'
                    : 'border-line text-faint line-through hover:bg-control',
              )}
            >
              {EFFECTS[e.type].name}
            </button>
          </li>
        </Fragment>
      ))}
      <li aria-hidden className="shrink-0 text-faint">
        <ArrowRight size={12} />
      </li>
      {owner === 'master' && (
        <>
          <li className="shrink-0">
            <button
              type="button"
              data-tip={mastered ? 'ใช้ Mastering อยู่ เปิดหน้า Mastering' : 'เปิดหน้า Mastering'}
              onClick={openMaster}
              className={clsx(
                'h-6 rounded-xs border border-transparent px-2 whitespace-nowrap transition-colors hover:border-accent',
                mastered ? 'bg-accent-low text-accent-high' : 'bg-control',
              )}
            >
              Mastering
            </button>
          </li>
          <li aria-hidden className="shrink-0 text-faint">
            <ArrowRight size={12} />
          </li>
        </>
      )}
      <li className="shrink-0">{owner === 'master' ? 'Output' : 'Master'}</li>
    </ol>
  );
}

/** Hear the track with and without its whole rack. Only the ears change: the song and its exports keep the effects. */
export function CompareSwitch({ owner, disabled }: { owner: Owner; disabled: boolean }) {
  const [side, set] = useState<'after' | 'before'>('after');
  const project = useProject((s) => s.project?.id);
  const before = side === 'before' && !disabled;
  useEffect(() => {
    if (!before) return;
    engineNow()?.graph.rack(owner)?.compare(true);
    return () => engineNow()?.graph.rack(owner)?.compare(false);
  }, [before, owner, project]);
  return (
    <div className={clsx('flex flex-col gap-1', disabled && 'pointer-events-none opacity-45')} inert={disabled}>
      <Segmented
        label="เทียบเสียงก่อนและหลังใส่เอฟเฟกต์"
        value={before ? 'before' : 'after'}
        onChange={set}
        options={[
          { value: 'before', label: 'ก่อน' },
          { value: 'after', label: 'หลัง' },
        ]}
      />
      {before && <p className="text-2xs text-copper max-md:hidden">กำลังฟังเสียงดิบ ไฟล์ Export ยังมีเอฟเฟกต์</p>}
    </div>
  );
}

export function ChainMenu({ owner, effects, name }: { owner: Owner; effects: EffectInstance[]; name: string }) {
  const [open, set] = useState(false);
  const use = (label: string, list: Parameters<typeof setChain>[2]): void => {
    setChain(owner, label, list);
    set(false);
    toast('success', `ใส่ “${label}” ให้ ${name} แล้ว`);
  };
  return (
    <Pop
      open={open}
      onOpenChange={set}
      side="right"
      align="end"
      className="max-h-[min(34rem,80dvh)] w-80 overflow-y-auto"
      trigger={<Button icon={<Layers size={16} />}>Effect Chain</Button>}
    >
      <PresetShelf
        kind="chain"
        title="Effect Chain ของฉัน"
        name={`Chain ของ ${name}`}
        current={() => ({ effects: effects.map(({ type, enabled, params }) => ({ type, enabled, params })) })}
        detail={(p) => p.data.effects.map((e) => EFFECTS[e.type].name).join(' → ')}
        onLoad={(p) => use(p.name, p.data.effects)}
        empty="จัดเอฟเฟกต์ที่ชอบแล้วกดบันทึก จะใช้ได้กับทุกแทร็กและทุกเพลง"
      />
      <h3 className="mt-3 pb-1 text-xs font-semibold text-dim">พร้อมใช้</h3>
      <ul className="-mx-1">
        {FACTORY_CHAINS.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => use(c.name, buildChain(c))}
              className="block w-full rounded-sm px-2 py-1.5 text-left hover:bg-control/60"
            >
              <span className="block text-sm leading-tight">{c.name}</span>
              <span className="block truncate text-2xs text-dim">{c.steps.map(([t]) => EFFECTS[t].name).join(' → ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </Pop>
  );
}
