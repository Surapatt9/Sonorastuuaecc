'use client';
import {
  ChevronDown,
  Eraser,
  ListMusic,
  Magnet,
  Maximize2,
  MousePointer2,
  Pencil,
  Plus,
  Repeat,
  UnfoldVertical,
  ZoomIn,
  ZoomOut,
  FoldVertical,
  AlignStartVertical,
  KeyRound,
} from 'lucide-react';
import { useMemo } from 'react';
import { isDrumPreset } from '@/audio/instruments/presets';
import { GROOVES, grooveClip } from '@/library/grooves';
import { clipEnd } from '@/model/clips';
import { uid } from '@/model/id';
import { keyShort } from '@/model/theory';
import { barLength, SNAPS, snapFloor, type SnapId } from '@/model/time';
import type { Clip, MidiClip, Project, Track } from '@/model/types';
import { addClips, newMidiClip, setClip, toggleLoop, updateClips } from '@/studio/actions/clips';
import { pickFiles } from '@/studio/files';
import { AUDIO_ACCEPT, importFiles } from '@/studio/importer';
import { startRecording } from '@/studio/recording';
import { position } from '@/studio/transport';
import { endGesture, useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton, Segmented, Switch } from '@/ui/Button';
import { EditableText, NumberInput, Select } from '@/ui/Fields';
import { Menu, type MenuEntry } from '@/ui/Menu';
import { Pop } from '@/ui/Overlay';
import { AudioEditor } from './AudioEditor';
import { PianoRoll, rollZoom } from './PianoRoll';
import { quantize, regionOf, setBars, setRoll, setVelocity, useRoll, type Stamp } from './roll';
import { StepSequencer, SwingKnob } from './StepSequencer';
import { STEP_GRIDS, useSteps, type StepGrid } from './steps';

/** the clip to show: the chosen one, or the one under the playhead of the selected track */
export function useEditedClip(track: Track | undefined): Clip | undefined {
  const editing = useUi((s) => s.editing);
  const bpm = useProject((s) => s.project?.bpm ?? 120);
  return useMemo(() => {
    if (!track) return undefined;
    const own = track.clips.find((c) => c.id === editing);
    if (own) return own;
    const at = position();
    return track.clips.find((c) => at >= c.start && at < clipEnd(c, bpm)) ?? track.clips[0];
  }, [track, editing, bpm]);
}

const S = 30;
const bar = 'flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-line bg-panel px-2 [scrollbar-width:none]';
const Line = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line" />;

function ClipName({ clip }: { clip: Clip }) {
  return (
    <EditableText
      value={clip.name}
      onCommit={(name) => setClip(clip.id, { name }, 'เปลี่ยนชื่อคลิป')}
      label="ชื่อคลิป"
      className="max-w-40 shrink-0 px-1 text-xs font-semibold"
    />
  );
}
const ViewSwitch = () => {
  const v = useUi((s) => s.midiView);
  return (
    <Segmented
      size="sm"
      label="มุมมองแก้ไข"
      value={v}
      onChange={(midiView) => setUi({ midiView })}
      options={[
        { value: 'steps', label: 'Step Sequencer' },
        { value: 'piano', label: 'Piano Roll' },
      ]}
    />
  );
};

function PianoBar({ clip, drum, project }: { clip: MidiClip; drum: boolean; project: Project }) {
  const r = useRoll();
  const chosen = clip.notes.filter((n) => r.selected.has(n.id));
  const vel = chosen.length ? Math.round(chosen.reduce((s, n) => s + n.velocity, 0) / chosen.length) : r.velocity;
  return (
    <div role="toolbar" aria-label="เครื่องมือ Piano Roll" className={bar}>
      <ClipName clip={clip} />
      {drum && <ViewSwitch />}
      <Line />
      <IconButton size={S} label="ดินสอ: คลิกเพื่อเพิ่มโน้ต ลากขวาเพื่อยืด" active={r.tool === 'draw'} onClick={() => setRoll({ tool: 'draw' })}>
        <Pencil size={15} />
      </IconButton>
      <IconButton size={S} label="เลือก: ลากกรอบเลือกหลายโน้ต" active={r.tool === 'select'} onClick={() => setRoll({ tool: 'select' })}>
        <MousePointer2 size={15} />
      </IconButton>
      <label data-tip="Snap to Grid ของโน้ต" className="ml-1 flex shrink-0 items-center gap-1 text-dim">
        <Magnet size={15} className={r.grid === 'off' ? '' : 'text-accent'} />
        <Select
          label="กริดของโน้ต"
          value={r.grid}
          onChange={(e) => setRoll({ grid: e.target.value as SnapId })}
          className="h-[30px]! w-[5.75rem] border-transparent! bg-control/60!"
        >
          {SNAPS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </label>
      <div className="flex shrink-0 items-center">
        <Button
          size="sm"
          className="h-[30px]! rounded-r-none!"
          data-keys="Q"
          data-tip={chosen.length ? 'จัดโน้ตที่เลือกเข้ากริด' : 'จัดโน้ตทั้งคลิปเข้ากริด'}
          icon={<AlignStartVertical size={14} />}
          onClick={() => quantize(clip.id)}
        >
          Quantize
        </Button>
        <Pop
          className="flex w-60 flex-col gap-3"
          trigger={
            <button
              type="button"
              aria-label="ตั้งค่า Quantize"
              className="ml-px flex h-[30px] w-5 items-center justify-center rounded-r-sm bg-control text-dim hover:bg-hover hover:text-ink"
            >
              <ChevronDown size={13} />
            </button>
          }
        >
          <label className="block text-xs text-dim">
            <span className="flex justify-between">
              แรงดึงเข้ากริด<span className="text-ink tabular-nums">{r.strength}%</span>
            </span>
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={r.strength}
              onChange={(e) => setRoll({ strength: Number(e.target.value) })}
              className="mt-1 block w-full"
            />
          </label>
          <Switch label="จัดความยาวโน้ตด้วย" checked={r.ends} onChange={(ends) => setRoll({ ends })} />
          <Button size="sm" onClick={() => quantize(clip.id)}>
            Quantize ตอนนี้
          </Button>
        </Pop>
      </div>
      {!drum && (
        <>
          <Line />
          <Select
            label="สิ่งที่วางเมื่อคลิก"
            value={r.stamp}
            onChange={(e) => setRoll({ stamp: e.target.value as Stamp })}
            className="h-[30px]! w-[7.25rem] border-transparent! bg-control/60!"
          >
            <option value="note">โน้ตเดี่ยว</option>
            <option value="triad">คอร์ด 3 เสียง</option>
            <option value="seventh">คอร์ด 7</option>
          </Select>
          <IconButton
            size={S}
            label={r.lock ? `เลิกล็อกโน้ตไว้ในคีย์ ${keyShort(project.key)}` : `ล็อกโน้ตไว้ในคีย์ ${keyShort(project.key)}`}
            active={r.lock}
            onClick={() => setRoll({ lock: !r.lock })}
          >
            <KeyRound size={15} />
          </IconButton>
        </>
      )}
      <Line />
      <label
        className="flex shrink-0 items-center gap-1.5 text-xs text-dim"
        data-tip={chosen.length ? `Velocity ของ ${chosen.length} โน้ตที่เลือก` : 'Velocity ของโน้ตที่จะวาง'}
      >
        Velocity
        <NumberInput
          label="Velocity"
          value={vel}
          min={1}
          max={127}
          onCommit={(v) => {
            const x = Math.round(v);
            setRoll({ velocity: x });
            if (chosen.length) {
              setVelocity(clip.id, x);
              endGesture();
            }
          }}
          className="field h-[30px]! w-12 px-1! text-center"
        />
      </label>
      <span className="min-w-2 flex-1" />
      <span className="mr-1 shrink-0 text-2xs text-faint tabular-nums">
        {chosen.length ? `เลือก ${chosen.length} จาก ${clip.notes.length}` : `${clip.notes.length} โน้ต`}
      </span>
      <IconButton size={S} label="ซูมออกแนวนอน" onClick={() => rollZoom.x(1 / 1.35)}>
        <ZoomOut size={15} />
      </IconButton>
      <IconButton size={S} label="ซูมเข้าแนวนอน" onClick={() => rollZoom.x(1.35)}>
        <ZoomIn size={15} />
      </IconButton>
      <IconButton size={S} label="แถวเตี้ยลง" onClick={() => rollZoom.y(1 / 1.2)}>
        <FoldVertical size={15} />
      </IconButton>
      <IconButton size={S} label="แถวสูงขึ้น" onClick={() => rollZoom.y(1.2)}>
        <UnfoldVertical size={15} />
      </IconButton>
      <IconButton size={S} label="เห็นทั้งคลิป" onClick={() => rollZoom.fit()}>
        <Maximize2 size={14} />
      </IconButton>
    </div>
  );
}

const applyGroove = (id: string, clip: MidiClip): void => {
  const g = GROOVES.find((x) => x.id === id);
  if (!g) return;
  const n = grooveClip(g);
  updateClips(
    [clip.id],
    (c) =>
      c.kind === 'midi'
        ? {
            ...c,
            swing: n.swing,
            offset: 0,
            notes: n.notes.map((x) => ({ ...x, id: uid() })),
            loop: { start: 0, length: n.loop?.length ?? n.length },
            length: Math.max(c.length, n.length),
          }
        : c,
    `ใช้แพตเทิร์น ${g.name}`,
  );
};
export function StepBar({ clip, project, children }: { clip: MidiClip; project: Project; children?: React.ReactNode }) {
  const grid = useSteps((s) => s.grid);
  const { from, to } = regionOf(clip);
  const bars = (to - from) / barLength(project.timeSignature);
  const { beats, unit } = project.timeSignature;
  const grooves = (): MenuEntry[] => {
    const fit = GROOVES.filter((g) => g.ts.beats === beats && g.ts.unit === unit);
    const genres = [...new Set(fit.map((g) => g.genre))];
    return genres.length
      ? genres.map((genre) => ({
          label: genre,
          items: fit.filter((g) => g.genre === genre).map((g) => ({ label: g.name, run: () => applyGroove(g.id, clip) })),
        }))
      : [{ heading: `ยังไม่มีแพตเทิร์นสำหรับ ${beats}/${unit}` }];
  };
  return (
    <div role="toolbar" aria-label="เครื่องมือ Step Sequencer" className={bar}>
      <ClipName clip={clip} />
      {children ?? <ViewSwitch />}
      <Line />
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-dim">
        ช่องละ
        <Select
          label="ความละเอียดของช่อง"
          value={grid}
          onChange={(e) => useSteps.setState({ grid: e.target.value as StepGrid })}
          className="h-[30px]! w-[4.75rem] border-transparent! bg-control/60!"
        >
          {STEP_GRIDS.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-dim">
        ความยาว
        <Select
          label="ความยาวแพตเทิร์น"
          value={[1, 2, 4, 8].includes(bars) ? String(bars) : 'x'}
          onChange={(e) => setBars(clip.id, Number(e.target.value))}
          className="h-[30px]! w-[5.5rem] border-transparent! bg-control/60!"
        >
          {![1, 2, 4, 8].includes(bars) && (
            <option value="x" disabled>
              {Number(bars.toFixed(2))} ห้อง
            </option>
          )}
          {[1, 2, 4, 8].map((b) => (
            <option key={b} value={b}>
              {b} ห้อง
            </option>
          ))}
        </Select>
      </label>
      <SwingKnob clip={clip} />
      <Line />
      <Menu items={grooves}>
        <Button size="sm" className="h-[30px]!" icon={<ListMusic size={15} />}>
          แพตเทิร์นสำเร็จรูป
          <ChevronDown size={13} className="-mr-1 text-dim" />
        </Button>
      </Menu>
      <Button
        size="sm"
        className="h-[30px]!"
        aria-pressed={!!clip.loop}
        icon={<Repeat size={14} className={clip.loop ? 'text-copper' : ''} />}
        data-tip="เปิดแล้วลากขอบขวาของคลิปบนไทม์ไลน์เพื่อเล่นซ้ำยาวขึ้น"
        onClick={() => toggleLoop([clip.id])}
      >
        วนซ้ำ
      </Button>
      <span className="min-w-2 flex-1" />
      <IconButton size={S} label="ล้างจังหวะทั้งหมด" disabled={!clip.notes.length} onClick={() => setClip(clip.id, { notes: [] }, 'ล้างจังหวะ')}>
        <Eraser size={15} />
      </IconButton>
    </div>
  );
}

export function EditorPanel({ project, track, compact }: { project: Project; track: Track | undefined; compact: boolean }) {
  const clip = useEditedClip(track);
  if (!track) return <Hollow text="เลือกแทร็กบนไทม์ไลน์เพื่อแก้ไขคลิปของแทร็กนั้น" />;
  if (!clip)
    return track.type === 'audio' ? (
      <Hollow text={`“${track.name}” ยังไม่มีเสียง`}>
        <Button look="record" onClick={() => void startRecording()}>
          บันทึกเสียงลงแทร็กนี้
        </Button>
        <Button onClick={() => void pickFiles(AUDIO_ACCEPT).then((f) => importFiles(f, { trackId: track.id, beat: position() }))}>
          นำเข้าไฟล์เสียง
        </Button>
      </Hollow>
    ) : (
      <Hollow text={`“${track.name}” ยังไม่มีคลิป`}>
        <Button
          look="primary"
          icon={<Plus size={16} />}
          onClick={() => {
            const b = barLength(project.timeSignature);
            addClips(track.id, [newMidiClip(snapFloor(position(), b), b * (track.type === 'drum' ? 1 : 2), track.name)]);
          }}
        >
          สร้างคลิปเปล่า
        </Button>
        <Button onClick={() => setUi({ browser: 'patterns' })}>เลือกแพตเทิร์นจากคลัง</Button>
      </Hollow>
    );
  return <Edit key={clip.id} clip={clip} track={track} project={project} compact={compact} />;
}
function Edit({ clip, track, project, compact }: { clip: Clip; track: Track; project: Project; compact: boolean }) {
  const view = useUi((s) => s.midiView);
  const drum = !!track.instrument && isDrumPreset(track.instrument.presetId);
  const steps = drum && view === 'steps';
  if (clip.kind === 'audio')
    return (
      <>
        <div className={bar}>
          <ClipName clip={clip} />
        </div>
        <AudioEditor clip={clip} track={track} project={project} />
      </>
    );
  return steps ? (
    <>
      <StepBar clip={clip} project={project} />
      <StepSequencer clip={clip} track={track} project={project} compact={compact} />
    </>
  ) : (
    <>
      <PianoBar clip={clip} drum={drum} project={project} />
      <PianoRoll clip={clip} track={track} project={project} compact={compact} />
    </>
  );
}
const Hollow = ({ text, children }: { text: string; children?: React.ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-base p-4 text-center">
    <p className="text-sm text-dim">{text}</p>
    {children && <div className="flex flex-wrap justify-center gap-2">{children}</div>}
  </div>
);
