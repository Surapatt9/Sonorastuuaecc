'use client';
import { clsx } from 'clsx';
import { AudioWaveform, Library, Piano, Rows3, SlidersHorizontal, SlidersVertical, Spline } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Project, Track } from '@/model/types';
import { getEngine } from '@/studio/engine';
import { go } from '@/studio/route';
import { openProject } from '@/studio/session';
import { useProject } from '@/store/project';
import { setUi, useUi, type Panel } from '@/store/ui';
import { Button } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Splash } from '../Splash';
import { SideTool } from '../tools/Windows';
import { ToolBar } from './bar/ToolBar';
import { PhoneBar, TopBar } from './bar/TopBar';
import { Clock, MetronomeControl, TransportButtons } from './bar/Transport';
import { Browser } from './Browser';
import { SongDialog } from './Dialogs';
import { Dock, PanelBody, usePanelTone } from './Dock';
import { Timeline } from './timeline/Timeline';

/** opens the project named in the address, unless it is open already */
export function useOpenProject(id: string): 'loading' | 'ok' | 'missing' | 'error' {
  const [state, set] = useState<{ id: string; v: 'loading' | 'ok' | 'missing' | 'error' }>({ id, v: 'loading' });
  const open = useProject((s) => s.project?.id === id);
  useEffect(() => {
    let on = true;
    void openProject(id).then((v) => {
      if (on) set({ id, v });
    });
    return () => {
      on = false;
    };
  }, [id]);
  return open ? 'ok' : state.id === id && state.v !== 'ok' ? state.v : 'loading';
}
export function NotFound({ failed }: { failed: boolean }) {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-base p-6 text-center">
      <div>
        <h1 className="text-xl font-semibold">{failed ? 'เปิดเพลงนี้ไม่สำเร็จ' : 'ไม่พบเพลงนี้ในเบราว์เซอร์นี้'}</h1>
        <p className="mt-1 max-w-md text-sm text-dim">
          {failed
            ? 'อ่านข้อมูลจากเบราว์เซอร์ไม่ได้ ลองโหลดหน้าใหม่อีกครั้ง'
            : 'เพลงเก็บอยู่ในเบราว์เซอร์ของเครื่องที่สร้าง ถ้ามีไฟล์โปรเจกต์ (.sonora) เปิดจากหน้าโปรเจกต์ได้'}
        </p>
      </div>
      <div className="flex gap-2">
        {failed && (
          <Button look="primary" onClick={() => window.location.reload()}>
            โหลดหน้าใหม่
          </Button>
        )}
        <Button look={failed ? 'normal' : 'primary'} onClick={() => go({ page: 'projects' })}>
          ไปหน้าโปรเจกต์
        </Button>
      </div>
    </main>
  );
}

export function Studio({ id }: { id: string }) {
  const state = useOpenProject(id);
  const project = useProject((s) => s.project);
  const [box, { w }] = useSize<HTMLDivElement>();
  // sounds start loading with the project, so that the first press of play is not the one that waits
  useEffect(() => {
    void getEngine().catch(() => {});
    return () => setUi({ dialog: null, armed: [], monitoring: [] });
  }, []);
  useEffect(() => {
    if (state === 'ok' && project) document.title = `${project.name} · SONORA STUDIO`;
    return () => {
      document.title = 'SONORA STUDIO';
    };
  }, [state, project?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state === 'missing' || state === 'error') return <NotFound failed={state === 'error'} />;
  if (state !== 'ok' || !project) return <Splash />;
  return (
    <div ref={box} className="flex h-dvh flex-col overflow-hidden bg-base">
      {w > 0 && (w < 768 ? <Phone project={project} /> : <Desk project={project} width={w} />)}
      <SongDialog project={project} />
    </div>
  );
}
const useTrack = (p: Project): Track | undefined => {
  const id = useUi((s) => s.track);
  return p.tracks.find((t) => t.id === id);
};

function Desk({ project, width }: { project: Project; width: number }) {
  const browser = useUi((s) => s.browser);
  const track = useTrack(project);
  return (
    <>
      <TopBar project={project} width={width} />
      <ToolBar />
      <div className="flex min-h-0 flex-1">
        {browser && <Browser tab={browser} />}
        <main className="flex min-w-0 flex-1 flex-col">
          <Timeline project={project} compact={false} />
        </main>
        <SideTool />
      </div>
      <Dock project={project} track={track} />
    </>
  );
}

const NAV: { id: Panel | 'timeline' | 'browser'; label: string; icon: React.ReactNode }[] = [
  { id: 'timeline', label: 'แทร็ก', icon: <Rows3 size={19} /> },
  { id: 'editor', label: 'Editor', icon: <AudioWaveform size={19} /> },
  { id: 'instrument', label: 'เล่น', icon: <Piano size={19} /> },
  { id: 'effects', label: 'เอฟเฟกต์', icon: <SlidersHorizontal size={19} /> },
  { id: 'mixer', label: 'Mixer', icon: <SlidersVertical size={19} /> },
  { id: 'automation', label: 'Auto', icon: <Spline size={19} /> },
  { id: 'browser', label: 'คลังเสียง', icon: <Library size={19} /> },
];
/** one thing at a time, with playing and recording always within reach of the thumb */
function Phone({ project }: { project: Project }) {
  const panel = useUi((s) => s.panel);
  const browser = useUi((s) => s.browser);
  const track = useTrack(project);
  const tone = usePanelTone(panel ?? 'mixer', track);
  const here = panel ?? (browser ? 'browser' : 'timeline');
  const show = (id: (typeof NAV)[number]['id']): void =>
    setUi(
      id === 'timeline'
        ? { panel: null, browser: null }
        : id === 'browser'
          ? { panel: null, browser: 'instruments' }
          : { panel: id, browser: null },
    );
  return (
    <>
      <PhoneBar project={project} />
      {here === 'timeline' && <ToolBar />}
      <main {...tone} className="flex min-h-0 flex-1 flex-col">
        {panel ? (
          <PanelBody panel={panel} project={project} track={track} compact />
        ) : browser ? (
          <Browser tab={browser} sheet />
        ) : (
          <Timeline project={project} compact />
        )}
      </main>
      <div className="shrink-0 border-t border-edge bg-panel pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between gap-2 px-2 pt-1.5">
          <Clock project={project} small />
          <div className="flex items-center gap-1">
            <TransportButtons size={38} />
            <span className="max-[400px]:hidden">
              <MetronomeControl />
            </span>
          </div>
        </div>
        <nav aria-label="ส่วนของสตูดิโอ" className="flex">
          {NAV.map((n) => (
            <button
              key={n.id}
              type="button"
              aria-current={here === n.id ? 'page' : undefined}
              onClick={() => show(n.id)}
              className={clsx(
                'flex h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-2xs transition-colors',
                here === n.id ? 'font-semibold text-accent-high' : 'text-dim',
              )}
            >
              {n.icon}
              <span className="max-w-full truncate px-0.5">{n.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </>
  );
}
