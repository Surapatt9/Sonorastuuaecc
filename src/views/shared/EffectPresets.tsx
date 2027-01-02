'use client';
import { clsx } from 'clsx';
import { Bookmark } from 'lucide-react';
import { useEffect } from 'react';
import { EFFECTS, presetIndex, presetOf } from '@/audio/effects/defs';
import type { EffectType, Params } from '@/model/types';
import { loadPresets, useUserPresets } from '@/studio/presets';
import { IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Pop } from '@/ui/Overlay';
import { PresetShelf } from './PresetShelf';

const same = (a: Params, b: Params): boolean => Object.entries(b).every(([k, v]) => a[k] === v);

/** the presets of one effect: those of the app, those of the user, and a place to save and manage the latter */
export function EffectPresets({
  type,
  params,
  enabled,
  onPick,
  className = 'h-7! w-32',
}: {
  type: EffectType;
  params: Params;
  enabled: boolean;
  onPick: (params: Params) => void;
  /** size of the list */ className?: string;
}) {
  const def = EFFECTS[type];
  const mine = useUserPresets('effect').filter((p) => p.data.type === type);
  useEffect(() => {
    void loadPresets();
  }, []);
  const at = presetIndex(type, params);
  const own = mine.find((p) => same(params, p.data.params));
  const value = own ? own.id : String(at);
  return (
    <>
      <Select
        label={`ค่าสำเร็จรูปของ ${def.name}`}
        value={value}
        onChange={(e) => {
          const user = mine.find((p) => p.id === e.target.value);
          const p = def.presets[Number(e.target.value)];
          if (user) onPick(user.data.params);
          else if (p) onPick(presetOf(type, p, params));
        }}
        className={clsx('text-2xs!', className)}
      >
        {value === '-1' && (
          <option value="-1" disabled>
            ปรับเอง
          </option>
        )}
        {def.presets.map((p, i) => (
          <option key={p.name} value={String(i)}>
            {p.name}
          </option>
        ))}
        {mine.length > 0 && (
          <optgroup label="ของฉัน">
            {mine.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        )}
      </Select>
      <Pop
        align="end"
        className="w-72"
        trigger={
          <IconButton label={`บันทึกและจัดการพรีเซ็ตของ ${def.name}`} size={24} active={!!own}>
            <Bookmark size={14} />
          </IconButton>
        }
      >
        <PresetShelf
          kind="effect"
          title={`พรีเซ็ต ${def.name} ของฉัน`}
          name={`${def.name} ของฉัน`}
          current={() => ({ type, enabled, params })}
          filter={(p) => p.data.type === type}
          active={(p) => p.id === own?.id}
          onLoad={(p) => onPick(p.data.params)}
          empty="ปรับเสียงที่ชอบแล้วกดบันทึก จะเรียกใช้ได้จากทุกแทร็กและทุกเพลง"
        />
      </Pop>
    </>
  );
}
