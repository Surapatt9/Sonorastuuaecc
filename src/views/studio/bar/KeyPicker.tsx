'use client';
import { clsx } from 'clsx';
import { useState } from 'react';
import { instrumentFromPreset } from '@/audio/instruments/presets';
import { diatonicChords, keyName, keySignature, tonicName, type Chord } from '@/model/theory';
import type { MusicalKey, Project } from '@/model/types';
import { setKey } from '@/studio/actions/project';
import { getEngine } from '@/studio/engine';
import { Segmented, Switch } from '@/ui/Button';

export async function playChord(c: Chord): Promise<void> {
  try {
    const e = await getEngine();
    await e.resume();
    await e.preview.phrase(
      instrumentFromPreset('grand-piano'),
      c.pitches.map((p) => [0, p, 92, 1.1]),
      `chord-${c.degree}`,
    );
  } catch {
    /* the sound could not be loaded; the picker still works */
  }
}

/** the twelve tonics of one mode */
export function KeyGrid({ value, onChange }: { value: MusicalKey; onChange: (k: MusicalKey) => void }) {
  return (
    <>
      <Segmented
        className="flex"
        label="โหมดของคีย์"
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: 'major', label: 'Major' },
          { value: 'minor', label: 'Minor' },
        ]}
      />
      <div role="radiogroup" aria-label="โน้ตหลักของคีย์" className="mt-2 grid grid-cols-6 gap-1">
        {Array.from({ length: 12 }, (_, tonic) => {
          const on = tonic === value.tonic;
          const k = { ...value, tonic };
          return (
            <button
              key={tonic}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={keyName(k)}
              onClick={() => onChange(k)}
              className={clsx(
                'h-9 rounded-sm text-sm transition-colors',
                on ? 'bg-accent font-semibold text-on-accent' : 'bg-control hover:bg-hover',
              )}
            >
              {tonicName(k)}
            </button>
          );
        })}
      </div>
    </>
  );
}

export function KeyPicker({ project }: { project: Project }) {
  const [transpose, setTranspose] = useState(true);
  const { key } = project;
  const sf = keySignature(key);
  const melodic = project.tracks.some((t) => t.type !== 'drum' && t.clips.some((c) => c.kind === 'midi' && c.notes.length));
  return (
    <div className="flex flex-col gap-3">
      <div>
        <KeyGrid value={key} onChange={(k) => setKey(k, transpose)} />
      </div>
      {melodic && (
        <Switch label="ย้ายโน้ตตามคีย์ใหม่" hint="เลื่อนโน้ตทุกแทร็กยกเว้นกลอง เสียงที่อัดไว้ไม่เปลี่ยน" checked={transpose} onChange={setTranspose} />
      )}
      <div>
        <p className="text-xs text-dim">
          คอร์ดในคีย์ {keyName(key)}
          {sf ? ` (${Math.abs(sf)} ${sf > 0 ? 'ชาร์ป' : 'แฟลต'})` : ''} คลิกเพื่อฟัง
        </p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {diatonicChords(key).map((c) => (
            <button
              key={c.degree}
              type="button"
              onClick={() => void playChord(c)}
              className="h-7 rounded-sm bg-control px-2 text-xs transition-colors hover:bg-hover"
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
