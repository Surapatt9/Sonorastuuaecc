'use client';
import { clsx } from 'clsx';
import { ChevronLeft, ChevronRight, ListOrdered, PanelsTopLeft, Play, RotateCcw, SkipBack, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { lengthText, sectionStarts, setlistSeconds, songSeconds, type Setlist, type SetlistItem, type Song } from '@/model/songs';
import { keyName, keyShort } from '@/model/theory';
import type { Id } from '@/model/types';
import { getEngine } from '@/studio/engine';
import { go } from '@/studio/route';
import { stageGo, stageStep, useStage } from '@/studio/songLink';
import { flushRepertoire, loadRepertoire, setItemNote, useRepertoire, useSetlist, useSongMap } from '@/studio/songs';
import { seek, togglePlay, useTransport } from '@/studio/transport';
import { useProject } from '@/store/project';
import { Button, IconButton } from '@/ui/Button';
import { Modal } from '@/ui/Overlay';
import { HostButtons } from '@/ui/Host';
import { ClickButton } from '../tools/SongStrip';
import { Text, meter, songLength, sectionName } from './bits';
import { Differences } from './LibraryLink';
import { BeatRow, Chords, LiveForm, RunList, useCurrent, useSection } from './Run';
import { Missing } from './SongPage';

function Fact({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-dim">{label}</dt>
      <dd
        className={clsx(
          'leading-none font-semibold tabular-nums',
          big ? 'mt-1 text-[clamp(2.25rem,5vw,3.5rem)] text-accent-high' : 'mt-1 text-[clamp(1.6rem,3.4vw,2.5rem)]',
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function Sheet({ list, item, song }: { list: Setlist; item: SetlistItem; song: Song }) {
  const project = useProject((s) => s.project);
  const open = project?.songId === song.id;
  const [active, setActive] = useState(-1);
  const parts = useRef<HTMLOListElement>(null);
  useSection(song, open, (i) => {
    if (i !== active) setActive(i);
  });
  // the part that plays stays in view
  useEffect(() => {
    if (active < 0) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    parts.current?.children[active]?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }, [active]);
  const starts = sectionStarts(song);
  return (
    <div className="mx-auto max-w-5xl p-6 max-sm:p-4">
      <h1 className="text-[clamp(1.6rem,3.6vw,2.6rem)] leading-tight font-semibold text-balance">{song.title}</h1>
      <p className="text-md text-dim">{song.artist}</p>
      <dl className="mt-4 flex flex-wrap items-end gap-x-10 gap-y-3">
        <Fact label="Key" value={keyShort(song.key)} big />
        <Fact label="BPM" value={String(song.bpm)} big />
        <Fact label="Time" value={meter(song)} />
        <Fact label="ความยาว" value={songLength(song)} />
        <BeatRow className="mb-1 min-w-40 flex-1" />
      </dl>
      <span className="sr-only">คีย์ {keyName(song.key)}</span>
      {open && project && <Differences project={project} className="mt-4 rounded-md bg-copper-low/60 px-4 py-3" />}
      <div className={clsx('mt-5 grid gap-4', (song.playNotes || song.notes) && 'md:grid-cols-2')}>
        <label className="block text-xs text-dim">
          หมายเหตุระหว่างซ้อม (เฉพาะเซตนี้)
          <Text
            key={item.id}
            label="หมายเหตุระหว่างซ้อม"
            rows={2}
            value={item.note}
            placeholder="พิมพ์ได้ทันที บันทึกเอง"
            onChange={(v) => setItemNote(list.id, item.id, v)}
            className="mt-1 w-full"
          />
        </label>
        {(song.playNotes || song.notes) && (
          <div className="text-sm">
            <p className="text-xs text-dim">หมายเหตุการเล่น</p>
            <p className="mt-1 whitespace-pre-wrap">{[song.playNotes, song.notes].filter(Boolean).join('\n')}</p>
          </div>
        )}
      </div>
      {song.sections.length ? (
        <>
          <LiveForm song={song} active={active} onPick={(i) => void seek(starts[i])} className="mt-6 h-12" />
          <ol ref={parts} className="mt-4">
            {song.sections.map((s, i) => (
              <li
                key={s.id}
                aria-current={active === i || undefined}
                className={clsx(
                  'grid scroll-my-6 grid-cols-[9rem_minmax(0,1fr)] items-baseline gap-x-5 border-t border-line px-3 py-3 transition-colors max-sm:grid-cols-1',
                  active === i && 'rounded-sm bg-accent-low',
                )}
              >
                <p className={clsx('text-md', active === i ? 'font-semibold text-accent-high' : 'text-dim')}>
                  {sectionName(s)} <span className="text-xs tabular-nums">{s.bars} ห้อง</span>
                </p>
                <div>
                  <Chords text={s.chords} className="text-[clamp(1.25rem,2.4vw,1.75rem)] leading-snug" />
                  {s.note && <p className="text-sm text-dim">{s.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-6 text-sm text-dim">
          เพลงนี้ยังไม่มีโครงสร้างและคอร์ด{' '}
          <a href={`#song-${song.id}`} className="text-accent hover:underline">
            เพิ่มที่หน้าเพลง
          </a>
        </p>
      )}
    </div>
  );
}

/** Setlist Mode: one song at a time with its project, tempo and click loaded, and the way to the next one */
export function StagePage({ id }: { id: Id }) {
  const list = useSetlist(id);
  const ready = useRepertoire((s) => !!s.setlists && !!s.songs);
  const songs = useSongMap();
  const stage = useStage();
  const [listing, showList] = useState(false);
  const rolling = useTransport((s) => s.state !== 'stopped');
  const project = useProject((s) => s.project);
  const { index } = useCurrent(list);
  const item = list?.items[Math.max(0, index)];
  const song = item && songs.get(item.songId);
  useEffect(() => {
    void loadRepertoire();
    void getEngine().catch(() => {});
    return () => void flushRepertoire();
  }, []);
  useEffect(() => {
    document.title = `${song?.title ?? 'Setlist Mode'} · SONORA STUDIO`;
    return () => {
      document.title = 'SONORA STUDIO';
    };
  }, [song?.title]);
  // entering goes on where the set was left, or begins with the first song
  useEffect(() => {
    if (!ready || !list?.items.length) return;
    const s = useStage.getState();
    const at = (s.list === id && list.items.find((i) => i.id === s.item)) || list.items[0];
    void stageGo(id, at.id);
  }, [ready, id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ready) return <div role="status" aria-label="กำลังโหลดเซตลิสต์" className="h-dvh bg-base" />;
  if (!list || !list.items.length || !item)
    return (
      <main className="h-dvh bg-base">
        {list ? (
          <div className="py-24 text-center">
            <h1 className="text-xl font-semibold">“{list.name}” ยังไม่มีเพลง</h1>
            <Button look="primary" className="mt-4" onClick={() => go({ page: 'setlist', id })}>
              เพิ่มเพลงในเซตนี้
            </Button>
          </div>
        ) : (
          <Missing what="เซตลิสต์" page="setlists" label="ไปหน้าเซตลิสต์" />
        )}
      </main>
    );
  const at = Math.max(0, index);
  const next = list.items[at + 1] && songs.get(list.items[at + 1].songId);
  const total = setlistSeconds(list, songs);
  const left = list.items.slice(at).reduce((n, i) => n + (songs.get(i.songId) ? songSeconds(songs.get(i.songId)!) : 0), 0);
  const pick = (i: SetlistItem): void => {
    showList(false);
    void stageGo(id, i.id);
  };
  const totals = (
    <p className="text-xs text-dim tabular-nums">
      {list.items.length} เพลง · รวม {lengthText(total)}
    </p>
  );
  const restart = (
    <IconButton
      label="เริ่มเซตใหม่ตั้งแต่เพลงแรก"
      size={30}
      disabled={at === 0 && !stage.played.length}
      onClick={() => {
        useStage.setState({ played: [], item: null });
        void stageGo(id, list.items[0].id);
      }}
    >
      <RotateCcw size={15} />
    </IconButton>
  );
  const loaded = !stage.busy && project?.songId === item.songId;
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-base">
      <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-panel px-3 max-sm:px-2">
        <button
          type="button"
          onClick={() => go({ page: 'setlist', id })}
          aria-label={`ออกจาก Setlist Mode กลับไปที่ ${list.name}`}
          className="flex h-9 min-w-0 items-center gap-1 rounded-sm pr-2 text-sm font-semibold hover:bg-control"
        >
          <ChevronLeft size={18} className="shrink-0" />
          <span className="truncate">{list.name}</span>
        </button>
        <span className="flex-1" />
        <p className="shrink-0 text-sm tabular-nums">
          <span className="text-dim max-sm:sr-only">เพลงที่ </span>
          <span className="font-semibold">
            {at + 1}/{list.items.length}
          </span>
          {left > 0 && <span className="text-dim max-sm:hidden"> · เหลือ {lengthText(left)}</span>}
        </p>
        <Button size="sm" icon={<ListOrdered size={15} />} className="h-8! lg:hidden" onClick={() => showList(true)}>
          รายชื่อ
        </Button>
        <Button
          size="sm"
          icon={<PanelsTopLeft size={15} />}
          className="h-8!"
          disabled={!loaded || !project}
          aria-label="เปิดใน Studio"
          onClick={() => project && go({ page: 'studio', id: project.id })}
        >
          <span className="max-sm:hidden">เปิดใน </span>Studio
        </Button>
        <HostButtons />
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="flex w-80 shrink-0 flex-col border-r border-line bg-panel max-lg:hidden">
          <div className="flex items-center justify-between py-1.5 pr-2 pl-4">
            {totals}
            {restart}
          </div>
          <RunList list={list} songs={songs} onPick={pick} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" />
        </aside>
        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto" aria-busy={stage.busy}>
          {song ? (
            <Sheet key={item.id} list={list} item={item} song={song} />
          ) : (
            <p className="p-10 text-center text-sm text-dim">เพลงนี้ถูกลบจากคลังแล้ว เลือกเพลงอื่นในเซต</p>
          )}
        </main>
      </div>
      <footer className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-t border-edge bg-panel px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:gap-2 max-sm:px-2">
        <button
          type="button"
          disabled={at === 0}
          aria-label="เพลงก่อนหน้า"
          data-tip="เพลงก่อนหน้า"
          data-keys="PageUp"
          onClick={() => void stageStep(-1)}
          className="face flex h-14 min-w-0 items-center gap-2 justify-self-start rounded-sm bg-control px-4 text-left text-sm transition-colors hover:bg-hover disabled:opacity-35 max-sm:px-3"
        >
          <ChevronLeft size={20} className="shrink-0" />
          <span className="truncate max-md:hidden">ก่อนหน้า</span>
        </button>
        <div className="flex items-center gap-1.5">
          <IconButton label="กลับไปต้นเพลง" size={44} disabled={!loaded} onClick={() => void seek(0)}>
            <SkipBack size={19} />
          </IconButton>
          <button
            type="button"
            aria-label={rolling ? 'หยุดเล่น' : 'เล่นโปรเจกต์ของเพลงนี้'}
            data-tip={rolling ? 'หยุด' : 'เล่น'}
            data-keys="Space"
            disabled={!loaded}
            onClick={togglePlay}
            className={clsx(
              'face flex h-14 w-20 items-center justify-center rounded-sm transition-colors disabled:opacity-40',
              rolling ? 'bg-accent text-on-accent hover:bg-accent-high' : 'bg-key text-on-key hover:bg-key-high',
            )}
          >
            {rolling ? <Square size={19} fill="currentColor" /> : <Play size={23} fill="currentColor" className="ml-0.5" />}
          </button>
          <ClickButton size={44} />
        </div>
        <button
          type="button"
          disabled={!next}
          aria-label={next ? `เพลงถัดไป: ${next.title}` : 'จบเซตแล้ว'}
          data-tip="เพลงถัดไป"
          data-keys="PageDown"
          onClick={() => void stageStep(1)}
          className="face flex h-14 w-full max-w-80 min-w-0 items-center gap-2 justify-self-end rounded-sm bg-control px-4 text-left transition-colors hover:bg-hover disabled:opacity-60 max-sm:px-3"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{next ? next.title : 'เพลงสุดท้าย'}</span>
            <span className="block truncate text-xs text-dim tabular-nums">
              {next ? `${keyShort(next.key)} · ${next.bpm} BPM` : 'จบเซตแล้ว'}
            </span>
          </span>
          {next && <ChevronRight size={20} className="shrink-0" />}
        </button>
      </footer>
      <Modal open={listing} onClose={() => showList(false)} title={list.name}>
        <div className="flex items-center justify-between pb-1">
          {totals}
          {restart}
        </div>
        <RunList list={list} songs={songs} onPick={pick} className="-mx-2" />
      </Modal>
    </div>
  );
}
