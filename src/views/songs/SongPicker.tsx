'use client';
import { GripVertical, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { matchesSong, type Song } from '@/model/songs';
import { useRepertoire } from '@/studio/songs';
import { Button, IconButton } from '@/ui/Button';
import { songFacts } from './bits';
import { NewSongDialog } from './dialogs';

export const SONG_DRAG = 'application/x-sonora-song';

/** the song library beside a setlist: search it, then drag songs over or add them with the button */
export function SongPicker({ used, onAdd }: { used: Set<string>; onAdd: (s: Song) => void }) {
  const songs = useRepertoire((s) => s.songs);
  const [query, setQuery] = useState('');
  const [creating, create] = useState(false);
  const shown = useMemo(() => {
    const c = new Intl.Collator('th', { numeric: true });
    return (songs ?? []).filter((s) => !query.trim() || matchesSong(s, query.trim())).sort((a, b) => c.compare(a.title, b.title));
  }, [songs, query]);
  return (
    <section aria-label="คลังเพลง" className="flex min-h-0 flex-col">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-md font-semibold">คลังเพลง</h2>
        <Button size="sm" icon={<Plus size={14} />} onClick={() => create(true)}>
          เพลงใหม่
        </Button>
      </div>
      <label className="relative block">
        <Search size={15} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ค้นหาเพลงหรือศิลปิน"
          aria-label="ค้นหาเพลงในคลัง"
          className="field h-9! w-full pl-8!"
        />
      </label>
      {shown.length ? (
        <ul className="mt-2 -mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
          {shown.map((s) => (
            <li
              key={s.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(SONG_DRAG, s.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              className="row-hover group flex cursor-grab items-center gap-1.5 rounded-sm py-1.5 pr-1 active:cursor-grabbing"
            >
              <GripVertical size={14} aria-hidden className="shrink-0 text-faint max-lg:hidden" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{s.title}</span>
                <span className="block truncate text-2xs text-dim tabular-nums">
                  {[s.artist, songFacts(s)].filter(Boolean).join(' · ')}
                  {used.has(s.id) && <span className="text-accent"> · อยู่ในเซตแล้ว</span>}
                </span>
              </span>
              <IconButton label={`เพิ่ม ${s.title}`} size={32} className="bg-control/60" onClick={() => onAdd(s)}>
                <Plus size={16} />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : (
        <div className="py-6 text-center text-xs text-dim">
          <p>{songs?.length ? `ไม่พบเพลงที่ตรงกับ “${query}”` : 'คลังยังไม่มีเพลง'}</p>
          <Button size="sm" className="mt-2" icon={<Plus size={14} />} onClick={() => create(true)}>
            {query.trim() ? `เพิ่ม “${query.trim().slice(0, 24)}”` : 'เพิ่มเพลงแรก'}
          </Button>
        </div>
      )}
      <NewSongDialog
        open={creating}
        title={shown.length ? '' : query.trim()}
        onClose={() => create(false)}
        onDone={(s) => {
          create(false);
          setQuery('');
          onAdd(s);
        }}
      />
    </section>
  );
}
