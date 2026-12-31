'use client';
import { useEffect } from 'react';
import { getEngine } from '@/studio/engine';
import { liveTrackFor } from '@/studio/live';
import { useSource, type SourceKind } from '@/studio/sources';
import { useProject } from '@/store/project';
import { useUi } from '@/store/ui';
import { InputPanel } from '../studio/panels/InputPanel';
import { SourceBar } from './SourceBar';

/** the page of an instrument for those who have the real one: microphone, level and, where there are strings, the tuner */
export function LiveTool({ kind, page }: { kind: SourceKind; page?: boolean }) {
  const src = useSource(kind);
  const song = useProject((s) => s.project);
  const selected = useUi((s) => s.track);
  useEffect(() => void getEngine().catch(() => {}), []);
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind={kind} src={src} page={page} />
      <InputPanel track={liveTrackFor(kind, song, selected)} kind={kind} />
    </div>
  );
}
