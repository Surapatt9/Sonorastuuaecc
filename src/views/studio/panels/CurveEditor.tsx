'use client';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { clipEnd } from '@/model/clips';
import { addPoint, movePoints, pointBefore, valueAt } from '@/model/automation';
import { formatParam, fromUnit, toUnit, type NumberParam } from '@/model/params';
import { barLength, beatLength, clamp, snapBeats, snapRound } from '@/model/time';
import type { AutoLane, AutoPoint, Project, Track } from '@/model/types';
import { setPoints, spliceLane } from '@/studio/actions/automation';
import { position } from '@/studio/transport';
import { endGesture } from '@/store/project';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { useFrame, useLatest } from '@/ui/frame';
import { RightClick, type MenuEntry } from '@/ui/Menu';
import { color, fade, FONT } from '@/ui/theme';
import { trace } from '../../shared/curve';
import { barStep } from '../timeline/Ruler';
import { contentBeats, scrollLeft, useTl, view, zoomAt } from '../timeline/state';

const TOP = 26;
const BOTTOM = 12;
const REACH = 9;
interface At {
  x: number;
  y: number;
  beat: number;
  u: number;
}
type Drag =
  | { kind: 'points'; base: AutoPoint[]; chosen: Set<number>; grabbed: number; from: At; level?: boolean }
  | { kind: 'bend'; base: AutoPoint[]; seg: number; from: At }
  | { kind: 'box'; from: At; to: At }
  | { kind: 'draw'; take: AutoPoint[] };

/** A curve on the same time axis as the timeline above it; on a phone, where there is no timeline, it scrolls by itself. */
export function CurveEditor({
  project,
  track,
  lane,
  def,
  pencil,
  chosen,
  onChoose,
  alone,
}: {
  project: Project;
  track: Track;
  lane: AutoLane;
  def: NumberParam;
  pencil: boolean;
  chosen: ReadonlySet<number>;
  onChoose: (s: Set<number>) => void;
  alone: boolean;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const px = useUi((s) => s.pxPerBeat);
  const header = useTl((s) => s.header);
  const dpr = useDpr();
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const hover = useRef<At | null>(null);
  const added = useRef(0);
  const menuAt = useRef<At | null>(null);
  const { points } = lane;
  const ts = project.timeSignature;
  const room = Math.max(1, h - TOP - BOTTOM);

  /** px of beat 0 in this canvas */
  const zero = (): number => {
    const s = view.scroller;
    const b = box.current;
    if (alone || !s || !b) return 14 - (b?.scrollLeft ?? 0);
    return s.getBoundingClientRect().left + header - b.getBoundingClientRect().left - scrollLeft();
  };
  const yOf = (u: number): number => TOP + (1 - u) * room;
  const at = (e: { clientX: number; clientY: number }): At => {
    const r = cv.current!.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return { x, y, beat: Math.max(0, (x - zero()) / px), u: clamp(1 - (y - TOP) / room, 0, 1) };
  };
  const grid = (e: { altKey: boolean }): number => (e.altKey ? 0 : snapBeats(useSettings.getState().snap, ts));
  const pointAt = (p: At): number => {
    const x0 = zero();
    let best = -1;
    let d = REACH;
    points.forEach((q, i) => {
      const k = Math.hypot(x0 + q.beat * px - p.x, yOf(toUnit(def, q.value)) - p.y);
      if (k < d) {
        d = k;
        best = i;
      }
    });
    return best;
  };
  /** the stretch between two points under the pointer */
  const segmentAt = (p: At): number => {
    const i = pointBefore(points, p.beat);
    if (i < 0 || !points[i + 1]) return -1;
    return Math.abs(yOf(toUnit(def, valueAt(points, p.beat, def))) - p.y) < REACH ? i : -1;
  };
  const save = (next: AutoPoint[], label: string, merge?: string): void => setPoints(track.id, lane.id, next, label, merge);

  const draw = (): void => {
    const c = cv.current;
    if (!c || !w || !h) return;
    const g = fit(c, w, h);
    const x0 = zero();
    const from = Math.max(0, -x0 / px);
    const to = (w - x0) / px;
    const bar = barLength(ts);
    const barPx = bar * px;
    const step = barStep(barPx);
    const tone = lane.enabled ? color('accent', 1, g.canvas) : color('faint');
    if (x0 > 0) {
      g.fillStyle = color('panel');
      g.fillRect(0, 0, x0, h);
    }
    // where the track has something to say
    g.fillStyle = fade(track.color, 0.16);
    for (const k of track.clips) {
      const a = x0 + k.start * px;
      const b = x0 + clipEnd(k, project.bpm) * px;
      if (b > 0 && a < w) g.fillRect(a, TOP, Math.max(1, b - a - 1), room);
    }
    g.font = `600 11px ${FONT}`;
    g.textBaseline = 'middle';
    const beat = beatLength(ts);
    const lines = px * beat >= 12 ? beat : bar;
    for (let b = Math.floor(from / lines) * lines; b <= to; b += lines) {
      const i = Math.round(b / bar);
      const onBar = Math.abs(b - i * bar) < 1e-6;
      if (!onBar && lines === bar) continue;
      if (onBar && barPx < 7 && i % step) continue;
      const x = Math.round(x0 + b * px) + 0.5;
      g.strokeStyle = color(onBar ? 'edge' : 'line', onBar ? 0.9 : 0.6);
      g.beginPath();
      g.moveTo(x, onBar ? 6 : TOP);
      g.lineTo(x, h);
      g.stroke();
      if (onBar && i % step === 0) {
        g.fillStyle = color('faint');
        g.fillText(String(i + 1), x + 5, 13);
      }
    }
    const rest = def.origin ?? def.min;
    for (const v of [0, 0.25, 0.5, 0.75, 1]) {
      const y = Math.round(yOf(v)) + 0.5;
      g.strokeStyle = color('line', v === 0 || v === 1 ? 1 : 0.55);
      g.beginPath();
      g.moveTo(Math.max(0, x0), y);
      g.lineTo(w, y);
      g.stroke();
    }
    const base = yOf(toUnit(def, rest));
    const d = drag.current;
    const shown = points;
    const path = trace(shown, def, from, to, px).map(([b, u]): [number, number] => [x0 + b * px, yOf(u)]);
    if (path.length) {
      g.beginPath();
      g.moveTo(path[0][0], base);
      for (const [x, y] of path) g.lineTo(x, y);
      g.lineTo(path[path.length - 1][0], base);
      g.closePath();
      g.fillStyle = lane.enabled ? color('accent', 0.13, g.canvas) : color('faint', 0.08);
      g.fill();
      g.beginPath();
      path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = tone;
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.stroke();
      g.lineWidth = 1;
    }
    points.forEach((p, i) => {
      const x = x0 + p.beat * px;
      if (x < -8 || x > w + 8) return;
      const on = chosen.has(i);
      g.beginPath();
      g.arc(x, yOf(toUnit(def, p.value)), on ? 5.5 : 4.5, 0, 7);
      g.fillStyle = on ? color('ink') : color('well');
      g.fill();
      g.strokeStyle = tone;
      g.lineWidth = 2;
      g.stroke();
      g.lineWidth = 1;
    });
    if (d?.kind === 'draw' && d.take.length) {
      g.beginPath();
      d.take.forEach((p, i) => {
        const x = x0 + p.beat * px;
        const y = yOf(toUnit(def, p.value));
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.strokeStyle = color('copper');
      g.lineWidth = 2.5;
      g.stroke();
      g.lineWidth = 1;
    }
    if (d?.kind === 'box' && moved.current) {
      g.fillStyle = color('accent', 0.12, g.canvas);
      g.strokeStyle = color('accent', 1, g.canvas);
      const r: [number, number, number, number] = [
        Math.min(d.from.x, d.to.x) + 0.5,
        Math.min(d.from.y, d.to.y) + 0.5,
        Math.abs(d.to.x - d.from.x),
        Math.abs(d.to.y - d.from.y),
      ];
      g.fillRect(...r);
      g.strokeRect(...r);
    }
    for (const [v, y] of [
      [def.max, TOP],
      [def.min, h - BOTTOM],
    ])
      tag(g, formatParam(def, v), Math.max(4, x0 + 4), y === TOP ? TOP + 8 : y - 8, color('faint'));
    // what a click would do, or what the drag has done
    const m = hover.current;
    if (m) {
      const i = d?.kind === 'points' ? [...chosen][0] : pointAt(m);
      const p = points[i];
      if (p) label(g, p.beat, p.value, x0);
      else if (d?.kind !== 'box' && d?.kind !== 'bend') {
        const seg = !pencil && !d ? segmentAt(m) : -1;
        const v = seg >= 0 ? valueAt(points, m.beat, def) : fromUnit(def, m.u);
        g.beginPath();
        g.arc(m.x, yOf(toUnit(def, v)), 3.5, 0, 7);
        g.fillStyle = color(pencil ? 'copper' : 'ink', 0.75);
        g.fill();
        label(g, m.beat, v, x0);
      }
    }
  };
  const tag = (g: CanvasRenderingContext2D, text: string, x: number, y: number, c: string): void => {
    g.fillStyle = c;
    g.fillText(text, x, y);
  };
  const label = (g: CanvasRenderingContext2D, beat: number, v: number, x0: number): void => {
    const text = formatParam(def, v);
    const tw = g.measureText(text).width + 12;
    const x = clamp(x0 + beat * px - tw / 2, 2, w - tw - 2);
    const py = yOf(toUnit(def, v));
    const y = py - 28 < 2 ? py + 10 : py - 28;
    g.fillStyle = color('raised');
    g.beginPath();
    g.roundRect(x, y, tw, 19, 4);
    g.fill();
    g.strokeStyle = color('edge');
    g.stroke();
    g.fillStyle = color('ink');
    g.fillText(text, x + 6, y + 10);
  };
  const paint = useLatest(draw);
  useLayoutEffect(draw, [w, h, px, header, dpr, project, track, lane, chosen, pencil, alone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = (): void => paint.current();
    view.onScroll.add(f);
    return () => {
      view.onScroll.delete(f);
    };
  }, [paint]);
  useFrame(() => {
    const l = line.current;
    if (!l) return;
    const x = zero() + position() * px;
    l.style.transform = `translateX(${x + (alone ? (box.current?.scrollLeft ?? 0) : 0)}px)`;
    l.style.visibility = x < 0 || x > w ? 'hidden' : '';
  });
  // the wheel moves and zooms the song, as it does on the timeline; a finger on a point or a pencil does not scroll
  const latest = useLatest({ pointAt, at, pencil });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent): void => {
      const s = view.scroller;
      if (alone || !s) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-clamp(e.deltaY, -60, 60) * (e.deltaMode ? 0.05 : 0.006)), e.clientX);
      else s.scrollLeft += e.deltaX || e.deltaY;
    };
    const touch = (e: TouchEvent): void => {
      const l = latest.current;
      if (l.pencil || l.pointAt(l.at(e.touches[0])) >= 0) e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('touchstart', touch, { passive: false });
    return () => {
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('touchstart', touch);
    };
  }, [box, alone, latest]);

  const insert = (p: At, e: { altKey: boolean }): void => {
    const v = segmentAt(p) >= 0 ? valueAt(points, p.beat, def) : fromUnit(def, p.u);
    const r = addPoint(points, Math.max(0, snapRound(p.beat, grid(e))), v);
    save(r.points, 'เพิ่มจุด Automation');
    onChoose(new Set([r.index]));
    added.current = performance.now();
  };
  const down = (e: React.PointerEvent): void => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = at(e);
    moved.current = false;
    hover.current = from;
    if (pencil) {
      drag.current = { kind: 'draw', take: [{ beat: from.beat, value: fromUnit(def, from.u), curve: 0 }] };
      draw();
      return;
    }
    const i = pointAt(from);
    if (i >= 0) {
      const next = new Set(chosen);
      if (e.shiftKey && chosen.has(i)) next.delete(i);
      else {
        if (!e.shiftKey && !chosen.has(i)) next.clear();
        next.add(i);
      }
      onChoose(next);
      drag.current = { kind: 'points', base: points, chosen: next, grabbed: i, from };
      return;
    }
    const seg = segmentAt(from);
    if (seg >= 0) {
      const [a, b] = [points[seg], points[seg + 1]];
      drag.current =
        a.value === b.value || a.curve === 'hold'
          ? { kind: 'points', base: points, chosen: new Set(a.curve === 'hold' ? [seg] : [seg, seg + 1]), grabbed: seg, from, level: true }
          : { kind: 'bend', base: points, seg, from };
      return;
    }
    drag.current = { kind: 'box', from, to: from };
  };
  const move = (e: React.PointerEvent): void => {
    const p = at(e);
    hover.current = p;
    const d = drag.current;
    if (!d) {
      draw();
      return;
    }
    if (d.kind === 'draw') {
      // back over what was just drawn: the later stroke counts
      while (d.take.length > 1 && d.take[d.take.length - 1].beat >= p.beat && p.beat > d.take[0].beat) d.take.pop();
      if (p.beat > d.take[d.take.length - 1].beat) d.take.push({ beat: p.beat, value: fromUnit(def, p.u), curve: 0 });
      else if (p.beat < d.take[0].beat) d.take.unshift({ beat: p.beat, value: fromUnit(def, p.u), curve: 0 });
      draw();
      return;
    }
    const dx = p.x - d.from.x;
    const dy = p.y - d.from.y;
    if (!moved.current && Math.hypot(dx, dy) < 4) return;
    moved.current = true;
    if (d.kind === 'box') {
      d.to = p;
      const x0 = zero();
      const inside = points.flatMap((q, i) => {
        const x = x0 + q.beat * px;
        const y = yOf(toUnit(def, q.value));
        return x >= Math.min(d.from.x, p.x) && x <= Math.max(d.from.x, p.x) && y >= Math.min(d.from.y, p.y) && y <= Math.max(d.from.y, p.y)
          ? [i]
          : [];
      });
      onChoose(new Set(inside));
      draw();
      return;
    }
    if (d.kind === 'bend') {
      const a = d.base[d.seg];
      const b = d.base[d.seg + 1];
      const start = a.curve === 'hold' ? 0 : a.curve;
      const curve = clamp(start + ((b.value > a.value ? 1 : -1) * dy) / 90, -1, 1);
      save(
        d.base.map((q, i) => (i === d.seg ? { ...q, curve: Math.abs(curve) < 0.04 ? 0 : curve } : q)),
        'ดัดเส้น Automation',
        `auto.${lane.id}`,
      );
      return;
    }
    const orig = d.base[d.grabbed];
    const lockX = d.level || (e.shiftKey && Math.abs(dy) > Math.abs(dx));
    const lockY = e.shiftKey && !lockX;
    const beats = lockX ? 0 : snapRound(orig.beat + dx / px, grid(e)) - orig.beat;
    const r = movePoints(d.base, d.chosen, beats, lockY ? 0 : -dy / room, def);
    save(r.points, 'ย้ายจุด Automation', `auto.${lane.id}`);
    onChoose(d.level ? new Set() : r.chosen);
  };
  const up = (e: React.PointerEvent): void => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'draw') {
      if (d.take.length > 1) spliceLane(track.id, lane.target, d.take, def);
      else insert(at(e), e);
      onChoose(new Set());
    } else if (!moved.current && e.type === 'pointerup' && (d.kind !== 'points' || d.level)) insert(d.from, e);
    endGesture();
    draw();
  };
  const remove = (ids: ReadonlySet<number>): void => {
    save(
      points.filter((_, i) => !ids.has(i)),
      'ลบจุด Automation',
    );
    onChoose(new Set());
  };
  const items = (): MenuEntry[] => {
    const m = menuAt.current;
    if (!m) return [];
    const i = pointAt(m);
    const p = points[i];
    const shape = (curve: AutoPoint['curve']): void =>
      save(
        points.map((q, k) => (k === i ? { ...q, curve } : q)),
        'เปลี่ยนรูปเส้น Automation',
      );
    return p
      ? [
          { heading: `${formatParam(def, p.value)}` },
          { label: 'เส้นตรงถึงจุดถัดไป', checked: p.curve !== 'hold' && Math.abs(p.curve) < 0.01, run: () => shape(0) },
          { label: 'คงค่าจนถึงจุดถัดไป', checked: p.curve === 'hold', run: () => shape('hold') },
          'sep',
          { label: 'ลบจุดนี้', danger: true, run: () => remove(new Set([i])) },
        ]
      : [
          { label: 'เพิ่มจุดตรงนี้', run: () => insert(m, { altKey: false }) },
          { label: 'เลือกทุกจุด', disabled: !points.length, run: () => onChoose(new Set(points.keys())) },
          'sep',
          { label: 'ลบทุกจุด', danger: true, disabled: !points.length, run: () => remove(new Set(points.keys())) },
        ];
  };
  return (
    <RightClick items={items}>
      <div
        ref={box}
        data-curve
        className={`relative min-h-0 min-w-0 flex-1 bg-well ${alone ? 'touch-pan-x overflow-x-auto overflow-y-hidden' : 'touch-none overflow-hidden'}`}
        onScroll={() => draw()}
      >
        {alone && (
          <div aria-hidden style={{ width: contentBeats(project, w / px) * px + 28, height: 1 }} className="absolute top-0 left-0" />
        )}
        <canvas
          ref={cv}
          role="img"
          aria-label={`เส้น Automation ของ ${track.name}: ${points.length} จุด`}
          className={`sticky left-0 block ${pencil ? 'cursor-crosshair' : 'cursor-default'}`}
          style={{ width: w, height: h }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => {
            hover.current = null;
            draw();
          }}
          onDoubleClick={(e) => {
            const i = pointAt(at(e));
            if (!pencil && i >= 0 && performance.now() - added.current > 600) remove(new Set([i]));
          }}
          onContextMenu={(e) => {
            menuAt.current = at(e);
          }}
        />
        <div
          ref={line}
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 -ml-px w-0.5 bg-accent"
          style={{ visibility: 'hidden' }}
        />
      </div>
    </RightClick>
  );
}
