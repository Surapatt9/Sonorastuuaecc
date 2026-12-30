'use client';
import { clsx } from 'clsx';
import { getPreset, presetsIn } from '@/audio/instruments/presets';
import { toggleFavorite, useFavorite } from '@/studio/presets';
import { plays, type Source } from '@/studio/sources';
import { useSettings } from '@/store/settings';
import { Select } from '@/ui/Fields';
import { PreviewButton } from '../shared/PreviewButton';
import { PresetShelf, StarButton } from '../shared/PresetShelf';

/** one sound that comes with the app: its name chooses it, the buttons beside it play it and mark it */
export function SoundRow({ id, active, onPick }: { id: string; active: boolean; onPick: (id: string) => void }) {
  const p = getPreset(id);
  const star = useFavorite(id);
  return (
    <li className={clsx('group flex items-center rounded-sm pr-0.5 transition-colors', active ? 'bg-accent-low' : 'hover:bg-control/60')}>
      <button
        type="button"
        aria-pressed={active}
        data-tip={p.about}
        onClick={() => onPick(id)}
        className={clsx(
          'h-8 min-w-0 flex-1 truncate rounded-sm px-2 text-left text-sm pointer-coarse:h-10',
          active && 'font-semibold text-ink',
        )}
      >
        {p.name}
      </button>
      <PreviewButton id={id} name={p.name} calm className="pointer-coarse:size-10!" />
      <StarButton on={star} name={p.name} onClick={() => toggleFavorite(id)} size={26} calm className="pointer-coarse:size-10!" />
    </li>
  );
}

/** the instruments whose sounds are one list by group */
export type Listed = 'glass' | 'bass' | 'guitar';
const NAMES: Record<Listed, { list: string; shelf: string }> = {
  glass: { list: 'เสียง Glass & Crystal', shelf: 'Glass Preset ของฉัน' },
  bass: { list: 'เสียงเบส', shelf: 'Bass Preset ของฉัน' },
  guitar: { list: 'เสียงกีตาร์', shelf: 'Guitar Preset ของฉัน' },
};
const groupsOf = (kind: Listed): string[] => [...new Set(presetsIn(kind).map((p) => p.group))];

/** what the user saved for this instrument */
export function SoundShelf({ kind, src }: { kind: Listed; src: Source }) {
  return (
    <PresetShelf
      kind="sound"
      title={NAMES[kind].shelf}
      name={src.name}
      current={() => src.state}
      filter={(p) => plays(kind, p.data.presetId)}
      detail={(p) => getPreset(p.data.presetId).name}
      active={(p) => src.state.label === p.name && src.state.presetId === p.data.presetId}
      onLoad={(p) => src.load({ ...p.data, label: p.name })}
      empty="ปรับเสียงจนถูกใจแล้วกดบันทึก เรียกใช้ได้ในทุกเพลง"
    />
  );
}
/** the sounds of an instrument by group, those with a star first, and below them what the user saved */
export function SoundColumn({ kind, src }: { kind: Listed; src: Source }) {
  const stars = useSettings((s) => s.favorites);
  return (
    <div className="flex w-60 shrink-0 flex-col gap-4 overflow-y-auto bg-panel p-2.5 pt-1">
      {groupsOf(kind).map((g) => (
        <section key={g}>
          <h3 className="px-2 pb-1 text-xs font-semibold text-dim">{g}</h3>
          <ul aria-label={`${NAMES[kind].list} ${g}`}>
            {presetsIn(kind)
              .filter((p) => p.group === g)
              .sort((a, b) => Number(stars.includes(b.id)) - Number(stars.includes(a.id)))
              .map((p) => (
                <SoundRow key={p.id} id={p.id} active={src.preset.id === p.id} onPick={src.pick} />
              ))}
          </ul>
        </section>
      ))}
      <div className="border-t border-line pt-3">
        <SoundShelf kind={kind} src={src} />
      </div>
    </div>
  );
}
/** the same list for a small screen */
export function SoundSelect({ kind, src }: { kind: Listed; src: Source }) {
  const { preset } = src;
  const known = preset.category === kind;
  return (
    <Select
      label="เลือกเสียง"
      value={known ? preset.id : ''}
      onChange={(e) => src.pick(e.target.value)}
      className="h-9! w-56 text-sm! max-sm:w-auto max-sm:flex-1"
    >
      {!known && <option value="">{preset.name}</option>}
      {groupsOf(kind).map((g) => (
        <optgroup key={g} label={g}>
          {presetsIn(kind)
            .filter((p) => p.group === g)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
