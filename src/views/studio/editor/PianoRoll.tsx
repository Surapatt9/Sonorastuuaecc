'use client';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { kitOf } from '@/audio/instruments/gear';
import { getPreset } from '@/audio/instruments/presets';
import { uid } from '@/model/id';
import { diatonicChords, isBlackKey, noteName, scalePitchClasses, snapToScale, usesFlats } from '@/model/theory';
import { barLength, beatLength, clamp, snapBeats, snapFloor, snapRound } from '@/model/time';
import type { Id, MidiClip, Note, Project, Track } from '@/model/types';
import { setClip, updateClips } from '@/studio/actions/clips';
import { engineNow } from '@/studio/engine';
import { useKeyArea } from '@/studio/keys';
import { seek, useTransport } from '@/studio/transport';
import { useSettings } from '@/store/settings';
import { fit, useDpr, useSize } from '@/ui/canvas';
import { onFrame, useFrame, useLatest } from '@/ui/frame';
import { useUi } from '@/store/ui';
import { RightClick, type MenuEntry } from '@/ui/Menu';
import { color, FONT, mix } from '@/ui/theme';
import { barStep } from '../timeline/Ruler';
import {
  commit,
  contentAt,
  copyNotes,
  gridBeats,
  hear,
  hush,
  legato,
  nudgeNotes,
  pasteNotes,
  quantize,
  regionOf,
  removeNotes,
  repeatNotes,
  ROW_MAX,
  ROW_MIN,
  select,
  setRoll,
  setVelocity,
  shiftOf,
  stretchNotes,
  useRoll,
} from './roll';

const RULER = 24;
const TOP = 127;
type Zone = 'body' | 'start' | 'end';
interface Hit {
  note: Note;
  zone: Zone;
}

export function PianoRoll({ clip, track, project, compact }: { clip: MidiClip; track: Track; project: Project; compact: boolean }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const dpr = useDpr();
  const roll = useRoll();
  const { px, row } = roll;
  const keyW = compact ? 46 : 66;
  const laneH = compact ? 46 : h < 230 ? 44 : 68;
  const gridW = Math.max(0, w - keyW);
  const gridH = Math.max(0, h - RULER - laneH);
  const kit = useMemo(() => {
    const p = track.instrument && getPreset(track.instrument.presetId);
    return p?.engine === 'drum' ? new Map(kitOf(p.source!, track.instrument!.gear).pads.map((x) => [x.note, x.name])) : null;
  }, [track.instrument]);
  const region = regionOf(clip);
  const shift = shiftOf(clip);
  const { timeSignature: ts, key } = project;
  const bar = barLength(ts);
  const flats = usesFlats(key);
  const beats = Math.max(
    gridW / px,
    Math.ceil(
      (Math.max(
        region.to,
        clip.notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0),
      ) +
        shift) /
        bar +
        4,
    ) *
      bar -
      shift,
  );
  /** notes as they look during a drag */
  const draft = useRef<Note[] | null>(null);
  const marquee = useRef<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const hover = useRef<{ pitch: number; beat: number } | null>(null);
  const born = useRef<{ id: Id; at: number }>({ id: '', at: 0 });
  const menuHit = useRef<Note | null>(null);
  const touched = useRef(0);
  const own = useRef(false);
  const regionDraft = useRef<number | null>(null);

  const paint = (): void => {
    const c = cv.current;
    const s = scroller.current;
    if (!c || !s || !w || !h) return;
    const g = fit(c, w, h);
    const sl = s.scrollLeft;
    const st = s.scrollTop;
    const { selected, lock, tool } = useRoll.getState();
    const notes = draft.current ?? clip.notes;
    const to = regionDraft.current ?? region.to;
    const X = (b: number): number => keyW + b * px - sl;
    const Y = (p: number): number => RULER + (TOP - p) * row - st;
    const right = keyW + gridW;
    const bottom = RULER + gridH;
    const pcs = scalePitchClasses(key);
    const hi = Math.min(127, TOP - Math.floor(st / row));
    const lo = Math.max(0, TOP - Math.ceil((st + gridH) / row));
    /* rows: brighter inside the key, tinted on the tonic */
    g.save();
    g.beginPath();
    g.rect(keyW, RULER, gridW, gridH);
    g.clip();
    for (let p = hi; p >= lo; p--) {
      const pc = p % 12;
      const inside = kit ? kit.has(p) : pcs.has(pc);
      g.fillStyle = color(inside ? 'panel' : 'base');
      g.fillRect(keyW, Y(p), gridW, row);
      if (!kit && pc === key.tonic) {
        g.fillStyle = color('accent', 0.075, g.canvas);
        g.fillRect(keyW, Y(p), gridW, row);
      }
      g.fillStyle = color('well', pc === 0 && !kit ? 0.9 : 0.42);
      g.fillRect(keyW, Y(p) + row - 1, gridW, 1);
    }
    const fine = snapBeats(useRoll.getState().grid, ts);
    const beat = beatLength(ts);
    const first = sl / px + shift;
    const last = first + gridW / px;
    const lines = (every: number, tone: string): void => {
      g.fillStyle = tone;
      for (let i = Math.floor(first / every); i * every <= last; i++) g.fillRect(Math.round(X(i * every - shift)), RULER, 1, gridH);
    };
    if (fine && fine < beat - 1e-6 && fine * px >= 9) lines(fine, color('control', 0.55));
    if (beat * px >= 8) lines(beat, color('hover', 0.8));
    lines(bar, color('edge'));
    /* everything the clip does not play is dimmed */
    g.fillStyle = color('well', 0.62);
    const a = X(region.from);
    const z = X(to);
    if (a > keyW) g.fillRect(keyW, RULER, a - keyW, gridH);
    if (z < right) g.fillRect(Math.max(keyW, z), RULER, right - z, gridH);
    /* notes */
    const base = track.color;
    const named = row >= 14 && px > 20;
    g.font = `500 12px ${FONT}`;
    g.textBaseline = 'middle';
    for (const n of notes) {
      if (n.pitch < lo || n.pitch > hi) continue;
      const x = X(n.start);
      const nw = Math.max(3, n.duration * px - 1);
      if (x + nw < keyW || x > right) continue;
      const y = Y(n.pitch);
      const on = selected.has(n.id);
      g.fillStyle = on ? mix(base, 'white', 0.45) : mix(base, '#101113', 0.42 + 0.56 * (n.velocity / 127));
      const nh = row - 2;
      g.beginPath();
      g.roundRect(x + 0.5, y + 0.5, nw, nh, Math.min(3, nw / 2));
      g.fill();
      if (on) {
        g.strokeStyle = color('ink');
        g.lineWidth = 1.5;
        g.stroke();
      }
      if (named && nw > 24) {
        g.save();
        g.beginPath();
        g.rect(x, y, nw - 3, row);
        g.clip();
        g.fillStyle = on || n.velocity > 52 ? color('well') : color('ink');
        g.fillText(kit?.get(n.pitch) ?? noteName(n.pitch, flats), x + 5, y + row / 2 + 0.5);
        g.restore();
      }
    }
    if (marquee.current) {
      const m = marquee.current;
      const [mx, mw] = [X(Math.min(m.x0, m.x1)), Math.abs(m.x1 - m.x0) * px];
      const [my, mh] = [RULER + Math.min(m.y0, m.y1) - st, Math.abs(m.y1 - m.y0)];
      g.fillStyle = color('accent', 0.13, g.canvas);
      g.fillRect(mx, my, mw, mh);
      g.strokeStyle = color('accent', 1, g.canvas);
      g.lineWidth = 1;
      g.strokeRect(mx + 0.5, my + 0.5, mw, mh);
    }
    if (hover.current && !draft.current && !marquee.current && tool === 'draw') {
      const p = lock && !kit ? snapToScale(hover.current.pitch, key) : hover.current.pitch;
      g.strokeStyle = color('ink', 0.35);
      g.lineWidth = 1;
      g.beginPath();
      g.roundRect(X(hover.current.beat) + 0.5, Y(p) + 0.5, Math.max(3, useRoll.getState().length * px - 1), row - 2, 3);
      g.stroke();
    }
    g.restore();
    /* keyboard */
    const down = engineNow()?.performer.down;
    g.save();
    g.beginPath();
    g.rect(0, RULER, keyW, gridH);
    g.clip();
    for (let p = hi; p >= lo; p--) {
      const y = Y(p);
      const black = isBlackKey(p);
      const pressed = down?.has(p);
      if (kit) {
        const name = kit.get(p);
        g.fillStyle = pressed ? color('accent', 1, g.canvas) : color(name ? 'control' : 'raised');
        g.fillRect(0, y, keyW - 1, row - 1);
        if (name && row >= 12) {
          g.fillStyle = pressed ? color('on-accent', 1, g.canvas) : color('ink');
          g.font = `400 12px ${FONT}`;
          g.fillText(name, 5, y + row / 2, keyW - 8);
        }
        continue;
      }
      g.fillStyle = pressed ? color('accent', 1, g.canvas) : black ? '#18191b' : '#dad9d6';
      g.fillRect(0, y, keyW - 1, row);
      if (black && !pressed) {
        g.fillStyle = '#dad9d6';
        g.fillRect(keyW * 0.64, y, keyW * 0.36 - 1, row);
        g.fillStyle = '#8a8884';
        g.fillRect(keyW * 0.64, y + row / 2, keyW * 0.36 - 1, 1);
      }
      if (!black && !isBlackKey(p - 1)) {
        g.fillStyle = '#8a8884';
        g.fillRect(0, y + row - 1, keyW - 1, 1);
      }
      if (p % 12 === 0 && row >= 9) {
        g.fillStyle = '#26282b';
        g.font = `600 ${Math.min(12, row)}px ${FONT}`;
        g.textAlign = 'right';
        g.fillText(noteName(p), keyW - 5, y + row / 2 + 0.5);
        g.textAlign = 'left';
      } else if (!black && pcs.has(p % 12) && row >= 15) {
        g.fillStyle = pressed ? color('on-accent', 1, g.canvas) : '#6b665d';
        g.font = `400 12px ${FONT}`;
        g.textAlign = 'right';
        g.fillText(noteName(p, flats).replace(/-?\d+$/, ''), keyW - 5, y + row / 2 + 0.5);
        g.textAlign = 'left';
      }
    }
    g.restore();
    /* ruler: bars of the song, with the part of the clip that is heard */
    g.fillStyle = color('raised');
    g.fillRect(0, 0, w, RULER);
    g.save();
    g.beginPath();
    g.rect(keyW, 0, gridW, RULER);
    g.clip();
    g.fillStyle = mix(base, '#101113', 0.42);
    g.fillRect(a, RULER - 5, z - a, 5);
    const step = barStep(bar * px, 40);
    g.font = `600 12px ${FONT}`;
    for (let i = Math.floor(first / bar); i * bar <= last; i++) {
      if (i < 0) continue;
      const x = Math.round(X(i * bar - shift));
      if (i % step === 0) {
        g.fillStyle = color('edge');
        g.fillRect(x, 2, 1, RULER - 2);
        g.fillStyle = color('ink');
        g.fillText(String(i + 1), x + 5, 10);
      }
      if (step === 1 && beat * px > 44) {
        g.font = `400 12px ${FONT}`;
        g.fillStyle = color('faint');
        for (let k = 1; k < ts.beats; k++) g.fillText(`${i + 1}.${k + 1}`, X(i * bar + k * beat - shift) + 4, 10);
        g.font = `600 12px ${FONT}`;
      }
    }
    g.fillStyle = color('ink');
    g.beginPath();
    g.moveTo(z, 2);
    g.lineTo(z, RULER);
    g.lineTo(z - 9, RULER);
    g.closePath();
    g.fill();
    g.restore();
    /* velocity */
    g.fillStyle = color('base');
    g.fillRect(0, bottom, w, laneH);
    g.fillStyle = color('line');
    g.fillRect(0, bottom, w, 1);
    g.fillRect(keyW, bottom + Math.round((laneH - 6) * (1 - 100 / 127)) + 3, gridW, 1);
    g.fillStyle = color('dim');
    g.font = `400 12px ${FONT}`;
    g.fillText('Velocity', 6, bottom + 13, keyW - 8);
    g.save();
    g.beginPath();
    g.rect(keyW, bottom, gridW, laneH);
    g.clip();
    for (const n of notes) {
      const x = X(n.start);
      if (x < keyW - 8 || x > right + 8) continue;
      const on = selected.has(n.id);
      const vh = (n.velocity / 127) * (laneH - 8);
      g.fillStyle = on ? color('ink') : mix(base, '#101113', 0.85);
      g.fillRect(x, bottom + laneH - 2 - vh, 2, vh);
      g.beginPath();
      g.arc(x + 1, bottom + laneH - 2 - vh, on ? 4 : 3.2, 0, 7);
      g.fill();
    }
    g.restore();
  };
  const latest = useLatest(paint);
  const queued = useRef(false);
  const redraw = (): void => {
    if (queued.current) return;
    queued.current = true;
    const off = onFrame(() => {
      off();
      queued.current = false;
      latest.current();
    });
  };
  useLayoutEffect(() => {
    latest.current();
  }, [clip, roll, w, h, dpr, key, ts, track.color, kit, beats, latest]);
  useEffect(() => engineNow()?.performer.on(redraw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => hush(), []);

  /* open where the notes are */
  const opened = useRef('');
  useLayoutEffect(() => {
    const s = scroller.current;
    if (!s || !gridH || opened.current === clip.id) return;
    opened.current = clip.id;
    select([]);
    const ps = clip.notes.filter((n) => n.start >= region.from && n.start < region.to).map((n) => n.pitch);
    const mid = ps.length
      ? (Math.min(...ps) + Math.max(...ps)) / 2
      : kit
        ? 42
        : (track.instrument ? getPreset(track.instrument.presetId).home : 54) + 9;
    own.current = true;
    s.scrollTop = (TOP - mid) * row - gridH / 2;
    s.scrollLeft = Math.max(0, region.from * px - 8);
    latest.current();
  }, [clip.id, gridH]); // eslint-disable-line react-hooks/exhaustive-deps

  const at = (e: { clientX: number; clientY: number }): { beat: number; pitch: number; x: number; y: number } => {
    const s = scroller.current!;
    const b = s.getBoundingClientRect();
    const x = e.clientX - b.left + s.scrollLeft;
    const y = e.clientY - b.top + s.scrollTop;
    return { beat: x / px, pitch: clamp(TOP - Math.floor(y / row), 0, 127), x, y };
  };
  const hit = (p: { x: number; pitch: number }, touch = false): Hit | null => {
    const out = touch ? 14 : 3;
    let best: Hit | null = null;
    for (const n of clip.notes) {
      if (n.pitch !== p.pitch) continue;
      const a = n.start * px;
      const b = a + Math.max(3, n.duration * px);
      if (p.x < a - 1 || p.x > b + out) continue;
      const wide = b - a;
      const edge = Math.min(8, wide * 0.36);
      best = { note: n, zone: p.x > b - edge ? 'end' : wide > 30 && p.x < a + 5 ? 'start' : 'body' };
    }
    return best;
  };
  const snapTo = (b: number, off: boolean, how = snapRound): number => {
    const g = gridBeats(project, off);
    return Math.max(0, g ? how(b + shift, g) - shift : b);
  };
  const pitchOf = (p: number): number => (roll.lock && !kit ? snapToScale(p, key) : p);

  /** one note, or the chord of the key that has it as its root */
  const stampAt = (start: number, pitch: number): Note[] => {
    const root = pitchOf(pitch);
    const make = (p: number): Note => ({ id: uid(), pitch: p, start, duration: roll.length, velocity: roll.velocity });
    if (roll.stamp === 'note' || kit) return [make(root)];
    const base = snapToScale(pitch, key);
    const chord = diatonicChords(key, roll.stamp === 'seventh').find((c) => c.pitches[0] % 12 === base % 12);
    return chord ? chord.pitches.map((p) => make(p + base - chord.pitches[0])).filter((n) => n.pitch <= 127) : [make(base)];
  };
  const write = (start: number, pitch: number): Note[] => {
    const add = stampAt(start, pitch);
    commit(clip.id, [...clip.notes, ...add], add.length > 1 ? 'เพิ่มคอร์ด' : 'เพิ่มโน้ต');
    select(add.map((n) => n.id));
    hear(
      add.map((n) => n.pitch),
      roll.velocity,
      420,
    );
    return add;
  };

  /** follow the pointer; near the edges the view moves along */
  const follow = (e: React.PointerEvent, move: (e: PointerEvent) => void, end: (cancelled: boolean) => void): void => {
    const el = e.currentTarget as HTMLElement;
    const id = e.pointerId;
    el.setPointerCapture(id);
    let last = e.nativeEvent;
    let over = false;
    const off = onFrame(() => {
      const s = scroller.current;
      if (!s) return;
      const b = s.getBoundingClientRect();
      const dx = last.clientX > b.right - 18 ? 1 : last.clientX < b.left + 4 ? -1 : 0;
      const dy = last.clientY > b.bottom - 8 ? 1 : last.clientY < b.top + 4 ? -1 : 0;
      if ((dx || dy) && (draft.current || marquee.current)) {
        s.scrollLeft += dx * 8;
        s.scrollTop += dy * 5;
        move(last);
        redraw();
      }
    });
    const m = (x: PointerEvent): void => {
      if (x.pointerId === id) {
        last = x;
        move(x);
        redraw();
      }
    };
    const stop = (cancelled: boolean): void => {
      if (over) return;
      over = true;
      off();
      el.removeEventListener('pointermove', m);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc, true);
      end(cancelled);
      draft.current = null;
      marquee.current = null;
      redraw();
    };
    const up = (x: PointerEvent): void => {
      if (x.pointerId === id) stop(false);
    };
    const cancel = (x: PointerEvent): void => {
      if (x.pointerId === id) stop(true);
    };
    const esc = (k: KeyboardEvent): void => {
      if (k.key === 'Escape') {
        k.preventDefault();
        k.stopPropagation();
        stop(true);
      }
    };
    el.addEventListener('pointermove', m);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc, true);
  };

  const gridDown = (e: React.PointerEvent): void => {
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch';
    const p = at(e);
    const found = hit(p, touch);
    const { selected } = useRoll.getState();
    const start = { x: e.clientX, y: e.clientY };
    const free = (x: PointerEvent): boolean => x.ctrlKey || x.metaKey;
    if (!found) {
      if (touch) return;
      if (roll.tool === 'draw' && !e.shiftKey) {
        // press to place, pull to the right to make it longer, up or down to change the pitch
        const begin = snapTo(p.beat, e.ctrlKey || e.metaKey, snapFloor);
        const add = stampAt(begin, p.pitch);
        born.current = { id: add[0].id, at: performance.now() };
        let next = add;
        let pitch = p.pitch;
        draft.current = [...clip.notes, ...add];
        select(add.map((n) => n.id));
        hear(
          add.map((n) => n.pitch),
          roll.velocity,
          420,
        );
        redraw();
        follow(
          e,
          (x) => {
            const q = at(x);
            const g = gridBeats(project, free(x)) || 0.0625;
            const long = Math.abs(x.clientX - start.x) > 5;
            if (q.pitch !== pitch) {
              pitch = q.pitch;
              const m = stampAt(begin, pitch);
              next = next.map((n, i) => (m[i] ? { ...n, pitch: m[i].pitch } : n));
              hear(
                next.map((n) => n.pitch),
                roll.velocity,
              );
            }
            if (long) next = next.map((n) => ({ ...n, duration: Math.max(g, snapTo(q.beat + g * 0.5, free(x)) - begin) }));
            draft.current = [...clip.notes, ...next];
          },
          (cancelled) => {
            if (cancelled) {
              select([]);
              return;
            }
            setRoll({ length: next[0].duration });
            commit(clip.id, [...clip.notes, ...next], next.length > 1 ? 'เพิ่มคอร์ด' : 'เพิ่มโน้ต');
          },
        );
        return;
      }
      const keep = e.shiftKey ? [...selected] : [];
      let moved = false;
      follow(
        e,
        (x) => {
          if (!moved && Math.hypot(x.clientX - start.x, x.clientY - start.y) < 4) return;
          moved = true;
          const q = at(x);
          marquee.current = { x0: p.beat, x1: q.beat, y0: p.y, y1: q.y };
          const [b0, b1] = [Math.min(p.beat, q.beat), Math.max(p.beat, q.beat)];
          const [p0, p1] = [Math.min(p.pitch, q.pitch), Math.max(p.pitch, q.pitch)];
          select([
            ...keep,
            ...clip.notes.filter((n) => n.pitch >= p0 && n.pitch <= p1 && n.start < b1 && n.start + n.duration > b0).map((n) => n.id),
          ]);
        },
        () => {
          if (!moved && !e.shiftKey) select([]);
        },
      );
      return;
    }
    const { note, zone } = found;
    let ids = selected;
    if (e.shiftKey) {
      const next = new Set(selected);
      if (next.has(note.id)) next.delete(note.id);
      else next.add(note.id);
      select(next);
      if (!next.has(note.id)) return;
      ids = next;
    } else if (!selected.has(note.id)) {
      ids = new Set([note.id]);
      select(ids);
    }
    setRoll({ length: note.duration, velocity: note.velocity });
    const group = clip.notes.filter((n) => ids.has(n.id));
    const least = Math.min(...group.map((n) => n.start));
    const shortest = Math.min(...group.map((n) => n.duration));
    let moved = false;
    let last = note.pitch;
    let result: Note[] = clip.notes;
    const solo = !e.shiftKey && selected.size > 1 && selected.has(note.id);
    if (zone === 'body') hear([note.pitch], note.velocity);
    follow(
      e,
      (x) => {
        if (!moved && Math.hypot(x.clientX - start.x, x.clientY - start.y) < 4) return;
        moved = true;
        const q = at(x);
        const raw = q.beat - p.beat;
        const min = gridBeats(project, free(x)) || 0.0625;
        if (zone === 'body') {
          const db = Math.max(-least, snapTo(note.start + raw, free(x)) - note.start);
          const dp = clamp(q.pitch - p.pitch, -Math.min(...group.map((n) => n.pitch)), 127 - Math.max(...group.map((n) => n.pitch)));
          const there = group.map((n) => ({ ...n, start: n.start + db, pitch: dp ? pitchOf(n.pitch + dp) : n.pitch }));
          result = x.altKey
            ? [...clip.notes, ...there.map((n) => ({ ...n, id: `${n.id}+` }))]
            : clip.notes.map((n) => there.find((t) => t.id === n.id) ?? n);
          const now = pitchOf(note.pitch + dp);
          if (now !== last) {
            last = now;
            hear([now], note.velocity);
          }
        } else {
          const end = note.start + note.duration;
          const d =
            zone === 'end'
              ? Math.max(min - shortest, snapTo(end + raw, free(x)) - end)
              : Math.min(shortest - min, Math.max(-least, snapTo(note.start + raw, free(x)) - note.start));
          result = clip.notes.map((n) =>
            !ids.has(n.id)
              ? n
              : zone === 'end'
                ? { ...n, duration: Math.max(0.0625, n.duration + d) }
                : { ...n, start: n.start + d, duration: Math.max(0.0625, n.duration - d) },
          );
        }
        draft.current = result;
      },
      (cancelled) => {
        if (cancelled || !moved) {
          if (!moved && solo) select([note.id]);
          return;
        }
        const copies = new Map<Id, Id>();
        const final = result.map((n) => {
          if (!n.id.endsWith('+')) return n;
          const id = uid();
          copies.set(n.id, id);
          return { ...n, id };
        });
        if (copies.size) select(copies.values());
        const same = result.find((n) => n.id === note.id);
        if (zone !== 'body' && same) setRoll({ length: same.duration });
        commit(clip.id, final, copies.size ? 'คัดลอกโน้ต' : zone === 'body' ? 'ย้ายโน้ต' : 'ปรับความยาวโน้ต');
      },
    );
  };
  const gridClick = (e: React.MouseEvent): void => {
    if ((e.nativeEvent as PointerEvent).pointerType !== 'touch' || hit(at(e), true)) return;
    if (roll.tool === 'draw') {
      const p = at(e);
      const [n] = write(snapTo(p.beat, false, snapFloor), p.pitch);
      born.current = { id: n.id, at: performance.now() };
    } else select([]);
  };
  const gridDouble = (e: React.MouseEvent): void => {
    const p = at(e);
    const f = hit(p);
    if (f) {
      if (f.note.id !== born.current.id || performance.now() - born.current.at > 700) removeNotes(clip.id, new Set([f.note.id]));
    } else if (roll.tool === 'select') write(snapTo(p.beat, false, snapFloor), p.pitch);
  };

  /* swiping scrolls, except when it starts on a note */
  const hitNow = useLatest((e: TouchEvent) => e.touches.length === 1 && !!hit(at(e.touches[0]), true));
  useEffect(() => {
    const s = scroller.current;
    const b = box.current;
    if (!s || !b) return;
    const touch = (e: TouchEvent): void => {
      if (hitNow.current(e)) e.preventDefault();
    };
    const wheel = (e: WheelEvent): void => {
      const f = Math.exp(-clamp(e.deltaY, -60, 60) * (e.deltaMode ? 0.05 : 0.006));
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomX(f, e.clientX);
      } else if (e.altKey) {
        e.preventDefault();
        zoomY(f, e.clientY);
      } else if (!s.contains(e.target as Node)) {
        e.preventDefault();
        s.scrollLeft += e.shiftKey ? e.deltaY : e.deltaX;
        s.scrollTop += e.shiftKey ? 0 : e.deltaY;
      }
    };
    s.addEventListener('touchstart', touch, { passive: false });
    b.addEventListener('wheel', wheel, { passive: false });
    return () => {
      s.removeEventListener('touchstart', touch);
      b.removeEventListener('wheel', wheel);
    };
  }, [box, hitNow]);
  /* keep what is under the pointer in place while zooming */
  const anchor = useRef<{ beat?: number; x: number; pitch?: number; y: number } | null>(null);
  const zoomX = (f: number, clientX?: number): void => {
    const s = scroller.current;
    if (!s) return;
    const v = useRoll.getState().px;
    const next = clamp(v * f, 8, 600);
    const x = clientX === undefined ? s.clientWidth / 2 : clientX - s.getBoundingClientRect().left;
    anchor.current = { beat: (s.scrollLeft + x) / v, x, y: 0 };
    setRoll({ px: next });
  };
  const zoomY = (f: number, clientY?: number): void => {
    const s = scroller.current;
    if (!s) return;
    const v = useRoll.getState().row;
    const next = clamp(v * f, ROW_MIN, ROW_MAX);
    const y = clientY === undefined ? s.clientHeight / 2 : clientY - s.getBoundingClientRect().top;
    anchor.current = { pitch: (s.scrollTop + y) / v, x: 0, y };
    setRoll({ row: next });
  };
  useLayoutEffect(() => {
    const a = anchor.current;
    const s = scroller.current;
    if (!a || !s) return;
    anchor.current = null;
    if (a.beat !== undefined) s.scrollLeft = a.beat * px - a.x;
    if (a.pitch !== undefined) s.scrollTop = a.pitch * row - a.y;
    latest.current();
  }, [px, row, latest]);
  useEffect(() => {
    rollZoom.x = zoomX;
    rollZoom.y = zoomY;
    rollZoom.fit = () => {
      const s = scroller.current;
      if (!s) return;
      const span = Math.max(bar, region.to - region.from);
      setRoll({ px: clamp((s.clientWidth - 24) / span, 8, 600) });
      anchor.current = { beat: region.from, x: 8, y: 0 };
    };
  });

  const lanePointer = (e: React.PointerEvent): void => {
    if (e.button) return;
    const b = e.currentTarget.getBoundingClientRect();
    const s = scroller.current!;
    const value = (y: number): number => clamp(Math.round(((b.bottom - 2 - y) / (laneH - 8)) * 127), 1, 127);
    const beatAt = (x: number): number => (x - b.left + s.scrollLeft) / px;
    const { selected } = useRoll.getState();
    const near = clip.notes
      .filter((n) => Math.abs(n.start - beatAt(e.clientX)) * px < 9)
      .sort((m, n) => Math.abs(m.start - beatAt(e.clientX)) - Math.abs(n.start - beatAt(e.clientX)))[0];
    const group = near && selected.has(near.id) && selected.size > 1;
    let notes = clip.notes;
    let x0 = beatAt(e.clientX);
    const y0 = value(e.clientY);
    const apply = (x: { clientX: number; clientY: number }): void => {
      const v = value(x.clientY);
      const x1 = beatAt(x.clientX);
      if (group) notes = clip.notes.map((n) => (selected.has(n.id) ? { ...n, velocity: clamp(n.velocity + v - y0, 1, 127) } : n));
      else {
        const lo = Math.min(x0, x1) - 6 / px;
        const hi = Math.max(x0, x1) + 6 / px;
        notes = notes.map((n) =>
          n.start >= lo &&
          n.start <= hi &&
          (!selected.size || selected.has(n.id) || !clip.notes.some((k) => selected.has(k.id) && Math.abs(k.start - n.start) < 0.01))
            ? { ...n, velocity: v }
            : n,
        );
      }
      x0 = x1;
      draft.current = notes;
      redraw();
    };
    if (!group) apply(e);
    follow(e, apply, (cancelled) => {
      if (cancelled || notes === clip.notes) return;
      const v = near && notes.find((n) => n.id === near.id)?.velocity;
      if (v) setRoll({ velocity: v });
      updateClips([clip.id], (c) => (c.kind === 'midi' ? { ...c, notes } : c), 'ปรับ Velocity');
    });
  };
  const keysPointer = (e: React.PointerEvent): void => {
    if (e.button) return;
    const s = scroller.current!;
    const b = e.currentTarget.getBoundingClientRect();
    const pitch = (y: number): number => clamp(TOP - Math.floor((y - b.top + s.scrollTop) / row), 0, 127);
    let p = pitch(e.clientY);
    void engineNow()?.resume();
    engineNow()?.performer.noteOn(p, roll.velocity, 'rollkeys');
    follow(
      e,
      (x) => {
        const q = pitch(x.clientY);
        if (q !== p) {
          engineNow()?.performer.noteOff(p, 'rollkeys');
          p = q;
          engineNow()?.performer.noteOn(p, roll.velocity, 'rollkeys');
        }
      },
      () => engineNow()?.performer.noteOff(p, 'rollkeys'),
    );
  };
  const rulerPointer = (e: React.PointerEvent): void => {
    if (e.button) return;
    const s = scroller.current!;
    const b = e.currentTarget.getBoundingClientRect();
    const beat = (x: number): number => (x - b.left + s.scrollLeft) / px;
    if (Math.abs(beat(e.clientX) - region.to) * px < 11) {
      let to = region.to;
      follow(
        e,
        (x) => {
          const g = gridBeats(project, x.ctrlKey || x.metaKey) || 0.0625;
          to = Math.max(region.from + g, snapRound(beat(x.clientX) + shift, Math.max(g, 0.25)) - shift);
          regionDraft.current = to;
        },
        (cancelled) => {
          regionDraft.current = null;
          if (cancelled || Math.abs(to - region.to) < 1e-6) return;
          const length = to - region.from;
          updateClips(
            [clip.id],
            (c) => (c.kind !== 'midi' ? c : c.loop ? { ...c, loop: { ...c.loop, length } } : { ...c, length }),
            clip.loop ? 'เปลี่ยนความยาวลูป' : 'เปลี่ยนความยาวคลิป',
          );
        },
      );
      return;
    }
    const go = (x: { clientX: number; ctrlKey: boolean; metaKey: boolean }): void => {
      void seek(Math.max(0, snapTo(beat(x.clientX), x.ctrlKey || x.metaKey) + shift));
    };
    go(e);
    follow(e, go, () => {});
  };

  useFrame((now) => {
    const l = line.current;
    const s = scroller.current;
    if (!l || !s) return;
    const b = contentAt(clip);
    if (b === null) {
      l.style.visibility = 'hidden';
      return;
    }
    let x = b * px - s.scrollLeft;
    if (
      useTransport.getState().state !== 'stopped' &&
      useSettings.getState().follow &&
      !draft.current &&
      now - touched.current > 2500 &&
      (x > gridW * 0.94 || x < 0)
    ) {
      own.current = true;
      s.scrollLeft = Math.max(0, b * px - gridW * 0.08);
      x = b * px - s.scrollLeft;
    }
    l.style.visibility = x >= 0 && x <= gridW ? '' : 'hidden';
    l.style.transform = `translateX(${keyW + x}px)`;
  });

  const step = gridBeats(project) || 0.25;
  const area = useKeyArea('notes', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const some = roll.selected.size > 0;
    if (mod && !e.altKey)
      switch (e.code) {
        case 'KeyA':
          select(clip.notes.map((n) => n.id));
          return true;
        case 'KeyC':
          return copyNotes(clip.id) > 0;
        case 'KeyX':
          if (copyNotes(clip.id, true)) removeNotes(clip.id);
          return true;
        case 'KeyV':
          return pasteNotes(clip.id);
        case 'KeyD':
          repeatNotes(clip.id);
          return true;
        default:
          return false;
      }
    switch (e.code) {
      case 'Delete':
      case 'Backspace':
        if (some) removeNotes(clip.id);
        return true;
      case 'Escape':
        if (!some) return false;
        select([]);
        return true;
      case 'KeyQ':
        quantize(clip.id);
        return true;
      case 'ArrowLeft':
      case 'ArrowRight': {
        if (!some) return false;
        const d = e.code === 'ArrowLeft' ? -step : step;
        if (e.shiftKey) stretchNotes(clip.id, d);
        else nudgeNotes(clip.id, d, 0);
        return true;
      }
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!some) return false;
        const d = (e.code === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1);
        nudgeNotes(clip.id, 0, d);
        return true;
      }
      default:
        return false;
    }
  });
  const menu = (): MenuEntry[] => {
    const n = useRoll.getState().selected.size;
    const target = menuHit.current;
    return n
      ? [
          { label: 'ทำซ้ำต่อท้าย', keys: 'Ctrl D', run: () => repeatNotes(clip.id) },
          { label: 'คัดลอก', keys: 'Ctrl C', run: () => copyNotes(clip.id) },
          { label: 'วาง', disabled: !useUi.getState().notesClipboard.length, keys: 'Ctrl V', run: () => pasteNotes(clip.id) },
          'sep',
          { label: 'Quantize', keys: 'Q', run: () => quantize(clip.id) },
          { label: 'Legato ลากเสียงถึงโน้ตถัดไป', run: () => legato(clip.id) },
          { label: 'ขึ้นหนึ่งคู่แปด', keys: 'Shift ↑', run: () => nudgeNotes(clip.id, 0, 12) },
          { label: 'ลงหนึ่งคู่แปด', keys: 'Shift ↓', run: () => nudgeNotes(clip.id, 0, -12) },
          {
            label: 'Velocity',
            items: [30, 50, 70, 85, 100, 115, 127].map((v) => ({ label: String(v), run: () => setVelocity(clip.id, v) })),
          },
          target && {
            label: `เลือก ${kit?.get(target.pitch) ?? noteName(target.pitch, flats)} ทั้งหมด`,
            run: () => select(clip.notes.filter((k) => k.pitch === target.pitch).map((k) => k.id)),
          },
          'sep',
          { label: n > 1 ? `ลบ ${n} โน้ต` : 'ลบโน้ต', keys: 'Del', danger: true, run: () => removeNotes(clip.id) },
        ]
      : [
          { label: 'วาง', disabled: !useUi.getState().notesClipboard.length, keys: 'Ctrl V', run: () => pasteNotes(clip.id) },
          { label: 'เลือกทั้งหมด', keys: 'Ctrl A', disabled: !clip.notes.length, run: () => select(clip.notes.map((k) => k.id)) },
          { label: 'Quantize ทั้งคลิป', keys: 'Q', disabled: !clip.notes.length, run: () => quantize(clip.id) },
          'sep',
          { label: 'ล้างโน้ตทั้งหมด', danger: true, disabled: !clip.notes.length, run: () => setClip(clip.id, { notes: [] }, 'ล้างโน้ต') },
        ];
  };
  return (
    <div
      ref={box}
      {...area}
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-base select-none"
      data-roll={`${keyW},${RULER},${laneH},${px},${row}`}
    >
      <canvas ref={cv} aria-hidden className="absolute inset-0" style={{ width: w, height: h }} />
      <RightClick items={menu}>
        <div
          ref={scroller}
          role="application"
          aria-label={`Piano Roll ของ ${clip.name} มี ${clip.notes.length} โน้ต คลิกเพื่อเพิ่มโน้ต`}
          className="absolute touch-pan-x touch-pan-y overflow-auto"
          style={{ left: keyW, top: RULER, right: 0, bottom: laneH }}
          onScroll={() => {
            if (own.current) own.current = false;
            else touched.current = performance.now();
            latest.current();
          }}
          onPointerDown={gridDown}
          onClick={gridClick}
          onDoubleClick={gridDouble}
          onPointerMove={(e) => {
            if (e.buttons || e.pointerType === 'touch') return;
            const p = at(e);
            const f = hit(p);
            e.currentTarget.style.cursor = f
              ? f.zone === 'body'
                ? 'grab'
                : 'ew-resize'
              : roll.tool === 'draw' && !e.shiftKey
                ? 'crosshair'
                : 'default';
            const next = f || e.shiftKey ? null : { pitch: p.pitch, beat: snapTo(p.beat, e.ctrlKey || e.metaKey, snapFloor) };
            if (next?.pitch !== hover.current?.pitch || next?.beat !== hover.current?.beat) {
              hover.current = next;
              redraw();
            }
          }}
          onPointerLeave={() => {
            if (hover.current) {
              hover.current = null;
              redraw();
            }
          }}
          onContextMenu={(e) => {
            const f = hit(at(e));
            menuHit.current = f?.note ?? null;
            if (f && !useRoll.getState().selected.has(f.note.id)) select([f.note.id]);
            else if (!f) select([]);
          }}
        >
          <div style={{ width: beats * px, height: 128 * row }} />
        </div>
      </RightClick>
      <div
        aria-hidden
        className="absolute left-0 cursor-pointer touch-none"
        style={{ top: RULER, width: keyW, bottom: laneH }}
        onPointerDown={keysPointer}
      />
      <div
        className="absolute top-0 right-0 cursor-text touch-none"
        data-tip="คลิกเพื่อย้ายตำแหน่งเล่น ลากมุมขวาเพื่อเปลี่ยนความยาวคลิป"
        style={{ left: keyW, height: RULER }}
        onPointerDown={rulerPointer}
        onPointerMove={(e) => {
          if (!e.buttons)
            e.currentTarget.style.cursor =
              Math.abs((e.clientX - e.currentTarget.getBoundingClientRect().left + scroller.current!.scrollLeft) / px - region.to) * px < 11
                ? 'ew-resize'
                : '';
        }}
      />
      <div
        className="absolute right-0 bottom-0 cursor-ns-resize touch-none"
        style={{ left: keyW, height: laneH }}
        onPointerDown={lanePointer}
      />
      <div
        ref={line}
        aria-hidden
        className="pointer-events-none absolute left-0 -ml-px w-0.5 bg-accent"
        style={{ top: RULER - 6, bottom: laneH, visibility: 'hidden' }}
      />
    </div>
  );
}
/** set by the open piano roll, used by its tool bar */
export const rollZoom: { x: (f: number) => void; y: (f: number) => void; fit: () => void } = { x: () => {}, y: () => {}, fit: () => {} };
