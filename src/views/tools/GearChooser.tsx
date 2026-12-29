'use client';
import { clsx } from 'clsx';
import { Minus, Plus, RotateCcw, Volume2 } from 'lucide-react';
import { useState } from 'react';
import {
  extrasOf,
  GEAR,
  gearPad,
  isOn,
  MAX_EXTRA,
  ownPad,
  plainGear,
  withGear,
  type GearGroup,
  type KitView,
} from '@/audio/instruments/gear';
import { KITS, type Piece } from '@/audio/instruments/kits';
import { getPreset, instrumentFromPreset } from '@/audio/instruments/presets';
import { getEngine } from '@/studio/engine';
import { PIECE_NAME } from '@/studio/padKeys';
import type { Source } from '@/studio/sources';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { Button, Segmented } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Pop } from '@/ui/Overlay';

const CYMBALS: Piece[] = ['crash', 'crash18', 'crash20', 'ride', 'rideBell', 'splash', 'china', 'stack', 'sizzle'];
const DRUMS: Piece[] = ['tomLow', 'sideStick', 'kickE', 'snareE', 'hatPedal'];
const of = (g: GearGroup): string[] => GEAR.filter((x) => x.group === g).map((x) => x.id);
type Tab = 'cymbal' | 'perc' | 'drum';
const TABS: Record<Tab, { title: string; ids: string[] }[]> = {
  cymbal: [
    { title: 'ฉาบของชุดกลอง', ids: CYMBALS },
    { title: 'ฉาบเสริม', ids: of('cymbal') },
  ],
  perc: [
    { title: 'โลหะและกระดิ่ง', ids: of('metal') },
    { title: 'ไม้ เขย่า และขูด', ids: of('wood') },
  ],
  drum: [
    { title: 'กลองเสริม', ids: of('drum') },
    { title: 'ชิ้นของชุดกลอง', ids: DRUMS },
  ],
};

/** the button above the drum set, and the list of everything that can stand on it */
export function GearChooser({ src, view, onSelect }: { src: Source; view: KitView; onSelect: (note: number) => void }) {
  const [tab, setTab] = useState<Tab>('cymbal');
  const { preset, state } = src;
  const kitId = preset.source!;
  const gear = state.gear;
  const count = extrasOf(kitId, gear, view).length;
  const changed = Object.entries(gear ?? {}).some(([id, on]) => on || ownPad(kitId, id));

  const hear = (id: string, from = state.pads?.[gearPad(kitId, id)!.note]?.from): void => {
    const { note } = gearPad(kitId, id)!;
    const sound = {
      ...instrumentFromPreset(preset.id),
      gear: withGear(kitId, gear, id, true, view),
      ...(from && { pads: { [note]: { from } } }),
    };
    void getEngine()
      .then(async (e) => {
        await e.resume();
        await e.preview.phrase(sound, [[0, note, useSettings.getState().typingVelocity, 0.3]], `gear-${id}`);
      })
      .catch(() => toast('error', 'โหลดเสียงไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'));
  };
  const put = (id: string, name: string, on: boolean): void => {
    const next = withGear(kitId, gear, id, on, view);
    if (on && extrasOf(kitId, next, view).length > MAX_EXTRA) {
      toast('warning', `วางเพิ่มได้ ${MAX_EXTRA} ชิ้น เพื่อให้แต่ละชิ้นใหญ่พอตี ถอดชิ้นอื่นออกก่อน`);
      return;
    }
    src.setGear(on ? `เพิ่ม ${name} บนชุดกลอง` : `ถอด ${name} จากชุดกลอง`, next);
    if (!on) return;
    onSelect(gearPad(kitId, id)!.note);
    hear(id);
  };

  return (
    <Pop
      align="start"
      className="flex w-[min(25rem,calc(100vw-1rem))] flex-col p-0!"
      trigger={
        <Button size="sm" icon={<Plus size={14} />}>
          เพิ่มฉาบ/อุปกรณ์{count > 0 && ` (${count})`}
        </Button>
      }
    >
      <div className="sticky top-0 z-1 flex flex-col gap-2 border-b border-line bg-raised p-3 pb-2.5">
        <Segmented
          size="sm"
          className="w-full"
          label="ชนิดอุปกรณ์"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'cymbal', label: 'ฉาบ' },
            { value: 'perc', label: 'เครื่องเคาะ' },
            { value: 'drum', label: 'กลอง' },
          ]}
        />
        <div className="flex min-h-7 items-center gap-2 text-xs text-dim">
          <span className="flex-1">
            วางเพิ่มแล้ว {count} จาก {MAX_EXTRA} ชิ้น
          </span>
          {changed && (
            <Button
              size="sm"
              look="quiet"
              icon={<RotateCcw size={13} />}
              onClick={() => src.setGear('คืนชุดกลองเดิม', plainGear(kitId, gear))}
            >
              คืนชุดเดิม
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-3 p-3 pt-2">
        {TABS[tab].map((g) => {
          const items = g.ids.flatMap((id) => gearPad(kitId, id) ?? []);
          if (!items.length) return null;
          return (
            <section key={g.title}>
              <h3 className="mb-1 text-2xs font-semibold text-dim">{g.title}</h3>
              <ul aria-label={g.title} className="flex flex-col gap-1">
                {g.ids.map((id) => {
                  const pad = gearPad(kitId, id);
                  if (!pad) return null;
                  const name = PIECE_NAME[id as Piece] ?? pad.name;
                  return (
                    <Item
                      key={id}
                      id={id}
                      name={name}
                      on={isOn(kitId, gear, id, view)}
                      onHear={() => hear(id)}
                      onPut={(on) => put(id, name, on)}
                    >
                      {tab === 'cymbal' && (
                        <SoundOf
                          id={id}
                          kitId={kitId}
                          name={name}
                          from={state.pads?.[pad.note]?.from}
                          onPick={(from) => {
                            src.setPad(pad.note, { from });
                            src.end();
                            onSelect(pad.note);
                            hear(id, from);
                          }}
                        />
                      )}
                    </Item>
                  );
                })}
              </ul>
            </section>
          );
        })}
        <p className="text-2xs text-dim">ชิ้นที่ถอดออก โน้ตที่อัดไว้แล้วยังดังเหมือนเดิม</p>
      </div>
    </Pop>
  );
}

function Item({
  id,
  name,
  on,
  onHear,
  onPut,
  children,
}: {
  id: string;
  name: string;
  on: boolean;
  onHear: () => void;
  onPut: (on: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <li data-gear={id} className={clsx('flex flex-wrap items-center gap-1 rounded-sm pr-1', on ? 'bg-accent-low' : 'bg-control')}>
      <button
        type="button"
        aria-label={`ฟัง ${name}`}
        onClick={onHear}
        className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm px-2.5 text-left text-sm hover:bg-hover active:bg-accent active:text-on-accent"
      >
        <Volume2 size={14} className="shrink-0 text-dim" />
        <span className="truncate">{name}</span>
      </button>
      {on && children}
      <Button
        size="sm"
        look={on ? 'normal' : 'primary'}
        className="h-8! w-[4.75rem]"
        icon={on ? <Minus size={13} /> : <Plus size={13} />}
        aria-label={`${on ? 'ถอด' : 'เพิ่ม'} ${name}`}
        onClick={() => onPut(!on)}
      >
        {on ? 'ถอด' : 'เพิ่ม'}
      </Button>
    </li>
  );
}

/** another cymbal in the same place: the same one from other kits, or one of the extra ones */
function SoundOf({
  id,
  kitId,
  name,
  from,
  onPick,
}: {
  id: string;
  kitId: string;
  name: string;
  from?: string;
  onPick: (from: string | undefined) => void;
}) {
  const same = Object.values(KITS).flatMap((k) => {
    const p = k.id === kitId ? undefined : k.pads.find((x) => x.piece === id);
    return p ? [{ value: `${k.id}:${p.note}`, name: getPreset(k.id).name }] : [];
  });
  const others = GEAR.filter((x) => x.group === 'cymbal' && x.id !== id);
  return (
    <Select
      label={`เสียงของ ${name}`}
      value={from ?? ''}
      onChange={(e) => onPick(e.target.value || undefined)}
      className="h-8! w-32 text-xs! max-sm:w-28"
    >
      <option value="">เสียงเดิม</option>
      {same.length > 0 && (
        <optgroup label={`${name} ของชุดอื่น`}>
          {same.map((s) => (
            <option key={s.value} value={s.value}>
              {s.name}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label="เปลี่ยนเป็นฉาบแบบอื่น">
        {others.map((x) => (
          <option key={x.id} value={`gear:${x.id}`}>
            {x.pad.name}
          </option>
        ))}
      </optgroup>
    </Select>
  );
}
