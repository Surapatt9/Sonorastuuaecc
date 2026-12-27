'use client';
import { ChevronLeft, ChevronRight, ListOrdered, Pencil, Play } from 'lucide-react';
import { useEffect } from 'react';
import { lengthText, setlistSeconds, type SetlistItem } from '@/model/songs';
import { keyShort } from '@/model/theory';
import { go, pageNow } from '@/studio/route';
import { stageGo, useStage } from '@/studio/songLink';
import { loadRepertoire, setItemNote, useRepertoire, useSongMap } from '@/studio/songs';
import { Button, IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { songFacts, Text, sectionName } from '../songs/bits';
import { Chords, RunList, useCurrent } from '../songs/Run';

/** choose a song and carry on where you are: the studio changes to its project, a tool plays into it */
async function pick(list: string, item: SetlistItem): Promise<void> {
  const id = await stageGo(list, item.id);
  if (id && pageNow() === 'studio') go({ page: 'studio', id });
}

/** the setlist beside the song that is being worked on */
export function SetlistTool() {
  const lists = useRepertoire((s) => s.setlists);
  const chosen = useStage((s) => s.list);
  const songs = useSongMap();
  useEffect(() => {
    void loadRepertoire();
  }, []);
  const sorted = [...(lists ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const list = sorted.find((l) => l.id === chosen) ?? sorted[0];
  const { index, item } = useCurrent(list);
  const song = item && songs.get(item.songId);
  if (!lists) return <div role="status" aria-label="กำลังโหลดเซตลิสต์" className="min-h-0 flex-1 bg-base" />;
  if (!list)
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-base p-5 text-center">
        <ListOrdered size={24} className="text-accent" />
        <p className="text-sm text-dim">ยังไม่มีเซตลิสต์ สร้างแล้วเลือกเพลงจากที่นี่ได้ Studio จะเปลี่ยนโปรเจกต์ให้</p>
        <Button look="primary" onClick={() => go({ page: 'setlists' })}>
          สร้างเซตลิสต์
        </Button>
      </div>
    );
  const step = (d: number): void => {
    const next = list.items[index + d];
    if (next) void pick(list.id, next);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-base">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line p-2">
        <Select
          label="เซตลิสต์"
          value={list.id}
          onChange={(e) => useStage.setState({ list: e.target.value, item: null, played: [] })}
          className="min-w-0 flex-1 text-sm! font-semibold"
        >
          {sorted.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>
        <IconButton label="แก้ไขเซตลิสต์นี้" size={32} onClick={() => go({ page: 'setlist', id: list.id })}>
          <Pencil size={15} />
        </IconButton>
        <IconButton label="เล่นใน Setlist Mode" size={32} disabled={!list.items.length} onClick={() => go({ page: 'stage', id: list.id })}>
          <Play size={15} fill="currentColor" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {list.items.length ? (
          <RunList list={list} songs={songs} onPick={(i) => void pick(list.id, i)} />
        ) : (
          <p className="p-4 text-center text-xs text-dim">เซตนี้ยังไม่มีเพลง</p>
        )}
        <p className="px-2 py-1.5 text-2xs text-faint tabular-nums">
          {list.items.length} เพลง · รวม {lengthText(setlistSeconds(list, songs))}
        </p>
        {song && item && (
          <section aria-label="เพลงปัจจุบัน" className="mx-2 mt-1 border-t border-line pt-3 pb-2">
            <h3 className="text-sm font-semibold">{song.title}</h3>
            <p className="text-xs text-dim tabular-nums">{songFacts(song)}</p>
            <ul className="mt-2 flex flex-col gap-1.5">
              {song.sections.map((s) => (
                <li key={s.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-2 text-sm">
                  <span className="truncate text-xs leading-[1.6] text-dim">
                    {sectionName(s)} <span className="tabular-nums">{s.bars}</span>
                  </span>
                  <Chords text={s.chords} />
                </li>
              ))}
            </ul>
            {song.playNotes && <p className="mt-2 text-xs whitespace-pre-wrap">{song.playNotes}</p>}
            <Text
              key={item.id}
              label="หมายเหตุระหว่างซ้อม"
              rows={2}
              value={item.note}
              placeholder="หมายเหตุระหว่างซ้อม"
              onChange={(v) => setItemNote(list.id, item.id, v)}
              className="mt-2 w-full"
            />
          </section>
        )}
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-line p-2">
        <Button icon={<ChevronLeft size={16} />} disabled={index <= 0} onClick={() => step(-1)}>
          ก่อนหน้า
        </Button>
        <Button disabled={index + 1 >= list.items.length} onClick={() => step(1)} className="min-w-0 shrink!">
          <span className="truncate">{index < 0 ? 'เริ่มเพลงแรก' : songTitle(songs.get(list.items[index + 1]?.songId ?? ''))}</span>
          <ChevronRight size={16} />
        </Button>
      </div>
    </div>
  );
}
const songTitle = (s: { title: string; key: Parameters<typeof keyShort>[0] } | undefined): string =>
  s ? `${s.title} (${keyShort(s.key)})` : 'จบเซตแล้ว';
