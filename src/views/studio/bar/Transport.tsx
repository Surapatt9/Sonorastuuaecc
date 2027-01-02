'use client';
import { clsx } from 'clsx';
import {
  AppWindow,
  ChevronDown,
  ChevronUp,
  Circle,
  Hand,
  LoaderCircle,
  Metronome,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Square,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { barPosition, beatsToSeconds, formatTime, TIME_SIGNATURES } from '@/model/time';
import { keyShort } from '@/model/theory';
import { MAX_BPM, MIN_BPM, type Project } from '@/model/types';
import { setBpm, setTimeSignature, TapTempo, toggleSongLoop } from '@/studio/actions/project';
import { engineNow } from '@/studio/engine';
import { recordTargets, useRecording } from '@/studio/recording';
import { openTool } from '@/studio/tools';
import { play, position, seek, stop, toggleRecord, useTransport } from '@/studio/transport';
import { endGesture, useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { Button, IconButton, Switch } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { Pop, PopClose } from '@/ui/Overlay';
import { ClickSettings } from '../../tools/MetronomeTool';
import { KeyPicker } from './KeyPicker';

/** The keys of the transport stand side by side in one housing, like on a tape machine, and light up while they work. */
const key = (lit = false): string => clsx('face rounded-xs!', !lit && 'bg-control enabled:hover:bg-hover!');

export function TransportButtons({
  size = 36,
  record = true,
}: {
  size?: number;
  /** false where the instrument has a record button of its own */ record?: boolean;
}) {
  const { state, loading } = useTransport();
  const status = useRecording((s) => s.status);
  const loop = useProject((s) => s.project?.loop.enabled ?? false);
  const song = useProject((s) => !!s.project);
  // which tracks the red button would write to, for the tooltip
  useUi((s) => `${s.track}|${s.armed.join()}`);
  const goal = recordTargets()
    .map((t) => t.name)
    .join(', ');
  const rolling = state !== 'stopped';
  const recording = status === 'recording';
  return (
    <div className="readout flex shrink-0 items-center gap-px rounded-sm p-px" role="group" aria-label="ควบคุมการเล่น">
      <IconButton label="กลับไปต้นเพลง" keys="Enter" size={size} disabled={recording || !song} onClick={() => void seek(0)} className={key()}>
        <SkipBack size={16} fill="currentColor" />
      </IconButton>
      <IconButton
        label={rolling ? 'หยุดชั่วคราว' : 'เล่น'}
        keys="Space"
        size={size}
        disabled={!song || loading || status === 'preparing' || status === 'saving'}
        onClick={() => (rolling ? stop() : void play())}
        className={clsx(key(rolling), 'w-12!', rolling ? 'bg-accent! text-on-accent! enabled:hover:bg-accent-high!' : 'text-ink!')}
      >
        {loading ? (
          <LoaderCircle size={18} className="animate-spin" />
        ) : rolling && !recording ? (
          <Pause size={18} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play size={18} fill="currentColor" strokeLinejoin="round" />
        )}
      </IconButton>
      <IconButton label="หยุดแล้วกลับไปจุดเริ่ม" size={size} disabled={!song} onClick={() => stop(true)} className={key()}>
        <Square size={14} fill="currentColor" />
      </IconButton>
      {record && (
        <IconButton
          label={recording ? 'หยุดบันทึก' : goal ? `บันทึกลง ${goal}` : 'บันทึกเสียงลงแทร็กใหม่'}
          keys="R"
          size={size}
          active={recording || status === 'preparing'}
          tone="rec"
          disabled={!song || status === 'preparing' || status === 'saving'}
          onClick={toggleRecord}
          className={clsx(key(recording || status === 'preparing'), !recording && 'text-rec-lamp')}
        >
          {status === 'preparing' || status === 'saving' ? (
            <LoaderCircle size={17} className="animate-spin" />
          ) : recording ? (
            <Square size={14} fill="currentColor" className="animate-rec" />
          ) : (
            <Circle size={16} fill="currentColor" strokeWidth={0} />
          )}
        </IconButton>
      )}
      <IconButton
        label={loop ? 'เลิกเล่นวนซ้ำ' : 'เล่นวนซ้ำตามช่วงสีทองแดงบนไม้บรรทัด'}
        keys="L"
        size={size}
        active={loop}
        tone="copper"
        disabled={recording || !song}
        onClick={toggleSongLoop}
        className={key(loop)}
      >
        <Repeat size={16} />
      </IconButton>
    </div>
  );
}

/** bar, beat and time; counts down before a recording begins */
export function Clock({
  project,
  small,
  bare,
  className,
}: {
  project: Project;
  small?: boolean;
  /** part of a display that is there already */ bare?: boolean;
  className?: string;
}) {
  const bars = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const state = useTransport((s) => s.state);
  const { bpm, timeSignature: ts } = project;
  useFrame(() => {
    const b = bars.current;
    const t = time.current;
    if (!b || !t) return;
    const c = engineNow()?.transport.countdown() ?? null;
    const at = position();
    const p = barPosition(at, ts);
    const text = c ? `อีก ${c.left}` : `${String(p.bar).padStart(3, '0')}.${p.beat}.${p.sixteenth}`;
    if (b.textContent !== text) b.textContent = text;
    const clock = formatTime(beatsToSeconds(at, bpm), 1);
    if (t.textContent !== clock) t.textContent = clock;
  });
  return (
    <div
      role="timer"
      aria-label="ตำแหน่งเล่น"
      data-tip="ห้อง . จังหวะ . เขบ็ตสองชั้น และเวลา"
      className={clsx(
        'flex shrink-0 items-baseline justify-between gap-3 leading-none tabular-nums',
        !bare && 'readout rounded-sm',
        small ? 'h-8 px-2.5 pt-2' : 'h-9 w-[11.25rem] px-3 pt-[9px]',
        state === 'recording' || state === 'counting' ? 'text-rec-high' : 'text-ink',
        className,
      )}
    >
      <span ref={bars} className={clsx('font-semibold', small ? 'text-md' : 'text-xl', 'leading-none!')}>
        001.1.1
      </span>
      <span ref={time} className={clsx('text-dim', small ? 'text-xs' : 'text-sm', 'leading-none!')}>
        00:00.0
      </span>
    </div>
  );
}

export function Tempo({ project }: { project: Project }) {
  const locked = useRecording((s) => s.status !== 'idle');
  const tap = useRef(new TapTempo());
  const drag = useRef<{ y: number; bpm: number } | null>(null);
  const [taps, setTaps] = useState(0);
  return (
    <div className="flex h-9 shrink-0 items-center" role="group" aria-label="ความเร็วเพลง">
      <label data-tip="พิมพ์ค่า หรือลากคำว่า BPM ขึ้นลง" className="flex items-baseline gap-1 pl-2.5">
        <NumberInput
          label="BPM"
          value={project.bpm}
          min={MIN_BPM}
          max={MAX_BPM}
          digits={2}
          disabled={locked}
          onCommit={(v) => {
            setBpm(v);
            endGesture();
          }}
          className="w-12 rounded-xs bg-transparent text-right text-lg leading-none font-semibold outline-accent disabled:opacity-50"
        />
        <span
          className="cursor-ns-resize touch-none text-2xs text-dim select-none"
          onPointerDown={(e) => {
            if (locked) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { y: e.clientY, bpm: project.bpm };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) setBpm(Math.round(d.bpm + (d.y - e.clientY) * (e.shiftKey ? 0.1 : 0.5) * 1) || MIN_BPM);
          }}
          onPointerUp={() => {
            drag.current = null;
            endGesture();
          }}
          onPointerCancel={() => {
            drag.current = null;
            endGesture();
          }}
        >
          BPM
        </span>
      </label>
      <span className="ml-1 flex flex-col">
        <button
          type="button"
          aria-label="เพิ่ม BPM"
          data-tip="เพิ่ม BPM"
          disabled={locked}
          onClick={() => setBpm(Math.floor(project.bpm) + 1)}
          className="flex h-[17px] w-5 items-center justify-center rounded-xs text-dim hover:bg-hover hover:text-ink disabled:opacity-40"
        >
          <ChevronUp size={13} strokeWidth={2.6} />
        </button>
        <button
          type="button"
          aria-label="ลด BPM"
          data-tip="ลด BPM"
          disabled={locked}
          onClick={() => setBpm(Math.ceil(project.bpm) - 1)}
          className="flex h-[17px] w-5 items-center justify-center rounded-xs text-dim hover:bg-hover hover:text-ink disabled:opacity-40"
        >
          <ChevronDown size={13} strokeWidth={2.6} />
        </button>
      </span>
      <button
        type="button"
        aria-label="Tap Tempo"
        data-tip="เคาะตามจังหวะเพลงเพื่อหา BPM"
        disabled={locked}
        onPointerDown={() => {
          const v = tap.current.tap(performance.now());
          setTaps((n) => n + 1);
          if (v) setBpm(v);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          e.stopPropagation();
          if (e.repeat) return;
          const v = tap.current.tap(performance.now());
          setTaps((n) => n + 1);
          if (v) setBpm(v);
        }}
        className="ml-0.5 flex h-full items-center gap-1 px-2 text-xs font-semibold text-dim transition-colors hover:bg-hover hover:text-ink active:bg-accent active:text-on-accent disabled:opacity-40"
      >
        <Hand key={taps} size={14} className={taps ? 'animate-pop' : ''} />
        Tap
      </button>
    </div>
  );
}

export function Signature({ project, className }: { project: Project; className?: string }) {
  const locked = useRecording((s) => s.status !== 'idle');
  const { beats, unit } = project.timeSignature;
  return (
    <Select
      label="Time Signature"
      data-tip="Time Signature"
      value={`${beats}/${unit}`}
      disabled={locked}
      onChange={(e) => {
        const [b, u] = e.target.value.split('/').map(Number);
        setTimeSignature({ beats: b, unit: u });
      }}
      className={clsx('h-9! w-[4.25rem] shrink-0 border-transparent! bg-transparent! hover:bg-hover! text-sm! font-semibold', className)}
    >
      {TIME_SIGNATURES.map((t) => (
        <option key={`${t.beats}/${t.unit}`}>{`${t.beats}/${t.unit}`}</option>
      ))}
    </Select>
  );
}

export function KeyButton({ project, className }: { project: Project; className?: string }) {
  const locked = useRecording((s) => s.status !== 'idle');
  return (
    <Pop
      className="w-[19rem]"
      trigger={
        <button
          type="button"
          disabled={locked}
          aria-label={`คีย์เพลง ${keyShort(project.key)}`}
          data-tip="คีย์เพลง"
          className={clsx(
            'flex h-9 min-w-14 shrink-0 items-center justify-center gap-1 rounded-sm px-2.5 text-sm font-semibold transition-colors hover:bg-hover disabled:opacity-45',
            className,
          )}
        >
          {keyShort(project.key)}
          <ChevronDown size={13} strokeWidth={2.4} className="text-dim" />
        </button>
      }
    >
      <KeyPicker project={project} />
    </Pop>
  );
}

export function MetronomeControl() {
  const s = useSettings();
  return (
    <div className="flex h-9 shrink-0 items-center rounded-sm">
      <IconButton
        label={s.metronome ? 'ปิด Metronome' : 'เปิด Metronome'}
        keys="C"
        size={36}
        active={s.metronome}
        onClick={() => setSettings({ metronome: !s.metronome })}
      >
        <Metronome size={17} />
      </IconButton>
      <Pop
        className="flex w-[21.5rem] flex-col gap-3.5"
        trigger={
          <button
            type="button"
            aria-label="ตั้งค่า Metronome และนับถอยหลัง"
            data-tip="ตั้งค่า Metronome และนับถอยหลัง"
            className="flex h-9 w-5 items-center justify-center rounded-sm text-dim hover:bg-hover hover:text-ink"
          >
            <ChevronDown size={13} strokeWidth={2.4} />
          </button>
        }
      >
        <MetronomeSettings />
        <PopClose asChild>
          <Button size="sm" icon={<AppWindow size={14} />} onClick={() => openTool('metronome')}>
            เปิดหน้าต่าง Metronome
          </Button>
        </PopClose>
      </Pop>
    </div>
  );
}
export function MetronomeSettings() {
  const on = useSettings((s) => s.metronome);
  return (
    <>
      <Switch label="เปิด Metronome" checked={on} onChange={(metronome) => setSettings({ metronome })} />
      <ClickSettings />
    </>
  );
}

/** tempo, metre and key in one button, where there is no room for the full controls */
export function SongButton({ project, className }: { project: Project; className?: string }) {
  const { bpm, timeSignature: ts, key } = project;
  return (
    <button
      type="button"
      data-tip="จังหวะและคีย์เพลง"
      aria-label={`จังหวะและคีย์เพลง: ${bpm} BPM ${ts.beats}/${ts.unit} ${keyShort(key)}`}
      onClick={() => setUi({ dialog: 'song' })}
      className={clsx(
        'flex h-9 shrink-0 items-center gap-2 rounded-sm px-2.5 text-xs whitespace-nowrap text-dim tabular-nums transition-colors hover:bg-hover',
        className,
      )}
    >
      <span>
        <b className="text-sm font-semibold text-ink">{bpm}</b> BPM
      </span>
      <span className="font-semibold text-ink">
        {ts.beats}/{ts.unit}
      </span>
      <span className="font-semibold text-ink">{keyShort(key)}</span>
    </button>
  );
}
