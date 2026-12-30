'use client';
import { Drum, Grid3x3, Guitar, Piano } from 'lucide-react';
import type { Target } from '@/audio/engine/performer';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import type { Fretted } from '@/model/fretting';
import type { MusicalKey } from '@/model/types';
import { setSettings, useSettings, type Faces } from '@/store/settings';
import { Segmented, Switch } from '@/ui/Button';
import { PianoKeys } from '../shared/Piano';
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
export function DrumFace({ short }: { /** next to other buttons on a phone */ short?: boolean }) {
  return (
    <Segmented
      size="bar"
      label="วิธีเล่นกลอง"
      value={useFace('drums')}
      onChange={(v) => setFace('drums', v)}
      options={[
        {
          value: 'kit',
          label: short ? 'ชุดกลอง' : <Face icon={<Drum size={14} />}>ชุดกลองจำลอง</Face>,
          tip: short ? 'ชุดกลองจำลอง' : undefined,
        },
        { value: 'pads', label: short ? 'Pad' : <Face icon={<Grid3x3 size={14} />}>Drum Pad</Face>, tip: short ? 'Drum Pad' : undefined },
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
export function NeckBar({ kind }: { kind: Fretted }) {
  const face = useFace(kind);
  const mode = useSettings((s) => s.guitarMode);
  return (
    <>
      <Segmented
        size="bar"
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
          size="bar"
          label="โหมดการเล่นกีตาร์"
          value={mode}
          onChange={(guitarMode) => setSettings({ guitarMode })}
          options={[
            { value: 'single', label: 'Single', tip: 'Single Note' },
            { value: 'chord', label: 'Chord' },
            { value: 'strum', label: 'Strum' },
          ]}
        />
      )}
    </>
  );
}
/** how the neck looks, and what a finger that moves along a string does */
export function NeckOptions({ kind }: { kind: Fretted }) {
  const s = useSettings();
  return (
    <>
      <div>
        <p className="mb-1.5 text-sm">ชื่อโน้ตบนคอ</p>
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
        <p className="mb-1.5 text-sm">จำนวนเฟรตที่เห็น</p>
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
      {(kind === 'bass' || s.guitarMode === 'single') && (
        <Switch
          label="Slide"
          hint={s.slide ? 'ลากนิ้วตามสายแล้วเสียงไหลต่อเนื่อง' : 'ลากนิ้วตามสายแล้วดีดใหม่ทุกเฟรต'}
          checked={s.slide}
          onChange={(slide) => setSettings({ slide })}
        />
      )}
      {kind === 'guitar' && s.guitarMode === 'strum' && <StrumSpeed />}
    </>
  );
}

/** where the notes are played: a neck for bass and guitar, unless a keyboard is wanted, and a keyboard for everything else */
export function Surface({
  kind,
  preset,
  songKey,
  to,
  velocity,
  range,
  className,
}: {
  kind: Fretted | null;
  preset: InstrumentPreset;
  songKey: MusicalKey;
  to: Target;
  velocity?: number;
  /** with the small keyboard for its size and range */
  range?: boolean;
  className?: string;
}) {
  const face = useSettings((s) => (kind ? s.faces[kind] : 'keys'));
  const mode = useNeckMode(kind);
  return kind && face === 'neck' ? (
    <Fretboard key={kind} kind={kind} preset={preset} songKey={songKey} to={to} velocity={velocity} mode={mode} className={className} />
  ) : (
    <PianoKeys preset={preset} songKey={songKey} to={to} velocity={velocity} range={range} className={className} />
  );
}
