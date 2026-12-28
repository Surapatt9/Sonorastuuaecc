'use client';
import { clsx } from 'clsx';
import { Drum, Grid3x3, Guitar, Piano, SlidersHorizontal } from 'lucide-react';
import type { Target } from '@/audio/engine/performer';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import type { Fretted } from '@/model/fretting';
import type { MusicalKey } from '@/model/types';
import { setSettings, useSettings, type Faces } from '@/store/settings';
import { Button, Segmented } from '@/ui/Button';
import { Pop } from '@/ui/Overlay';
import { PianoKeys } from '../shared/Keyboard';
import { StrumSpeed } from './ChordBar';
import { FRETS, Fretboard, type NeckMode } from '../tools/Fretboard';

export const useFace = <K extends keyof Faces>(k: K): Faces[K] => useSettings((s) => s.faces[k]);
export const setFace = <K extends keyof Faces>(k: K, v: Faces[K]): void =>
  setSettings({ faces: { ...useSettings.getState().faces, [k]: v } });

const Face = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <>
    {icon}
    {children}
  </>
);
/** the drawn drum set, or the plain pads */
export function DrumFace() {
  return (
    <Segmented
      size="sm"
      label="วิธีเล่นกลอง"
      value={useFace('drums')}
      onChange={(v) => setFace('drums', v)}
      options={[
        { value: 'kit', label: <Face icon={<Drum size={14} />}>ชุดกลองจำลอง</Face> },
        { value: 'pads', label: <Face icon={<Grid3x3 size={14} />}>Drum Pad</Face> },
      ]}
    />
  );
}
/** the mode the neck is in; a bass and a keyboard only have single notes */
export function useNeckMode(kind: Fretted | null): NeckMode {
  const mode = useSettings((s) => s.guitarMode);
  const face = useSettings((s) => (kind ? s.faces[kind] : 'keys'));
  return kind === 'guitar' && face === 'neck' ? mode : 'single';
}
/** neck or keys, and what a touch on the neck does */
export function NeckBar({ kind, className }: { kind: Fretted; className?: string }) {
  const face = useFace(kind);
  const s = useSettings();
  return (
    <div className={clsx('flex flex-wrap items-center gap-1.5', className)}>
      <Segmented
        size="sm"
        label={kind === 'bass' ? 'วิธีเล่นเบส' : 'วิธีเล่นกีตาร์'}
        value={face}
        onChange={(v) => setFace(kind, v)}
        options={[
          { value: 'neck', label: <Face icon={<Guitar size={14} />}>{kind === 'bass' ? 'คอเบส' : 'คอกีตาร์'}</Face> },
          { value: 'keys', label: <Face icon={<Piano size={14} />}>คีย์บอร์ด</Face> },
        ]}
      />
      {face === 'neck' && kind === 'guitar' && (
        <Segmented
          size="sm"
          label="โหมดการเล่นกีตาร์"
          value={s.guitarMode}
          onChange={(guitarMode) => setSettings({ guitarMode })}
          options={[
            { value: 'single', label: 'Single Note' },
            { value: 'chord', label: 'Chord' },
            { value: 'strum', label: 'Strum' },
          ]}
        />
      )}
      {face === 'neck' && (kind === 'bass' || s.guitarMode === 'single') && (
        <button
          type="button"
          role="switch"
          aria-checked={s.slide}
          data-tip={s.slide ? 'ลากนิ้วตามสายแล้วเสียงไหลต่อเนื่องโดยไม่ดีดใหม่' : 'ลากนิ้วตามสายแล้วดีดใหม่ทุกเฟรต'}
          onClick={() => setSettings({ slide: !s.slide })}
          className={clsx(
            'h-7 rounded-sm px-2 text-xs font-medium transition-colors',
            s.slide ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          Slide
        </button>
      )}
      {face === 'neck' && (
        <Pop
          align="start"
          className="flex w-72 flex-col gap-3 text-sm"
          trigger={
            <Button size="sm" icon={<SlidersHorizontal size={13} />}>
              มุมมองคอ
            </Button>
          }
        >
          <div>
            <p className="mb-1.5">ชื่อโน้ตบนคอ</p>
            <Segmented
              size="sm"
              className="w-full"
              label="ชื่อโน้ตบนคอ"
              value={s.neckNames}
              onChange={(neckNames) => setSettings({ neckNames })}
              options={[
                { value: 'key', label: 'เฉพาะในคีย์' },
                { value: 'all', label: 'ทุกโน้ต' },
                { value: 'off', label: 'ซ่อน' },
              ]}
            />
          </div>
          <div>
            <p className="mb-1.5">จำนวนเฟรตที่เห็น</p>
            <Segmented
              size="sm"
              className="w-full"
              label="จำนวนเฟรตที่เห็น"
              value={String(s.neckFrets)}
              onChange={(v) => setSettings({ neckFrets: Number(v) })}
              options={[
                { value: '0', label: 'พอดีจอ' },
                { value: '5', label: '5' },
                { value: '7', label: '7' },
                { value: '12', label: '12' },
                { value: String(FRETS), label: `ทั้งคอ` },
              ]}
            />
          </div>
          {kind === 'guitar' && s.guitarMode === 'strum' && <StrumSpeed />}
          <p className="text-xs text-dim">เฟรตน้อยลงช่องจะใหญ่ขึ้น ใช้ลูกศรท้ายคอเลื่อนไปช่วงเสียงอื่น</p>
        </Pop>
      )}
    </div>
  );
}

/** where the notes are played: a neck for bass and guitar, unless a keyboard is wanted, and a keyboard for everything else */
export function Surface({
  kind,
  preset,
  songKey,
  to,
  velocity,
  className,
}: {
  kind: Fretted | null;
  preset: InstrumentPreset;
  songKey: MusicalKey;
  to: Target;
  velocity?: number;
  className?: string;
}) {
  const face = useSettings((s) => (kind ? s.faces[kind] : 'keys'));
  const mode = useNeckMode(kind);
  return kind && face === 'neck' ? (
    <Fretboard key={kind} kind={kind} preset={preset} songKey={songKey} to={to} velocity={velocity} mode={mode} className={className} />
  ) : (
    <PianoKeys preset={preset} songKey={songKey} to={to} velocity={velocity} className={className} />
  );
}
