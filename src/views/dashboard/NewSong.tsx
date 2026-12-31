'use client';
import { clsx } from 'clsx';
import { ChevronDown, Disc3, FileUp, Guitar, Hand, Mic, Minus, Music4, Plus, Drum, AudioWaveform, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { STARTERS, type Starter } from '@/library/starters';
import { keyName } from '@/model/theory';
import { TIME_SIGNATURES } from '@/model/time';
import { MAX_BPM, MIN_BPM, type MusicalKey, type TimeSignature } from '@/model/types';
import { TapTempo } from '@/studio/actions/project';
import { go } from '@/studio/route';
import { newProject } from '@/studio/session';
import { toast } from '@/store/toasts';
import { Button, IconButton } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import type { Icon } from '@/ui/icons';
import type { Tone } from '@/ui/tone';
import { Pop } from '@/ui/Overlay';
import { KeyGrid } from '../studio/bar/KeyPicker';

const ICON = { blank: Square, voice: Mic, beat: Drum, band: Guitar, edm: AudioWaveform } as unknown as Record<Starter['id'], Icon>;

const TONE: Record<Starter['id'], Tone> = { blank: 'brand', voice: 'voice', beat: 'drums', band: 'guitar', edm: 'pro' };

/** everything a song needs to begin: name, starting point, tempo, metre and key */
export function NewSong({
  onOpenFile,
  onMaster,
  onDemo,
  titled = true,
}: {
  onOpenFile: () => void;
  /** a finished song only needs its last step */ onMaster: () => Promise<void>;
  onDemo?: () => void;
  titled?: boolean;
}) {
  const [reading, setReading] = useState(false);
  const [name, setName] = useState('');
  const [from, setFrom] = useState<Starter['id']>('blank');
  const [own, setOwn] = useState<number | null>(null);
  const [ts, setTs] = useState<TimeSignature>({ beats: 4, unit: 4 });
  const [key, setKey] = useState<MusicalKey>({ tonic: 0, mode: 'major' });
  const [busy, setBusy] = useState(false);
  const tap = useRef(new TapTempo());
  const [taps, setTaps] = useState(0);
  const starter = STARTERS.find((s) => s.id === from)!;
  const bpm = own ?? starter.bpm;
  const step = (d: number): void => setOwn(Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(bpm) + d)));
  const create = async (): Promise<void> => {
    setBusy(true);
    try {
      go({ page: 'studio', id: await newProject({ name, bpm, timeSignature: ts, key }, starter.build) });
    } catch {
      setBusy(false);
      toast('error', 'สร้างเพลงไม่สำเร็จ พื้นที่เก็บข้อมูลอาจเต็ม ลองลบเพลงที่ไม่ใช้');
    }
  };
  const beat = (): void => {
    const v = tap.current.tap(performance.now());
    setTaps((n) => n + 1);
    if (v) setOwn(v);
  };
  return (
    <form
      aria-label="สร้างเพลงใหม่"
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      {titled && <h2 className="text-lg font-semibold">สร้างเพลงใหม่</h2>}
      <label className="block text-xs text-dim">
        ชื่อเพลง
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          placeholder="เพลงใหม่"
          autoComplete="off"
          className="field mt-1 h-10! w-full text-sm! text-ink"
        />
      </label>
      <div>
        <p id="starter" className="text-xs text-dim">
          เริ่มจาก
        </p>
        <div role="radiogroup" aria-labelledby="starter" aria-describedby="starter-about" className="mt-1 grid grid-cols-2 gap-1">
          {STARTERS.map((s, i) => {
            const I = ICON[s.id];
            const on = s.id === from;
            return (
              <button
                key={s.id}
                data-tone={TONE[s.id]}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => setFrom(s.id)}
                onKeyDown={(e) => {
                  const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
                  if (!d) return;
                  e.preventDefault();
                  const k = (i + d + STARTERS.length) % STARTERS.length;
                  setFrom(STARTERS[k].id);
                  (e.currentTarget.parentElement!.children[k] as HTMLElement).focus();
                }}
                className={clsx(
                  'flex h-11 items-center gap-2.5 rounded-sm px-3 text-left text-sm transition-colors',
                  on
                    ? 'bg-accent-low font-semibold outline-[1.5px] outline-accent outline-solid'
                    : 'bg-accent-low/45 hover:bg-accent-low/80',
                )}
              >
                <I size={18} className="shrink-0 text-accent" />
                <span className="truncate">{s.name}</span>
              </button>
            );
          })}
        </div>
        <p id="starter-about" aria-live="polite" className="mt-2 min-h-9 text-2xs text-dim">
          {starter.about}
        </p>
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div className="text-xs text-dim">
          ความเร็ว (BPM)
          <div className="mt-1 flex h-10 items-center rounded-sm bg-well p-1">
            <IconButton label="ลด BPM" size={30} onClick={() => step(-1)}>
              <Minus size={15} />
            </IconButton>
            <NumberInput
              label="BPM"
              value={bpm}
              min={MIN_BPM}
              max={MAX_BPM}
              digits={2}
              onCommit={setOwn}
              className="h-full w-0 min-w-0 flex-1 rounded-xs bg-transparent text-center text-lg font-semibold text-ink outline-accent"
            />
            <IconButton label="เพิ่ม BPM" size={30} onClick={() => step(1)}>
              <Plus size={15} />
            </IconButton>
            <button
              type="button"
              aria-label="Tap Tempo"
              data-tip="เคาะตามจังหวะเพลงเพื่อหา BPM"
              onPointerDown={beat}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                  e.preventDefault();
                  beat();
                }
              }}
              className="ml-0.5 flex h-[30px] items-center gap-1 rounded-sm bg-control px-2.5 font-semibold text-ink transition-colors hover:bg-hover active:bg-accent active:text-on-accent"
            >
              <Hand key={taps} size={14} className={taps ? 'animate-pop' : ''} />
              Tap
            </button>
          </div>
        </div>
        <label className="text-xs text-dim">
          Time Signature
          <Select
            label="Time Signature"
            value={`${ts.beats}/${ts.unit}`}
            onChange={(e) => {
              const [beats, unit] = e.target.value.split('/').map(Number);
              setTs({ beats, unit });
            }}
            className="mt-1 block h-10! w-24 text-sm! font-semibold text-ink"
          >
            {TIME_SIGNATURES.map((t) => (
              <option key={`${t.beats}/${t.unit}`}>{`${t.beats}/${t.unit}`}</option>
            ))}
          </Select>
        </label>
      </div>
      <div className="text-xs text-dim">
        คีย์เพลง
        <Pop
          className="w-[19rem]"
          trigger={
            <button
              type="button"
              aria-label={`คีย์เพลง ${keyName(key)}`}
              className="field mt-1 flex h-10! w-full items-center justify-between text-sm! font-semibold text-ink"
            >
              {keyName(key)}
              <ChevronDown size={15} className="text-dim" />
            </button>
          }
        >
          <KeyGrid value={key} onChange={setKey} />
        </Pop>
      </div>
      <Button type="submit" look="primary" size="lg" busy={busy} className="w-full">
        สร้างเพลง
      </Button>
      <div className="flex flex-col gap-0.5 border-t border-line pt-3">
        <Button look="quiet" size="sm" className="h-9! justify-start!" icon={<FileUp size={16} />} onClick={onOpenFile}>
          เปิดไฟล์โปรเจกต์ เสียง หรือ MIDI
        </Button>
        <Button
          look="quiet"
          size="sm"
          className="h-9! justify-start!"
          icon={<Disc3 size={16} />}
          busy={reading}
          onClick={() => {
            setReading(true);
            void onMaster().finally(() => setReading(false));
          }}
        >
          Mastering ไฟล์เพลงที่ทำเสร็จแล้ว
        </Button>
        {onDemo && (
          <Button look="quiet" size="sm" className="h-9! justify-start!" icon={<Music4 size={16} />} onClick={onDemo}>
            เปิดเพลงตัวอย่างมาลองแก้
          </Button>
        )}
      </div>
    </form>
  );
}
