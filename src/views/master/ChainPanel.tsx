'use client';
import { clsx } from 'clsx';
import { ChevronDown, GripVertical } from 'lucide-react';
import { useRef, useState } from 'react';
import { BAND_NAMES, STAGE_DEFS } from '@/audio/master/stages';
import { LOUDNESS_TARGETS, targetById } from '@/audio/master/targets';
import { MASTER_PRESETS } from '@/audio/master/presets';
import { MIDDLE, type LoudnessTargetId, type MiddleStage, type StageId } from '@/model/mastering';
import type { ParamDef } from '@/model/params';
import type { Params } from '@/model/types';
import { engineNow } from '@/studio/engine';
import { moveStage, resetStage, setStageOn, setStageParam, setTarget, useMastering, useSongMastering } from '@/studio/mastering';
import { endGesture } from '@/store/project';
import { Button, Segmented } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { useSortable } from '@/ui/Sortable';
import { ParamControl } from '../shared/ParamControls';

/** which readings of the chain belong to a stage */
const READ: Partial<Record<StageId, number[]>> = { multiband: [0, 1, 2, 3], dynamics: [4], limiter: [5], truepeak: [6] };

/** how far the sound is turned down at this moment */
function Reduction({ of }: { of: number[] }) {
  const bar = useRef<HTMLElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  useFrame(() => {
    const p = engineNow()?.player;
    const v = p?.playing ? Math.min(0, ...of.map((i) => p.reductions[i])) : 0;
    shown.current = v < shown.current ? v : shown.current + (v - shown.current) * 0.12;
    if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, -shown.current / 12)})`;
    const t = shown.current > -0.05 ? '0.0' : shown.current.toFixed(1).replace('-', '−');
    if (text.current && text.current.textContent !== t) text.current.textContent = t;
  });
  return (
    <span
      aria-hidden
      data-tip="กำลังลดเสียงลงกี่ dB"
      className="flex w-24 shrink-0 items-center gap-2 text-2xs text-dim tabular-nums max-sm:w-7"
    >
      <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-well max-sm:hidden">
        <i ref={bar} className="absolute inset-0 origin-right bg-copper" style={{ transform: 'scaleX(0)' }} />
      </span>
      <span ref={text} className="w-7 text-right">
        0.0
      </span>
    </span>
  );
}

function Knobs({ id, defs, values, disabled }: { id: StageId; defs: ParamDef[]; values: Params; disabled: boolean }) {
  return (
    <div className="flex flex-wrap gap-y-2">
      {defs.map((d) => (
        <ParamControl
          key={d.key}
          def={d}
          params={values}
          disabled={disabled}
          onChange={(k, v) => setStageParam(id, k, v)}
          onEnd={endGesture}
        />
      ))}
    </div>
  );
}

function Controls({ id, values, on }: { id: StageId; values: Params; on: boolean }) {
  const [band, setBand] = useState('1');
  const { settings } = useSongMastering();
  const { params } = STAGE_DEFS[id];
  if (id === 'multiband') {
    const own = params.filter((d) => /^[trg][1-4]$/.test(d.key));
    return (
      <div className="flex flex-col gap-3">
        <Segmented
          label="ย่านความถี่"
          size="bar"
          className="self-start"
          value={band}
          onChange={setBand}
          options={BAND_NAMES.map((label, i) => ({ value: String(i + 1), label }))}
        />
        <Knobs id={id} defs={own.filter((d) => d.key.endsWith(band))} values={values} disabled={!on} />
        <Knobs id={id} defs={params.filter((d) => !own.includes(d))} values={values} disabled={!on} />
      </div>
    );
  }
  if (id === 'limiter') {
    const t = targetById(settings.target);
    return (
      <div className="flex flex-col gap-3">
        <label className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-dim">
          เป้าหมายความดัง
          <Select
            label="เป้าหมายความดัง"
            className="h-9! w-56"
            disabled={!on}
            value={settings.target ?? ''}
            onChange={(e) => setTarget((e.target.value || null) as LoudnessTargetId | null)}
          >
            <option value="">ตาม Preset {MASTER_PRESETS[settings.preset].name}</option>
            {LOUDNESS_TARGETS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} {String(x.lufs).replace('-', '−')} LUFS
              </option>
            ))}
          </Select>
        </label>
        {t && <p className="text-xs text-dim">{t.note} เป็นค่าเป้าหมาย แต่ละแพลตฟอร์มอาจปรับเกณฑ์ได้เอง</p>}
        <Knobs id={id} defs={params} values={values} disabled={!on} />
      </div>
    );
  }
  return <Knobs id={id} defs={params} values={values} disabled={!on} />;
}

function Stage({
  id,
  index,
  values,
  on,
  open,
  onOpen,
  handle,
}: {
  id: StageId;
  index: number;
  values: Params;
  on: boolean;
  open: boolean;
  onOpen: () => void;
  handle?: React.ReactNode;
}) {
  const def = STAGE_DEFS[id];
  const { settings } = useSongMastering();
  const edited = !!settings.stages[id];
  return (
    <>
      <div className="flex h-12 items-center gap-1.5">
        {handle ?? <span aria-hidden className="w-7 shrink-0" />}
        <span aria-hidden className="w-5 shrink-0 text-right text-xs text-faint tabular-nums">
          {index}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={onOpen}
          className={clsx(
            'flex h-full min-w-0 flex-1 items-center gap-2 rounded-xs pl-1.5 text-left text-sm font-medium',
            !on && 'text-faint',
          )}
        >
          <span className="truncate">{def.name}</span>
          {edited && <i data-tip="ปรับเองแล้ว" className="size-1.5 shrink-0 rounded-full bg-accent" />}
          <ChevronDown size={15} className={clsx('shrink-0 text-dim transition-transform', open && 'rotate-180')} />
        </button>
        {READ[id] && on && <Reduction of={READ[id]} />}
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`ใช้ ${def.name}`}
          onClick={() => setStageOn(id, !on)}
          className="flex h-11 w-12 shrink-0 items-center justify-center"
        >
          <span
            aria-hidden
            className={clsx('flex h-5 w-9 items-center rounded-full p-0.5 transition-colors', on ? 'bg-accent' : 'bg-control')}
          >
            <i className={clsx('size-4 rounded-full transition-transform', on ? 'translate-x-4 bg-on-accent' : 'bg-dim')} />
          </span>
        </button>
      </div>
      {open && (
        <div onPointerDown={(e) => e.stopPropagation()} className="flex flex-col gap-3 pt-1 pr-2 pb-4 pl-14 max-sm:pl-2">
          <p className="text-xs text-dim">{def.about}</p>
          <Controls id={id} values={values} on={on} />
          {edited && (
            <Button size="sm" look="quiet" className="-ml-2.5 h-9! self-start" onClick={() => resetStage(id)}>
              คืนค่าตาม Preset
            </Button>
          )}
        </div>
      )}
    </>
  );
}

/** Every processor in the order of the sound. The six in the middle can be put into another order. */
export function ChainPanel() {
  const { settings } = useSongMastering();
  const chain = useMastering((s) => s.resolved?.chain);
  const [open, setOpen] = useState<StageId | null>(null);
  const order: MiddleStage[] = settings.order ?? [...MIDDLE];
  const { list, row, handle, status, dragging } = useSortable(moveStage);
  if (!chain) return <p className="p-2 text-sm text-dim">รอเสียงมิกซ์สักครู่ แล้วค่าของแต่ละขั้นจะขึ้นที่นี่</p>;
  const stage = (id: StageId, index: number, grip?: React.ReactNode): React.ReactNode => (
    <Stage
      id={id}
      index={index}
      values={chain.values[id]}
      on={chain.on[id]}
      open={open === id && dragging === null}
      onOpen={() => setOpen(open === id ? null : id)}
      handle={grip}
    />
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="shrink-0 pb-1 text-xs text-dim">
        เสียงวิ่งจากบนลงล่าง ค่าทุกตัวตั้งจาก Preset {MASTER_PRESETS[settings.preset].name} และระดับเสียงจริงของเพลงนี้
      </p>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        <ol aria-label="Processing Chain ช่วงต้น">
          {(['input', 'cut'] as const).map((id, i) => (
            <li key={id}>{stage(id, i + 1)}</li>
          ))}
        </ol>
        <ol ref={list as React.RefObject<HTMLOListElement | null>} aria-label="Processing Chain ช่วงกลาง ลากเพื่อเรียงใหม่">
          {order.map((id, i) => (
            <li key={id} {...row(i)} className={clsx(dragging === i && 'rounded-sm bg-raised shadow-pop')}>
              {stage(
                id,
                i + 3,
                <button
                  type="button"
                  {...handle(i, order.length, STAGE_DEFS[id].name)}
                  className="flex h-11 w-7 shrink-0 cursor-grab touch-none items-center justify-center text-faint hover:text-ink"
                >
                  <GripVertical size={16} />
                </button>,
              )}
            </li>
          ))}
        </ol>
        <ol aria-label="Processing Chain ช่วงท้าย">
          {(['limiter', 'truepeak', 'output'] as const).map((id, i) => (
            <li key={id}>{stage(id, i + 9)}</li>
          ))}
        </ol>
        {status}
      </div>
    </div>
  );
}
