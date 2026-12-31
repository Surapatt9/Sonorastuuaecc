'use client';
import { clsx } from 'clsx';
import {
  CopyPlus,
  Disc3,
  Ellipsis,
  FolderDown,
  HardDrive,
  LifeBuoy,
  Music,
  Pencil,
  Play,
  Plus,
  Search,
  Share,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEMO, demoSong } from '@/library/starters';
import { createProject } from '@/model/project';
import { keyName } from '@/model/theory';
import { formatTime } from '@/model/time';
import { storage, type JournalSession, type ProjectSummary } from '@/storage';
import { summarize } from '@/storage/summary';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT, IMPORT_ACCEPT, importFiles } from '@/studio/importer';
import { formatBytes } from '@/studio/library';
import { masterFile } from '@/studio/mastering';
import { importProjectFile } from '@/studio/projectFile';
import { unfinishedRecordings } from '@/studio/recording';
import { dropRecording, restoreRecording } from '@/studio/recovery';
import { go, routeHash } from '@/studio/route';
import { deleteProject, duplicateProject, newProject, openProject, renameProject, useProjects } from '@/studio/session';
import { toast } from '@/store/toasts';
import { ago } from '@/ui/ago';
import { Button, IconButton } from '@/ui/Button';
import { EditableText } from '@/ui/Fields';
import { Menu, RightClick, type MenuEntry } from '@/ui/Menu';
import { Modal } from '@/ui/Overlay';
import { AppHeader } from '../shared/AppHeader';
import { saveProjectFile, showSong } from '../studio/bar/TopBar';
import { Arrangement } from './Arrangement';
import { NewSong } from './NewSong';

const open = (id: string): void => go({ page: 'studio', id });
export const FILES_ACCEPT = `.sonora,.zip,${IMPORT_ACCEPT}`;
/** a project file opens as it is; sounds and MIDI files start a new song */
async function openFiles(files: File[]): Promise<void> {
  if (!files.length) return;
  const own = files.filter((f) => /\.(sonora|zip)$/i.test(f.name));
  const rest = files.filter((f) => !own.includes(f));
  let id: string | null = null;
  for (const f of own)
    try {
      id = await importProjectFile(f);
    } catch (e) {
      toast(
        'error',
        (e as Error).message === 'newer version'
          ? `“${f.name}” มาจาก SONORA รุ่นใหม่กว่า โหลดหน้านี้ใหม่แล้วลองอีกครั้ง`
          : `“${f.name}” ไม่ใช่ไฟล์โปรเจกต์ของ SONORA หรือไฟล์เสียหาย`,
      );
    }
  if (rest.length) {
    id = await newProject({ name: rest[0].name.replace(/\.[a-z0-9]{2,5}$/i, '') });
    await openProject(id);
    if (!(await importFiles(rest, { trackId: null, beat: 0 }))) {
      await deleteQuietly(id);
      id = null;
    }
  }
  if (id) open(id);
}
const deleteQuietly = async (id: string): Promise<void> => {
  const { closeProject, refreshProjects } = await import('@/studio/session');
  await closeProject();
  await (await storage()).projects.remove(id);
  await refreshProjects();
};

const items = (p: ProjectSummary, rename: () => void): MenuEntry[] => [
  { label: 'เปลี่ยนชื่อ', icon: <Pencil size={15} />, run: rename },
  { label: 'ทำสำเนา', icon: <CopyPlus size={15} />, run: () => void duplicateProject(p.id) },
  { label: 'ข้อมูลเพลงในคลังเพลง', icon: <Music size={15} />, run: () => void showSong(p.id) },
  { label: 'Mastering', icon: <Disc3 size={15} />, run: () => go({ page: 'master', id: p.id }) },
  { label: 'ส่งออกเพลง', icon: <Share size={15} />, run: () => go({ page: 'export', id: p.id }) },
  { label: 'ดาวน์โหลดไฟล์โปรเจกต์', icon: <FolderDown size={15} />, run: () => void saveProjectFile(p.id) },
  'sep',
  { label: 'ลบเพลงนี้', icon: <Trash2 size={15} />, danger: true, run: () => void deleteProject(p.id) },
];
const facts = (p: ProjectSummary): string =>
  [
    `${p.bpm} BPM`,
    keyName(p.key),
    `${p.timeSignature.beats}/${p.timeSignature.unit}`,
    p.seconds ? formatTime(p.seconds, 0) : null,
    `${p.tracks.length} แทร็ก`,
  ]
    .filter(Boolean)
    .join(' · ');

function Latest({ song }: { song: ProjectSummary }) {
  const [renaming, rename] = useState(false);
  return (
    <RightClick items={() => items(song, () => rename(true))}>
      <article className="group relative overflow-hidden rounded-lg bg-panel transition-colors hover:bg-raised">
        <div className="relative h-44 bg-well p-3 max-sm:h-32">
          <Arrangement song={song} className="size-full" />
          {!song.beats && <p className="absolute inset-0 flex items-center justify-center text-sm text-faint">ยังไม่มีคลิป</p>}
        </div>
        <div className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-lg leading-snug font-semibold">
              {renaming ? (
                <EditableText
                  value={song.name}
                  onCommit={(n) => void renameProject(song.id, n)}
                  label="ชื่อเพลง"
                  editing
                  onEditing={rename}
                  className="relative z-2 w-full"
                />
              ) : (
                <a
                  href={routeHash({ page: 'studio', id: song.id })}
                  className="block truncate outline-none after:absolute after:inset-0 after:z-1 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
                >
                  {song.name}
                </a>
              )}
            </h3>
            <p className="truncate text-xs text-dim tabular-nums">{facts(song)}</p>
          </div>
          <span className="shrink-0 text-xs text-faint max-sm:hidden">{ago(song.updatedAt)}</span>
          <Button
            look="primary"
            icon={<Play size={15} fill="currentColor" />}
            tabIndex={-1}
            aria-hidden
            onClick={() => open(song.id)}
            className="relative z-2 max-sm:hidden"
          >
            ทำต่อ
          </Button>
          <Menu align="end" items={() => items(song, () => rename(true))}>
            <IconButton label={`เมนูของ ${song.name}`} size={34} className="relative z-2">
              <Ellipsis size={18} />
            </IconButton>
          </Menu>
        </div>
      </article>
    </RightClick>
  );
}
function Row({ song }: { song: ProjectSummary }) {
  const [renaming, rename] = useState(false);
  return (
    <RightClick items={() => items(song, () => rename(true))}>
      <li className="row-hover relative flex items-center gap-4 px-3 py-2.5 max-sm:gap-3 max-sm:px-2">
        <span className="block h-12 w-36 shrink-0 rounded-sm bg-well p-1 max-sm:w-20">
          <Arrangement song={song} className="size-full" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">
            {renaming ? (
              <EditableText
                value={song.name}
                onCommit={(n) => void renameProject(song.id, n)}
                label="ชื่อเพลง"
                editing
                onEditing={rename}
                className="relative z-2 w-full"
              />
            ) : (
              <a
                href={routeHash({ page: 'studio', id: song.id })}
                className="block truncate outline-none after:absolute after:inset-0 after:z-1 focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
              >
                {song.name}
              </a>
            )}
          </h3>
          <p className="truncate text-xs text-dim tabular-nums">{facts(song)}</p>
        </div>
        <span className="shrink-0 text-xs text-faint max-sm:hidden">{ago(song.updatedAt)}</span>
        <Menu align="end" items={() => items(song, () => rename(true))}>
          <IconButton label={`เมนูของ ${song.name}`} size={32} className="relative z-2">
            <Ellipsis size={17} />
          </IconButton>
        </Menu>
      </li>
    </RightClick>
  );
}

/** recordings that were cut off by a crash or a closed tab */
function Recovery() {
  const [list, set] = useState<JournalSession[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    void unfinishedRecordings().then(set);
  }, []);
  if (!list.length) return null;
  const done = (id: string): void => set((l) => l.filter((x) => x.id !== id));
  return (
    <section aria-label="เสียงที่อัดค้างไว้" className="mb-5 rounded-md bg-copper-low/60 px-4 py-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <LifeBuoy size={17} className="text-copper" />
        มีเสียงที่อัดค้างไว้ตอนหน้านี้ปิดไป
      </h2>
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {list.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 basis-48">
              แทร็ก “{s.trackName}” ในเพลง “{s.projectName}” <span className="text-dim">{ago(s.startedAt)}</span>
            </span>
            <Button
              size="sm"
              look="primary"
              busy={busy === s.id}
              onClick={async () => {
                setBusy(s.id);
                const id = await restoreRecording(s);
                setBusy(null);
                if (id) {
                  done(s.id);
                  open(id);
                }
              }}
            >
              กู้คืน
            </Button>
            <Button
              size="sm"
              look="quiet"
              disabled={busy === s.id}
              onClick={() => {
                done(s.id);
                void dropRecording(s);
              }}
            >
              ทิ้ง
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Welcome({ onDemo }: { onDemo: () => void }) {
  const [demo] = useState(() => summarize(demoSong(createProject(DEMO))));
  const steps = [
    ['ตั้งจังหวะและคีย์', 'พิมพ์ BPM หรือเคาะปุ่ม Tap แล้วเลือกคีย์ที่ร้องถนัด'],
    ['ใส่กลอง เครื่องดนตรี และเสียงร้อง', 'คลิกวางจังหวะใน Step Sequencer เขียนทำนองใน Piano Roll หรืออัดผ่านไมค์'],
    ['มิกซ์ ทำ Mastering แล้วส่งออก', 'ปรับระดับเสียง ใส่เอฟเฟกต์ ปรับเสียงทั้งเพลง แล้วดาวน์โหลดเป็น WAV, MP3 หรือ FLAC'],
  ];
  return (
    <section className="rounded-lg bg-panel p-7 max-sm:p-5">
      <h2 className="text-xl font-semibold">ยังไม่มีเพลงในเครื่องนี้</h2>
      <p className="mt-1 max-w-prose text-sm text-dim">ตั้งชื่อแล้วกดสร้างเพลงได้เลย งานจะบันทึกอัตโนมัติในเบราว์เซอร์นี้</p>
      <ol className="mt-6 grid gap-5 sm:grid-cols-3">
        {steps.map(([a, b], i) => (
          <li key={a} data-tone={(['keys', 'drums', 'pro'] as const)[i]} className="text-sm">
            <span className="flex items-start gap-2 font-semibold">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-accent-low text-xs text-accent-high tabular-nums">
                {i + 1}
              </span>
              <span className="pt-0.5">{a}</span>
            </span>
            <span className="mt-1.5 block text-xs text-dim">{b}</span>
          </li>
        ))}
      </ol>
      <div className="mt-8 border-t border-line pt-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <h3 className="text-md font-semibold">หรือเริ่มจากเพลงตัวอย่าง “{demo.name}”</h3>
            <p className="text-xs text-dim tabular-nums">{facts(demo)} แก้ได้ทุกโน้ต</p>
          </div>
          <Button icon={<Play size={14} fill="currentColor" />} onClick={onDemo}>
            เปิดเพลงตัวอย่าง
          </Button>
        </div>
        <div className="mt-4 h-40 rounded-sm bg-well p-3 max-sm:h-28">
          <Arrangement song={demo} className="size-full" />
        </div>
      </div>
    </section>
  );
}

function Usage() {
  const [u, set] = useState<{ used: number; quota: number } | null>(null);
  const list = useProjects((s) => s.list);
  useEffect(() => {
    void storage()
      .then((s) => s.usage())
      .then(set)
      .catch(() => {});
  }, [list]);
  return (
    u && (
      <p className="flex items-center gap-2 text-xs text-faint tabular-nums">
        <HardDrive size={14} />
        เก็บในเบราว์เซอร์นี้ ใช้ไป {formatBytes(u.used)}
      </p>
    )
  );
}

export function Dashboard() {
  const { list, volatile } = useProjects();
  const [creating, setCreating] = useState(false);
  const empty = list?.length === 0;
  const [query, setQuery] = useState('');
  const [over, setOver] = useState(false);
  const q = query.trim().toLowerCase();
  const shown = (list ?? []).filter((p) => p.name.toLowerCase().includes(q));
  const demo = (): void =>
    void newProject(DEMO, demoSong)
      .then(open)
      .catch(() => toast('error', 'สร้างเพลงตัวอย่างไม่สำเร็จ'));
  const pick = (): void => void pickFiles(FILES_ACCEPT).then(openFiles);
  const master = async (): Promise<void> => {
    const [file] = await pickFiles(AUDIO_ACCEPT, false);
    const id = file && (await masterFile(file));
    if (id) go({ page: 'master', id });
  };
  const [first, ...rest] = shown;
  return (
    <div
      className="flex h-dvh flex-col bg-base"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void openFiles([...e.dataTransfer.files]);
      }}
    >
      <AppHeader />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[84rem] grid-cols-[minmax(0,1fr)_23rem] gap-8 px-6 py-6 max-lg:grid-cols-1 max-sm:px-3 max-sm:py-4">
          <main className={clsx('min-w-0', empty && 'max-lg:order-2')}>
            {volatile && (
              <p className="mb-5 flex gap-2.5 rounded-md bg-control px-4 py-3 text-sm">
                <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warn" />
                เบราว์เซอร์นี้ไม่ยอมให้เว็บเก็บข้อมูล (อาจเปิดในโหมดส่วนตัว) เพลงจะหายเมื่อปิดหน้านี้ ดาวน์โหลดไฟล์โปรเจกต์เก็บไว้ก่อนปิด
              </p>
            )}
            <Recovery />
            {!list ? (
              <div aria-label="กำลังโหลดรายการเพลง" role="status" className="h-60 animate-pulse rounded-lg bg-panel" />
            ) : !list.length ? (
              <Welcome onDemo={demo} />
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <h1 className="text-xl font-semibold">{q ? 'ผลการค้นหา' : 'เพลงล่าสุด'}</h1>
                  {list.length > 5 && (
                    <label className="relative ml-auto max-sm:order-3 max-sm:w-full">
                      <Search size={15} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
                      <input
                        type="search"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="ค้นหาเพลง"
                        aria-label="ค้นหาเพลง"
                        className="field h-9! w-56 pl-8! max-sm:w-full"
                      />
                    </label>
                  )}
                  <Button look="primary" icon={<Plus size={17} />} className="shrink-0 lg:hidden" onClick={() => setCreating(true)}>
                    สร้างเพลง<span className="max-sm:hidden">ใหม่</span>
                  </Button>
                </div>
                {!shown.length && <p className="py-10 text-center text-sm text-dim">ไม่พบเพลงที่ชื่อมีคำว่า “{query}”</p>}
                {first && !q && <Latest song={first} />}
                {(q ? shown : rest).length > 0 && (
                  <ul className={clsx('divide-y divide-line border-line', q ? 'border-y' : 'mt-4 border-y')}>
                    {(q ? shown : rest).map((p) => (
                      <Row key={p.id} song={p} />
                    ))}
                  </ul>
                )}
                <div className="mt-4">
                  <Usage />
                </div>
              </>
            )}
          </main>
          <aside className={clsx(!empty && 'max-lg:hidden')}>
            <div className="rounded-lg bg-panel p-5 max-sm:p-4">
              <NewSong onOpenFile={pick} onMaster={master} onDemo={empty ? undefined : demo} />
            </div>
          </aside>
        </div>
      </div>
      <Modal open={creating} onClose={() => setCreating(false)} title="สร้างเพลงใหม่">
        <NewSong titled={false} onOpenFile={pick} onMaster={master} onDemo={demo} />
      </Modal>
      {over && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-3 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-base/85 text-lg font-semibold"
        >
          วางไฟล์เพื่อเปิดหรือเริ่มเพลงใหม่
        </div>
      )}
    </div>
  );
}
