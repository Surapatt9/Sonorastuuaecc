'use client';
import { clsx } from 'clsx';
import { Cable, Keyboard as KeyboardIcon, SlidersHorizontal } from 'lucide-react';
import { ENGINE_PARAMS } from '@/audio/instruments/presets';
import { n, type NumberParam } from '@/model/params';
import type { Target } from '@/audio/engine/performer';
import { getEngine } from '@/studio/engine';
import { resetNoteKeys } from '@/studio/noteKeys';
import type { Source } from '@/studio/sources';
import { useMidi } from '@/studio/useInputs';
import { setSettings, useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi } from '@/store/ui';
import { Button } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { formatDb } from '@/ui/level';
import { Pop } from '@/ui/Overlay';
import { useNoteLearning } from './learn';

/** controls that stand in a row where there is room, and behind one button on a phone */
export function More({ narrow, children }: { narrow: boolean; children: React.ReactNode }) {
  if (!narrow) return children;
  return (
    <Pop
      align="end"
      side="top"
      className="flex max-w-[20rem] flex-wrap items-center gap-x-4 gap-y-3"
      trigger={
        <Button size="sm" icon={<SlidersHorizontal size={13} />}>
          ตัวเลือกการเล่น
        </Button>
      }
    >
      {children}
    </Pop>
  );
}
const LENGTHS: [number, string][] = [
  [0, 'ตามที่กดค้าง'],
  [4, '1/1'],
  [2, '1/2'],
  [1, '1/4'],
  [0.5, '1/8'],
  [0.25, '1/16'],
];
/** how long a note lasts, whatever the finger does */
export function NoteLength({ bare }: { /** where there is no room for a label */ bare?: boolean }) {
  const v = useSettings((s) => s.noteLength);
  return (
    <label className="flex items-center gap-1.5 text-xs text-dim" data-tip="ความยาวของทุกโน้ตที่เล่น นับตาม BPM ของเพลง">
      {!bare && 'ความยาวโน้ต'}
      <Select
        label="ความยาวโน้ต"
        value={v}
        onChange={(e) => setSettings({ noteLength: Number(e.target.value) })}
        className={clsx('h-7! w-[7.4rem]', v > 0 && 'text-accent-high')}
      >
        {LENGTHS.map(([x, label]) => (
          <option key={x} value={x}>
            {bare ? `โน้ต ${x ? label : 'ตามที่กด'}` : label}
          </option>
        ))}
      </Select>
    </label>
  );
}
/** the loudness of the instrument, without looking for its knob */
export function VolumeControl({ src }: { src: Source }) {
  const def = ENGINE_PARAMS[src.preset.engine].find((d): d is NumberParam => d.kind === 'number' && d.key === 'level');
  if (!def) return null;
  const v = n(src.params, 'level', def.default);
  return (
    <label className="flex items-center gap-1.5 text-xs text-dim">
      Volume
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
        className="w-20"
      />
      <span className="w-12 text-ink tabular-nums">{formatDb(v)}</span>
    </label>
  );
}
/** play a note, then press the key that should play it */
export function KeyLearning({
  box,
  to,
  learning,
  onChange,
}: {
  box: React.RefObject<HTMLElement | null>;
  to: Target;
  learning: boolean;
  onChange: (on: boolean) => void;
}) {
  const own = useSettings((s) => Object.keys(s.noteKeys).length > 0);
  const hint = useNoteLearning(box, to, learning);
  return (
    <>
      <Button
        size="sm"
        aria-pressed={learning}
        look={learning ? 'primary' : 'normal'}
        className="max-md:hidden"
        icon={<KeyboardIcon size={14} />}
        onClick={() => {
          onChange(!learning);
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
            resetNoteKeys();
            toast('info', 'คืนปุ่มโน้ตเป็นค่าเดิมแล้ว');
          }}
        >
          คืนปุ่มเดิมทั้งหมด
        </Button>
      )}
      {learning && (
        <p role="status" className="min-w-0 basis-52 text-xs text-accent-high">
          {hint}
        </p>
      )}
    </>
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
