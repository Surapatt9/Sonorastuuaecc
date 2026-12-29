'use client';
import { clsx } from 'clsx';
import { AppWindow, ExternalLink, PanelRight, PanelBottom, X } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { startKeys } from '@/studio/keys';
import { useRoute } from '@/studio/route';
import { dropFocus, focusSource, trackFor } from '@/studio/sources';
import { useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { openPanel, setUi, useUi } from '@/store/ui';
import {
  closeWindow,
  fitFrame,
  frameOf,
  LIMITS,
  place,
  raise,
  setFrame,
  setSideWidth,
  useWindows,
  type Frame,
  type ToolId,
} from '@/store/windows';
import { IconButton } from '@/ui/Button';
import { watchInput } from '@/ui/focus';
import { PortalCtx } from '@/ui/portal';
import { toolInfo } from './registry';
import { ToolView } from './ToolView';

/* ---- windows of the browser ---- */

const popups = new Map<ToolId, Window>();
/** has to run inside the click, otherwise the browser blocks it */
export function popOut(id: ToolId): void {
  const f = frameOf(id);
  const x = window.screenX + f.x + 40;
  const y = window.screenY + f.y + 80;
  let w: Window | null = null;
  try {
    w = window.open('', `sonora-${id}`, `popup,width=${f.w},height=${f.h},left=${x},top=${y}`);
    // a page inside a frame may be given a window that it is not allowed to touch
    if (w) void w.document.body;
  } catch {
    w = null;
  }
  if (!w) {
    toast('warning', 'เบราว์เซอร์ไม่ยอมเปิดหน้าต่างแยกจากหน้านี้ เปิดเป็นหน้าต่างลอยในแอปให้แทน');
    place(id, 'float');
    return;
  }
  popups.set(id, w);
  place(id, 'popup');
}
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => {
    for (const w of popups.values()) w.close();
  });

function PopupWindow({ id }: { id: ToolId }) {
  const [body, setBody] = useState<HTMLElement | null>(null);
  const info = toolInfo(id);
  useEffect(() => {
    const w = popups.get(id);
    if (!w || w.closed) {
      closeWindow(id);
      return;
    }
    const d = w.document;
    d.title = `${info.label} · SONORA STUDIO`;
    d.documentElement.lang = 'th';
    d.head.querySelectorAll('[data-own]').forEach((n) => n.remove());
    for (const n of document.querySelectorAll('link[rel="stylesheet"], style')) {
      const c = n.cloneNode(true) as HTMLElement;
      // addresses in the copy are read relative to the empty page
      if (c.tagName === 'LINK') (c as HTMLLinkElement).href = (n as HTMLLinkElement).href;
      c.dataset.own = '';
      d.head.append(c);
    }
    d.body.replaceChildren();
    d.body.className = document.body.className;
    startKeys(w);
    watchInput(w);
    const gone = (): void => {
      popups.delete(id);
      if (useWindows.getState().open[id] === 'popup') closeWindow(id);
    };
    w.addEventListener('pagehide', gone);
    w.focus();
    setBody(d.body);
    return () => {
      w.removeEventListener('pagehide', gone);
      if (popups.get(id) === w) popups.delete(id);
      w.close();
    };
  }, [id, info.label]);
  if (!body) return null;
  return createPortal(
    <PortalCtx.Provider value={body}>
      <div
        data-tool={id}
        data-tone={info.tone}
        data-wash=""
        className="flex h-dvh flex-col bg-base"
        onPointerDownCapture={() => info.source && focusSource(info.source)}
      >
        <ToolView id={id} />
      </div>
    </PortalCtx.Provider>,
    body,
  );
}

/* ---- windows inside the app ---- */

/** can this tool be shown by a panel at the bottom of the studio? */
function dock(id: ToolId): void {
  const kind = toolInfo(id).source;
  const t = kind && trackFor(kind, useProject.getState().project, useUi.getState().track);
  if (!t) return;
  setUi({ track: t.id, effectsOf: t.id });
  openPanel('instrument');
  closeWindow(id);
}
function Bar({ id, at, ...p }: { id: ToolId; at: 'float' | 'side' } & React.HTMLAttributes<HTMLElement>) {
  const info = toolInfo(id);
  const { page } = useRoute();
  const track = useUi((s) => s.track);
  const canDock = useProject((s) => page === 'studio' && !!info.source && !!trackFor(info.source, s.project, track));
  return (
    <header {...p} className={clsx('flex h-9 shrink-0 items-center gap-0.5 border-b border-line bg-raised pr-1 pl-2.5', p.className)}>
      <info.icon size={15} className="text-accent" />
      <h2 className="min-w-0 flex-1 truncate px-1.5 text-xs font-semibold">{info.label}</h2>
      <span className="flex items-center gap-0.5" onPointerDown={(e) => e.stopPropagation()}>
        {canDock && (
          <IconButton label="ย้ายไปแผงด้านล่างของ Studio" size={26} onClick={() => dock(id)}>
            <PanelBottom size={14} />
          </IconButton>
        )}
        {page === 'studio' &&
          (at === 'float' ? (
            <IconButton label="ตรึงไว้ด้านขวา" size={26} onClick={() => place(id, 'side')}>
              <PanelRight size={14} />
            </IconButton>
          ) : (
            <IconButton label="เปลี่ยนเป็นหน้าต่างลอย" size={26} onClick={() => place(id, 'float')}>
              <AppWindow size={14} />
            </IconButton>
          ))}
        <IconButton label="เปิดเป็นหน้าต่างแยก" size={26} onClick={() => popOut(id)}>
          <ExternalLink size={14} />
        </IconButton>
        <IconButton label={`ปิด ${info.label}`} size={26} onClick={() => closeWindow(id)}>
          <X size={15} />
        </IconButton>
      </span>
    </header>
  );
}

const EDGES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const;
const EDGE_CLASS: Record<(typeof EDGES)[number], string> = {
  n: 'inset-x-2 -top-1 h-2 cursor-ns-resize',
  s: 'inset-x-2 -bottom-1 h-2 cursor-ns-resize',
  e: 'inset-y-2 -right-1 w-2 cursor-ew-resize',
  w: 'inset-y-2 -left-1 w-2 cursor-ew-resize',
  ne: '-top-1 -right-1 size-3.5 cursor-nesw-resize',
  sw: '-bottom-1 -left-1 size-3.5 cursor-nesw-resize',
  nw: '-top-1 -left-1 size-3.5 cursor-nwse-resize',
  se: '-right-1 -bottom-1 size-4 cursor-nwse-resize',
};
const windowSize = (): string => `${window.innerWidth}x${window.innerHeight}`;
const onResize = (l: () => void): (() => void) => {
  window.addEventListener('resize', l);
  return () => window.removeEventListener('resize', l);
};

function FloatWindow({ id }: { id: ToolId }) {
  useSyncExternalStore(onResize, windowSize);
  const kept = useWindows((s) => s.frames[id]);
  const z = useWindows((s) => s.order.indexOf(id));
  const [first] = useState(() => frameOf(id));
  const [live, setLive] = useState<Frame | null>(null);
  const f = live ?? fitFrame(id, kept ?? first);
  const drag = useRef<{ x: number; y: number; f: Frame; edge: string } | null>(null);
  const info = toolInfo(id);
  const start = (edge: string) => (e: React.PointerEvent) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, f, edge };
  };
  const move = (e: React.PointerEvent): void => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const [mw, mh] = LIMITS[id].min;
    const n = { ...d.f };
    if (d.edge === 'move') {
      n.x += dx;
      n.y += dy;
    } else {
      if (d.edge.includes('e')) n.w = Math.max(mw, n.w + dx);
      if (d.edge.includes('s')) n.h = Math.max(mh, n.h + dy);
      if (d.edge.includes('w')) {
        n.w = Math.max(mw, d.f.w - dx);
        n.x = d.f.x + d.f.w - n.w;
      }
      if (d.edge.includes('n')) {
        n.h = Math.max(mh, d.f.h - dy);
        n.y = d.f.y + d.f.h - n.h;
      }
    }
    setLive(fitFrame(id, n));
  };
  const end = (): void => {
    if (drag.current && live) setFrame(id, live);
    drag.current = null;
    setLive(null);
  };
  const grip = (edge: string) => ({ onPointerDown: start(edge), onPointerMove: move, onPointerUp: end, onPointerCancel: end });
  return (
    <section
      aria-label={`หน้าต่าง ${info.label}`}
      data-tool={id}
      data-tone={info.tone}
      data-wash=""
      className="fixed flex animate-pop flex-col rounded-md border border-edge bg-base shadow-pop"
      style={{ left: f.x, top: f.y, width: f.w, height: f.h, zIndex: 40 + z }}
      onPointerDownCapture={() => {
        raise(id);
        if (info.source) focusSource(info.source);
      }}
    >
      <Bar
        id={id}
        at="float"
        {...grip('move')}
        tabIndex={0}
        aria-label={`ย้ายหน้าต่าง ${info.label} ด้วยปุ่มลูกศร กด Shift เพื่อปรับขนาด`}
        className="cursor-move touch-none rounded-t-md select-none"
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const dx = e.key === 'ArrowRight' ? 24 : e.key === 'ArrowLeft' ? -24 : 0;
          const dy = e.key === 'ArrowDown' ? 24 : e.key === 'ArrowUp' ? -24 : 0;
          if (!dx && !dy) return;
          e.preventDefault();
          e.stopPropagation();
          setFrame(id, e.shiftKey ? { ...f, w: f.w + dx, h: f.h + dy } : { ...f, x: f.x + dx, y: f.y + dy });
        }}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-md">
        <ToolView id={id} />
      </div>
      {EDGES.map((e) => (
        <span key={e} aria-hidden data-edge={e} className={clsx('absolute touch-none', EDGE_CLASS[e])} {...grip(e)} />
      ))}
    </section>
  );
}

/** the tool that stands at the right edge of the studio */
export function SideTool() {
  const id = useWindows((s) => (Object.keys(s.open) as ToolId[]).find((k) => s.open[k] === 'side'));
  const saved = useWindows((s) => s.sideWidth);
  const [live, setLive] = useState<number | null>(null);
  const from = useRef({ x: 0, w: 0 });
  if (!id) return null;
  const width = live ?? Math.max(saved, LIMITS[id].min[0]);
  const info = toolInfo(id);
  const end = (): void => {
    if (live !== null) setSideWidth(live);
    setLive(null);
  };
  return (
    <aside
      aria-label={info.label}
      data-tool={id}
      data-tone={info.tone}
      data-wash=""
      className="relative flex shrink-0 flex-col border-l border-edge bg-base"
      style={{ width }}
      onPointerDownCapture={() => info.source && focusSource(info.source)}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="ปรับความกว้างของแผงขวา"
        aria-valuenow={width}
        aria-valuemin={LIMITS[id].min[0]}
        aria-valuemax={1600}
        tabIndex={0}
        className="group absolute inset-y-0 -left-1 z-30 w-2 cursor-col-resize touch-none"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { x: e.clientX, w: width };
          setLive(width);
        }}
        onPointerMove={(e) => {
          if (live !== null)
            setLive(Math.min(window.innerWidth * 0.6, Math.max(LIMITS[id].min[0], from.current.w + from.current.x - e.clientX)));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
          if (!d) return;
          e.preventDefault();
          e.stopPropagation();
          setSideWidth(width + d);
        }}
      >
        <i className="absolute inset-y-0 left-[3px] w-0.5 bg-accent opacity-0 transition-opacity group-hover:opacity-100 group-active:opacity-100" />
      </div>
      <Bar id={id} at="side" />
      <ToolView id={id} />
    </aside>
  );
}

/** every tool that is open outside the page it belongs to */
export function Windows() {
  const open = useWindows((s) => s.open);
  const { page } = useRoute();
  const narrow = useSyncExternalStore(onResize, () => window.innerWidth < 768);
  const hidden = page === 'projects' || page === 'export' || page === 'stage' || narrow;
  // a click anywhere else hands the keyboard back to the selected track
  useEffect(() => {
    if (page !== 'studio') return;
    const f = (e: PointerEvent): void => {
      if (!(e.target as Element).closest?.('[data-tool]')) dropFocus();
    };
    document.addEventListener('pointerdown', f, true);
    return () => {
      document.removeEventListener('pointerdown', f, true);
      dropFocus();
    };
  }, [page]);
  return (Object.entries(open) as [ToolId, string][]).map(([id, where]) => {
    if (where === 'popup') return <PopupWindow key={id} id={id} />;
    if (hidden || (where === 'side' && page === 'studio') || toolInfo(id).page === page) return null;
    return <FloatWindow key={id} id={id} />;
  });
}
