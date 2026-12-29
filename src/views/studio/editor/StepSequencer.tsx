'use client';
import { clsx } from 'clsx';
import { Ellipsis } from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import { kitOf } from '@/audio/instruments/gear';
import { getPreset } from '@/audio/instruments/presets';
import { uid } from '@/model/id';
import { num } from '@/model/params';
import { barLength, beatLength } from '@/model/time';
import type { Id, MidiClip, Note, PadState, Project, Track } from '@/model/types';
import { setClip, setNotes } from '@/studio/actions/clips';
import { setPad } from '@/studio/actions/tracks';
import { engineNow } from '@/studio/engine';
import { useKeyArea } from '@/studio/keys';
import { useTransport } from '@/studio/transport';
import { endGesture, findClip } from '@/store/project';
import { useSettings } from '@/store/settings';
import { IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { useFrame, useLatest } from '@/ui/frame';
import { Knob } from '@/ui/Knob';
import { Menu } from '@/ui/Menu';
import type { Tone } from '@/ui/tone';
import { padTone } from '../../tools/padTone';
import { contentAt, regionOf } from './roll';
import { stepBeats, useSteps } from './steps';

const GAIN = num('gain', 'ความดัง', -24, 12, 0, { unit: 'dB', step: 0.5, origin: 0 });
const HEAD = 190;
const RULER = 22;
const LANE = 58;
const hear = (note: number, velocity: number): void => {
  const e = engineNow();
  if (!e || !useSettings.getState().previewNotes) return;
  void e.resume();
  e.performer.noteOn(note, velocity, 'step');
  setTimeout(() => e.performer.noteOff(note, 'step'), 90);
};

/** Rows are the sounds of the kit, columns are steps. The clip keeps ordinary notes, so the piano roll shows the same beat. */
export function StepSequencer({ clip, track, project, compact }: { clip: MidiClip; track: Track; project: Project; compact: boolean }) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const grid = useSteps((s) => s.grid);
  const [active, setActive] = useState<number | null>(null);
  const triplet = grid.endsWith('T');
  const step = stepBeats(grid);
  const { from, to } = regionOf(clip);
  const ts = project.timeSignature;
  const steps = Math.min(256, Math.max(1, Math.round((to - from) / step)));
  const bar = barLength(ts);
  const perBeat = beatLength(ts) / step;
  const head = compact ? 104 : HEAD;
  const cell = Math.max(compact ? 30 : 22, Math.min(64, Math.floor((w - head - 12) / steps)));
  const kit = track.instrument && getPreset(track.instrument.presetId);
  const gear = track.instrument?.gear;
  const all = useMemo(() => (kit?.source ? (kitOf(kit.source, gear)?.pads ?? []) : []), [kit?.source, gear]);
  /** velocity per pad and step; notes that lie between steps stay where they are and are shown on the nearest one */
  const rows = useMemo(() => {
    const map = new Map<number, number[]>();
    for (const n of clip.notes) {
      const i = Math.round((n.start - from) / step);
      if (n.start < from - step / 2 || i < 0 || i >= steps) continue;
      let r = map.get(n.pitch);
      if (!r) map.set(n.pitch, (r = new Array<number>(steps).fill(0)));
      r[i] = Math.max(r[i], n.velocity);
    }
    return map;
  }, [clip.notes, from, step, steps]);
  // what was taken off the set keeps its row for as long as it has notes
  const pads = all.filter((p) => !p.off || rows.has(p.note));
  const known = new Set(pads.map((p) => p.note));
  const others = [...rows.keys()].filter((n) => !known.has(n)).sort((a, b) => a - b);
  const list = [
    ...pads.map((p) => ({ note: p.note, name: p.name, tone: padTone(p) })),
    ...others.map((note) => ({ note, name: `โน้ต ${note}`, tone: 'synth' as const })),
  ];
  const row = active ?? list[0]?.note ?? 36;

  const put = (note: number, i: number, v: number, stroke: string): void => {
    const at = from + i * step;
    const keep = (n: Note): boolean => n.pitch !== note || Math.abs(n.start - at) >= step / 2 - 1e-6;
    setNotes(
      clip.id,
      (notes) =>
        v
          ? [...notes.filter(keep), { id: uid(), pitch: note, start: at, duration: Math.min(step, 0.25), velocity: v }].sort(
              (a, b) => a.start - b.start,
            )
          : notes.filter(keep),
      v ? 'วางจังหวะ' : 'ลบจังหวะ',
      stroke,
    );
  };
  /* press a step to switch it, keep the button down to paint more of them */
  const paint = useRef<{ on: boolean; v: number; key: string; last: string } | null>(null);
  const live = useLatest({ rows, put });
  const over = (note: number, i: number): boolean => {
    const p = paint.current;
    if (!p || p.last === `${note}.${i}`) return false;
    p.last = `${note}.${i}`;
    const now = live.current.rows.get(note)?.[i] ?? 0;
    if (!!now === p.on) return false;
    live.current.put(note, i, p.on ? p.v : 0, p.key);
    return p.on;
  };
  const cellOf = (t: EventTarget | null): [number, number] | null => {
    const c = (t as HTMLElement | null)?.closest?.<HTMLElement>('[data-step]');
    return c ? [Number(c.dataset.pad), Number(c.dataset.step)] : null;
  };
  const down = (e: React.PointerEvent): void => {
    if (e.button) return;
    const c = cellOf(e.target);
    if (!c || e.pointerType === 'touch') return;
    e.preventDefault();
    (e.target as HTMLElement).focus?.({ preventScroll: true });
    setActive(c[0]);
    paint.current = { on: !(rows.get(c[0])?.[c[1]] ?? 0), v: e.shiftKey ? 120 : 100, key: `steps.${clip.id}.${uid()}`, last: '' };
    const v = paint.current.v;
    if (over(...c)) hear(c[0], v);
    let x0 = e.clientX;
    let y0 = e.clientY;
    // a quick stroke moves over several steps between two events: fill in all of them
    const move = (x: PointerEvent): void => {
      const n = Math.max(1, Math.ceil(Math.hypot(x.clientX - x0, x.clientY - y0) / 10));
      let sound: number | null = null;
      for (let i = 1; i <= n; i++) {
        const k = cellOf(document.elementFromPoint(x0 + ((x.clientX - x0) * i) / n, y0 + ((x.clientY - y0) * i) / n));
        if (k && over(...k)) sound = k[0];
      }
      x0 = x.clientX;
      y0 = x.clientY;
      if (sound !== null) hear(sound, v);
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      paint.current = null;
      endGesture();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const toggle = (note: number, i: number): void => {
    const on = !(rows.get(note)?.[i] ?? 0);
    setActive(note);
    put(note, i, on ? 100 : 0, `steps.${uid()}`);
    endGesture();
    if (on) hear(note, 100);
  };
  const click = (e: React.MouseEvent): void => {
    const c = cellOf(e.target);
    if (c && ((e.nativeEvent as PointerEvent).pointerType === 'touch' || e.detail === 0)) toggle(...c);
  };
  const keys = useKeyArea('notes', (e) => {
    const c = cellOf(document.activeElement);
    if (!c || e.ctrlKey || e.metaKey) return false;
    const i = list.findIndex((x) => x.note === c[0]);
    const go = (n: number, s: number): boolean => {
      const t = box.current?.querySelector<HTMLElement>(`[data-pad="${list[n]?.note}"][data-step="${s}"]`);
      t?.focus();
      return !!t;
    };
    switch (e.code) {
      case 'ArrowLeft':
        return go(i, c[1] - 1);
      case 'ArrowRight':
        return go(i, c[1] + 1);
      case 'ArrowUp':
        return go(i - 1, c[1]);
      case 'ArrowDown':
        return go(i + 1, c[1]);
      case 'Delete':
      case 'Backspace':
        if (rows.get(c[0])?.[c[1]]) toggle(...c);
        return true;
      default:
        return false;
    }
  });
  const fill = (note: number, every: number): void => {
    const n = every
      ? Array.from({ length: Math.ceil(steps / every) }, (_, i): Note => ({
          id: uid(),
          pitch: note,
          start: from + i * every * step,
          duration: Math.min(step, 0.25),
          velocity: 100,
        }))
      : [];
    setNotes(
      clip.id,
      (notes) =>
        [...notes.filter((x) => x.pitch !== note || x.start < from - 1e-6 || x.start >= to), ...n].sort((a, b) => a.start - b.start),
      every ? 'เติมจังหวะ' : 'ล้างแถว',
    );
  };

  useFrame(() => {
    const l = line.current;
    const s = scroller.current;
    if (!l || !s) return;
    const b = contentAt(clip);
    const on = b !== null && useTransport.getState().state !== 'stopped';
    l.style.visibility = on ? '' : 'hidden';
    if (!on) return;
    const i = Math.floor((b - from) / step + 1e-3);
    l.style.transform = `translateX(${head + i * cell}px)`;
    if (useSettings.getState().follow && steps * cell > s.clientWidth - head && !paint.current) {
      const x = i * cell - s.scrollLeft;
      if (x > s.clientWidth - head - cell || x < 0) s.scrollLeft = i * cell;
    }
  });
  const width = head + steps * cell + 12;
  return (
    <div ref={box} {...keys} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-base">
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto" onPointerDown={down} onClick={click}>
        <div className="relative" style={{ width: Math.max(width, w) }}>
          <div aria-hidden className="sticky top-0 z-20 flex bg-raised" style={{ height: RULER }}>
            <span className="sticky left-0 shrink-0 bg-raised" style={{ width: head }} />
            {Array.from({ length: Math.ceil(steps / perBeat) }, (_, i) => {
              const b = i * beatLength(ts);
              const first = Math.abs(b % bar) < 1e-6;
              return (
                <span
                  key={i}
                  className={clsx(
                    'shrink-0 border-l pl-1 text-2xs leading-[22px] tabular-nums',
                    first ? 'border-edge font-semibold text-ink' : 'border-line text-faint',
                  )}
                  style={{ width: perBeat * cell }}
                >
                  {first
                    ? Math.round(b / bar) + 1
                    : perBeat * cell > 34
                      ? `${Math.floor(b / bar + 1e-6) + 1}.${Math.round((b % bar) / beatLength(ts)) + 1}`
                      : ''}
                </span>
              );
            })}
          </div>
          <div role="grid" aria-label={`Step Sequencer ${steps} ช่อง`}>
            {list.map((p) => (
              <Row
                key={p.note}
                note={p.note}
                name={p.name}
                tone={p.tone}
                values={rows.get(p.note)?.join() ?? ''}
                steps={steps}
                cell={cell}
                group={perBeat}
                perBar={Math.round(bar / step)}
                head={head}
                active={row === p.note}
                compact={compact}
                pad={track.instrument?.pads?.[p.note]}
                trackId={track.id}
                onSelect={setActive}
                onFill={fill}
                triplet={triplet}
              />
            ))}
          </div>
          <div
            ref={line}
            aria-hidden
            className="pointer-events-none absolute bottom-0 left-0 z-5 bg-ink/14"
            style={{ top: RULER, width: cell, visibility: 'hidden' }}
          />
          <VelocityLane
            key={`${clip.id}.${row}`}
            clip={clip}
            note={row}
            name={list.find((x) => x.note === row)?.name ?? ''}
            tone={list.find((x) => x.note === row)?.tone}
            values={rows.get(row)}
            head={head}
            cell={cell}
            steps={steps}
            from={from}
            step={step}
          />
        </div>
      </div>
    </div>
  );
}

interface RowProps {
  note: number;
  name: string;
  tone: Tone;
  values: string;
  steps: number;
  cell: number;
  group: number;
  perBar: number;
  head: number;
  active: boolean;
  compact: boolean;
  pad?: PadState;
  trackId: Id;
  onSelect: (n: number) => void;
  onFill: (note: number, every: number) => void;
  triplet: boolean;
}
const Row = memo(function Row({
  note,
  name,
  tone,
  values,
  steps,
  cell,
  group,
  perBar,
  head,
  active,
  compact,
  pad,
  trackId,
  onSelect,
  onFill,
  triplet,
}: RowProps) {
  const v = values ? values.split(',').map(Number) : [];
  const muted = !!pad?.mute;
  const beat = Math.max(1, Math.round(group));
  return (
    <div role="row" aria-label={name} data-tone={tone} className={clsx('flex h-8', active ? 'bg-ink/5' : '')}>
      <div
        className={clsx(
          'sticky left-0 z-10 flex shrink-0 items-center gap-1 border-r border-line pr-1 pl-1.5',
          active ? 'bg-control' : 'bg-panel',
        )}
        style={{ width: head }}
      >
        <button
          type="button"
          aria-label={`ฟัง ${name}`}
          onPointerDown={() => {
            onSelect(note);
            hear(note, 105);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onSelect(note);
              hear(note, 105);
            }
          }}
          className={clsx(
            'h-6 min-w-0 flex-1 truncate rounded-xs px-1.5 text-left text-xs transition-colors hover:bg-hover active:bg-accent active:text-on-accent',
            active && 'font-semibold',
            muted && 'text-faint line-through',
          )}
        >
          {name}
        </button>
        {!compact && (
          <>
            <Knob
              bare
              def={{ ...GAIN, label: `ความดัง ${name}` }}
              size={22}
              value={pad?.gain ?? 0}
              onChange={(gain) => setPad(trackId, note, { gain })}
              onEnd={endGesture}
            />
            <IconButton
              label={muted ? `เปิดเสียง ${name}` : `ปิดเสียง ${name}`}
              size={22}
              active={muted}
              tone="ink"
              className="text-2xs font-bold"
              onClick={() => setPad(trackId, note, { mute: !muted })}
            >
              M
            </IconButton>
            <Menu
              items={() => [
                ...(triplet
                  ? [{ label: 'ใส่ทุกช่อง', run: () => onFill(note, 1) }]
                  : [
                      { label: 'ใส่ทุกช่อง', run: () => onFill(note, 1) },
                      { label: 'ใส่ทุก 2 ช่อง', run: () => onFill(note, 2) },
                      { label: 'ใส่ทุก 4 ช่อง', run: () => onFill(note, 4) },
                      { label: 'ใส่ทุก 8 ช่อง', run: () => onFill(note, 8) },
                    ]),
                'sep',
                { label: 'ล้างแถวนี้', danger: true, run: () => onFill(note, 0) },
              ]}
            >
              <IconButton label={`เติมจังหวะ ${name}`} size={22}>
                <Ellipsis size={14} />
              </IconButton>
            </Menu>
          </>
        )}
      </div>
      {Array.from({ length: steps }, (_, i) => {
        const x = v[i] ?? 0;
        const dark = Math.floor(i / beat) % 2 === 1;
        return (
          <button
            key={i}
            type="button"
            role="gridcell"
            aria-label={`${name} ช่อง ${i + 1}`}
            aria-pressed={x > 0}
            data-pad={note}
            data-step={i}
            tabIndex={i === 0 ? 0 : -1}
            className={clsx(
              'group/s flex shrink-0 items-stretch p-[1.5px] outline-offset-[-2px]',
              i % perBar === 0 ? 'border-l border-edge' : 'border-l border-transparent',
            )}
            style={{ width: cell }}
          >
            <span
              className={clsx(
                'pointer-events-none w-full rounded-xs transition-colors duration-75',
                !x && (dark ? 'bg-raised group-hover/s:bg-hover' : 'bg-control group-hover/s:bg-hover'),
              )}
              style={
                x
                  ? {
                      background: `color-mix(in oklab, var(--color-accent) ${Math.round(34 + 62 * (x / 127))}%, var(--color-well))`,
                      opacity: muted ? 0.4 : 1,
                    }
                  : undefined
              }
            />
          </button>
        );
      })}
    </div>
  );
});

/** how hard each hit of the chosen sound is */
function VelocityLane({
  clip,
  note,
  name,
  tone,
  values,
  head,
  cell,
  steps,
  from,
  step,
}: {
  clip: MidiClip;
  note: number;
  name: string;
  tone?: Tone;
  values?: number[];
  head: number;
  cell: number;
  steps: number;
  from: number;
  step: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stroke = useRef('');
  const last = useRef({ x: 0, y: 0 });
  const apply = (x: number, y: number): void => {
    const b = box.current!.getBoundingClientRect();
    const i = Math.floor((x - b.left) / cell);
    const v = Math.max(1, Math.min(127, Math.round(((b.bottom - 3 - y) / (LANE - 8)) * 127)));
    const at = from + i * step;
    const c = findClip(clip.id)?.clip;
    if (c?.kind !== 'midi' || !c.notes.some((n) => n.pitch === note && Math.abs(n.start - at) < step / 2 && n.velocity !== v)) return;
    setNotes(
      clip.id,
      (notes) => notes.map((n) => (n.pitch === note && Math.abs(n.start - at) < step / 2 ? { ...n, velocity: v } : n)),
      'ปรับ Velocity',
      stroke.current,
    );
  };
  return (
    <div data-tone={tone} className="sticky bottom-0 z-15 flex border-t border-line bg-base" style={{ height: LANE }}>
      <div
        className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-line bg-panel px-2.5"
        style={{ width: head }}
      >
        <span className="text-2xs text-dim">Velocity</span>
        <span className="truncate text-xs font-medium">{name}</span>
      </div>
      <div
        ref={box}
        className="flex cursor-ns-resize touch-none"
        data-tip="ลากขึ้นลงเพื่อปรับน้ำหนักแต่ละช่อง"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          stroke.current = `vel.${uid()}`;
          last.current = { x: e.clientX, y: e.clientY };
          apply(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!stroke.current) return;
          const { x, y } = last.current;
          const n = Math.max(1, Math.ceil(Math.abs(e.clientX - x) / (cell / 2)));
          for (let i = 1; i <= n; i++) apply(x + ((e.clientX - x) * i) / n, y + ((e.clientY - y) * i) / n);
          last.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => {
          stroke.current = '';
          endGesture();
        }}
        onPointerCancel={() => {
          stroke.current = '';
          endGesture();
        }}
      >
        {Array.from({ length: steps }, (_, i) => {
          const v = values?.[i] ?? 0;
          return (
            <span key={i} className="flex items-end justify-center px-[3px] pb-[3px]" style={{ width: cell }}>
              {v > 0 && (
                <span
                  className="w-full max-w-4 rounded-xs"
                  style={{
                    height: `${(v / 127) * (LANE - 8)}px`,
                    background: 'color-mix(in oklab, var(--color-accent) 85%, var(--color-well))',
                  }}
                />
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function SwingKnob({ clip }: { clip: MidiClip }) {
  const def = num('swing', 'Swing', 0, 100, 0, { unit: '%', step: 1 });
  return (
    <div className="flex items-center gap-1.5 text-xs text-dim">
      Swing
      <Knob
        bare
        def={def}
        size={26}
        value={clip.swing ?? 0}
        onChange={(swing) => setClip(clip.id, { swing }, 'ปรับ Swing', `swing.${clip.id}`)}
        onEnd={endGesture}
      />
      <span className="w-8 text-ink tabular-nums">{clip.swing ?? 0}%</span>
    </div>
  );
}
