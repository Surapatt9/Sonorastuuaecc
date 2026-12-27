'use client';
import { CopyPlus, Ellipsis, ListOrdered, ListPlus, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { lengthText, OCCASIONS, setlistFromTemplate, setlistSeconds, setlistTemplate, type Setlist, type Song } from '@/model/songs';
import { loadPresets, savePreset, useUserPresets } from '@/studio/presets';
import { go, routeHash } from '@/studio/route';
import { addSetlist, copySetlist, removeSetlist, useRepertoire, useSongMap } from '@/studio/songs';
import { Button, IconButton } from '@/ui/Button';
import { Menu, RightClick, type MenuEntry } from '@/ui/Menu';
import { Modal } from '@/ui/Overlay';
import { categoriesOf, UserPresetRow } from '../shared/PresetShelf';
import { BandPage, dateText } from './bits';
import { NewSetlistForm } from './dialogs';

const items = (l: Setlist): MenuEntry[] => [
  { label: 'เล่นใน Setlist Mode', icon: <Play size={15} />, disabled: !l.items.length, run: () => go({ page: 'stage', id: l.id }) },
  { label: 'แก้ไข', icon: <Pencil size={15} />, run: () => go({ page: 'setlist', id: l.id }) },
  { label: 'ทำสำเนา', icon: <CopyPlus size={15} />, run: () => void copySetlist(l.id) },
  {
    label: 'บันทึกเป็น Template',
    icon: <ListPlus size={15} />,
    run: () => void savePreset('setlist', l.name, l.occasion, setlistTemplate(l)),
  },
  'sep',
  { label: 'ลบเซตลิสต์', icon: <Trash2 size={15} />, danger: true, run: () => void removeSetlist(l.id) },
];
function Row({ l, songs }: { l: Setlist; songs: Map<string, Song> }) {
  const titles = l.items.map((i) => songs.get(i.songId)?.title).filter(Boolean);
  const seconds = setlistSeconds(l, songs);
  return (
    <RightClick items={() => items(l)}>
      <li className="row-hover relative flex items-center gap-4 px-3 py-3 max-sm:gap-2 max-sm:px-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-md font-semibold">
            <a
              href={routeHash({ page: 'setlist', id: l.id })}
              className="block truncate outline-none after:absolute after:inset-0 after:z-1 focus-visible:after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
            >
              {l.name}
            </a>
          </h3>
          <p className="truncate text-xs text-dim">{titles.length ? titles.join(', ') : 'ยังไม่มีเพลง'}</p>
          {(l.date || l.venue) && <p className="truncate text-xs text-dim">{[dateText(l.date), l.venue].filter(Boolean).join(' · ')}</p>}
        </div>
        <p className="shrink-0 text-right text-sm tabular-nums">
          {l.items.length} เพลง
          <span className="block text-xs text-dim">{seconds ? lengthText(seconds) : '–'}</span>
        </p>
        <Button
          icon={<Play size={14} fill="currentColor" />}
          disabled={!l.items.length}
          aria-label={`เล่น ${l.name}`}
          className="relative z-2 max-sm:px-2.5!"
          onClick={() => go({ page: 'stage', id: l.id })}
        >
          <span className="max-sm:hidden">เล่น</span>
        </Button>
        <Menu align="end" items={() => items(l)}>
          <IconButton label={`เมนูของ ${l.name}`} size={32} className="relative z-2">
            <Ellipsis size={17} />
          </IconButton>
        </Menu>
      </li>
    </RightClick>
  );
}

function Templates() {
  const mine = useUserPresets('setlist');
  useEffect(() => {
    void loadPresets();
  }, []);
  if (!mine.length) return null;
  return (
    <section aria-label="Setlist Template" className="mt-6 rounded-lg border border-line bg-panel p-5 max-sm:p-4">
      <h2 className="text-sm font-semibold">Setlist Template ของฉัน</h2>
      <p className="mb-2 text-xs text-dim">กดเพื่อสร้างเซตลิสต์ใหม่จาก Template</p>
      <ul className="-mx-1">
        {mine.map((p) => (
          <UserPresetRow
            key={p.id}
            p={p}
            categories={categoriesOf(mine)}
            detail={`${p.data.items.length} เพลง`}
            onLoad={(x) =>
              void addSetlist(setlistFromTemplate(structuredClone(x.data), x.name)).then((l) => go({ page: 'setlist', id: l.id }))
            }
          />
        ))}
      </ul>
    </section>
  );
}

export function SetlistsPage() {
  const list = useRepertoire((s) => s.setlists);
  const songs = useSongMap();
  const [creating, create] = useState(false);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const by = new Map<string, Setlist[]>();
    const hit = (l: Setlist): boolean =>
      !q ||
      `${l.name} ${l.occasion} ${l.venue} ${l.items.map((i) => songs.get(i.songId)?.title ?? '').join(' ')}`
        .toLocaleLowerCase()
        .includes(q);
    for (const l of list ?? []) if (hit(l)) by.set(l.occasion, [...(by.get(l.occasion) ?? []), l]);
    const rank = (o: string): number => {
      const i = (OCCASIONS as readonly string[]).indexOf(o);
      return i < 0 ? (o ? OCCASIONS.length : 99) : i;
    };
    return [...by]
      .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0], 'th'))
      .map(([o, l]) => [o, l.sort((a, b) => b.updatedAt - a.updatedAt)] as const);
  }, [list, query, songs]);
  const done = (l: Setlist): void => {
    create(false);
    go({ page: 'setlist', id: l.id });
  };
  const empty = list?.length === 0;
  return (
    <BandPage
      title="เซตลิสต์"
      aside={
        <>
          <div className="rounded-lg border border-line bg-panel p-5">
            <NewSetlistForm titled onDone={done} />
          </div>
          <Templates />
        </>
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="mr-auto text-xl font-semibold">เซตลิสต์</h1>
        {(list?.length ?? 0) > 3 && (
          <label className="relative max-sm:order-3 max-sm:w-full">
            <Search size={15} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาเซตลิสต์หรือเพลงในเซต"
              aria-label="ค้นหาเซตลิสต์"
              className="field h-9! w-60 pl-8! max-sm:w-full"
            />
          </label>
        )}
        <Button look="primary" icon={<Plus size={17} />} className="lg:hidden" onClick={() => create(true)}>
          สร้างเซตลิสต์
        </Button>
      </div>
      {!list ? (
        <div role="status" aria-label="กำลังโหลดเซตลิสต์" className="h-60 animate-pulse rounded-lg bg-panel" />
      ) : empty ? (
        <section className="rounded-lg border border-line bg-panel p-7 max-sm:p-5">
          <ListOrdered size={26} className="text-accent" />
          <h2 className="mt-3 text-lg font-semibold">จัดลำดับเพลงสำหรับซ้อมหรือขึ้นเวที</h2>
          <p className="mt-1 max-w-prose text-sm text-dim">
            ตั้งชื่อเซตลิสต์ เลือกงานหรือโอกาส แล้วลากเพลงจากคลังมาเรียง ตอนเล่นจริง Setlist Mode จะเปิดโปรเจกต์ โหลด BPM คีย์ และ Metronome
            ของแต่ละเพลงให้เมื่อเปลี่ยนเพลง
          </p>
          <Button look="primary" className="mt-5 lg:hidden" icon={<Plus size={17} />} onClick={() => create(true)}>
            สร้างเซตลิสต์แรก
          </Button>
        </section>
      ) : groups.length ? (
        groups.map(([occasion, l]) => (
          <section key={occasion} aria-label={occasion || 'ไม่ระบุงาน'} className="mb-7">
            <h2 className="mb-1.5 text-sm font-semibold text-dim">
              {occasion || 'ไม่ระบุงาน'} <span className="font-normal tabular-nums">{l.length}</span>
            </h2>
            <ul className="divide-y divide-line border-y border-line">
              {l.map((x) => (
                <Row key={x.id} l={x} songs={songs} />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="py-12 text-center text-sm text-dim">ไม่พบเซตลิสต์ที่ตรงกับ “{query}”</p>
      )}
      <div className="lg:hidden">
        <Templates />
      </div>
      <Modal open={creating} onClose={() => create(false)} title="สร้างเซตลิสต์ใหม่">
        <NewSetlistForm onDone={done} />
      </Modal>
    </BandPage>
  );
}
