'use client';
import { clsx } from 'clsx';
import { AudioWaveform, Maximize2, Mic, Minimize2, Piano, SlidersHorizontal, SlidersVertical, Spline, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Project, Track } from '@/model/types';
import { setSettings, useSettings } from '@/store/settings';
import { openPanel, setUi, useUi, type Panel } from '@/store/ui';
import { IconButton } from '@/ui/Button';
import { trackTone } from '@/ui/tone';
import { EditorPanel } from './editor/EditorPanel';
import { AutomationPanel, WriteButton } from './panels/AutomationPanel';
import { EffectsPanel } from './panels/EffectsPanel';
import { InstrumentPanel } from './panels/InstrumentPanel';
import { MixerPanel } from './panels/MixerPanel';
import { InstrumentNav } from '../play/InstrumentNav';
import { TrackIcon } from './timeline/TrackHeader';

export const PANELS: { id: Panel; label: string; key: string; icon: React.ReactNode }[] = [
  { id: 'editor', label: 'Editor', key: '1', icon: <AudioWaveform size={15} /> },
  { id: 'instrument', label: 'เครื่องดนตรี', key: '2', icon: <Piano size={15} /> },
  { id: 'effects', label: 'เอฟเฟกต์', key: '3', icon: <SlidersHorizontal size={15} /> },
  { id: 'mixer', label: 'Mixer', key: '4', icon: <SlidersVertical size={15} /> },
  { id: 'automation', label: 'Automation', key: '6', icon: <Spline size={15} /> },
];
export const panelLabel = (p: Panel, t: Track | undefined): string =>
  p === 'instrument' && t?.type === 'audio' ? 'ไมค์และอินพุต' : (PANELS.find((x) => x.id === p)?.label ?? '');

/** what a panel shows of one track has the colour of that track */
export function usePanelTone(panel: Panel, track: Track | undefined): ReturnType<typeof trackTone> {
  const master = useUi((s) => s.effectsOf === 'master');
  return trackTone(panel === 'mixer' || (panel === 'effects' && master) ? undefined : track);
}
export function PanelBody({
  panel,
  project,
  track,
  compact,
}: {
  panel: Panel;
  project: Project;
  track: Track | undefined;
  compact: boolean;
}) {
  switch (panel) {
    case 'editor':
      return <EditorPanel project={project} track={track} compact={compact} />;
    case 'instrument':
      return track ? (
        <>
          <div className={clsx('flex shrink-0 justify-center border-b border-line bg-panel py-1', !compact && 'lg:hidden')}>
            <InstrumentNav project={project} />
          </div>
          <InstrumentPanel key={track.id} project={project} track={track} compact={compact} />
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto bg-base p-4">
          <p className="text-center text-sm text-dim">เลือกเครื่องดนตรีที่จะเล่น หรือเลือกแทร็กที่มีอยู่แล้ว</p>
          <InstrumentNav project={project} large />
        </div>
      );
    case 'effects':
      return <EffectsPanel project={project} />;
    case 'mixer':
      return <MixerPanel project={project} />;
    case 'automation':
      return <AutomationPanel project={project} track={track} compact={compact} />;
  }
}

const MIN = 240;
const limit = (h: number): number => Math.round(Math.min(Math.max(MIN, window.innerHeight - 260), Math.max(MIN, h)));
const auto = (): number => Math.min(470, Math.max(300, Math.round(window.innerHeight * 0.44)));
/** the lower half of the studio: tabs are always there, the panel opens above the bottom edge and can be pulled to size */
export function Dock({ project, track }: { project: Project; track: Track | undefined }) {
  const panel = useUi((s) => s.panel);
  const tone = usePanelTone(panel ?? 'mixer', track);
  const saved = useSettings((s) => s.panelHeight);
  const [live, setLive] = useState<number | null>(null);
  const height = limit(live ?? (saved || auto()));
  const full = limit(9999);
  const from = useRef({ y: 0, h: 0 });
  const end = (): void => {
    if (live !== null) {
      setSettings({ panelHeight: limit(live) });
      setLive(null);
    }
  };
  return (
    <section
      aria-label="แผงเครื่องมือ"
      className="relative flex shrink-0 flex-col border-t border-edge bg-panel"
      style={{ height: panel ? height : 36 }}
    >
      {panel && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="ปรับความสูงของแผง"
          aria-valuenow={height}
          aria-valuemin={MIN}
          aria-valuemax={1200}
          tabIndex={0}
          className="group absolute inset-x-0 -top-1 z-30 h-2 cursor-row-resize touch-none"
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            from.current = { y: e.clientY, h: height };
            setLive(height);
          }}
          onPointerMove={(e) => {
            if (live !== null) setLive(from.current.h + from.current.y - e.clientY);
          }}
          onPointerUp={end}
          onPointerCancel={end}
          onDoubleClick={() => setSettings({ panelHeight: 0 })}
          onKeyDown={(e) => {
            const d = e.key === 'ArrowUp' ? 24 : e.key === 'ArrowDown' ? -24 : 0;
            if (d) {
              e.preventDefault();
              e.stopPropagation();
              setSettings({ panelHeight: limit(height + d) });
            }
          }}
        >
          <i className="absolute inset-x-0 top-[3px] h-0.5 bg-accent opacity-0 transition-opacity group-hover:opacity-100 group-active:opacity-100" />
        </div>
      )}
      <div className={clsx('flex h-9 shrink-0 items-center gap-0.5 px-1.5', panel && 'border-b border-line')}>
        <div role="tablist" aria-label="แผงเครื่องมือ" className="flex h-full items-center gap-0.5">
          {PANELS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={panel === p.id}
              data-keys={p.key}
              data-tip={panel === p.id ? 'ปิดแผงนี้' : `เปิด ${panelLabel(p.id, track)}`}
              onClick={() => openPanel(panel === p.id ? null : p.id)}
              className={clsx(
                'flex h-7 items-center gap-1.5 rounded-sm px-3 text-xs whitespace-nowrap transition-colors max-lg:px-2',
                panel === p.id ? 'bg-control font-semibold text-ink' : 'font-medium text-dim hover:bg-control/60 hover:text-ink',
              )}
            >
              {p.id === 'instrument' && track?.type === 'audio' ? <Mic size={15} /> : p.icon}
              {panelLabel(p.id, track)}
            </button>
          ))}
        </div>
        {track && panel !== 'mixer' && !(panel === 'effects' && project.tracks.every((t) => t.id !== track.id)) && (
          <span className="ml-2 flex min-w-0 items-center gap-1.5 text-xs text-dim max-lg:hidden">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-xs text-well" style={{ background: track.color }}>
              <TrackIcon track={track} size={12} />
            </span>
            <span className="truncate">{track.name}</span>
          </span>
        )}
        <span className="flex-1" />
        {panel === 'instrument' && track && (
          <span className="max-lg:hidden">
            <InstrumentNav project={project} />
          </span>
        )}
        {panel === 'instrument' && (
          <IconButton
            label={height >= full - 8 ? 'ย่อพื้นที่เล่น' : 'ขยายพื้นที่เล่น'}
            size={28}
            active={height >= full - 8}
            onClick={() => setSettings({ panelHeight: height >= full - 8 ? 0 : full })}
          >
            {height >= full - 8 ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </IconButton>
        )}
        {panel && panel !== 'automation' && panel !== 'editor' && <WriteButton />}
        {panel && (
          <IconButton label="ปิดแผง" size={26} onClick={() => setUi({ panel: null })}>
            <X size={15} />
          </IconButton>
        )}
      </div>
      {panel && (
        <div role="tabpanel" aria-label={panelLabel(panel, track)} {...tone} className="flex min-h-0 flex-1 flex-col">
          <PanelBody panel={panel} project={project} track={track} compact={false} />
        </div>
      )}
    </section>
  );
}
