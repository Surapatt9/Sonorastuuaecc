'use client';
import type { ToolId } from '@/store/windows';
import { useOwn } from '@/studio/live';
import { DrumTool } from './DrumTool';
import { FrettedTool } from './FrettedTool';
import { KeyboardTool } from './KeyboardTool';
import { LiveTool } from './LiveTool';
import { MetronomeTool } from './MetronomeTool';
import { PadTool } from './PadTool';
import { toolInfo } from './registry';
import { SetlistTool } from './SetlistTool';
import { SynthTool } from './SynthTool';
import { TunerTool } from './TunerTool';

/** the same tool on a page, in a floating window, at the edge of the studio or in a window of the browser */
export function ToolView({ id, page }: { id: ToolId; page?: boolean }) {
  const source = toolInfo(id).source;
  const own = useOwn(source ?? null);
  if (source && own) return <LiveTool key={id} kind={source} page={page} />;
  switch (id) {
    case 'keys':
    case 'glass':
      return <KeyboardTool key={id} kind={id} page={page} />;
    case 'bass':
    case 'guitar':
      return <FrettedTool key={id} kind={id} page={page} />;
    case 'pad':
      return <PadTool page={page} />;
    case 'synth':
      return <SynthTool page={page} />;
    case 'drums':
      return <DrumTool page={page} />;
    case 'metronome':
      return <MetronomeTool />;
    case 'tuner':
      return <TunerTool />;
    case 'setlist':
      return <SetlistTool />;
  }
}
