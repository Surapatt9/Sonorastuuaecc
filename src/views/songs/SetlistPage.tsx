'use client';
import { clsx } from 'clsx';
import {
  ChevronLeft,
  Copy,
  CopyPlus,
  Ellipsis,
  GripVertical,
  ListPlus,
  MessageSquareText,
  PanelsTopLeft,
  Pencil,
  Play,
  Plus,
  Repeat2,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  createItem,
  lengthText,
  moveItem,
  setlistSeconds,
  setlistText,
  setlistTemplate,
  songSeconds,
  type Setlist,
  type SetlistItem,
  type Song,
} from '@/model/songs';
import { keyShort } from '@/model/theory';
import { savePreset } from '@/studio/presets';
import { go, routeHash } from '@/studio/route';
import { stageGo } from '@/studio/songLink';
import {
  addToSetlist,
  copySetlist,
  removeFromSetlist,
  removeSetlist,
  setItemNote,
  updateSetlist,
  useRepertoire,
  useSetlist,
  useSongMap,
} from '@/studio/songs';
import { toast } from '@/store/toasts';
import { Button, IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { copyText } from '@/ui/copy';
import { Menu, RightClick, type MenuEntry } from '@/ui/Menu';
import { Modal } from '@/ui/Overlay';
import { useSortable } from '@/ui/Sortable';
import { BandPage, BandSave, Labelled, meter, songLength, Text } from './bits';
import { OccasionField } from './dialogs';
import { Missing } from './SongPage';
import { SONG_DRAG, SongPicker } from './SongPicker';

function ItemRow({
  list,
  item,
  index,
  song,
  wide,
  sort,
}: {
  list: Setlist;
  item: SetlistItem;
  index: number;
  song: Song | undefined;
  wide: boolean;
  sort: ReturnType<typeof useSortable>;
}) {
  const name = song?.title ?? 'เพลงที่ถูกลบ';
  const set = (items: SetlistItem[]): void => updateSetlist(list.id, { items });
  const entries = (): MenuEntry[] => [
    !!song && {
      label: 'เปิดใน Studio',
      icon: <PanelsTopLeft size={15} />,
      run: () =>
        void stageGo(list.id, item.id).then((id) => {
          if (id) go({ page: 'studio', id });
        }),
    },
    !!song && { label: 'แก้ไขข้อมูลเพลง', icon: <Pencil size={15} />, run: () => go({ page: 'song', id: song.id }) },
    'sep',
    {
      label: 'เล่นอีกรอบในเซต',
      icon: <Repeat2 size={15} />,
      run: () => set([...list.items.slice(0, index + 1), createItem(item.songId), ...list.items.slice(index + 1)]),
    },
    { label: 'เลื่อนไปต้นเซต', disabled: !index, run: () => set(moveItem(list.items, index, 0)) },
    {
      label: 'เลื่อนไปท้ายเซต',
      disabled: index === list.items.length - 1,
      run: () => set(moveItem(list.items, index, list.items.length - 1)),
    },
    'sep',
    { label: 'เอาออกจากเซตลิสต์', icon: <Trash2 size={15} />, danger: true, run: () => removeFromSetlist(list.id, item.id) },
  ];
  return (
    <RightClick items={entries}>
      <li
        {...sort.row(index)}
        className={clsx(
          'grid items-center gap-x-2 border-b border-line bg-base py-2',
          wide
            ? 'grid-cols-[1.75rem_1.75rem_minmax(0,1.3fr)_3.5rem_4rem_4rem_minmax(0,1fr)_2rem]'
            : 'grid-cols-[1.75rem_1.5rem_minmax(0,1fr)_2rem]',
          sort.dragging === index ? 'cursor-grabbing rounded-sm bg-raised shadow-pop' : 'cursor-grab',
        )}
      >
        <button
          type="button"
          {...sort.handle(index, list.items.length, name)}
          className="flex h-10 cursor-grab touch-none items-center justify-center rounded-sm text-faint hover:bg-control hover:text-ink active:cursor-grabbing"
        >
          <GripVertical size={16} />
        </button>
        <span className="text-right text-sm text-dim tabular-nums">{index + 1}</span>
        <div className="min-w-0">
          {song ? (
            <a
              href={routeHash({ page: 'song', id: song.id })}
              draggable={false}
              className="block truncate text-sm font-semibold hover:underline"
            >
              {name}
            </a>
          ) : (
            <span className="block truncate text-sm text-dim">{name}</span>
          )}
          <span className="block truncate text-xs text-dim tabular-nums">
            {wide
              ? song?.artist || 'ไม่ระบุศิลปิน'
              : song
                ? `${keyShort(song.key)} · ${song.bpm} BPM · ${meter(song)} · ${songLength(song)}`
                : ''}
          </span>
        </div>
        {wide && (
          <>
            <span className="text-sm font-semibold">{song && keyShort(song.key)}</span>
            <span className="text-right text-sm tabular-nums">
              {song?.bpm}
              <span className="block text-2xs text-dim">{song && meter(song)}</span>
            </span>
            <span className="text-right text-sm tabular-nums">{song && songLength(song)}</span>
          </>
        )}
        <Text
          label={`หมายเหตุของ ${name}`}
          value={item.note}
          maxLength={400}
          placeholder="หมายเหตุสำหรับงานนี้"
          onChange={(v) => setItemNote(list.id, item.id, v)}
          className={clsx('h-8! w-full', !wide && 'order-1 col-start-3 mt-1.5')}
        />
        <Menu align="end" items={entries}>
          <IconButton label={`เมนูของ ${name}`} size={32}>
            <Ellipsis size={16} />
          </IconButton>
        </Menu>
      </li>
    </RightClick>
  );
}

function ShareText({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <Modal open={open} onClose={onClose} title="ส่งเซตลิสต์ให้วง">
      <textarea
        ref={ref}
        readOnly
        aria-label="ข้อความเซตลิสต์"
        value={text}
        rows={Math.min(16, text.split('\n').length + 1)}
        className="field h-auto! w-full resize-none py-2! text-sm!"
      />
      <Button
        look="primary"
        size="lg"
        className="mt-3 w-full"
        icon={<Copy size={16} />}
        onClick={async () => {
          if (await copyText(text)) {
            toast('success', 'คัดลอกแล้ว วางในแชตของวงได้เลย');
            onClose();
          } else {
            ref.current?.select();
            toast('info', 'เบราว์เซอร์ไม่ให้คัดลอกเอง ข้อความถูกเลือกไว้แล้ว กด Ctrl C หรือ ⌘ C');
          }
        }}
      >
        คัดลอกข้อความ
      </Button>
    </Modal>
  );
}

export function SetlistPage({ id }: { id: string }) {
  const list = useSetlist(id);
  const ready = useRepertoire((s) => !!s.setlists);
  const songs = useSongMap();
  const [box, { w }] = useSize<HTMLDivElement>();
  const [picking, pick] = useState(false);
  const [sharing, share] = useState(false);
  const [drop, setDrop] = useState<number | null>(null);
  const sort = useSortable((a, b) => {
    if (list) updateSetlist(id, { items: moveItem(list.items, a, b) });
  });
  if (!list)
    return (
      <BandPage title="เซตลิสต์">
        {ready ? (
          <Missing what="เซตลิสต์" page="setlists" label="ไปหน้าเซตลิสต์" />
        ) : (
          <div role="status" aria-label="กำลังโหลดเซตลิสต์" className="h-60 animate-pulse rounded-lg bg-panel" />
        )}
      </BandPage>
    );
  const total = setlistSeconds(list, songs);
  const unknown = list.items.filter((i) => {
    const s = songs.get(i.songId);
    return s && !songSeconds(s);
  }).length;
  const used = new Set(list.items.map((i) => i.songId));
  const add = (s: Song, at?: number): void => addToSetlist(id, [s.id], at);
  const wide = w >= 720;
  /** the gap between rows that is nearest to the pointer */
  const gapAt = (y: number): number => {
    const rows = [...(sort.list.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? [])];
    return rows.filter((r) => {
      const b = r.getBoundingClientRect();
      return b.top + b.height / 2 < y;
    }).length;
  };
  const picker = <SongPicker used={used} onAdd={(s) => add(s)} />;
  return (
    <BandPage
      title={list.name}
      aside={
        <div className="sticky top-0 flex max-h-[calc(100dvh-52px-3rem)] flex-col rounded-lg border border-line bg-panel p-4">{picker}</div>
      }
    >
      <div ref={box}>
        <div className="mb-1 flex items-center gap-3">
          <a href="#setlists" className="-ml-1 flex items-center gap-0.5 rounded-xs text-xs text-dim hover:text-ink">
            <ChevronLeft size={15} />
            เซตลิสต์
          </a>
          <BandSave />
        </div>
        <h1 className="sr-only">{list.name}</h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Text
            label="ชื่อเซตลิสต์"
            value={list.name}
            maxLength={80}
            onChange={(name) => updateSetlist(id, { name })}
            className="-ml-2 h-10! min-w-0 flex-1 basis-72 border-transparent! bg-transparent! px-2! text-2xl! font-semibold hover:border-line! focus:bg-well!"
          />
          <Button
            look="primary"
            icon={<Play size={15} fill="currentColor" />}
            disabled={!list.items.length}
            onClick={() => go({ page: 'stage', id })}
          >
            Setlist Mode
          </Button>
          <Button icon={<MessageSquareText size={16} />} disabled={!list.items.length} onClick={() => share(true)}>
            ส่งให้วง
          </Button>
          <Menu
            align="end"
            items={[
              {
                label: 'ทำสำเนาเซตลิสต์',
                icon: <CopyPlus size={15} />,
                run: () => {
                  const l = copySetlist(id);
                  if (l) go({ page: 'setlist', id: l.id });
                },
              },
              {
                label: 'บันทึกเป็น Template',
                icon: <ListPlus size={15} />,
                run: () => void savePreset('setlist', list.name, list.occasion, setlistTemplate(list)),
              },
              'sep',
              {
                label: 'ลบเซตลิสต์',
                icon: <Trash2 size={15} />,
                danger: true,
                run: () => void removeSetlist(id).then(() => go({ page: 'setlists' })),
              },
            ]}
          >
            <IconButton label="เมนูของเซตลิสต์" size={36}>
              <Ellipsis size={18} />
            </IconButton>
          </Menu>
        </div>
        <div className="mt-3 grid grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.6fr)] gap-3 max-md:grid-cols-2">
          <Labelled label="งานหรือโอกาส">
            <OccasionField
              value={list.occasion}
              onChange={(occasion) => updateSetlist(id, { occasion })}
              className="field mt-1 h-9! w-full text-sm!"
            />
          </Labelled>
          <Labelled label="วันที่">
            <input
              type="date"
              value={list.date}
              onChange={(e) => updateSetlist(id, { date: e.target.value })}
              className="field mt-1 h-9! w-full text-sm! scheme-dark"
            />
          </Labelled>
          <Labelled label="สถานที่">
            <Text
              label="สถานที่"
              value={list.venue}
              onChange={(venue) => updateSetlist(id, { venue })}
              className="mt-1 h-9! w-full text-sm!"
            />
          </Labelled>
          <Labelled label="หมายเหตุ">
            <Text
              label="หมายเหตุของเซตลิสต์"
              value={list.notes}
              maxLength={600}
              onChange={(notes) => updateSetlist(id, { notes })}
              className="mt-1 h-9! w-full text-sm!"
            />
          </Labelled>
        </div>
        <div className="mt-6 flex items-center justify-between gap-3 border-b border-line pb-2">
          <p className="text-sm tabular-nums">
            <span className="font-semibold">{list.items.length} เพลง</span>
            {total > 0 && <span className="text-dim"> · รวม {lengthText(total)}</span>}
            {unknown > 0 && <span className="text-xs text-dim"> (ยังไม่รู้ความยาว {unknown} เพลง)</span>}
          </p>
          <Button size="sm" className="h-8! lg:hidden" icon={<Plus size={15} />} onClick={() => pick(true)}>
            เพิ่มเพลงจากคลัง
          </Button>
        </div>
        <ul
          ref={sort.list as React.Ref<HTMLUListElement>}
          aria-label="ลำดับเพลง"
          className="relative min-h-40"
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(SONG_DRAG)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
            setDrop(gapAt(e.clientY));
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
          }}
          onDrop={(e) => {
            const s = songs.get(e.dataTransfer.getData(SONG_DRAG));
            const at = gapAt(e.clientY);
            setDrop(null);
            if (!s) return;
            e.preventDefault();
            add(s, at);
          }}
        >
          {list.items.map((it, i) => (
            <ItemRow key={it.id} list={list} item={it} index={i} song={songs.get(it.songId)} wide={wide} sort={sort} />
          ))}
          {!list.items.length && (
            <li
              className={clsx(
                'mt-4 flex h-36 flex-col items-center justify-center rounded-lg border border-dashed text-center text-sm text-dim',
                drop === null ? 'border-edge' : 'border-accent bg-accent-low/40 text-ink',
              )}
            >
              <span className="max-lg:hidden">ลากเพลงจากคลังทางขวามาวางที่นี่ หรือกด + ที่เพลง</span>
              <span className="lg:hidden">กด “เพิ่มเพลงจากคลัง” เพื่อเลือกเพลง</span>
            </li>
          )}
          {drop !== null && list.items.length > 0 && <DropLine list={sort.list} at={drop} />}
        </ul>
        {sort.status}
      </div>
      <Modal open={picking} onClose={() => pick(false)} title="เพิ่มเพลงในเซตลิสต์">
        {picker}
      </Modal>
      <ShareText open={sharing} text={sharing ? setlistText(list, songs) : ''} onClose={() => share(false)} />
    </BandPage>
  );
}
function DropLine({ list, at }: { list: React.RefObject<HTMLElement | null>; at: number }) {
  // measured from the rows, which have different heights once notes wrap
  const place = (el: HTMLLIElement | null): void => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? [])];
    const next = rows[at];
    const last = rows[rows.length - 1];
    if (el) el.style.top = `${next ? next.offsetTop : last ? last.offsetTop + last.offsetHeight : 0}px`;
  };
  return <li key={at} ref={place} aria-hidden className="pointer-events-none absolute inset-x-0 z-10 -mt-px h-0.5 bg-accent" />;
}
