'use client';
import { clsx } from 'clsx';
import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  Ellipsis,
  FolderPlus,
  ListPlus,
  Music,
  PanelsTopLeft,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { matchesSong, songSeconds, type Song } from '@/model/songs';
import { keyName, keyShort } from '@/model/theory';
import { go, routeHash } from '@/studio/route';
import { useProjects } from '@/studio/session';
import { openSong, songFromProject } from '@/studio/songLink';
import { addSetlist, addToSetlist, copySong, findSetlist, removeSong, useRepertoire } from '@/studio/songs';
import { toast } from '@/store/toasts';
import { Button, IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Select } from '@/ui/Fields';
import { Menu, RightClick, type MenuEntry } from '@/ui/Menu';
import { addedText, BandPage, Difficulty, meter, songFacts, songLength } from './bits';
import { NewSongDialog } from './dialogs';

export async function openInStudio(songId: string): Promise<void> {
  const id = await openSong(songId);
  if (id) go({ page: 'studio', id });
}
/** entries for putting a song into one of the setlists, or into a new one */
export const setlistEntries = (song: Song): MenuEntry[] => {
  const all = [...(useRepertoire.getState().setlists ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  return [
    ...all.slice(0, 15).map((l) => ({
      label: l.name,
      note: `${l.items.length} เพลง`,
      run: () => {
        addToSetlist(l.id, [song.id]);
        toast('success', `เพิ่ม “${song.title}” ใน “${findSetlist(l.id)?.name}” แล้ว`, {
          action: { label: 'ดูเซตลิสต์', run: () => go({ page: 'setlist', id: l.id }) },
        });
      },
    })),
    all.length > 0 && 'sep',
    {
      label: 'เซตลิสต์ใหม่',
      icon: <Plus size={15} />,
      run: () =>
        void addSetlist().then((l) => {
          addToSetlist(l.id, [song.id]);
          go({ page: 'setlist', id: l.id });
        }),
    },
  ];
};
const items = (s: Song): MenuEntry[] => [
  { label: 'เปิดใน Studio', icon: <PanelsTopLeft size={15} />, run: () => void openInStudio(s.id) },
  { label: 'ดูและแก้ไขข้อมูล', icon: <Pencil size={15} />, run: () => go({ page: 'song', id: s.id }) },
  { label: 'เพิ่มในเซตลิสต์', icon: <ListPlus size={15} />, items: setlistEntries(s) },
  { label: 'ทำสำเนา', icon: <CopyPlus size={15} />, run: () => void copySong(s.id) },
  'sep',
  { label: 'ลบจากคลัง', icon: <Trash2 size={15} />, danger: true, run: () => void removeSong(s.id) },
];

type Sort = 'title' | 'album' | 'genre' | 'key' | 'bpm' | 'seconds' | 'difficulty' | 'addedAt';
const COLUMNS: { id: Sort; label: string; className?: string; right?: boolean }[] = [
  { id: 'title', label: 'ชื่อเพลง' },
  { id: 'album', label: 'อัลบั้ม', className: 'w-[13%]' },
  { id: 'genre', label: 'ประเภท', className: 'w-[11%]' },
  { id: 'key', label: 'Key', className: 'w-16' },
  { id: 'bpm', label: 'BPM', className: 'w-20', right: true },
  { id: 'seconds', label: 'ความยาว', className: 'w-24', right: true },
  { id: 'difficulty', label: 'ความยาก', className: 'w-24' },
  { id: 'addedAt', label: 'เพิ่มเมื่อ', className: 'w-28', right: true },
];
const value = (s: Song, k: Sort): string | number =>
  k === 'key' ? s.key.tonic * 2 + Number(s.key.mode === 'minor') : k === 'seconds' ? songSeconds(s) : k === 'title' ? s.title : s[k];
function sorted(list: Song[], by: Sort, up: boolean): Song[] {
  const c = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });
  return [...list].sort((a, b) => {
    const [x, y] = [value(a, by), value(b, by)];
    const d = typeof x === 'number' && typeof y === 'number' ? x - y : c.compare(String(x), String(y));
    return (up ? d : -d) || c.compare(a.title, b.title);
  });
}

function Title({ song }: { song: Song }) {
  return (
    <a
      href={routeHash({ page: 'song', id: song.id })}
      className="block truncate text-sm font-semibold outline-none after:absolute after:inset-0 after:z-1 focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
    >
      {song.title}
    </a>
  );
}
const More = ({ song }: { song: Song }) => (
  <Menu align="end" items={() => items(song)}>
    <IconButton label={`เมนูของ ${song.title}`} size={32} className="relative z-2">
      <Ellipsis size={17} />
    </IconButton>
  </Menu>
);

export function SongsPage() {
  const songs = useRepertoire((s) => s.songs);
  const projects = useProjects((s) => s.list);
  const [box, { w }] = useSize<HTMLDivElement>();
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [key, setKey] = useState('');
  const [sort, setSort] = useState<{ by: Sort; up: boolean }>({ by: 'title', up: true });
  const [creating, create] = useState(false);
  const all = useMemo(() => songs ?? [], [songs]);
  const shown = useMemo(
    () =>
      sorted(
        all.filter(
          (s) => (!query.trim() || matchesSong(s, query.trim())) && (!genre || s.genre === genre) && (!key || keyShort(s.key) === key),
        ),
        sort.by,
        sort.up,
      ),
    [all, query, genre, key, sort],
  );
  const genres = [...new Set(all.map((s) => s.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
  const keys = [...new Map(all.map((s) => [keyShort(s.key), keyName(s.key)]))].sort((a, b) => a[0].localeCompare(b[0]));
  const free = (projects ?? []).filter((p) => !all.some((s) => s.projectId === p.id));
  const table = w >= 760;
  const fromProjects = free.length > 0 && (
    <Menu
      align="end"
      items={() => [
        { heading: 'ใช้ชื่อ BPM คีย์ และท่อนจากโปรเจกต์' },
        ...free.slice(0, 20).map((p) => ({
          label: p.name,
          note: `${p.bpm} BPM · ${keyShort(p.key)}`,
          run: () =>
            void songFromProject(p.id).then((s) => {
              if (s) go({ page: 'song', id: s.id });
            }),
        })),
      ]}
    >
      <Button icon={<FolderPlus size={16} />}>
        <span className="max-sm:sr-only">เพิ่ม</span>จากโปรเจกต์
      </Button>
    </Menu>
  );
  return (
    <BandPage title="คลังเพลง">
      <div ref={box}>
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="mr-auto text-xl font-semibold">
            คลังเพลง <span className="text-sm font-normal text-dim tabular-nums">{all.length > 0 && `${all.length} เพลง`}</span>
          </h1>
          {all.length > 0 && fromProjects}
          {all.length > 0 && (
            <Button look="primary" icon={<Plus size={17} />} onClick={() => create(true)}>
              เพิ่มเพลง
            </Button>
          )}
        </div>
        {!songs ? (
          <div role="status" aria-label="กำลังโหลดคลังเพลง" className="h-60 animate-pulse rounded-lg bg-panel" />
        ) : !all.length ? (
          <section className="rounded-lg border border-line bg-panel p-7 max-sm:p-5">
            <Music size={26} className="text-accent" />
            <h2 className="mt-3 text-lg font-semibold">เก็บเพลงของวงไว้ที่เดียว</h2>
            <p className="mt-1 max-w-prose text-sm text-dim">
              แต่ละเพลงมีคีย์ BPM โครงสร้างท่อน คอร์ด หมายเหตุ ไฟล์เสียงอ้างอิงและ MIDI เปิดเพลงเมื่อไร Studio กับ Metronome จะตั้งค่าตามให้เอง
              แล้วนำไปเรียงเป็นเซตลิสต์ได้
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button look="primary" icon={<Plus size={17} />} onClick={() => create(true)}>
                เพิ่มเพลงแรก
              </Button>
              {fromProjects}
            </div>
          </section>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-2">
              <label className="relative min-w-0 flex-1 basis-60">
                <Search size={15} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ค้นหาชื่อเพลง ศิลปิน อัลบั้ม หรือประเภท"
                  aria-label="ค้นหาเพลงในคลัง"
                  className="field h-9! w-full pl-8!"
                />
              </label>
              {genres.length > 0 && (
                <Select label="ประเภทเพลง" value={genre} onChange={(e) => setGenre(e.target.value)} className="h-9! w-36">
                  <option value="">ทุกประเภท</option>
                  {genres.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </Select>
              )}
              {keys.length > 1 && (
                <Select label="คีย์" value={key} onChange={(e) => setKey(e.target.value)} className="h-9! w-28">
                  <option value="">ทุกคีย์</option>
                  {keys.map(([short, name]) => (
                    <option key={short} value={short}>
                      {name}
                    </option>
                  ))}
                </Select>
              )}
              {!table && (
                <Select
                  label="เรียงตาม"
                  value={sort.by}
                  onChange={(e) => setSort({ by: e.target.value as Sort, up: e.target.value !== 'addedAt' })}
                  className="h-9! w-32"
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            {!shown.length ? (
              <div className="py-12 text-center text-sm text-dim">
                <p>ไม่พบเพลงที่ตรงกับที่ค้นหา</p>
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setQuery('');
                    setGenre('');
                    setKey('');
                  }}
                >
                  ล้างการค้นหา
                </Button>
              </div>
            ) : table ? (
              <table className="w-full table-fixed border-y border-line text-sm">
                <thead>
                  <tr className="border-b border-line">
                    {COLUMNS.map((c) => (
                      <th
                        key={c.id}
                        scope="col"
                        aria-sort={sort.by === c.id ? (sort.up ? 'ascending' : 'descending') : undefined}
                        className={clsx('h-9 px-2 text-left font-normal', c.className, c.right && 'text-right')}
                      >
                        <button
                          type="button"
                          onClick={() => setSort({ by: c.id, up: sort.by === c.id ? !sort.up : c.id !== 'addedAt' })}
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-xs text-xs hover:text-ink',
                            sort.by === c.id ? 'font-semibold text-ink' : 'text-dim',
                          )}
                        >
                          {c.label}
                          {sort.by === c.id && (sort.up ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                        </button>
                      </th>
                    ))}
                    <th className="w-11">
                      <span className="sr-only">เมนู</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.map((s) => (
                    <RightClick key={s.id} items={() => items(s)}>
                      <tr className="row-hover relative">
                        <td className="px-2 py-2">
                          <Title song={s} />
                          <span className="block truncate text-xs text-dim">{s.artist || 'ไม่ระบุศิลปิน'}</span>
                        </td>
                        <td className="truncate px-2 text-xs text-dim">{s.album || '–'}</td>
                        <td className="truncate px-2 text-xs text-dim">{s.genre || '–'}</td>
                        <td className="px-2 font-semibold">{keyShort(s.key)}</td>
                        <td className="px-2 text-right tabular-nums">
                          {s.bpm}
                          <span className="block text-2xs text-dim">{meter(s)}</span>
                        </td>
                        <td className="px-2 text-right tabular-nums">{songLength(s)}</td>
                        <td className="px-2">
                          <Difficulty value={s.difficulty} />
                        </td>
                        <td className="px-2 text-right text-xs text-dim tabular-nums">{addedText(s.addedAt)}</td>
                        <td className="pr-1 text-right">
                          <More song={s} />
                        </td>
                      </tr>
                    </RightClick>
                  ))}
                </tbody>
              </table>
            ) : (
              <ul className="divide-y divide-line border-y border-line">
                {shown.map((s) => (
                  <li key={s.id} className="row-hover relative flex items-center gap-3 py-2 pl-2">
                    <div className="min-w-0 flex-1">
                      <Title song={s} />
                      <span className="block truncate text-xs text-dim">{s.artist || 'ไม่ระบุศิลปิน'}</span>
                      <span className="block truncate text-xs text-dim tabular-nums">{songFacts(s)}</span>
                    </div>
                    <More song={s} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <NewSongDialog
        open={creating}
        title={query.trim() && !shown.length ? query.trim() : ''}
        onClose={() => create(false)}
        onDone={(s) => {
          create(false);
          go({ page: 'song', id: s.id });
        }}
      />
    </BandPage>
  );
}
