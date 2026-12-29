'use client';
import { FileAudio, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { songEnd } from '@/model/clips';
import { barLength, snapBeats, snapFloor, snapRound } from '@/model/time';
import type { Id, Project } from '@/model/types';
import { addClips, newMidiClip } from '@/studio/actions/clips';
import { addTrack } from '@/studio/actions/tracks';
import { pickFiles } from '@/studio/files';
import { DRAG_TYPE, dragged, dropHint, endDrag, insert } from '@/studio/insert';
import { IMPORT_ACCEPT, importFiles, type DropPlace } from '@/studio/importer';
import { timeline, useKeyArea } from '@/studio/keys';
import { toggleArm } from '@/studio/recording';
import { position, useTransport } from '@/studio/transport';
import { findClip, getProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { openPanel, selectClips, useUi } from '@/store/ui';
import { useSize } from '@/ui/canvas';
import { useFrame } from '@/ui/frame';
import { AudioIcon, CATEGORY_ICON } from '@/ui/icons';
import { Menu, RightClick } from '@/ui/Menu';
import { addTrackItems } from '../AddTrack';
import { clipMenu, laneMenu } from '../menus';
import { Lane } from './Lane';
import { lanesClick, lanesDoubleClick, lanesPointerDown, renameClip, rowAt } from './pointer';
import { Grid, Ruler } from './Ruler';
import { beatAtX, contentBeats, RULER_H, setCommit, setTl, STEP, TRACK_H, useTl, view, zoomAt, zoomTo } from './state';
import { TrackHeader } from './TrackHeader';

setCommit((f) => flushSync(f));

export function Timeline({ project: p, compact }: { project: Project; compact: boolean }) {
  const [box, size] = useSize<HTMLDivElement>();
  const scroller = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const px = useUi((s) => s.pxPerBeat);
  const tool = useUi((s) => s.tool);
  const height = TRACK_H[useSettings((s) => s.trackSize)];
  const header = compact ? 112 : 252;
  const lanesW = Math.max(0, size.w - header);
  const beats = contentBeats(p, lanesW / px);
  const width = Math.ceil(beats * px);
  const over = useTl((s) => s.drop);
  const marquee = useTl((s) => s.marquee);
  const order = useTl((s) => s.reorder);
  const [renaming, rename] = useState<Id | null>(null);
  const menuAt = useRef<{ beat: number; track: Id | null; clip: boolean }>({ beat: 0, track: null, clip: false });
  const keys = useKeyArea('timeline', () => false);
  const touched = useRef(0);
  const own = useRef(false);

  useLayoutEffect(() => {
    view.scroller = scroller.current;
    setTl({ header, width: lanesW });
    view.onScroll.forEach((f) => f());
    return () => {
      view.scroller = null;
    };
  }, [header, lanesW]);
  // each zoom step is a new width, so the scroll position is read again
  useLayoutEffect(() => {
    setTl({ left: Math.floor((scroller.current?.scrollLeft ?? 0) / STEP) * STEP });
  }, [px]);
  useEffect(() => {
    timeline.zoom = (f) => zoomAt(f);
    timeline.fit = () => {
      const bar = barLength(p.timeSignature);
      zoomTo(0, Math.max(8 * bar, Math.ceil(songEnd(p) / bar) * bar));
    };
  }, [p]);
  const onScroll = (): void => {
    const s = scroller.current!;
    if (own.current) own.current = false;
    else touched.current = performance.now();
    const left = Math.floor(s.scrollLeft / STEP) * STEP;
    if (left !== useTl.getState().left) setTl({ left });
    view.onScroll.forEach((f) => f());
  };
  useEffect(() => {
    const el = box.current;
    const s = scroller.current;
    if (!el || !s) return;
    const wheel = (e: WheelEvent): void => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAt(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.deltaMode ? 0.05 : 0.006)), e.clientX);
        return;
      }
      if (!s.contains(e.target as Node)) {
        s.scrollLeft += e.shiftKey ? e.deltaY : e.deltaX || e.deltaY;
        e.preventDefault();
      }
    };
    // two fingers on a touch screen zoom around the point between them
    let gap = 0;
    const spread = (e: TouchEvent): number =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent): void => {
      gap = e.touches.length === 2 ? spread(e) : 0;
    };
    const move = (e: TouchEvent): void => {
      if (e.touches.length !== 2 || !gap) return;
      e.preventDefault();
      const d = spread(e);
      if (Math.abs(d - gap) > 1.5) {
        zoomAt(d / gap, (e.touches[0].clientX + e.touches[1].clientX) / 2);
        gap = d;
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    s.addEventListener('touchstart', start, { passive: true });
    s.addEventListener('touchmove', move, { passive: false });
    return () => {
      el.removeEventListener('wheel', wheel);
      s.removeEventListener('touchstart', start);
      s.removeEventListener('touchmove', move);
    };
  }, [box]);

  const moved = useTransport((s) => s.moved);
  useEffect(() => {
    touched.current = 0;
    const s = scroller.current;
    if (!s || useTransport.getState().state !== 'stopped') return;
    const x = position() * useUi.getState().pxPerBeat;
    const room = s.clientWidth - header;
    if (x < s.scrollLeft || x > s.scrollLeft + room - 12) {
      own.current = true;
      s.scrollLeft = Math.max(0, x - room * 0.2);
    }
  }, [moved, header]);
  useFrame((now) => {
    const s = scroller.current;
    const l = line.current;
    if (!s || !l) return;
    const beat = position();
    let x = beat * px - s.scrollLeft;
    const room = s.clientWidth - header;
    const { drag } = useTl.getState();
    if (
      useTransport.getState().state !== 'stopped' &&
      useSettings.getState().follow &&
      !drag &&
      now - touched.current > 2500 &&
      (x > room * 0.92 || x < 0)
    ) {
      own.current = true;
      s.scrollLeft = Math.max(0, beat * px - room * 0.08);
      x = beat * px - s.scrollLeft;
    }
    const on = x >= -0.5 && x <= room;
    l.style.transform = `translateX(${header + x}px)`;
    l.style.visibility = on ? '' : 'hidden';
    const cap = box.current?.querySelector<HTMLElement>('[data-playcap]');
    if (cap) {
      cap.style.transform = `translateX(${x}px)`;
      cap.style.visibility = on ? '' : 'hidden';
    }
  });

  /* dropping files, sounds and patterns */
  const place = (e: React.DragEvent): DropPlace => {
    const t = p.tracks[rowAt(e.clientY)];
    const g = snapBeats(useSettings.getState().snap, p.timeSignature);
    return { trackId: t?.id ?? null, beat: Math.max(0, snapRound(beatAtX(e.clientX), g)) };
  };
  const dragOver = (e: React.DragEvent): void => {
    const files = e.dataTransfer.types.includes('Files');
    if (!files && !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const at = place(e);
    const x = dragged();
    if (x && (x.kind === 'groove' || x.kind === 'harmony')) at.beat = snapFloor(at.beat, barLength(p.timeSignature));
    const text = files ? dropHint('files', at.trackId) : x ? dropHint(x, at.trackId) : '';
    const old = useTl.getState().drop;
    if (!old || old.beat !== at.beat || old.trackId !== at.trackId || old.text !== text) setTl({ drop: { ...at, text } });
  };
  const drop = (e: React.DragEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setTl({ drop: null });
    const at = place(e);
    if (e.dataTransfer.files.length) void importFiles([...e.dataTransfer.files], at);
    else {
      const x = dragged();
      if (x) void insert(x, at);
    }
    endDrag();
  };

  const overRow = over ? (over.trackId ? p.tracks.findIndex((t) => t.id === over.trackId) : p.tracks.length) : 0;
  const target = renaming ? findClip(renaming)?.clip : null;
  return (
    <div ref={box} {...keys} className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-well">
      <div className="flex shrink-0" style={{ height: RULER_H }}>
        <div className="flex shrink-0 items-center border-r border-b border-line bg-panel px-2.5" style={{ width: header }}>
          <Menu items={() => addTrackItems()}>
            <button
              type="button"
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-sm bg-control text-xs font-semibold transition-colors hover:bg-hover"
            >
              <Plus size={16} className="text-accent" />
              {compact ? 'แทร็ก' : 'เพิ่มแทร็ก'}
            </button>
          </Menu>
        </div>
        <Ruler project={p} width={lanesW} />
      </div>
      <div
        className="relative min-h-0 flex-1"
        onDragOver={dragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTl({ drop: null });
        }}
        onDrop={drop}
      >
        <Grid project={p} width={lanesW} height={Math.max(0, size.h - RULER_H)} />
        <RightClick
          items={() => {
            const m = menuAt.current;
            return m.clip ? clipMenu((id) => rename(id)) : laneMenu(m.beat, m.track);
          }}
        >
          <div
            ref={scroller}
            onScroll={onScroll}
            className="absolute inset-0 touch-pan-x touch-pan-y overflow-auto"
            style={{ cursor: tool === 'split' ? 'col-resize' : tool === 'erase' ? 'cell' : undefined }}
            onContextMenu={(e) => {
              const id = (e.target as HTMLElement).closest<HTMLElement>('[data-clip]')?.dataset.clip;
              const t = p.tracks[rowAt(e.clientY)];
              menuAt.current = { beat: Math.max(0, beatAtX(e.clientX)), track: t?.id ?? null, clip: !!id };
              if (id && !useUi.getState().clips.includes(id)) selectClips([id], t?.id);
            }}
          >
            <div className="relative" style={{ width: header + width, minHeight: '100%' }}>
              {p.tracks.map((t) => (
                <TrackHeaderRow key={t.id}>
                  <TrackHeader track={t} height={height} width={header} compact={compact} />
                  <div onPointerDown={lanesPointerDown} onClick={lanesClick} onDoubleClick={lanesDoubleClick}>
                    <Lane track={t} bpm={p.bpm} height={height} width={width} />
                  </div>
                </TrackHeaderRow>
              ))}
              {marquee && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-10 rounded-xs border border-accent bg-accent/12"
                  style={{
                    left: header + marquee.x0 * px,
                    width: (marquee.x1 - marquee.x0) * px,
                    top: marquee.y0,
                    height: marquee.y1 - marquee.y0,
                  }}
                />
              )}
              {over && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-10 rounded-sm border border-dashed border-accent bg-accent/10"
                  style={{ left: header, width, top: overRow * height, height }}
                >
                  <span className="sticky left-[272px] mt-2 inline-block rounded-sm bg-accent px-2 py-0.5 text-2xs font-semibold text-on-accent">
                    {over.text}
                  </span>
                  <i className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: over.beat * px }} />
                </div>
              )}
              {order && order.to !== order.from && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute z-30 h-0.5 bg-accent"
                  style={{ left: 0, width: header, top: (order.to > order.from ? order.to + 1 : order.to) * height - 1 }}
                />
              )}
              {!p.tracks.length && <Empty left={header} width={lanesW} />}
              {!!p.tracks.length && !compact && (
                <p
                  className="pointer-events-none sticky left-0 px-2.5 pt-2.5 text-2xs text-faint"
                  style={{ marginLeft: header, width: Math.min(lanesW, 460) }}
                >
                  <span className="inline-flex items-center gap-2 rounded-sm bg-well px-1.5 py-0.5">
                    <FileAudio size={15} />
                    ลากไฟล์เสียง MIDI หรือเสียงจากคลังมาวางได้ทุกที่บนไทม์ไลน์
                  </span>
                </p>
              )}
              <div className="h-24" />
            </div>
          </div>
        </RightClick>
        <div
          ref={line}
          aria-hidden
          className="pointer-events-none absolute top-0 bottom-0 left-0 z-10 -ml-px w-0.5 bg-accent"
          style={{ visibility: 'hidden' }}
        />
      </div>
      {target && (
        <RenameClip
          key={target.id}
          name={target.name}
          onDone={(n) => {
            if (n) renameClip(target.id, n);
            rename(null);
          }}
        />
      )}
    </div>
  );
}
const TrackHeaderRow = ({ children }: { children: React.ReactNode }) => <div className="flex">{children}</div>;

function RenameClip({ name, onDone }: { name: string; onDone: (n: string | null) => void }) {
  const [v, set] = useState(name);
  return (
    <form
      className="absolute top-16 left-1/2 z-40 flex -translate-x-1/2 animate-pop items-center gap-2 rounded-md border border-line bg-raised p-2 shadow-pop"
      onSubmit={(e) => {
        e.preventDefault();
        onDone(v.trim() || null);
      }}
    >
      <input
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        value={v}
        maxLength={60}
        onChange={(e) => set(e.target.value)}
        onBlur={() => onDone(v.trim() || null)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onDone(null);
        }}
        aria-label="ชื่อคลิป"
        className="field w-56"
      />
      <button type="submit" className="h-8 rounded-sm bg-accent px-3 text-xs font-semibold text-on-accent">
        ตกลง
      </button>
    </form>
  );
}

/** the first thing seen in a new song: four real ways to begin */
function Empty({ left, width }: { left: number; width: number }) {
  const Drums = CATEGORY_ICON.drums;
  const Keys = CATEGORY_ICON.keys;
  const starts = [
    {
      icon: <Drums size={20} data-tone="drums" className="text-accent" />,
      title: 'วางจังหวะกลอง',
      text: 'เปิด Step Sequencer แล้วคลิกช่องเพื่อสร้างบีต',
      run: () => {
        const t = addTrack({ type: 'drum' });
        if (t) {
          addClips(t.id, [newMidiClip(0, barLength(getProject()!.timeSignature), 'บีต 1')], 'สร้างบีต');
          openPanel('editor');
        }
      },
    },
    {
      icon: <Keys size={20} data-tone="keys" className="text-accent" />,
      title: 'เล่นเปียโนหรือเครื่องดนตรี',
      text: 'เล่นด้วยเมาส์ คีย์บอร์ด หรือ MIDI แล้วบันทึกลงแทร็ก',
      run: () => {
        addTrack({ type: 'instrument' });
        openPanel('instrument');
      },
    },
    {
      icon: <AudioIcon size={20} data-tone="voice" className="text-accent" />,
      title: 'อัดเสียงร้องหรือเครื่องดนตรีจริง',
      text: 'ใช้ไมโครโฟน หูฟังมีไมค์ หรือ Audio Interface',
      run: () => {
        const t = addTrack({ type: 'audio', name: 'เสียงร้อง' });
        if (t) {
          toggleArm(t.id);
          openPanel('instrument');
        }
      },
    },
    {
      icon: <FileAudio size={20} data-tone="more" className="text-accent" />,
      title: 'นำเข้าไฟล์เสียงหรือ MIDI',
      text: 'WAV, MP3, OGG, M4A หรือ MID ลากมาวางตรงนี้ก็ได้',
      run: () => void pickFiles(IMPORT_ACCEPT).then((f) => importFiles(f, { trackId: null, beat: 0 })),
    },
  ];
  return (
    <div className="sticky flex justify-center px-3 pt-[min(9vh,5rem)]" style={{ left, marginLeft: left, width }}>
      <div className="w-full max-w-md">
        <h2 className="text-xl font-semibold">เริ่มเพลงนี้ด้วยอะไรดี</h2>
        <ul className="mt-3 divide-y divide-line rounded-lg bg-panel">
          {starts.map((s) => (
            <li key={s.title}>
              <button type="button" onClick={s.run} className="row-hover group flex w-full items-center gap-3.5 px-4 py-3 text-left">
                <span className="shrink-0">{s.icon}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{s.title}</span>
                  <span className="block text-xs text-dim">{s.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
