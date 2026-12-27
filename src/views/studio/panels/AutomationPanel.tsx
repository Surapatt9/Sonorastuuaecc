'use client';
import { clsx } from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  Diamond,
  MousePointer2,
  Pencil,
  Plus,
  Power,
  Rows3,
  Spline,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { restValue, targetOf, targetsOf } from '@/audio/automation/targets';
import { addPoint, movePoints, valueAt } from '@/model/automation';
import { formatParam } from '@/model/params';
import { barPosition, snapBeats } from '@/model/time';
import type { AutoPoint, Project, Track } from '@/model/types';
import { addLane, addQuickLane, QUICK_TARGETS, removeLane, setPoints, toggleLane } from '@/studio/actions/automation';
import { toggleWrite, useAutomation, useCurveValue } from '@/studio/automation';
import { useKeyArea } from '@/studio/keys';
import { position } from '@/studio/transport';
import { endGesture } from '@/store/project';
import { useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { NumberInput, Select } from '@/ui/Fields';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { MAX_PX, MIN_PX, useTl } from '../timeline/state';
import { CurveEditor } from './CurveEditor';

const NONE: ReadonlySet<number> = new Set();
const place = (beat: number, p: Project): string => {
  const { bar, beat: b } = barPosition(beat, p.timeSignature);
  return `ห้อง ${bar}.${b}`;
};

/** arms every knob and fader for writing curves while the song runs */
export function WriteButton({ short }: { short?: boolean }) {
  const on = useAutomation((s) => s.write);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="เขียน Automation"
      data-tip={on ? 'กำลังเขียน: ทุกปุ่มที่ขยับขณะเล่นจะกลายเป็นเส้น' : 'เขียน Automation: เปิดแล้วกด Play และขยับปุ่ม ค่าที่ขยับจะถูกบันทึกเป็นเส้น'}
      onClick={toggleWrite}
      className={clsx(
        'flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-xs font-medium transition-colors',
        on ? 'bg-rec text-white' : 'bg-control text-dim hover:bg-hover hover:text-ink',
      )}
    >
      <Diamond size={12} fill={on ? 'currentColor' : 'none'} />
      {!short && (on ? 'กำลังเขียน' : 'เขียน')}
    </button>
  );
}

function addItems(t: Track): MenuEntry[] {
  const has = (id: string | null): boolean => !!id && !!t.automation?.some((l) => l.target === id);
  const all = targetsOf(t);
  const groups = [...new Set(all.map((x) => x.group))];
  return [
    ...QUICK_TARGETS.filter((q) => q.find(t) || q.effect).map((q): MenuEntry => {
      const id = q.find(t);
      return { label: q.label, note: id ? undefined : 'เพิ่มเอฟเฟกต์ให้ด้วย', checked: has(id) || undefined, run: () => addQuickLane(t.id, q) };
    }),
    'sep',
    ...groups.map((g): MenuEntry => ({
      label: g,
      items: all
        .filter((x) => x.group === g)
        .map((x) => ({ label: x.label, checked: has(x.id) || undefined, run: () => addLane(t.id, x.id) })),
    })),
  ];
}
const AddLane = ({ track, wide }: { track: Track; wide?: boolean }) => (
  <Menu items={() => addItems(track)}>
    <Button size="sm" className={clsx('h-[30px]!', wide && 'w-full')} icon={<Plus size={15} className="text-accent" />}>
      เพิ่มเส้น
    </Button>
  </Menu>
);

function LaneValue({ track, target }: { track: Track; target: string }) {
  const v = useCurveValue(track, target);
  const def = targetOf(track, target)?.def;
  return def ? <span className="shrink-0 text-2xs text-dim tabular-nums">{formatParam(def, v ?? restValue(track, target))}</span> : null;
}

export function AutomationPanel({ project, track, compact }: { project: Project; track: Track | undefined; compact: boolean }) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const wanted = useUi((s) => s.autoTarget);
  const curves = useUi((s) => s.showCurves);
  const px = useUi((s) => s.pxPerBeat);
  const header = useTl((s) => s.header);
  const [pencil, setPencil] = useState(false);
  const lanes = track?.automation ?? [];
  const lane = lanes.find((l) => l.target === wanted) ?? lanes[0];
  const [pick, setPick] = useState<{ lane: string; ids: ReadonlySet<number> }>({ lane: '', ids: NONE });
  const chosen = lane && pick.lane === lane.id && [...pick.ids].every((i) => i < lane.points.length) ? pick.ids : NONE;
  const choose = (ids: Set<number>): void => setPick({ lane: lane?.id ?? '', ids });
  const target = track && lane ? targetOf(track, lane.target) : undefined;
  const def = target?.def;
  const points = lane?.points ?? [];
  const save = (next: AutoPoint[], label: string): void => {
    if (track && lane) setPoints(track.id, lane.id, next, label);
  };
  const one = chosen.size === 1 ? [...chosen][0] : -1;
  const at = points[one] as AutoPoint | undefined;
  const drop = (): void => {
    save(
      points.filter((_, i) => !chosen.has(i)),
      'ลบจุด Automation',
    );
    choose(new Set());
  };
  const nudge = (beats: number, units: number): void => {
    if (!def || !chosen.size) return;
    const r = movePoints(points, chosen, beats, units, def);
    save(r.points, 'ย้ายจุด Automation');
    choose(r.chosen);
  };
  const keys = useKeyArea('automation', (e) => {
    if (!lane || !def) return false;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.code === 'KeyA') {
      choose(new Set(points.keys()));
      return true;
    }
    if (mod || !chosen.size) return false;
    const grid = snapBeats(useSettings.getState().snap, project.timeSignature) || 0.25;
    if (e.key === 'Delete' || e.key === 'Backspace') drop();
    else if (e.key === 'Escape') choose(new Set());
    else if (e.key === 'ArrowLeft') nudge(-grid, 0);
    else if (e.key === 'ArrowRight') nudge(grid, 0);
    else if (e.key === 'ArrowUp') nudge(0, e.shiftKey ? 0.1 : 0.01);
    else if (e.key === 'ArrowDown') nudge(0, e.shiftKey ? -0.1 : -0.01);
    else return false;
    return true;
  });
  useEffect(() => {
    if (track && lane && wanted !== lane.target) setUi({ autoTarget: lane.target });
  }, [track, lane, wanted]);
  if (!track)
    return (
      <p className="flex flex-1 items-center justify-center bg-base p-4 text-sm text-dim">เลือกแทร็กเพื่อดูและวาดเส้น Automation ของแทร็กนั้น</p>
    );
  if (!lane)
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto bg-base p-4 text-center">
        <p className="max-w-lg text-sm text-dim">
          เส้น Automation ทำให้ปุ่มขยับเองตามเวลาในเพลง เลือกสิ่งที่จะให้ขยับแล้ววาดเส้น หรือกด “เขียน” แล้วขยับปุ่มระหว่างเล่นเพลง
        </p>
        <div className="flex max-w-2xl flex-wrap justify-center gap-1.5">
          {QUICK_TARGETS.filter((q) => q.find(track) || q.effect).map((q) => (
            <Button key={q.label} size="sm" icon={<Spline size={14} className="text-accent" />} onClick={() => addQuickLane(track.id, q)}>
              {q.label}
            </Button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <Menu items={() => addItems(track)}>
            <Button size="sm" look="quiet">
              ปุ่มอื่นทั้งหมด…
            </Button>
          </Menu>
          <WriteButton />
        </div>
      </div>
    );
  const narrow = compact || (w > 0 && w < 760);
  const zoom = (f: number): void => setUi({ pxPerBeat: Math.min(MAX_PX, Math.max(MIN_PX, px * f)) });
  const add = (): void => {
    if (!def) return;
    const b = Math.max(0, position());
    const r = addPoint(points, b, valueAt(points, b, def));
    save(r.points, 'เพิ่มจุด Automation');
    choose(new Set([r.index]));
  };
  const shape = at ? (at.curve === 'hold' ? 'hold' : Math.abs(at.curve) < 0.01 ? 'line' : 'bend') : 'line';
  return (
    <div ref={box} {...keys} className="flex min-h-0 flex-1 bg-base">
      {!narrow && (
        <div className="flex shrink-0 flex-col border-r border-line bg-panel" style={{ width: header }}>
          <ul aria-label="เส้น Automation" className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {lanes.map((l) => {
              const t = targetOf(track, l.target);
              const on = l.id === lane.id;
              return (
                <li
                  key={l.id}
                  className={clsx('group flex items-center rounded-sm transition-colors', on ? 'bg-control' : 'hover:bg-control/60')}
                >
                  <IconButton
                    label={`${l.enabled ? 'ปิด' : 'เปิด'}เส้น ${t?.label ?? 'ที่ไม่มีในเสียงนี้'}`}
                    size={28}
                    onClick={() => toggleLane(track.id, l.id)}
                  >
                    <Power size={13} strokeWidth={2.4} className={l.enabled ? 'text-accent' : 'text-faint'} />
                  </IconButton>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setUi({ autoTarget: l.target })}
                    className={clsx(
                      'h-8 min-w-0 flex-1 truncate rounded-sm px-1 text-left text-xs',
                      on && 'font-semibold',
                      !l.enabled && 'text-faint',
                    )}
                  >
                    {t?.label ?? 'ไม่มีในเสียงนี้'}
                  </button>
                  <LaneValue track={track} target={l.target} />
                  <IconButton
                    label={`ลบเส้น ${t?.label ?? 'ที่ไม่มีในเสียงนี้'}`}
                    size={26}
                    className="text-faint"
                    onClick={() => removeLane(track.id, l.id)}
                  >
                    <X size={13} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-line p-1.5">
            <AddLane track={track} wide />
          </div>
        </div>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          role="toolbar"
          aria-label="เครื่องมือ Automation"
          className="flex min-h-10 shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1"
        >
          {narrow && (
            <>
              <Select
                label="เส้น Automation"
                value={lane.target}
                onChange={(e) => setUi({ autoTarget: e.target.value })}
                className="h-7! w-36"
              >
                {lanes.map((l) => (
                  <option key={l.id} value={l.target}>
                    {targetOf(track, l.target)?.label ?? 'ไม่มีในเสียงนี้'}
                  </option>
                ))}
              </Select>
              <IconButton
                label={lane.enabled ? 'ปิดเส้นนี้' : 'เปิดเส้นนี้'}
                size={28}
                active={lane.enabled}
                onClick={() => toggleLane(track.id, lane.id)}
              >
                <Power size={13} strokeWidth={2.4} />
              </IconButton>
              <IconButton label="ลบเส้นนี้" size={28} onClick={() => removeLane(track.id, lane.id)}>
                <X size={14} />
              </IconButton>
              <AddLane track={track} />
            </>
          )}
          <Segmented
            size="sm"
            label="วิธีแก้เส้น"
            value={pencil ? 'draw' : 'point'}
            onChange={(v) => setPencil(v === 'draw')}
            options={[
              { value: 'point', label: <MousePointer2 size={14} />, tip: 'จุด: คลิกเพื่อเพิ่ม ลากเพื่อย้าย ลากเส้นเพื่อดัด ดับเบิลคลิกเพื่อลบ' },
              { value: 'draw', label: <Pencil size={14} />, tip: 'ดินสอ: ลากเพื่อวาดเส้นอิสระ' },
            ]}
          />
          <Button size="sm" className="h-7!" disabled={!def} icon={<Plus size={14} />} onClick={add}>
            จุดที่ตำแหน่งเล่น
          </Button>
          {points.length > 0 && def && (
            <span className="flex items-center gap-1">
              <IconButton label="จุดก่อนหน้า" size={26} onClick={() => choose(new Set([one <= 0 ? points.length - 1 : one - 1]))}>
                <ChevronLeft size={14} />
              </IconButton>
              {at ? (
                <>
                  <span className="text-2xs whitespace-nowrap text-dim tabular-nums">{place(at.beat, project)}</span>
                  <NumberInput
                    label={`ค่าของจุด (${def.unit || 'ไม่มีหน่วย'})`}
                    value={Number(at.value.toPrecision(4))}
                    min={def.min}
                    max={def.max}
                    digits={2}
                    onCommit={(value) => {
                      save(
                        points.map((p, i) => (i === one ? { ...p, value } : p)),
                        'เปลี่ยนค่าจุด Automation',
                      );
                      endGesture();
                    }}
                    className="field h-7! w-16 text-right"
                  />
                  <span className="text-2xs text-faint">{def.unit}</span>
                </>
              ) : (
                <span className="text-2xs text-faint">{chosen.size ? `เลือก ${chosen.size} จุด` : `${points.length} จุด`}</span>
              )}
              <IconButton label="จุดถัดไป" size={26} onClick={() => choose(new Set([(one + 1) % points.length]))}>
                <ChevronRight size={14} />
              </IconButton>
            </span>
          )}
          {chosen.size > 0 && (
            <>
              <Segmented
                size="sm"
                label="รูปเส้นหลังจุด"
                value={shape}
                onChange={(v) =>
                  save(
                    points.map((p, i) => (chosen.has(i) ? { ...p, curve: v === 'hold' ? 'hold' : v === 'bend' ? 0.5 : 0 } : p)),
                    'เปลี่ยนรูปเส้น Automation',
                  )
                }
                options={[
                  { value: 'line', label: 'ตรง', tip: 'เส้นตรงถึงจุดถัดไป' },
                  { value: 'bend', label: 'โค้ง', tip: 'เส้นโค้งถึงจุดถัดไป ลากที่เส้นเพื่อดัดมากน้อย' },
                  { value: 'hold', label: 'คงค่า', tip: 'คงค่าไว้แล้วกระโดดที่จุดถัดไป' },
                ]}
              />
              <IconButton label="ลบจุดที่เลือก" keys="Del" size={28} onClick={drop}>
                <Trash2 size={14} />
              </IconButton>
            </>
          )}
          <span className="flex-1" />
          {compact && (
            <>
              <IconButton label="ซูมออก" size={28} onClick={() => zoom(1 / 1.4)}>
                <ZoomOut size={15} />
              </IconButton>
              <IconButton label="ซูมเข้า" size={28} onClick={() => zoom(1.4)}>
                <ZoomIn size={15} />
              </IconButton>
            </>
          )}
          <IconButton label="แสดงเส้นบนไทม์ไลน์" size={28} active={curves} onClick={() => setUi({ showCurves: !curves })}>
            <Rows3 size={15} />
          </IconButton>
          <WriteButton />
        </div>
        {def ? (
          <CurveEditor
            key={lane.id}
            project={project}
            track={track}
            lane={lane}
            def={def}
            pencil={pencil}
            chosen={chosen}
            onChoose={choose}
            alone={compact}
          />
        ) : (
          <p className="flex flex-1 items-center justify-center p-4 text-center text-sm text-dim">
            เสียงที่แทร็กนี้ใช้อยู่ไม่มีปุ่มของเส้นนี้ เส้นยังถูกเก็บไว้และจะทำงานอีกเมื่อเปลี่ยนกลับไปใช้เสียงเดิม
          </p>
        )}
      </div>
    </div>
  );
}
