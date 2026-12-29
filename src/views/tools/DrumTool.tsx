'use client';
import { clsx } from 'clsx';
import {
  CopyPlus,
  Download,
  FolderHeart,
  Grid3x3,
  Keyboard as KeyboardIcon,
  ListMusic,
  PanelsTopLeft,
  Play,
  Plus,
  Square,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { drawnNotes, extrasOf, kitOf } from '@/audio/instruments/gear';
import { DRUM_SETS, getPreset } from '@/audio/instruments/presets';
import { GROOVES, grooveClip } from '@/library/grooves';
import type { MidiClip, Project, Track } from '@/model/types';
import { duplicateClips } from '@/studio/actions/clips';
import { resetPadKeys } from '@/studio/padKeys';
import { applyPattern, exportPattern, patternOf } from '@/studio/patterns';
import { loadPresets, useUserPresets } from '@/studio/presets';
import { useSource, type Source } from '@/studio/sources';
import { lastClip, loopClip, newPattern, openInStudio } from '@/studio/toolRecord';
import { stop, useTransport } from '@/studio/transport';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Select } from '@/ui/Fields';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { Pop } from '@/ui/Overlay';
import { useDrumLearning } from '../play/learn';
import { MidiOut, More, VolumeControl } from '../play/PlayBar';
import { DrumFace, useFace } from '../play/Stage';
import { DrumPads, PlayControls } from '../shared/Keyboard';
import { PresetShelf, SavePreset } from '../shared/PresetShelf';
import { StepBar } from '../studio/editor/EditorPanel';
import { StepSequencer } from '../studio/editor/StepSequencer';
import { useSteps, type StepGrid } from '../studio/editor/steps';
import { InstrumentKnobs, MidiStatus, PadKnobs } from '../studio/panels/InstrumentPanel';
import { CymbalLibrary } from './CymbalLibrary';
import { DrumMixer, useDrumView } from './DrumMixer';
import { DrumSet } from './DrumSet';
import { lookOf } from './drumShapes';
import { GearChooser } from './GearChooser';
import { ResetSound, SoundStatus } from './KeyboardTool';
import { SourceBar } from './SourceBar';

function KitButton({ id, active, onPick }: { id: string; active: boolean; onPick: (id: string) => void }) {
  const p = getPreset(id);
  const l = lookOf(id);
  return (
    <button
      type="button"
      aria-pressed={active}
      data-tip={p.about}
      onClick={() => onPick(id)}
      className={clsx(
        'flex h-9 w-full items-center gap-2 rounded-sm px-2 text-left text-sm transition-colors',
        active ? 'bg-accent-low font-semibold' : 'hover:bg-control/60',
      )}
    >
      <span aria-hidden className="flex h-5 w-7 shrink-0 flex-col overflow-hidden rounded-xs">
        <i className="h-2" style={{ background: l.head }} />
        <i className="flex-1" style={{ background: l.shell }} />
      </span>
      <span className="truncate" aria-hidden>
        {p.name.replace(/ Kit$/, '')}
      </span>
      <span className="sr-only">{p.name}</span>
    </button>
  );
}

/* ---- the beat ---- */

function PatternBar({ clip, track, project }: { clip: MidiClip; track: Track; project: Project }) {
  const playing = useTransport((s) => s.state === 'playing');
  const mine = useUserPresets('pattern');
  const grid = useSteps((s) => s.grid);
  const clips = track.clips.filter((c): c is MidiClip => c.kind === 'midi').sort((a, b) => a.start - b.start);
  const bar = (project.timeSignature.beats * 4) / project.timeSignature.unit;
  useEffect(() => {
    void loadPresets();
  }, []);
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-panel px-3 py-1.5">
      <Button
        size="sm"
        look={playing ? 'normal' : 'primary'}
        className="h-[30px]!"
        icon={playing ? <Square size={11} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        onClick={() => (playing ? stop() : void loopClip(clip.id))}
      >
        {playing ? 'หยุด' : 'เล่น Pattern'}
      </Button>
      {clips.length > 1 && (
        <Select
          label="Pattern ที่แก้ไข"
          value={clip.id}
          onChange={(e) => setUi({ editing: e.target.value, clips: [e.target.value] })}
          className="h-[30px]! w-44"
        >
          {clips.map((c) => (
            <option key={c.id} value={c.id}>
              {`ห้อง ${Math.floor(c.start / bar + 1e-6) + 1}: ${c.name}`}
            </option>
          ))}
        </Select>
      )}
      <IconButton label="Pattern ใหม่ต่อท้าย" size={30} onClick={() => void newPattern(1)}>
        <Plus size={16} />
      </IconButton>
      <IconButton label="ทำซ้ำ Pattern นี้ต่อท้ายบน Timeline" size={30} onClick={() => duplicateClips([clip.id])}>
        <CopyPlus size={15} />
      </IconButton>
      <SavePreset kind="pattern" name={clip.name} current={() => patternOf(clip, grid)} label="บันทึก Pattern" />
      <Pop
        className="w-80"
        align="start"
        trigger={
          <Button size="sm" className="h-[30px]!" icon={<FolderHeart size={14} />}>
            Pattern ของฉัน {mine.length ? `(${mine.length})` : ''}
          </Button>
        }
      >
        <PresetShelf
          kind="pattern"
          title="Pattern ของฉัน"
          name={clip.name}
          current={() => patternOf(clip, grid)}
          detail={(p) => `${Number((p.data.length / bar).toFixed(2))} ห้อง`}
          onLoad={(p) => {
            applyPattern(clip.id, p.data, p.name);
            if (p.data.grid) useSteps.setState({ grid: p.data.grid as StepGrid });
          }}
          empty="บันทึก Pattern ที่ชอบไว้ แล้วเรียกใช้ในเพลงไหนก็ได้"
        />
      </Pop>
      <span className="flex-1" />
      <Menu
        align="end"
        items={() => [
          { label: 'MIDI (.mid)', note: 'โน้ตของ Pattern นี้', run: () => void exportPattern(track, clip, 'midi') },
          { label: 'เสียง WAV', note: '24-bit', run: () => void exportPattern(track, clip, 'wav') },
          { label: 'เสียง MP3', note: '320 kbps', run: () => void exportPattern(track, clip, 'mp3') },
        ]}
      >
        <Button size="sm" className="h-[30px]!" icon={<Download size={14} />}>
          ส่งออก Pattern
        </Button>
      </Menu>
      <Button size="sm" className="h-[30px]!" icon={<PanelsTopLeft size={14} />} onClick={() => openInStudio(track, 'steps')}>
        ดูบน Timeline
      </Button>
    </div>
  );
}
function StartPattern() {
  const ts = useProject((s) => s.project?.timeSignature);
  const free = useSettings();
  const mine = useUserPresets('pattern');
  const [bars, setBars] = useState('1');
  const beats = ts?.beats ?? free.freeBeats;
  const unit = ts?.unit ?? free.freeUnit;
  useEffect(() => {
    void loadPresets();
  }, []);
  const fit = GROOVES.filter((g) => g.ts.beats === beats && g.ts.unit === unit);
  const items = (): MenuEntry[] => [
    ...[...new Set(fit.map((g) => g.genre))].map((genre) => ({
      label: genre,
      items: fit
        .filter((g) => g.genre === genre)
        .map((g) => ({
          label: g.name,
          run: () => {
            const c = grooveClip(g);
            void newPattern(1, c.notes, { name: g.name, swing: c.swing, length: c.length });
          },
        })),
    })),
    !!mine.length && ('sep' as const),
    !!mine.length && {
      label: 'Pattern ของฉัน',
      items: mine.map((p) => ({
        label: p.name,
        run: () => void newPattern(1, p.data.notes, { name: p.name, swing: p.data.swing, length: p.data.length }),
      })),
    },
    !fit.length && !mine.length && { heading: `ยังไม่มีแพตเทิร์นสำหรับ ${beats}/${unit}` },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
      <p className="max-w-md text-sm text-dim">สร้างจังหวะด้วย Step Sequencer จังหวะจะอยู่บน Timeline ของเพลงทันที และเล่นตาม BPM ของเพลง</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Segmented
          label="ความยาว Pattern"
          size="sm"
          value={bars}
          onChange={setBars}
          options={['1', '2', '4', '8'].map((b) => ({ value: b, label: `${b} ห้อง` }))}
        />
        <Button look="primary" icon={<Plus size={16} />} onClick={() => void newPattern(Number(bars))}>
          เริ่ม Pattern
        </Button>
        <Menu items={items}>
          <Button icon={<ListMusic size={16} />}>เริ่มจากแพตเทิร์นสำเร็จรูป</Button>
        </Menu>
      </div>
    </div>
  );
}
function Pattern({ src, compact }: { src: Source; compact: boolean }) {
  const project = useProject((s) => s.project);
  useUi((s) => s.editing);
  const clip = lastClip(src.track);
  if (!project || !src.track || !clip) return <StartPattern />;
  return (
    <>
      <PatternBar clip={clip} track={src.track} project={project} />
      <StepBar clip={clip} project={project}>
        <span className="shrink-0 text-xs text-dim">Step Sequencer</span>
      </StepBar>
      <StepSequencer key={clip.id} clip={clip} track={src.track} project={project} compact={compact} />
    </>
  );
}

export function DrumTool({ page }: { page?: boolean }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const src = useSource('drums');
  const { preset, state, to } = src;
  const kit = kitOf(preset.source!, state.gear);
  const [picked, pick] = useState(38);
  const { view, lower } = useDrumView();
  const setView = (v: typeof view): void => useDrumView.setState(v === 'kit' ? { view: v } : { view: v, lower: v });
  const [learning, learn] = useState(false);
  const even = useSettings((s) => s.evenTouch);
  const own = useSettings((s) => Object.keys(s.padKeys).length + Object.keys(s.padNotes).length > 0);
  const note = kit.pads.some((p) => p.note === picked && !p.off) ? picked : kit.pads[0].note;
  const face = useFace('drums');
  const hint = useDrumLearning(box, kit, note, learning);
  const both = h >= 690 && w >= 620;
  const wide = w >= 900;
  const full = w - (wide ? 336 : 0) >= 660;
  const drawn = drawnNotes(preset.source!, state.gear, full ? 'full' : 'small');
  const extra = kit.pads.filter((p) => !p.off && !drawn.has(p.note)).map((p) => p.note);
  // on a small screen the set that was put together gets the room of the plain pads, until somebody asks for them
  const crowded = !full && extra.length > 0 && extrasOf(preset.source!, state.gear, 'small').length > 0;
  const [rest, showRest] = useState(false);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const [split, setSplit] = useState(0.44);
  const setKnob = (k: string, v: string | number | boolean): void => src.set({ [k]: v });
  const shelf = (
    <PresetShelf
      kind="drumkit"
      title="Drum Preset ของฉัน"
      name={src.name}
      current={() => state}
      detail={(p) => getPreset(p.data.presetId).name}
      active={(p) => state.label === p.name && state.presetId === p.data.presetId}
      onLoad={(p) => src.load({ ...p.data, label: p.name })}
      empty="ปรับเสียงกลองแต่ละชิ้นแล้วกดบันทึก เรียกใช้ได้ในทุกเพลง"
    />
  );
  const tuning = (
    <>
      <PadKnobs state={state} note={note} onChange={(patch) => src.setPad(note, patch)} onEnd={src.end} />
      <section className="mt-3 border-t border-line pt-3">
        <h3 className="mb-1 pl-2 text-xs font-semibold text-dim">ทั้งชุด</h3>
        <InstrumentKnobs state={state} onChange={setKnob} onEnd={src.end} />
      </section>
    </>
  );
  const showKit = both || view === 'kit';
  const showSteps = both || view !== 'kit';
  const part = both ? lower : view;
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind="drums" src={src} page={page}>
        {!wide && (
          <Select label="ชุดกลอง" value={preset.id} onChange={(e) => src.pick(e.target.value)} className="h-[30px]! w-48">
            {!DRUM_SETS.includes(preset.id) && <option value={preset.id}>{preset.name}</option>}
            {DRUM_SETS.map((id) => (
              <option key={id} value={id}>
                {getPreset(id).name}
              </option>
            ))}
          </Select>
        )}
        {showKit && <DrumFace />}
        {showKit && <GearChooser src={src} view={face === 'pads' ? 'pads' : full ? 'full' : 'small'} onSelect={pick} />}
        {!both && (
          <Segmented
            size="sm"
            label="มุมมองกลอง"
            value={view}
            onChange={setView}
            options={[
              { value: 'kit', label: 'ชุดกลอง' },
              { value: 'steps', label: 'Pattern' },
              { value: 'mixer', label: 'Drum Mixer' },
              { value: 'cymbals', label: 'Cymbal Library' },
            ]}
          />
        )}
        {!wide && (
          <Pop
            align="start"
            className="flex w-[21rem] flex-col gap-4"
            trigger={
              <Button size="sm" className="h-[30px]!">
                ปรับเสียง
              </Button>
            }
          >
            {tuning}
            <div className="border-t border-line pt-3">{shelf}</div>
          </Pop>
        )}
        <SoundStatus id={preset.id} />
        <ResetSound src={src} />
      </SourceBar>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {showKit && (
            <div className="flex min-h-0 flex-1 flex-col">
              {face === 'pads' ? (
                <DrumPads
                  preset={preset}
                  gear={state.gear}
                  to={to}
                  selected={note}
                  onSelect={pick}
                  className="min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]! overflow-y-auto p-3"
                />
              ) : (
                <DrumSet
                  key={preset.id}
                  full={full}
                  preset={preset}
                  gear={state.gear}
                  to={to}
                  selected={note}
                  onSelect={pick}
                  className="flex-1"
                />
              )}
              {face === 'kit' && extra.length > 0 && (!crowded || rest) && (
                <DrumPads
                  preset={preset}
                  gear={state.gear}
                  to={to}
                  notes={extra}
                  selected={note}
                  onSelect={pick}
                  className="shrink-0 grid-cols-[repeat(auto-fit,minmax(4.75rem,1fr))]! px-3 pb-2"
                />
              )}
              <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line bg-panel px-3 py-1.5">
                <PlayControls drum />
                <Button
                  size="sm"
                  aria-pressed={learning}
                  look={learning ? 'primary' : 'normal'}
                  icon={<KeyboardIcon size={14} />}
                  onClick={() => {
                    learn(!learning);
                    if (!learning) setUi({ typing: true });
                  }}
                >
                  {learning ? 'เสร็จแล้ว' : 'กำหนดปุ่ม'}
                </Button>
                {learning && own && (
                  <Button
                    size="sm"
                    look="quiet"
                    onClick={() => {
                      resetPadKeys();
                      toast('info', 'คืนปุ่มกลองเป็นค่าเดิมแล้ว');
                    }}
                  >
                    คืนปุ่มเดิมทั้งหมด
                  </Button>
                )}
                {face === 'kit' && crowded && (
                  <Button size="sm" aria-pressed={rest} icon={<Grid3x3 size={14} />} onClick={() => showRest(!rest)}>
                    {rest ? 'ซ่อนแผ่นอื่น' : `แผ่นอื่น ${extra.length} ชิ้น`}
                  </Button>
                )}
                <More narrow={w < 640}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={even}
                    data-tip={even ? 'ทุกครั้งที่ตีดังเท่ากัน' : 'ตีกลางหนังดังกว่าตีขอบ'}
                    onClick={() => setSettings({ evenTouch: !even })}
                    className={clsx(
                      'h-7 rounded-sm px-2 text-xs font-medium transition-colors',
                      even ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
                    )}
                  >
                    ดังเท่ากันทุกครั้ง
                  </button>
                  <VolumeControl src={src} />
                  <MidiStatus pads />
                  <MidiOut />
                </More>
                <p role="status" className="min-w-0 flex-1 basis-52 text-xs text-accent-high">
                  {hint}
                </p>
              </div>
            </div>
          )}
          {showSteps && (
            <div className="relative flex min-h-0 flex-col border-t border-edge" style={both ? { height: `${split * 100}%` } : { flex: 1 }}>
              {both && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  aria-label="ปรับความสูงของ Pattern"
                  aria-valuenow={Math.round(split * 100)}
                  tabIndex={0}
                  className="group absolute inset-x-0 -top-1 z-30 h-2 cursor-row-resize touch-none"
                  onPointerDown={(e) => {
                    if (e.button) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    drag.current = { y: e.clientY, h: split };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (d) setSplit(Math.min(0.68, Math.max(0.28, d.h + (d.y - e.clientY) / h)));
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onPointerCancel={() => (drag.current = null)}
                  onKeyDown={(e) => {
                    const d = e.key === 'ArrowUp' ? 0.04 : e.key === 'ArrowDown' ? -0.04 : 0;
                    if (!d) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setSplit(Math.min(0.68, Math.max(0.28, split + d)));
                  }}
                >
                  <i className="absolute inset-x-0 top-[3px] h-0.5 bg-accent opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              )}
              {both && (
                <div className="flex shrink-0 items-center border-b border-line bg-panel px-3 py-1">
                  <Segmented
                    size="sm"
                    label="ส่วนล่าง"
                    value={lower}
                    onChange={(v) => useDrumView.setState({ lower: v })}
                    options={[
                      { value: 'steps', label: 'Pattern' },
                      { value: 'mixer', label: 'Drum Mixer' },
                      { value: 'cymbals', label: 'Cymbal Library' },
                    ]}
                  />
                </div>
              )}
              {part === 'mixer' ? (
                <DrumMixer src={src} selected={note} onSelect={pick} />
              ) : part === 'cymbals' ? (
                <CymbalLibrary src={src} onSelect={pick} />
              ) : (
                <Pattern src={src} compact={w < 720} />
              )}
            </div>
          )}
        </div>
        {wide && (
          <aside
            aria-label="เสียงกลอง"
            className="flex w-[21rem] shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-panel p-2.5"
          >
            <div role="group" aria-label="ชุดกลอง" className="grid grid-cols-2 gap-0.5">
              {DRUM_SETS.map((id) => (
                <KitButton key={id} id={id} active={preset.id === id} onPick={src.pick} />
              ))}
            </div>
            <div className="border-t border-line pt-3">{tuning}</div>
            <div className="border-t border-line pt-3">{shelf}</div>
          </aside>
        )}
      </div>
    </div>
  );
}
