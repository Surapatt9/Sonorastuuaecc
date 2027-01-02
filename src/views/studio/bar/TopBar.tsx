'use client';
import { clsx } from 'clsx';
import {
  ChevronDown,
  ChevronLeft,
  CloudCheck,
  Ellipsis,
  CopyPlus,
  Disc3,
  FileAudio,
  FolderDown,
  FolderOpen,
  LoaderCircle,
  Music,
  Pencil,
  Save,
  Share,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import type { Project } from '@/model/types';
import { setMasterVolume } from '@/studio/actions/tracks';
import { setName } from '@/studio/actions/project';
import { pickFiles, saveProblem } from '@/studio/files';
import { IMPORT_ACCEPT, importFiles } from '@/studio/importer';
import { MOD, openExport, openMaster } from '@/studio/keys';
import { exportProjectFile } from '@/studio/projectFile';
import { useRecording } from '@/studio/recording';
import { go } from '@/studio/route';
import { duplicateProject, flushSave, saveByHand, useProjects } from '@/studio/session';
import { songFromProject } from '@/studio/songLink';
import { findSong } from '@/studio/songs';
import { endGesture, useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { Button, IconButton } from '@/ui/Button';
import { Fader } from '@/ui/Fader';
import { EditableText } from '@/ui/Fields';
import { Logo } from '@/ui/icons';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { Meter, PeakReadout } from '@/ui/Meter';
import { LibraryLink } from '../../songs/LibraryLink';
import { RecordOptions } from '../../shared/RecordOptions';
import { Clock, KeyButton, MetronomeControl, Signature, SongButton, Tempo, TransportButtons } from './Transport';

export async function saveProjectFile(id: string): Promise<void> {
  const r = await exportProjectFile(id);
  if (!r) return;
  if (r.ok) toast('success', `บันทึก ${r.name} แล้ว ไฟล์นี้มีเสียงทั้งหมดอยู่ข้างใน`);
  else {
    const problem = saveProblem(r);
    if (problem) toast('error', problem);
  }
}
export function SaveState({ short }: { short?: boolean }) {
  const save = useProject((s) => s.save);
  const volatile = useProjects((s) => s.volatile);
  if (volatile)
    return (
      <span
        data-tip="เบราว์เซอร์นี้ไม่ยอมให้เก็บข้อมูล ดาวน์โหลดไฟล์โปรเจกต์ก่อนปิดหน้า"
        className="flex items-center gap-1 text-2xs whitespace-nowrap text-warn"
      >
        <TriangleAlert size={13} />
        <span className={short ? 'sr-only' : ''}>เก็บได้ถึงปิดหน้านี้</span>
      </span>
    );
  if (save === 'error')
    return (
      <button
        type="button"
        onClick={() => void saveByHand()}
        className="flex items-center gap-1 rounded-xs text-2xs whitespace-nowrap text-rec-high hover:underline"
      >
        <TriangleAlert size={13} />
        บันทึกไม่สำเร็จ ลองใหม่
      </button>
    );
  return (
    <span role="status" className="flex items-center gap-1 text-2xs whitespace-nowrap text-faint">
      {save === 'saved' ? <CloudCheck size={14} /> : <LoaderCircle size={13} className={save === 'saving' ? 'animate-spin' : ''} />}
      <span className={short ? 'sr-only' : ''}>{save === 'saved' ? 'บันทึกแล้ว' : 'กำลังบันทึก'}</span>
    </span>
  );
}

/** the entry of a project in the song library, made from its tempo, key and markers if there is none yet */
export async function showSong(id: string): Promise<void> {
  const s = await songFromProject(id);
  if (s) go({ page: 'song', id: s.id });
}
export function projectItems(project: Project, rename: () => void): MenuEntry[] {
  const I = 15;
  return [
    { label: 'เปลี่ยนชื่อเพลง', icon: <Pencil size={I} />, run: rename },
    { label: 'บันทึกทันที', icon: <Save size={I} />, keys: `${MOD} S`, run: () => void saveByHand() },
    {
      label: 'ทำสำเนาโปรเจกต์',
      icon: <CopyPlus size={I} />,
      run: () =>
        void flushSave()
          .then(() => duplicateProject(project.id))
          .then(() => toast('success', 'ทำสำเนาแล้ว เปิดได้จากหน้าโปรเจกต์')),
    },
    {
      label: findSong(project.songId) ? 'ข้อมูลเพลงและคอร์ด' : 'เพิ่มในคลังเพลง',
      icon: <Music size={I} />,
      run: () => void showSong(project.id),
    },
    { label: 'ดาวน์โหลดไฟล์โปรเจกต์', icon: <FolderDown size={I} />, run: () => void flushSave().then(() => saveProjectFile(project.id)) },
    'sep',
    { label: 'นำเข้าไฟล์เสียงหรือ MIDI', icon: <FileAudio size={I} />, run: () => void pickFiles(IMPORT_ACCEPT).then((f) => importFiles(f)) },
    { label: 'Mastering', icon: <Disc3 size={I} />, run: openMaster },
    { label: 'ส่งออกเพลง', icon: <Share size={I} />, run: openExport },
    'sep',
    { label: 'กลับไปหน้าโปรเจกต์', icon: <FolderOpen size={I} />, run: () => go({ page: 'projects' }) },
  ];
}

export function TopBar({ project, width }: { project: Project; width: number }) {
  const [renaming, rename] = useState(false);
  const busy = useRecording((s) => s.status !== 'idle');
  const wide = width >= 1340;
  const full = width >= 1130;
  return (
    <header className="flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-panel px-2">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <button
          type="button"
          aria-label="กลับไปหน้าโปรเจกต์"
          data-tip="หน้าโปรเจกต์"
          onClick={() => go({ page: 'projects' })}
          className="flex size-9 shrink-0 items-center justify-center rounded-sm text-accent transition-colors hover:bg-control"
        >
          <Logo size={24} />
        </button>
        <div className="min-w-0">
          <div className="flex min-w-0 items-center">
            <EditableText
              value={project.name}
              onCommit={setName}
              label="ชื่อเพลง"
              editing={renaming}
              onEditing={rename}
              className="max-w-56 min-w-0 rounded-xs text-sm font-semibold"
            />
            <Menu items={() => projectItems(project, () => rename(true))}>
              <button
                type="button"
                aria-label="เมนูโปรเจกต์"
                className="ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-xs text-dim hover:bg-control hover:text-ink"
              >
                <ChevronDown size={15} />
              </button>
            </Menu>
          </div>
          <div className="flex items-center gap-2.5">
            <SaveState />
            <LibraryLink project={project} />
          </div>
        </div>
      </div>
      <TransportButtons />
      <RecordOptions />
      {/* one display for where the song is and how it goes */}
      <div className="readout flex shrink-0 items-center divide-x divide-line rounded-sm">
        <Clock project={project} small={!full} bare />
        {full ? (
          <>
            <Tempo project={project} />
            <Signature project={project} className="rounded-none!" />
            <KeyButton project={project} className="rounded-l-none" />
          </>
        ) : (
          <SongButton project={project} className="rounded-l-none" />
        )}
      </div>
      <MetronomeControl />
      {/* never narrower than what is in it: the song name gives way before anything lies over the transport */}
      <div className={clsx('flex items-center justify-end gap-2', width >= 960 && 'flex-1')}>
        {wide && (
          <div className="flex items-center gap-1.5">
            <Fader
              db={project.master.volume}
              onChange={setMasterVolume}
              onEnd={endGesture}
              label="ระดับเสียงรวม"
              className="flex h-9 w-28 items-center px-1.5"
            >
              <Meter source="master" label="มิเตอร์เสียงรวม" className="h-[9px] w-full overflow-hidden rounded-xs" />
            </Fader>
            <PeakReadout source="master" className="readout h-6 w-11 rounded-xs text-center text-2xs tabular-nums" />
          </div>
        )}
        {width >= 1520 ? (
          <Button icon={<Disc3 size={16} />} disabled={busy} data-tip="ปรับเสียงทั้งเพลงก่อนส่งออก" onClick={openMaster}>
            Mastering
          </Button>
        ) : (
          <IconButton label="Mastering" disabled={busy} onClick={openMaster}>
            <Disc3 size={18} />
          </IconButton>
        )}
        {/* on a tablet the name of the song needs the room */}
        {width >= 960 ? (
          <Button icon={<Share size={16} />} disabled={busy} onClick={openExport} className={clsx(!wide && 'px-3')}>
            ส่งออก
          </Button>
        ) : (
          <IconButton label="ส่งออก" disabled={busy} onClick={openExport}>
            <Share size={18} />
          </IconButton>
        )}
      </div>
    </header>
  );
}

/** the phone version: name, song settings and a menu; playing lives at the bottom of the screen */
export function PhoneBar({ project }: { project: Project }) {
  const [renaming, rename] = useState(false);
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-1.5">
      <IconButton label="กลับไปหน้าโปรเจกต์" size={38} onClick={() => go({ page: 'projects' })}>
        <ChevronLeft size={21} />
      </IconButton>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <EditableText
          value={project.name}
          onCommit={setName}
          label="ชื่อเพลง"
          editing={renaming}
          onEditing={rename}
          className="min-w-0 rounded-xs text-sm font-semibold"
        />
        <SaveState short />
      </div>
      <SongButton project={project} className="gap-1.5! px-2!" />
      <IconButton label="Mastering" size={38} onClick={openMaster}>
        <Disc3 size={18} />
      </IconButton>
      <Menu align="end" items={() => projectItems(project, () => rename(true))}>
        <IconButton label="เมนูโปรเจกต์" size={38}>
          <Ellipsis size={19} />
        </IconButton>
      </Menu>
    </header>
  );
}
