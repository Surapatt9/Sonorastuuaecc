'use client';
import { clsx } from 'clsx';
import {
  ChevronLeft,
  CopyPlus,
  Ellipsis,
  FileUp,
  GripVertical,
  Link2,
  Link2Off,
  ListPlus,
  LoaderCircle,
  Metronome,
  PanelsTopLeft,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { transposeInterval, keyShort, usesFlats } from '@/model/theory';
import {
  createSection,
  lengthText,
  moveItem,
  parseLength,
  sectionBars,
  SECTION_NAMES,
  songTemplate,
  transposeChords,
  type SectionKind,
  type Song,
  type SongFile,
  type SongSection,
} from '@/model/songs';
import { barLength, beatsToSeconds, TIME_SIGNATURES } from '@/model/time';
import type { MusicalKey } from '@/model/types';
import { assetManager } from '@/studio/assets';
import { auditionAsset, auditionMidi, useAudition } from '@/studio/audition';
import { getEngine } from '@/studio/engine';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT } from '@/studio/importer';
import { formatBytes } from '@/studio/library';
import { applyMetronome, metronomeSetup, useClicking } from '@/studio/metronome';
import { go } from '@/studio/route';
import { purgeAssets, refreshProjects, useProjects } from '@/studio/session';
import { attachFiles, linkProject } from '@/studio/songLink';
import { copySong, findSong, removeSong, updateSong, useRepertoire, useSong } from '@/studio/songs';
import { toast } from '@/store/toasts';
import { Button, IconButton, Switch } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { NumberInput, Select } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { useSortable } from '@/ui/Sortable';
import { FileWave } from '../shared/FileList';
import { PresetShelf } from '../shared/PresetShelf';
import { ClickFields } from '../tools/MetronomeTool';
import { addedText, BandPage, BandSave, BpmField, DifficultyField, FormStrip, KeyField, kinds, Labelled, sectionName, Text } from './bits';
import { openInStudio, setlistEntries } from './SongsPage';

const Heading = ({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) => (
  <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-2">
    <h2 className="text-md font-semibold">{children}</h2>
    {action}
  </div>
);

function LengthField({ song }: { song: Song }) {
  const [text, set] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const counted = beatsToSeconds(sectionBars(song) * barLength(song.timeSignature), song.bpm);
  const commit = (): void => {
    if (text === null) return;
    const v = parseLength(text);
    setWrong(v === null);
    if (v === null) return;
    updateSong(song.id, { seconds: v });
    set(null);
  };
  return (
    <>
      <input
        aria-label="ความยาวเพลง (นาที:วินาที)"
        inputMode="numeric"
        value={text ?? (song.seconds ? lengthText(song.seconds) : '')}
        placeholder={counted ? `${lengthText(counted)} จากท่อน` : 'เช่น 3:45'}
        aria-invalid={wrong || undefined}
        onChange={(e) => set(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className={clsx('field mt-1 h-9! w-full text-sm!', wrong && 'border-rec!')}
      />
      {wrong && <span className="mt-0.5 block text-2xs text-rec-high">พิมพ์เป็น นาที:วินาที เช่น 3:45</span>}
    </>
  );
}

function Facts({ song }: { song: Song }) {
  const [follow, setFollow] = useState(true);
  const chords = song.sections.some((s) => s.chords.trim());
  const set = (patch: Partial<Song>): void => updateSong(song.id, patch);
  const setKey = (key: MusicalKey): void => {
    const by = follow ? transposeInterval(song.key, key) : 0;
    set({ key, ...(by ? { sections: song.sections.map((s) => ({ ...s, chords: transposeChords(s.chords, by, usesFlats(key)) })) } : {}) });
  };
  return (
    <section aria-label="ข้อมูลเพลง" className="flex flex-col gap-3.5">
      <div className="grid grid-cols-2 gap-3">
        <div className="text-xs text-dim">
          Key
          <KeyField value={song.key} onChange={setKey} className="mt-1 h-9! w-full">
            {chords && (
              <div className="mt-3">
                <Switch label="ย้ายคอร์ดตามคีย์ใหม่" checked={follow} onChange={setFollow} />
              </div>
            )}
          </KeyField>
        </div>
        <div className="text-xs text-dim">
          BPM
          <BpmField value={song.bpm} onChange={(bpm) => set({ bpm })} className="mt-1" />
        </div>
        <Labelled label="Time Signature">
          <Select
            label="Time Signature"
            value={`${song.timeSignature.beats}/${song.timeSignature.unit}`}
            onChange={(e) => {
              const [beats, unit] = e.target.value.split('/').map(Number);
              set({ timeSignature: { beats, unit } });
            }}
            className="mt-1 h-9! w-full text-sm! font-semibold"
          >
            {TIME_SIGNATURES.map((t) => (
              <option key={`${t.beats}/${t.unit}`}>{`${t.beats}/${t.unit}`}</option>
            ))}
          </Select>
        </Labelled>
        <Labelled label="ความยาวเพลง">
          <LengthField song={song} />
        </Labelled>
      </div>
      <div className="text-xs text-dim">
        ระดับความยาก
        <DifficultyField value={song.difficulty} onChange={(difficulty) => set({ difficulty })} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Labelled label="อัลบั้ม">
          <Text label="อัลบั้ม" value={song.album} onChange={(album) => set({ album })} className="mt-1 h-9! w-full text-sm!" />
        </Labelled>
        <Labelled label="ประเภทเพลง">
          <Text
            label="ประเภทเพลง"
            value={song.genre}
            placeholder="เช่น Pop"
            onChange={(genre) => set({ genre })}
            className="mt-1 h-9! w-full text-sm!"
          />
        </Labelled>
      </div>
      <Labelled label="หมายเหตุ">
        <Text label="หมายเหตุ" rows={3} value={song.notes} onChange={(notes) => set({ notes })} className="mt-1 w-full" />
      </Labelled>
      <p className="text-2xs text-faint">เพิ่มเมื่อ {addedText(song.addedAt)}</p>
    </section>
  );
}

function Structure({ song }: { song: Song }) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const set = (sections: SongSection[]): void => updateSong(song.id, { sections });
  const patch = (id: string, p: Partial<SongSection>): void => set(song.sections.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const sort = useSortable((a, b) => set(moveItem(song.sections, a, b)));
  const wide = w >= 620;
  const bars = sectionBars(song);
  const add = (kind: SectionKind): void => {
    // the second verse usually has the chords of the first
    const same = song.sections.findLast((s) => s.kind === kind);
    set([...song.sections, createSection(kind, same?.bars ?? 8, same?.chords ?? '')]);
  };
  const remove = (s: SongSection, i: number): void => {
    set(song.sections.filter((x) => x.id !== s.id));
    if (s.chords || s.note)
      toast('info', `ลบท่อน ${sectionName(s)} แล้ว`, {
        action: {
          label: 'เลิกทำ',
          run: () => {
            const now = findSong(song.id);
            if (now) set([...now.sections.slice(0, i), s, ...now.sections.slice(i)]);
          },
        },
      });
  };
  return (
    <section aria-label="โครงสร้างและคอร์ด" ref={box}>
      <Heading
        action={
          bars > 0 && (
            <span className="text-xs text-dim tabular-nums">
              {bars} ห้อง · {lengthText(beatsToSeconds(bars * barLength(song.timeSignature), song.bpm))}
            </span>
          )
        }
      >
        โครงสร้างและคอร์ด
      </Heading>
      {song.sections.length > 0 && <FormStrip song={song} className="mb-3 h-11" />}
      <ul ref={sort.list as React.Ref<HTMLUListElement>} className="relative">
        {song.sections.map((s, i) => (
          <li
            key={s.id}
            {...sort.row(i)}
            className={clsx(
              'grid items-center gap-x-1.5 gap-y-1.5 border-b border-line bg-base py-1.5',
              wide
                ? 'grid-cols-[1.75rem_7.5rem_7.5rem_4rem_minmax(0,1fr)_2rem]'
                : 'grid-cols-[1.75rem_minmax(0,1fr)_minmax(0,1fr)_3.5rem_2rem]',
              sort.dragging === i && 'rounded-sm bg-raised shadow-pop',
            )}
          >
            <button
              type="button"
              {...sort.handle(i, song.sections.length, sectionName(s))}
              className="flex h-9 cursor-grab touch-none items-center justify-center rounded-sm text-faint hover:bg-control hover:text-ink active:cursor-grabbing"
            >
              <GripVertical size={15} />
            </button>
            <Select
              label={`ชนิดของท่อนที่ ${i + 1}`}
              value={s.kind}
              onChange={(e) => {
                const kind = e.target.value as SectionKind;
                patch(s.id, { kind, name: !s.name || s.name === SECTION_NAMES[s.kind] ? SECTION_NAMES[kind] : s.name });
              }}
              className="h-9! text-sm!"
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {SECTION_NAMES[k]}
                </option>
              ))}
            </Select>
            <Text
              label={`ชื่อท่อนที่ ${i + 1}`}
              value={s.name === SECTION_NAMES[s.kind] ? '' : s.name}
              maxLength={30}
              placeholder="ชื่อเฉพาะ"
              onChange={(name) => patch(s.id, { name: name || SECTION_NAMES[s.kind] })}
              className="h-9! w-full text-sm!"
            />
            <span className="relative">
              <NumberInput
                label={`จำนวนห้องของท่อนที่ ${i + 1}`}
                value={s.bars}
                min={0}
                max={256}
                onCommit={(v) => patch(s.id, { bars: Math.round(v) })}
                className="field h-9! w-full pr-7! text-right text-sm! tabular-nums"
              />
              <span aria-hidden className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-2xs text-faint">
                ห้อง
              </span>
            </span>
            <div className={clsx('flex min-w-0 gap-1.5', !wide && 'order-1 col-span-full pl-[2.1rem]')}>
              <Text
                label={`คอร์ดของท่อนที่ ${i + 1}`}
                value={s.chords}
                maxLength={400}
                placeholder="คอร์ด เช่น C G Am F"
                onChange={(chords) => patch(s.id, { chords })}
                className="h-9! min-w-0 flex-[3] text-sm! font-semibold placeholder:font-normal"
              />
              <Text
                label={`หมายเหตุของท่อนที่ ${i + 1}`}
                value={s.note}
                maxLength={200}
                placeholder="หมายเหตุ"
                onChange={(note) => patch(s.id, { note })}
                className="h-9! min-w-0 flex-[2] text-xs!"
              />
            </div>
            <IconButton label={`ลบท่อน ${sectionName(s)} ที่ ${i + 1}`} size={32} onClick={() => remove(s, i)}>
              <Trash2 size={15} />
            </IconButton>
          </li>
        ))}
      </ul>
      {sort.status}
      <div role="group" aria-label="เพิ่มท่อน" className="mt-3 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs text-dim">เพิ่มท่อน</span>
        {kinds.map((k) => (
          <Button key={k} size="sm" className="h-8!" onClick={() => add(k)}>
            {SECTION_NAMES[k]}
          </Button>
        ))}
      </div>
    </section>
  );
}

function FileRow({ song, file }: { song: Song; file: SongFile }) {
  const key = `${file.kind === 'midi' ? 'midi' : 'asset'}-${file.assetId}`;
  const playing = useAudition() === key;
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (file.kind !== 'audio') return;
    void getEngine()
      .catch(() => null)
      .then(() => assetManager.load(file.assetId))
      .catch(() => setGone(true));
  }, [file.kind, file.assetId]);
  const remove = (): void => {
    updateSong(song.id, { files: song.files.filter((f) => f.id !== file.id) });
    const purge = setTimeout(() => void purgeAssets([file.assetId]), 8000);
    toast('info', `เอา “${file.name}” ออกจากเพลงนี้แล้ว`, {
      ms: 8000,
      action: {
        label: 'เลิกทำ',
        run: () => {
          clearTimeout(purge);
          const now = findSong(song.id);
          if (now) updateSong(song.id, { files: [...now.files, file] });
        },
      },
    });
  };
  return (
    <li className="flex items-center gap-2 py-1.5">
      <button
        type="button"
        aria-label={playing ? `หยุด ${file.name}` : `ฟัง ${file.name}`}
        disabled={gone}
        onClick={async () => {
          setBusy(true);
          try {
            await (file.kind === 'midi' ? auditionMidi(file.assetId) : auditionAsset(file.assetId));
          } finally {
            setBusy(false);
          }
        }}
        className={clsx(
          'flex size-9 shrink-0 items-center justify-center rounded-sm transition-colors disabled:opacity-40',
          playing ? 'bg-accent text-on-accent' : 'bg-control text-dim hover:bg-hover hover:text-ink',
        )}
      >
        {busy ? (
          <LoaderCircle size={15} className="animate-spin" />
        ) : playing ? (
          <Square size={12} fill="currentColor" />
        ) : (
          <Play size={14} fill="currentColor" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{file.name}</p>
        <p className="truncate text-2xs text-dim tabular-nums">
          {gone ? 'ไม่พบไฟล์ในเบราว์เซอร์นี้' : `${file.kind === 'midi' ? 'MIDI' : 'เสียงอ้างอิง'} · ${formatBytes(file.bytes)}`}
        </p>
        {file.kind === 'audio' && !gone && <FileWave id={file.assetId} className="mt-1 h-8" />}
      </div>
      <IconButton label={`เอา ${file.name} ออก`} size={30} onClick={remove}>
        <Trash2 size={15} />
      </IconButton>
    </li>
  );
}
function Files({ song }: { song: Song }) {
  const [busy, setBusy] = useState(false);
  const add = async (files: File[]): Promise<void> => {
    if (!files.length) return;
    setBusy(true);
    try {
      await attachFiles(song.id, files);
    } finally {
      setBusy(false);
    }
  };
  const audio = song.files.filter((f) => f.kind === 'audio');
  const midi = song.files.filter((f) => f.kind === 'midi');
  return (
    <section
      aria-label="ไฟล์ของเพลง"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        void add([...e.dataTransfer.files]);
      }}
    >
      <Heading
        action={
          <span className="flex gap-1.5">
            <Button size="sm" busy={busy} icon={<FileUp size={14} />} onClick={() => void pickFiles(AUDIO_ACCEPT).then(add)}>
              เสียงอ้างอิง
            </Button>
            <Button size="sm" busy={busy} icon={<FileUp size={14} />} onClick={() => void pickFiles('.mid,.midi,audio/midi').then(add)}>
              MIDI
            </Button>
          </span>
        }
      >
        ไฟล์ของเพลง
      </Heading>
      {song.files.length ? (
        <ul className="divide-y divide-line">
          {[...audio, ...midi].map((f) => (
            <FileRow key={f.id} song={song} file={f} />
          ))}
        </ul>
      ) : (
        <p className="text-xs text-dim">แนบเสียงอ้างอิงหรือไฟล์ MIDI ได้ เมื่อเปิดเพลงใน Studio ไฟล์จะถูกวางเป็นแทร็กให้</p>
      )}
    </section>
  );
}

function SongClick({ song }: { song: Song }) {
  const on = useClicking();
  const try_ = async (): Promise<void> => {
    const e = await getEngine();
    await e.resume();
    if (e.click.running) {
      e.click.stop();
      return;
    }
    if (e.transport.rolling) e.transport.stop();
    if (song.metronome) applyMetronome(song.metronome);
    e.click.start(song.bpm, song.timeSignature);
  };
  return (
    <section aria-label="Metronome ของเพลง">
      <Heading
        action={
          <Button size="sm" icon={on ? <Square size={12} fill="currentColor" /> : <Metronome size={14} />} onClick={() => void try_()}>
            {on ? 'หยุดเคาะ' : `ฟังที่ ${song.bpm} BPM`}
          </Button>
        }
      >
        Metronome
      </Heading>
      <Switch
        label="ใช้การตั้งค่าเฉพาะเพลงนี้"
        hint="โหลดพร้อมเพลงทุกครั้งที่เปิดจากเซตลิสต์หรือคลังเพลง"
        checked={!!song.metronome}
        onChange={(v) => updateSong(song.id, { metronome: v ? metronomeSetup() : undefined })}
      />
      {song.metronome && (
        <div className="mt-3">
          <ClickFields
            value={song.metronome}
            onChange={(patch) => {
              const next = { ...song.metronome!, ...patch };
              updateSong(song.id, { metronome: next });
              applyMetronome(next);
            }}
          />
        </div>
      )}
    </section>
  );
}

function ProjectOf({ song }: { song: Song }) {
  const list = useProjects((s) => s.list);
  useEffect(() => {
    void refreshProjects();
  }, []);
  const p = list?.find((x) => x.id === song.projectId);
  const others = (list ?? []).filter((x) => x.id !== song.projectId);
  return (
    <section aria-label="โปรเจกต์ใน Studio">
      <Heading>โปรเจกต์ใน Studio</Heading>
      <p className="text-xs text-dim">
        {p ? (
          <>
            เชื่อมกับ <span className="font-semibold text-ink">{p.name}</span> ({p.tracks.length} แทร็ก) เปิดเมื่อไรก็อยู่ในสภาพที่บันทึกไว้ล่าสุด
          </>
        ) : (
          'ยังไม่มีโปรเจกต์ เปิดใน Studio ครั้งแรกระบบจะสร้างให้ตาม BPM คีย์ และท่อนของเพลงนี้'
        )}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {others.length > 0 && (
          <Menu
            items={() =>
              others
                .slice(0, 20)
                .map((x) => ({ label: x.name, note: `${x.bpm} BPM · ${keyShort(x.key)}`, run: () => void linkProject(song.id, x.id) }))
            }
          >
            <Button size="sm" icon={<Link2 size={14} />}>
              {p ? 'เปลี่ยนโปรเจกต์' : 'เลือกโปรเจกต์ที่มีอยู่'}
            </Button>
          </Menu>
        )}
        {p && (
          <Button size="sm" look="quiet" icon={<Link2Off size={14} />} onClick={() => void linkProject(song.id, null)}>
            เลิกเชื่อม
          </Button>
        )}
      </div>
    </section>
  );
}

export function Missing({ what, page, label }: { what: string; page: 'songs' | 'setlists'; label: string }) {
  return (
    <div className="py-24 text-center">
      <h1 className="text-xl font-semibold">ไม่พบ{what}นี้</h1>
      <p className="mt-1 text-sm text-dim">อาจถูกลบไปแล้ว หรือสร้างไว้ในเบราว์เซอร์อื่น</p>
      <Button look="primary" className="mt-4" onClick={() => go({ page })}>
        {label}
      </Button>
    </div>
  );
}

export function SongPage({ id }: { id: string }) {
  const song = useSong(id);
  const ready = useRepertoire((s) => !!s.songs);
  const [busy, setBusy] = useState(false);
  if (!song)
    return (
      <BandPage title="คลังเพลง">
        {ready ? (
          <Missing what="เพลง" page="songs" label="ไปคลังเพลง" />
        ) : (
          <div role="status" aria-label="กำลังโหลดเพลง" className="h-60 animate-pulse rounded-lg bg-panel" />
        )}
      </BandPage>
    );
  return (
    <BandPage title={song.title}>
      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-80">
          <div className="mb-1 flex items-center gap-3">
            <a href="#songs" className="-ml-1 flex items-center gap-0.5 rounded-xs text-xs text-dim hover:text-ink">
              <ChevronLeft size={15} />
              คลังเพลง
            </a>
            <BandSave />
          </div>
          <h1 className="sr-only">{song.title}</h1>
          <Text
            label="ชื่อเพลง"
            value={song.title}
            placeholder="ชื่อเพลง"
            onChange={(title) => updateSong(id, { title })}
            className="-ml-2 h-10! w-full border-transparent! bg-transparent! px-2! text-2xl! font-semibold hover:border-line! focus:bg-well!"
          />
          <Text
            label="ศิลปิน"
            value={song.artist}
            placeholder="ศิลปิน"
            onChange={(artist) => updateSong(id, { artist })}
            className="-ml-2 h-8! w-full border-transparent! bg-transparent! px-2! text-sm! text-dim! hover:border-line! focus:bg-well!"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button
            look="primary"
            icon={<PanelsTopLeft size={16} />}
            busy={busy}
            onClick={async () => {
              setBusy(true);
              await openInStudio(id);
              setBusy(false);
            }}
          >
            เปิดใน Studio
          </Button>
          <Menu align="end" items={() => setlistEntries(song)}>
            <Button icon={<ListPlus size={16} />}>เซตลิสต์</Button>
          </Menu>
          <Menu
            align="end"
            items={[
              {
                label: 'ทำสำเนาเพลง',
                icon: <CopyPlus size={15} />,
                run: () =>
                  void copySong(id).then((s) => {
                    if (s) go({ page: 'song', id: s.id });
                  }),
              },
              'sep',
              {
                label: 'ลบจากคลัง',
                icon: <Trash2 size={15} />,
                danger: true,
                run: () => void removeSong(id).then(() => go({ page: 'songs' })),
              },
            ]}
          >
            <IconButton label="เมนูของเพลง" size={36}>
              <Ellipsis size={18} />
            </IconButton>
          </Menu>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_21rem] gap-x-10 gap-y-8 max-lg:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-8">
          <Structure song={song} />
          <section aria-label="หมายเหตุการเล่น">
            <Heading>หมายเหตุการเล่น</Heading>
            <Text
              label="หมายเหตุการเล่น"
              rows={4}
              value={song.playNotes}
              placeholder="ใครขึ้นก่อน ใช้เสียงอะไร จบอย่างไร"
              onChange={(playNotes) => updateSong(id, { playNotes })}
              className="w-full"
            />
          </section>
          <Files song={song} />
        </div>
        <div className="flex min-w-0 flex-col gap-7 max-lg:order-first max-lg:grid max-lg:grid-cols-2 max-md:grid-cols-1">
          <Facts song={song} />
          <SongClick song={song} />
          <ProjectOf song={song} />
          <PresetShelf
            kind="song"
            title="Song Template ของฉัน"
            name={song.title}
            current={() => songTemplate(song)}
            detail={(p) => `${p.data.sections.length} ท่อน`}
            onLoad={(p) => {
              const before = song;
              const t = structuredClone(p.data);
              updateSong(id, { ...t, sections: t.sections.map((s) => createSectionFrom(s)) });
              toast('success', `ใช้โครงสร้างของ “${p.name}” แล้ว`, {
                action: { label: 'เลิกทำ', run: () => updateSong(id, { metronome: undefined, ...before }) },
              });
            }}
            empty="บันทึกโครงสร้าง คอร์ด และจังหวะของเพลงนี้ไว้เริ่มเพลงใหม่ครั้งหน้า"
          />
        </div>
      </div>
    </BandPage>
  );
}
const createSectionFrom = (s: SongSection): SongSection => ({ ...createSection(s.kind, s.bars, s.chords), name: s.name, note: s.note });
