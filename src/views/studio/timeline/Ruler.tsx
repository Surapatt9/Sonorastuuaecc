'use client';
import { useEffect, useRef, useState } from 'react';
import { barLength, beatLength, formatTime, secondsToBeats, snapBeats, snapRound } from '@/model/time';
import type { Project } from '@/model/types';
import { removeMarker, renameMarker, setLoop, toggleSongLoop } from '@/studio/actions/project';
import { edit, getProject } from '@/store/project';
import { seek } from '@/studio/transport';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { fit, useDpr } from '@/ui/canvas';
import { EditableText } from '@/ui/Fields';
import { RightClick } from '@/ui/Menu';
import { color, FONT } from '@/ui/theme';
import { timeItems } from '../menus';
import { beatAtX, RULER_H, scrollLeft, useTl, view } from './state';

export const LOOP_H = 17;
const BARS_H = 23;
/** bar numbers keep clear of the playhead when it stands on their bar */ const NUMBER_X = 8;
/** how many bars between numbers so that they never touch */
export const barStep = (barPx: number, room = 46): number => {
  let n = 1;
  while (barPx * n < room) n *= n === 1 ? 2 : n === 2 ? 2 : 2;
  return n;
};
const SECONDS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

export function Ruler({ project: p, width }: { project: Project; width: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const marks = useRef<HTMLDivElement>(null);
  const px = useUi((s) => s.pxPerBeat);
  const dpr = useDpr();
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const at = useRef(0);
  const { timeSignature: ts, bpm } = p;
  const loop = drag ? { ...drag, enabled: true } : p.loop;
  useEffect(() => {
    const draw = (): void => {
      const c = cv.current;
      if (!c || !width) return;
      const g = fit(c, width, RULER_H);
      const left = scrollLeft();
      if (marks.current) marks.current.style.transform = `translateX(${-left}px)`;
      const bar = barLength(ts);
      const barPx = bar * px;
      const step = barStep(barPx);
      const beat = beatLength(ts);
      g.fillStyle = color('well');
      g.fillRect(0, 0, width, LOOP_H);
      const x = (b: number): number => Math.round(b * px - left) + 0.5;
      const first = Math.floor(left / barPx);
      const last = Math.ceil((left + width) / barPx);
      g.font = `600 12px ${FONT}`;
      g.textBaseline = 'middle';
      g.lineWidth = 1;
      for (let i = first; i <= last; i++) {
        const major = i % step === 0;
        const bx = x(i * bar);
        if (major || barPx > 7) {
          g.strokeStyle = color(major ? 'edge' : 'line');
          g.beginPath();
          g.moveTo(bx, LOOP_H + (major ? 3 : 13));
          g.lineTo(bx, LOOP_H + BARS_H);
          g.stroke();
        }
        if (major) {
          g.fillStyle = color('ink');
          g.fillText(String(i + 1), bx + NUMBER_X, LOOP_H + 10);
        }
        if (beat * px > 9) {
          g.strokeStyle = color('line');
          g.beginPath();
          for (let k = 1; k < ts.beats; k++) {
            const q = x(i * bar + k * beat);
            g.moveTo(q, LOOP_H + 15);
            g.lineTo(q, LOOP_H + BARS_H);
          }
          g.stroke();
        }
        if (step === 1 && beat * px > 38) {
          g.font = `400 12px ${FONT}`;
          g.fillStyle = color('faint');
          for (let k = 1; k < ts.beats; k++) g.fillText(`${i + 1}.${k + 1}`, x(i * bar + k * beat) + 4, LOOP_H + 10);
          g.font = `600 12px ${FONT}`;
        }
      }
      const pxPerSec = secondsToBeats(1, bpm) * px;
      const unit = SECONDS.find((s) => s * pxPerSec >= 62) ?? 1200;
      const y = LOOP_H + BARS_H;
      g.fillStyle = color('panel');
      g.fillRect(0, y, width, RULER_H - y);
      g.font = `400 12px ${FONT}`;
      for (let i = Math.floor(left / pxPerSec / unit); i * unit * pxPerSec < left + width; i++) {
        const q = Math.round(i * unit * pxPerSec - left) + 0.5;
        g.strokeStyle = color('edge');
        g.beginPath();
        g.moveTo(q, y + 3);
        g.lineTo(q, RULER_H - 3);
        g.stroke();
        g.fillStyle = color('dim');
        g.fillText(formatTime(i * unit, unit < 1 ? 2 : 0), q + 4, y + 9.5);
      }
      g.fillStyle = color('line');
      g.fillRect(0, RULER_H - 1, width, 1);
    };
    draw();
    view.onScroll.add(draw);
    return () => {
      view.onScroll.delete(draw);
    };
  }, [width, px, ts, bpm, dpr]);

  const snap = (e: { ctrlKey: boolean; metaKey: boolean }): number =>
    e.ctrlKey || e.metaKey ? 0 : snapBeats(useSettings.getState().snap, ts) || 0;
  const hold = (e: React.PointerEvent, move: (e: PointerEvent) => void, up: () => void): void => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const end = (): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      up();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  const scrub = (e: React.PointerEvent): void => {
    if (e.button) return;
    const go = (x: { clientX: number; ctrlKey: boolean; metaKey: boolean }): void => {
      void seek(Math.max(0, snapRound(beatAtX(x.clientX), snap(x))));
    };
    go(e);
    hold(e, go, () => {});
  };
  /** draw a new loop, move it, or pull one of its ends */
  const loopDrag = (e: React.PointerEvent, part: 'new' | 'move' | 'start' | 'end'): void => {
    if (e.button) return;
    e.stopPropagation();
    const g = snap(e) || 0.25;
    const from = beatAtX(e.clientX);
    const { start, end } = p.loop;
    let next = { start, end };
    let moved = false;
    hold(
      e,
      (x) => {
        if (!moved && Math.abs(x.clientX - e.clientX) < 4) return;
        moved = true;
        const b = beatAtX(x.clientX);
        if (part === 'new') {
          const a = snapRound(from, g);
          const c = snapRound(b, g);
          next = { start: Math.max(0, Math.min(a, c)), end: Math.max(a, c, Math.min(a, c) + g) };
        } else if (part === 'move') {
          const d = Math.max(-start, snapRound(start + b - from, g) - start);
          next = { start: start + d, end: end + d };
        } else if (part === 'start') next = { start: Math.min(end - g, Math.max(0, snapRound(b, g))), end };
        else next = { start, end: Math.max(start + g, snapRound(b, g)) };
        setDrag(next);
      },
      () => {
        setDrag(null);
        if (moved) setLoop(next.start, next.end);
        else if (part !== 'new') toggleSongLoop();
      },
    );
  };
  return (
    <RightClick items={() => timeItems(Math.max(0, snapRound(at.current, barLength(ts))))}>
      <div
        className="relative h-full min-w-0 flex-1 overflow-hidden bg-raised"
        onContextMenu={(e) => {
          at.current = beatAtX(e.clientX);
        }}
      >
        <canvas ref={cv} aria-hidden className="absolute inset-0 touch-none" style={{ width, height: RULER_H }} />
        <div
          className="absolute inset-x-0 bottom-0 cursor-text touch-none"
          style={{ top: LOOP_H }}
          onPointerDown={scrub}
          data-tip="คลิกหรือลากเพื่อย้ายตำแหน่งเล่น"
        />
        <div
          className="absolute inset-x-0 top-0 cursor-crosshair touch-none"
          style={{ height: LOOP_H }}
          onPointerDown={(e) => loopDrag(e, 'new')}
          data-tip="ลากเพื่อกำหนดช่วงวนซ้ำ"
        />
        <div ref={marks} className="pointer-events-none absolute inset-y-0 left-0" style={{ transform: `translateX(${-scrollLeft()}px)` }}>
          <button
            type="button"
            aria-label="ช่วงวนซ้ำ"
            aria-pressed={loop.enabled}
            data-tip="คลิกเพื่อเปิดปิดการวนซ้ำ ลากเพื่อย้าย"
            onPointerDown={(e) => loopDrag(e, 'move')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                toggleSongLoop();
              }
            }}
            className="pointer-events-auto absolute top-[3px] touch-none rounded-xs transition-colors"
            style={{
              left: loop.start * px,
              width: Math.max(4, (loop.end - loop.start) * px),
              height: LOOP_H - 6,
              background: loop.enabled ? 'var(--color-copper)' : 'var(--color-control)',
            }}
          >
            <i className="absolute inset-y-0 left-0 w-2 cursor-w-resize" onPointerDown={(e) => loopDrag(e, 'start')} />
            <i className="absolute inset-y-0 right-0 w-2 cursor-e-resize" onPointerDown={(e) => loopDrag(e, 'end')} />
          </button>
          {p.markers.map((m) => (
            <Marker key={m.id} id={m.id} name={m.name} x={m.beat * px + besideNumber(m.beat, barLength(ts), px)} beat={m.beat} />
          ))}
        </div>
        <PlayCap />
      </div>
    </RightClick>
  );
}

/** a marker on a numbered bar stands next to the number instead of on top of it */
const besideNumber = (beat: number, bar: number, px: number): number => {
  const i = beat / bar;
  return Math.abs(i - Math.round(i)) < 1e-6 && Math.round(i) % barStep(bar * px) === 0
    ? NUMBER_X + String(Math.round(i) + 1).length * 7.4 + 5
    : 0;
};

function Marker({ id, name, x, beat }: { id: string; name: string; x: number; beat: number }) {
  const [editing, edit_] = useState(false);
  const move = (e: React.PointerEvent): void => {
    if (e.button || editing) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    let on = false;
    const go = (q: PointerEvent): void => {
      if (!on && Math.abs(q.clientX - x0) < 4) return;
      on = true;
      const p = getProject();
      if (!p) return;
      const b = Math.max(0, snapRound(beatAtX(q.clientX), snapBeats(useSettings.getState().snap, p.timeSignature)));
      edit(
        'ย้ายหมุด',
        (d) => {
          const m = d.markers.find((k) => k.id === id);
          if (m) m.beat = b;
          d.markers.sort((a, c) => a.beat - c.beat);
        },
        { merge: `marker.${id}` },
      );
    };
    const up = (): void => {
      el.removeEventListener('pointermove', go);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (!on) void seek(beat);
    };
    el.addEventListener('pointermove', go);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <RightClick
      items={() => [
        { label: 'เปลี่ยนชื่อหมุด', run: () => edit_(true) },
        { label: 'ลบหมุด', danger: true, run: () => removeMarker(id) },
      ]}
    >
      <div
        className="pointer-events-auto absolute flex h-[17px] max-w-40 cursor-pointer touch-none items-center rounded-xs bg-ink px-1.5 text-2xs leading-none font-medium text-well"
        style={{ left: x, top: LOOP_H + 1 }}
        onPointerDown={move}
        onDoubleClick={() => edit_(true)}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <EditableText
          value={name}
          onCommit={(n) => renameMarker(id, n)}
          label="ชื่อหมุด"
          editing={editing}
          onEditing={edit_}
          className={editing ? 'w-24 text-ink' : ''}
        />
      </div>
    </RightClick>
  );
}
/** moved every frame by the timeline */
const PlayCap = () => (
  <div data-playcap aria-hidden className="pointer-events-none absolute left-0 z-10" style={{ top: LOOP_H + 9 }}>
    <svg width="13" height="14" viewBox="0 0 13 14" className="-ml-[6px] block">
      <path
        d="M1.500 0h10a1.500 1.500 0 0 1 1.500 1.500v5.700a2 2 0 0 1-.6 1.400L7.600 13.300a1.500 1.500 0 0 1-2.200 0L.6 8.600A2 2 0 0 1 0 7.200V1.500A1.500 1.500 0 0 1 1.500 0Z"
        fill="var(--color-accent)"
      />
    </svg>
  </div>
);

/** bar and beat lines behind the lanes, with the loop range tinted */
export function Grid({ project: p, width, height }: { project: Project; width: number; height: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const px = useUi((s) => s.pxPerBeat);
  const snap = useSettings((s) => s.snap);
  const dpr = useDpr();
  const { timeSignature: ts, loop } = p;
  useEffect(() => {
    const draw = (): void => {
      const c = cv.current;
      if (!c || !width || !height) return;
      const g = fit(c, width, height);
      const left = scrollLeft();
      const bar = barLength(ts);
      const barPx = bar * px;
      const step = barStep(barPx, 26);
      const x = (b: number): number => Math.round(b * px - left) + 0.5;
      // every other group of four bars is a touch lighter, which makes long songs easier to read
      g.fillStyle = color('ink', 0.018);
      const four = bar * 4;
      for (let i = Math.floor(left / px / four); i * four * px < left + width; i++)
        if (i % 2 === 0) g.fillRect(i * four * px - left, 0, four * px, height);
      if (loop.enabled) {
        g.fillStyle = color('copper', 0.075);
        g.fillRect(loop.start * px - left, 0, (loop.end - loop.start) * px, height);
      }
      const lines = (every: number, tone: string): void => {
        g.strokeStyle = tone;
        g.beginPath();
        for (let i = Math.floor(left / px / every); i * every * px <= left + width; i++) {
          const q = x(i * every);
          g.moveTo(q, 0);
          g.lineTo(q, height);
        }
        g.stroke();
      };
      const fine = snapBeats(snap, ts);
      const beat = beatLength(ts);
      g.lineWidth = 1;
      if (fine && fine < beat - 1e-6 && fine * px >= 11) lines(fine, color('line', 0.42));
      if (beat * px >= 9) lines(beat, color('line', 0.75));
      lines(bar * step, color('edge', 0.72));
      if (loop.enabled) {
        g.strokeStyle = color('copper', 0.8);
        g.beginPath();
        for (const b of [loop.start, loop.end]) {
          g.moveTo(x(b), 0);
          g.lineTo(x(b), height);
        }
        g.stroke();
      }
    };
    draw();
    view.onScroll.add(draw);
    return () => {
      view.onScroll.delete(draw);
    };
  }, [width, height, px, snap, ts, loop, dpr]);
  return <canvas ref={cv} aria-hidden className="absolute top-0" style={{ left: useTl.getState().header, width, height }} />;
}
