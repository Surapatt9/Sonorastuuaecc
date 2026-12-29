'use client';
import { clsx } from 'clsx';
import { produce } from 'immer';
import { AudioLines, FolderOpen, ListMusic, LoaderCircle, Play, Plus, RotateCcw, Search, Square } from 'lucide-react';
import { useDeferredValue, useEffect, useState } from 'react';
import { KITS } from '@/audio/instruments/kits';
import {
  CATEGORIES,
  getPreset,
  instrumentFromPreset,
  presetsIn,
  type InstrumentCategory,
  type InstrumentPreset,
} from '@/audio/instruments/presets';
import type { InstrumentState } from '@/model/types';
import { setInstrumentState } from '@/studio/actions/tracks';
import { auditionPreset, stopAudition, useAudition } from '@/studio/audition';
import { getEngine, playSound } from '@/studio/engine';
import { addPresetTrack } from '@/studio/insert';
import { go } from '@/studio/route';
import { flushSave, newProject, openProject } from '@/studio/session';
import { retrySound, useSoundState } from '@/studio/useSound';
import { useProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { openPanel, setUi } from '@/store/ui';
import { makeSource } from '@/studio/sources';
import { Button, Segmented } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { useSize } from '@/ui/canvas';
import { CATEGORY_ICON } from '@/ui/icons';
import { usePageTone, type Tone } from '@/ui/tone';
import { AppHeader } from '../shared/AppHeader';
import { FileList } from '../shared/FileList';
import { DrumPads, PianoKeys, PlayControls } from '../shared/Keyboard';
import { GrooveList, HarmonyList, None, SampleList, searchPresets } from '../shared/SoundLists';
import { MidiStatus } from '../play/PlayBar';
import { InstrumentKnobs, PadKnobs } from '../studio/panels/InstrumentPanel';
import { touched as touchedSound } from '../tools/KeyboardTool';
import { Wheels } from '../tools/play';
import { SynthControls } from '../tools/SynthTool';

type Section = InstrumentCategory | 'patterns' | 'samples' | 'files';
const OTHER: { id: Exclude<Section, InstrumentCategory>; label: string; tone: Tone; icon: React.ReactNode }[] = [
  { id: 'patterns', label: 'จังหวะและคอร์ด', tone: 'drums', icon: <ListMusic size={17} /> },
  { id: 'samples', label: 'เสียงตัวอย่าง', tone: 'glass', icon: <AudioLines size={17} /> },
  { id: 'files', label: 'ไฟล์ของฉัน', tone: 'voice', icon: <FolderOpen size={17} /> },
];
const isInstrument = (s: Section): s is InstrumentCategory => CATEGORIES.some((c) => c.id === s);

/** every sound in one place: listen, play, shape it, and take it into a song */
export function LibraryPage() {
  const [section, setSection] = useState<Section>('keys');
  usePageTone(OTHER.find((o) => o.id === section)?.tone ?? (section as InstrumentCategory));
  const [text, setText] = useState('');
  const query = useDeferredValue(text);
  const [id, setId] = useState('grand-piano');
  const [tuned, setTuned] = useState<Record<string, InstrumentState>>({});
  const state = tuned[id] ?? instrumentFromPreset(id);
  const searching = !!query.trim() && isInstrument(section);
  const list = isInstrument(section) ? searchPresets(query, searching ? 'all' : section) : [];
  useEffect(() => {
    document.title = 'คลังเครื่องดนตรี · SONORA STUDIO';
    setUi({ typing: true });
    return () => {
      document.title = 'SONORA STUDIO';
      setUi({ typing: false });
      stopAudition();
      playSound(null);
    };
  }, []);
  // the keyboard on this page plays the chosen sound instead of a track
  useEffect(() => {
    if (isInstrument(section))
      void getEngine()
        .then(() => playSound(state))
        .catch(() => {});
  }, [state, section]);
  const nav = (s: Section, label: string, icon: React.ReactNode, tone: Tone, n?: number) => (
    <button
      key={s}
      type="button"
      data-tone={tone}
      aria-current={section === s ? 'true' : undefined}
      onClick={() => {
        setSection(s);
        setText('');
        stopAudition();
        if (isInstrument(s) && getPreset(id).category !== s) setId(presetsIn(s)[0].id);
      }}
      className={clsx(
        'flex h-9 w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors',
        section === s ? 'bg-accent-low font-semibold' : 'text-dim hover:bg-control/60 hover:text-ink',
      )}
    >
      <span className="text-accent">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {n !== undefined && <span className="text-2xs text-faint tabular-nums">{n}</span>}
    </button>
  );
  return (
    <div className="flex h-dvh flex-col bg-base">
      <AppHeader />
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav aria-label="หมวดของคลัง" className="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto bg-panel p-2.5 max-md:hidden">
          {CATEGORIES.map((c) => {
            const I = CATEGORY_ICON[c.id];
            return nav(c.id, c.label, <I size={17} />, c.id, presetsIn(c.id).length);
          })}
          <span aria-hidden className="mx-2 my-1.5 h-px bg-line" />
          {OTHER.map((o) => nav(o.id, o.label, o.icon, o.tone))}
        </nav>
        <div className="p-2 pb-0 md:hidden">
          <Select
            label="หมวดของคลัง"
            value={section}
            onChange={(e) => {
              const s = e.target.value as Section;
              setSection(s);
              setText('');
              if (isInstrument(s)) setId(presetsIn(s)[0].id);
            }}
            className="h-10! w-full text-sm!"
          >
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
            {OTHER.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>
        <main className="flex min-h-0 min-w-0 flex-1 max-md:flex-col">
          {isInstrument(section) ? (
            <>
              <div className="flex w-72 shrink-0 flex-col border-r border-line max-md:h-44 max-md:w-full max-md:border-r-0 max-md:border-b">
                <label className="relative m-2.5 mb-1.5 block shrink-0">
                  <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
                  <input
                    type="search"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                    placeholder="ค้นหาเครื่องดนตรี"
                    aria-label="ค้นหาเครื่องดนตรี"
                    className="field h-9! w-full pl-8!"
                  />
                </label>
                <ul aria-label="เสียงในหมวดนี้" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                  {list.map((p, i) => (
                    <li key={p.id}>
                      {(i === 0 || list[i - 1].group !== p.group || list[i - 1].category !== p.category) && (
                        <h3 className="px-2 pt-2.5 pb-1 text-2xs font-semibold text-faint">{p.group}</h3>
                      )}
                      <Preset p={p} on={p.id === id} onPick={() => setId(p.id)} state={tuned[p.id]} />
                    </li>
                  ))}
                  {!list.length && <None query={query} />}
                </ul>
              </div>
              <Detail
                key={id}
                preset={getPreset(id)}
                state={state}
                touched={!!tuned[id]}
                onChange={(s) =>
                  setTuned((t) => {
                    if (s) return { ...t, [id]: s };
                    const rest = { ...t };
                    delete rest[id];
                    return rest;
                  })
                }
                onPick={(next, s) => {
                  setId(next);
                  setSection(getPreset(next).category);
                  if (s) setTuned((t) => ({ ...t, [next]: s }));
                }}
              />
            </>
          ) : (
            <Lists section={section} />
          )}
        </main>
      </div>
    </div>
  );
}

function Preset({ p, on, onPick, state }: { p: InstrumentPreset; on: boolean; onPick: () => void; state?: InstrumentState }) {
  const playing = useAudition() === `preset-${p.id}`;
  const loading = useSoundState(p.id) === 'loading';
  return (
    <div
      data-tone={p.category}
      className={clsx('flex items-center rounded-sm transition-colors', on ? 'bg-accent-low' : 'hover:bg-control/60')}
    >
      <button
        type="button"
        aria-label={playing ? `หยุด ${p.name}` : `ฟัง ${p.name}`}
        onClick={() => {
          onPick();
          void auditionPreset(p.id, state);
        }}
        className={clsx(
          'm-1 flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors',
          playing ? 'bg-accent text-on-accent' : 'text-accent hover:bg-accent-low',
        )}
      >
        {loading ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : playing ? (
          <Square size={11} fill="currentColor" />
        ) : (
          <Play size={12} fill="currentColor" strokeLinejoin="round" />
        )}
      </button>
      <button
        type="button"
        aria-pressed={on}
        onClick={onPick}
        className={clsx('h-9 min-w-0 flex-1 truncate rounded-sm px-1.5 text-left text-sm', on && 'font-semibold')}
      >
        {p.name}
      </button>
    </div>
  );
}

function Detail({
  preset,
  state,
  touched,
  onChange,
  onPick,
}: {
  preset: InstrumentPreset;
  state: InstrumentState;
  touched: boolean;
  onChange: (s: InstrumentState | null) => void;
  /** another sound, perhaps with settings of its own */
  onPick: (id: string, s?: InstrumentState) => void;
}) {
  const song = useProject((s) => s.project);
  const drum = preset.engine === 'drum';
  const [note, setNote] = useState(KITS[preset.source ?? '']?.pads[0]?.note ?? 36);
  const sound = useSoundState(preset.id);
  const playing = useAudition() === `preset-${preset.id}`;
  const [busy, setBusy] = useState(false);
  const [room, { w }] = useSize<HTMLDivElement>();
  const key = song?.key ?? { tonic: 0, mode: 'major' as const };
  const src = makeSource(
    null,
    state,
    { sound: state },
    (_label, recipe) => onChange(produce(state, recipe)),
    onPick,
    (s) => (s.presetId === preset.id ? onChange(touchedSound(s) || s.label ? s : null) : onPick(s.presetId, s)),
  );
  const take = async (): Promise<void> => {
    setBusy(true);
    try {
      let id = song?.id;
      if (!id) {
        id = await newProject({});
        await openProject(id);
      }
      const t = addPresetTrack(preset.id);
      if (t && touched) setInstrumentState(t.id, state);
      await flushSave();
      openPanel('instrument');
      go({ page: 'studio', id });
    } catch {
      toast('error', 'เพิ่มเสียงนี้ไม่สำเร็จ ลองอีกครั้ง');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-label={preset.name} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-6 max-md:p-3">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <h1 className="text-2xl font-semibold">{preset.name}</h1>
            <p className="mt-0.5 max-w-prose text-sm text-dim">{preset.about}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              icon={playing ? <Square size={12} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
              onClick={() => void auditionPreset(preset.id, state)}
            >
              {playing ? 'หยุด' : 'ฟังตัวอย่าง'}
            </Button>
            <Button look="primary" busy={busy} icon={<Plus size={17} />} onClick={() => void take()}>
              {song ? `เพิ่มลง “${song.name.length > 18 ? `${song.name.slice(0, 17)}…` : song.name}”` : 'เริ่มเพลงใหม่ด้วยเสียงนี้'}
            </Button>
          </div>
        </div>
        {sound === 'error' && (
          <p className="mt-4 flex items-center gap-3 text-sm text-warn">
            โหลดเสียงไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต
            <Button size="sm" onClick={() => retrySound(preset.id)}>
              ลองใหม่
            </Button>
          </p>
        )}
        <div className="mt-6 -ml-2">
          {drum && (
            <div className="mb-5">
              <PadKnobs
                state={state}
                note={note}
                onChange={(patch) =>
                  onChange({
                    ...state,
                    pads: {
                      ...state.pads,
                      [note]: { ...(state.pads?.[note] ?? { gain: 0, pan: 0, tune: 0, decay: 1, mute: false }), ...patch },
                    },
                  })
                }
              />
            </div>
          )}
          {drum && <h2 className="mb-1 pl-2 text-xs font-semibold">ทั้งชุด</h2>}
          {preset.engine === 'pro' ? (
            <div ref={room} className="ml-2">
              <SynthControls src={src} columns={w >= 900 ? 3 : w >= 560 ? 2 : 1} />
            </div>
          ) : (
            <InstrumentKnobs state={state} onChange={(k, v) => onChange({ ...state, params: { ...state.params, [k]: v } })} />
          )}
        </div>
        {touched && (
          <Button size="sm" look="quiet" className="mt-4 -ml-1" icon={<RotateCcw size={13} />} onClick={() => onChange(null)}>
            คืนค่าเดิม
          </Button>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-panel px-4 py-2 max-md:px-2">
        <PlayControls drum={drum} />
        <MidiStatus />
      </div>
      {drum ? (
        <DrumPads
          preset={preset}
          gear={state.gear}
          selected={note}
          onSelect={setNote}
          className="h-[clamp(9rem,34dvh,19rem)] shrink-0 overflow-y-auto bg-panel p-3 pt-1"
        />
      ) : (
        <div className="flex h-[clamp(7rem,26dvh,13rem)] shrink-0">
          <Wheels to={src.to} />
          <PianoKeys preset={preset} songKey={key} className="h-full min-w-0 flex-1" />
        </div>
      )}
    </section>
  );
}

const TITLE: Record<'patterns' | 'samples' | 'files', [string, string]> = {
  patterns: ['จังหวะและคอร์ด', 'กดฟังแล้วเพิ่มลงเพลง แก้ทุกโน้ตต่อได้ใน Piano Roll หรือ Step Sequencer'],
  samples: ['เสียงตัวอย่าง', 'ลูปสร้างตามจังหวะและคีย์ของเพลงที่เปิดอยู่ กลองเดี่ยวและเอฟเฟกต์ใช้ได้กับทุกเพลง'],
  files: ['ไฟล์ของฉัน', 'เสียงที่อัดและไฟล์ที่นำเข้าจากทุกเพลงในเบราว์เซอร์นี้'],
};
function Lists({ section }: { section: 'patterns' | 'samples' | 'files' }) {
  const song = useProject((s) => s.project);
  const [text, setText] = useState('');
  const query = useDeferredValue(text);
  const [kind, setKind] = useState<'beats' | 'chords'>('beats');
  const [title, about] = TITLE[section];
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-6 max-md:p-3">
      <div className="max-w-6xl">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-0.5 text-sm text-dim">
          {about}
          {!song && section !== 'files' ? ' เปิดเพลงก่อนเพื่อเพิ่มลงไทม์ไลน์' : ''}
        </p>
        <div className="my-4 flex flex-wrap items-center gap-2">
          {section === 'patterns' && (
            <Segmented
              label="ชนิดแพตเทิร์น"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'beats', label: 'จังหวะกลอง' },
                { value: 'chords', label: 'คอร์ดและเบส' },
              ]}
            />
          )}
          <label className="relative block min-w-48 flex-1">
            <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="ค้นหา"
              aria-label="ค้นหา"
              className="field h-9! w-full pl-8!"
            />
          </label>
        </div>
        {section === 'patterns' ? (
          kind === 'beats' ? (
            <GrooveList query={query} canAdd={!!song} />
          ) : (
            <HarmonyList query={query} canAdd={!!song} />
          )
        ) : section === 'samples' ? (
          <SampleList query={query} canAdd={!!song} />
        ) : (
          <FileList query={query} canAdd={!!song} />
        )}
      </div>
    </div>
  );
}
