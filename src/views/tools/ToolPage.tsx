'use client';
import { useEffect } from 'react';
import { stopAudition } from '@/studio/audition';
import { getEngine } from '@/studio/engine';
import { setToolRecord } from '@/studio/keys';
import { useOwn } from '@/studio/live';
import { stopRecording } from '@/studio/recording';
import { dropFocus, focusSource, trackFor, useFree } from '@/studio/sources';
import { toggleToolRecord } from '@/studio/toolRecord';
import { useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import type { ToolId } from '@/store/windows';
import { AppHeader } from '../shared/AppHeader';
import { SongDialog } from '../studio/Dialogs';
import { toolInfo } from './registry';
import { SongStrip } from './SongStrip';
import { ToolView } from './ToolView';

/** a tool on a page of its own, with the song it plays into above it */
export function ToolPage({ id }: { id: ToolId }) {
  const { label, source } = toolInfo(id);
  const song = useProject((s) => s.project);
  const selected = useUi((s) => s.track);
  const own = useOwn(source ?? null);
  useEffect(() => {
    document.title = `${label} · SONORA STUDIO`;
    void getEngine().catch(() => {});
    // on a phone or tablet there is no keyboard to show the letters of
    setUi({ typing: !!source && !own && !window.matchMedia('(pointer: coarse)').matches });
    setToolRecord(source ? () => void toggleToolRecord(source) : null);
    return () => {
      document.title = 'SONORA STUDIO';
      setUi({ typing: false });
      setToolRecord(null);
      stopAudition();
      void stopRecording();
    };
  }, [label, source, own]);
  // the computer keyboard and MIDI devices play what this page shows, also after another song was opened
  const track = source ? (trackFor(source, song, selected)?.id ?? null) : null;
  useEffect(() => {
    // a microphone is in front of the real one: nothing on the screen may sound
    if (!source || own) return;
    focusSource(source);
    return dropFocus;
  }, [source, own, track, song?.id]);
  useFree((s) => source && s[source].presetId);
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-base">
      <AppHeader />
      <SongStrip record={source ?? null} />
      <main className="flex min-h-0 flex-1 flex-col">
        <ToolView id={id} page />
      </main>
      {song && <SongDialog project={song} />}
    </div>
  );
}
