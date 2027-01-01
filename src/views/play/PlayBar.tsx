'use client';
import { clsx } from 'clsx';
import { Cable, Keyboard as KeyboardIcon, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import type { Target } from '@/audio/engine/performer';
import { ENGINE_PARAMS } from '@/audio/instruments/presets';
import type { Fretted } from '@/model/fretting';
import { n, type NumberParam } from '@/model/params';
import { engineNow, getEngine } from '@/studio/engine';
import { hasOwnKeys, KEY_LAYOUTS, resetNoteKeys } from '@/studio/noteKeys';
import type { Source } from '@/studio/sources';
import { useMidi } from '@/studio/useInputs';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi } from '@/store/ui';
import { BAR_BUTTON, Button, IconButton, Switch } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { formatDb } from '@/ui/level';
import { Pop, PopClose } from '@/ui/Overlay';
import { openKeyLayouts } from './KeyLayouts';
import { useNoteLearning } from './learn';
import { NeckOptions } from './Stage';

/** one line in a list of options: its name at the left, its control at the right */
const Line = ({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) => (
  <label className="flex min-h-8 items-center justify-between gap-3 text-sm" data-tip={tip}>
    {label}
    {children}
  </label>
);
const RANGE = 'w-28 min-w-0';
const Part = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <section className={clsx('flex flex-col gap-2', className)}>{children}</section>
);

const LENGTHS: [number, string][] = [
  [0, 'ตามที่กดค้าง'],
  [4, '1/1'],
  [2, '1/2'],
  [1, '1/4'],
  [0.5, '1/8'],
  [0.25, '1/16'],
];
/** how long a note lasts, whatever the finger does */
function NoteLength() {
  const v = useSettings((s) => s.noteLength);
  return (
    <Line label="ความยาวโน้ต" tip="ความยาวของทุกโน้ตที่เล่น นับตาม BPM ของเพลง">
      <Select
        label="ความยาวโน้ต"
        value={v}
        onChange={(e) => setSettings({ noteLength: Number(e.target.value) })}
        className={clsx('w-[8.6rem]', v > 0 && 'text-accent-high')}
      >
        {LENGTHS.map(([x, label]) => (
          <option key={x} value={x}>
            {label}
          </option>
        ))}
      </Select>
    </Line>
  );
}
/** the loudness of the instrument, without looking for its knob */
function VolumeControl({ src }: { src: Source }) {
  const def = ENGINE_PARAMS[src.preset.engine].find((d): d is NumberParam => d.kind === 'number' && d.key === 'level');
  if (!def) return null;
  const v = n(src.params, 'level', def.default);
  return (
    <Line label="Volume">
      <span className="flex items-center gap-2">
        <input
          type="range"
          aria-label="Volume ของเครื่องดนตรี"
          min={def.min}
          max={def.max}
          step={0.5}
          value={v}
          onChange={(e) => src.set({ level: Number(e.target.value) })}
          onPointerUp={src.end}
          onKeyUp={src.end}
          className={RANGE}
        />
        <span className="w-9 text-right text-xs tabular-nums">{formatDb(v)}</span>
      </span>
    </Line>
  );
}
function Transpose() {
  const v = useSettings((s) => s.transpose);
  const set = (x: number): void => {
    engineNow()?.performer.releaseKeys();
    setSettings({ transpose: Math.min(12, Math.max(-12, x)) });
  };
  const text = v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0';
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 text-sm">
      Transpose
      <span className="flex items-center gap-1">
        <IconButton label="ลด Transpose ครึ่งเสียง" size={32} className="bg-control/70" disabled={v <= -12} onClick={() => set(v - 1)}>
          <Minus size={15} />
        </IconButton>
        <button
          type="button"
          aria-label={`Transpose ${text}`}
          data-tip="ย้ายคีย์ที่เล่น กดเพื่อกลับเป็น 0"
          onClick={() => set(0)}
          className={clsx('h-8 w-10 rounded-xs text-center font-semibold tabular-nums hover:text-ink', v !== 0 && 'text-accent-high')}
        >
          {text}
        </button>
        <IconButton label="เพิ่ม Transpose ครึ่งเสียง" size={32} className="bg-control/70" disabled={v >= 12} onClick={() => set(v + 1)}>
          <Plus size={15} />
        </IconButton>
      </span>
    </div>
  );
}
/** loudness of the keys: by where they are hit, or always the same */
function Touch({ drum }: { drum?: boolean }) {
  const even = useSettings((s) => s.evenTouch);
  const v = useSettings((s) => s.typingVelocity);
  return (
    <>
      <Line label="Velocity" tip={drum ? 'แรงตีเมื่อเล่นด้วยคีย์บอร์ดคอม' : 'น้ำหนักของคีย์บอร์ดคอมและปุ่มคอร์ด'}>
        <span className="flex items-center gap-2">
          <input
            type="range"
            aria-label={drum ? 'Velocity ของกลอง' : 'Velocity ของคีย์'}
            min={1}
            max={127}
            value={v}
            onChange={(e) => setSettings({ typingVelocity: Number(e.target.value) })}
            className={RANGE}
          />
          <span className="w-9 text-right text-xs tabular-nums">{v}</span>
        </span>
      </Line>
      <Switch
        label={drum ? 'ดังเท่ากันทุกครั้ง' : 'ดังเท่ากันทุกคีย์'}
        hint={drum ? (even ? 'ทุกครั้งที่ตีดังตามค่า Velocity' : 'ตีกลางหนังดังกว่าตีขอบ') : even ? 'ทุกคีย์ดังตามค่า Velocity' : 'กดใกล้ขอบล่างดังกว่าใกล้ขอบบน'}
        checked={even}
        onChange={(evenTouch) => setSettings({ evenTouch })}
      />
    </>
  );
}

/** Everything about playing that is set once in a while. What is used all the time stays in the bar beside it. */
export function PlayOptions({
  src,
  drum,
  neck,
  remote,
  onLearn,
  side = 'top',
}: {
  src: Source;
  drum?: boolean;
  /** the neck that is in view */ neck?: Fretted | null;
  /** the sound is made somewhere else */ remote?: boolean;
  onLearn?: () => void;
  side?: 'top' | 'bottom';
}) {
  const midi = useMidi();
  const layout = useSettings((s) => s.keyLayout);
  // something here makes the instrument sound or play differently from what the hand does
  const changed = useSettings(
    (s) => s.evenTouch || (!drum && (s.transpose !== 0 || s.noteLength > 0)) || midi.outputs.some((o) => o.id === s.midiThru),
  );
  return (
    <Pop
      align="end"
      side={side}
      className={clsx('gap-x-7 gap-y-3 p-4!', neck ? 'grid w-[19.5rem] sm:w-[38rem] sm:grid-cols-2' : 'flex w-[19.5rem] flex-col')}
      trigger={
        <button
          type="button"
          aria-label="ตัวเลือกการเล่น"
          data-tip={changed ? 'มีตัวเลือกที่เปิดใช้อยู่' : undefined}
          className={clsx(BAR_BUTTON, 'relative gap-1.5 text-dim hover:bg-control hover:text-ink data-[state=open]:bg-control')}
        >
          <SlidersHorizontal size={15} />
          <span>
            ตัวเลือก<span className="max-lg:hidden">การเล่น</span>
          </span>
          {changed && <i aria-hidden className="size-1.5 rounded-full bg-accent" />}
        </button>
      }
    >
      {neck && (
        <Part>
          <NeckOptions kind={neck} />
        </Part>
      )}
      <Part className={clsx(neck && 'max-sm:border-t max-sm:border-line max-sm:pt-3 sm:col-start-2 sm:row-span-2 sm:row-start-1')}>
        {!remote && <VolumeControl src={src} />}
        {!drum && <Transpose />}
        {!drum && <NoteLength />}
        <Touch drum={drum} />
      </Part>
      <Part className="border-t border-line pt-3">
        {!drum && (
          <div className="flex min-h-8 items-center justify-between gap-3 text-sm">
            ผังปุ่มคีย์บอร์ด
            <PopClose asChild>
              <Button
                size="sm"
                aria-label="เลือกผังปุ่มคีย์บอร์ด"
                icon={<KeyboardIcon size={14} />}
                onClick={() => void setTimeout(openKeyLayouts)}
              >
                {KEY_LAYOUTS.find((l) => l.id === layout)!.label}
              </Button>
            </PopClose>
          </div>
        )}
        {onLearn && (
          <div className={clsx('flex min-h-8 items-center justify-between gap-3 text-sm', !drum && 'max-md:hidden')}>
            {drum ? 'ปุ่มหรือแพดของแต่ละชิ้น' : 'ปุ่มของแต่ละโน้ต'}
            <PopClose asChild>
              <Button
                size="sm"
                icon={<KeyboardIcon size={14} />}
                onClick={() => {
                  onLearn();
                  setUi({ typing: true });
                }}
              >
                กำหนดปุ่ม
              </Button>
            </PopClose>
          </div>
        )}
        <div className="flex min-h-8 items-center justify-between gap-3">
          <MidiStatus pads={drum} />
          <MidiOut />
        </div>
      </Part>
    </Pop>
  );
}
/** the bar above an instrument: what is needed while playing, and one button for the rest */
export const PlayRow = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div
    className={clsx(
      'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 bg-panel px-3 py-1.5 max-lg:gap-x-2 max-sm:gap-x-0.5 max-sm:px-2',
      className,
    )}
  >
    {children}
  </div>
);

/** while keys are being chosen: what to do next, and the way out */
export function Learning({ hint, own, onReset, onDone }: { hint: string; own: boolean; onReset: () => void; onDone: () => void }) {
  return (
    <>
      <p role="status" className="min-w-0 flex-1 basis-40 text-xs text-accent-high">
        {hint}
      </p>
      {own && (
        <Button size="sm" look="quiet" onClick={onReset}>
          คืนปุ่มเดิมทั้งหมด
        </Button>
      )}
      <Button size="sm" look="primary" aria-pressed icon={<KeyboardIcon size={14} />} onClick={onDone}>
        เสร็จแล้ว
      </Button>
    </>
  );
}
/** play a note, then press the key that should play it */
export function KeyLearning({ box, to, onDone }: { box: React.RefObject<HTMLElement | null>; to: Target; onDone: () => void }) {
  const own = useSettings((s) => hasOwnKeys(s.noteKeys, s.keyLayout));
  const hint = useNoteLearning(box, to, true);
  return (
    <Learning
      hint={hint}
      own={own}
      onDone={onDone}
      onReset={() => {
        resetNoteKeys();
        toast('info', 'คืนปุ่มโน้ตเป็นค่าเดิมแล้ว');
      }}
    />
  );
}
/** the MIDI keyboard or pads that were found, or the way to connect them */
export function MidiStatus({ pads }: { pads?: boolean }) {
  const m = useMidi();
  const what = pads ? 'แพด MIDI' : 'คีย์บอร์ด MIDI';
  if (m.state === 'unsupported') return null;
  if (m.state === 'ready')
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-dim">
        <i className={`size-2 shrink-0 rounded-full transition-colors ${m.active ? 'bg-accent' : 'bg-edge'}`} />
        <span className="truncate">{m.inputs.length ? m.inputs.map((i) => i.name).join(', ') : `เสียบ${what}แล้วเล่นได้ทันที`}</span>
      </span>
    );
  return (
    <button
      type="button"
      className="rounded-xs text-left text-xs text-dim underline decoration-edge underline-offset-4 hover:text-ink"
      onClick={() =>
        void getEngine()
          .then((e) => e.midi.connect())
          .then((ok) => {
            if (!ok) toast('warning', 'เบราว์เซอร์ปิดกั้น MIDI อยู่ อนุญาต MIDI ในการตั้งค่าของเว็บนี้แล้วกดอีกครั้ง');
          })
      }
    >
      เชื่อมต่อ{what}
    </button>
  );
}

/** what is played by hand also goes to a synth or another program */
export function MidiOut() {
  const midi = useMidi();
  const id = useSettings((s) => s.midiThru);
  const channel = useSettings((s) => s.midiThruChannel);
  const on = midi.outputs.some((o) => o.id === id);
  if (midi.state === 'unsupported') return null;
  return (
    <Pop
      align="end"
      className="flex w-72 flex-col gap-3 text-sm"
      trigger={
        <Button size="sm" aria-pressed={on} className={clsx(on && 'bg-accent-low! text-accent-high')} icon={<Cable size={14} />}>
          MIDI Out
        </Button>
      }
    >
      <p className="text-xs text-dim">ส่งโน้ตที่เล่นจากหน้าจอ คีย์บอร์ด หรือแพด ออกไปยังซินธ์หรือโปรแกรมอื่นพร้อมกับเสียงในแอป</p>
      {midi.state === 'ready' ? (
        <>
          <label className="text-xs text-dim">
            อุปกรณ์ปลายทาง
            <Select
              label="อุปกรณ์ MIDI Out"
              value={on ? id : ''}
              onChange={(e) => setSettings({ midiThru: e.target.value })}
              className="mt-1 w-full text-ink"
            >
              <option value="">ไม่ส่งออก</option>
              {midi.outputs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </Select>
          </label>
          {midi.outputs.length === 0 && <p className="text-xs">ยังไม่พบอุปกรณ์ MIDI Out เสียบแล้วจะขึ้นในรายการทันที</p>}
          <label className="text-xs text-dim">
            MIDI Channel
            <Select
              label="MIDI Out Channel"
              value={channel}
              onChange={(e) => setSettings({ midiThruChannel: Number(e.target.value) })}
              className="mt-1 w-full text-ink"
            >
              {Array.from({ length: 16 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </Select>
          </label>
        </>
      ) : (
        <Button
          size="sm"
          onClick={() =>
            void getEngine()
              .then((e) => e.midi.connect())
              .then((ok) => {
                if (!ok) toast('warning', 'เบราว์เซอร์ปิดกั้น MIDI อยู่ อนุญาต MIDI ในการตั้งค่าของเว็บนี้แล้วกดอีกครั้ง');
              })
          }
        >
          เชื่อมต่ออุปกรณ์ MIDI
        </Button>
      )}
    </Pop>
  );
}
