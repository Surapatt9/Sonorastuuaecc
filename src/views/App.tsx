'use client';
import { useEffect, useState } from 'react';
import { startKeys } from '@/studio/keys';
import { stopAudition } from '@/studio/audition';
import { engineNow } from '@/studio/engine';
import { stopRecording } from '@/studio/recording';
import { isToolPage, pageNow, useRoute, type Page } from '@/studio/route';
import { closeProject, refreshProjects, reopenProject, startAutosave } from '@/studio/session';
import { loadRepertoire } from '@/studio/songs';
import { Tips } from '@/ui/Tips';
import { Toasts } from '@/ui/Toasts';
import { FONT } from '@/ui/theme';
import { PAGE_TONE, usePageTone } from '@/ui/tone';
import { Dashboard } from './dashboard/Dashboard';
import { KeyLayouts } from './play/KeyLayouts';
import { Finder } from './shared/Finder';
import { ExportPage } from './export/ExportPage';
import { LibraryPage } from './library/LibraryPage';
import { MasterPage } from './master/MasterPage';
import { SetlistPage } from './songs/SetlistPage';
import { SetlistsPage } from './songs/SetlistsPage';
import { SongPage } from './songs/SongPage';
import { SongsPage } from './songs/SongsPage';
import { StagePage } from './songs/StagePage';
import { Splash } from './Splash';
import { Dialogs } from './studio/Dialogs';
import { Studio } from './studio/Studio';
import { ToolPage } from './tools/ToolPage';
import { TOOLS } from './tools/registry';
import { Windows } from './tools/Windows';

/** text on canvases does not repaint by itself when a font arrives, so the first screen waits for it, though never for long */
function useFonts(): boolean {
  const [ready, set] = useState(false);
  useEffect(() => {
    let on = true;
    const done = (): void => {
      if (on) set(true);
    };
    const t = setTimeout(done, 2500);
    void Promise.all([400, 600].map((w) => document.fonts.load(`${w} 12px ${FONT}`, 'กA1−'))).then(done, done);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, []);
  return ready;
}

const supported =
  typeof window === 'undefined' ||
  (typeof AudioContext !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined' &&
    typeof PointerEvent !== 'undefined' &&
    typeof ResizeObserver !== 'undefined');
const Unsupported = () => (
  <main className="flex h-dvh items-center justify-center p-6 text-center">
    <div>
      <h1 className="text-xl font-semibold">เบราว์เซอร์นี้เก่าเกินไปสำหรับ SONORA STUDIO</h1>
      <p className="mt-1 text-sm text-dim">เปิดด้วย Chrome, Edge, Firefox หรือ Safari รุ่นปัจจุบัน</p>
    </div>
  </main>
);

/** the song plays on while its owner goes from the studio to a tool and back, and stops on every other page */
const sounding = (p: Page): boolean => p === 'studio' || isToolPage(p);

export default function App() {
  const route = useRoute();
  const fonts = useFonts();
  usePageTone(PAGE_TONE[route.page]);
  useEffect(() => {
    startAutosave();
    startKeys();
    void loadRepertoire();
  }, []);
  // the song stays open while its owner looks through the library or exports it, and is put away on the project page
  useEffect(() => {
    if (route.page === 'projects') void closeProject().then(refreshProjects);
    else if (!['studio', 'master', 'export', 'stage'].includes(route.page)) void reopenProject();
    return () => {
      stopAudition();
      void stopRecording().then(() => {
        const e = engineNow();
        if (!e || sounding(pageNow())) return;
        e.preview.stop();
        if (e.transport.rolling) e.transport.stop();
      });
    };
  }, [route.page]);
  if (!supported) return <Unsupported />;
  if (!fonts) return <Splash />;
  const tool = TOOLS.find((t) => t.page === route.page && t.page !== 'setlists');
  return (
    <>
      {route.page === 'studio' ? (
        <Studio key={route.id} id={route.id} />
      ) : route.page === 'master' ? (
        <MasterPage key={route.id} id={route.id} />
      ) : route.page === 'export' ? (
        <ExportPage key={route.id} id={route.id} />
      ) : route.page === 'library' ? (
        <LibraryPage />
      ) : route.page === 'songs' ? (
        <SongsPage />
      ) : route.page === 'song' ? (
        <SongPage key={route.id} id={route.id} />
      ) : route.page === 'setlists' ? (
        <SetlistsPage />
      ) : route.page === 'setlist' ? (
        <SetlistPage key={route.id} id={route.id} />
      ) : route.page === 'stage' ? (
        <StagePage key={route.id} id={route.id} />
      ) : tool ? (
        <ToolPage key={tool.id} id={tool.id} />
      ) : (
        <Dashboard />
      )}
      <Windows />
      <Dialogs />
      <Finder />
      <KeyLayouts />
      <Tips />
      <Toasts />
    </>
  );
}
