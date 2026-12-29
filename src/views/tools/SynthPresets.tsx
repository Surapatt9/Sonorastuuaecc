'use client';
import { clsx } from 'clsx';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PRO_GROUPS } from '@/audio/instruments/proPresets';
import { getPreset, presetsIn, type InstrumentPreset } from '@/audio/instruments/presets';
import type { UserPreset } from '@/model/userPresets';
import { loadPresets, toggleFavorite, useUserPresets } from '@/studio/presets';
import type { Source } from '@/studio/sources';
import { useSettings } from '@/store/settings';
import { categoriesOf, SavePreset, StarButton, UserPresetRow } from '../shared/PresetShelf';

type Filter = 'all' | 'star' | 'mine' | (typeof PRO_GROUPS)[number];
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'ทั้งหมด' },
  { id: 'star', label: 'โปรด' },
  { id: 'mine', label: 'ของฉัน' },
  ...PRO_GROUPS.map((g) => ({ id: g, label: g })),
];
const INIT = 'pro-init';
export const synthPresets = (): InstrumentPreset[] => presetsIn('pro').filter((p) => p.id !== INIT);
export const isPro = (p: UserPreset<'sound'>): boolean => getPreset(p.data.presetId).engine === 'pro';

/** every sound of the synth: those that come with it and those the user made */
export function SynthPresets({ src, className, onPicked }: { src: Source; className?: string; onPicked?: () => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [text, setText] = useState('');
  const stars = useSettings((s) => s.favorites);
  const mine = useUserPresets('sound').filter(isPro);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void loadPresets();
  }, []);
  const q = text.trim().toLocaleLowerCase();
  const hit = (...words: string[]): boolean => !q || words.join(' ').toLocaleLowerCase().includes(q);
  const own = mine.filter(
    (p) => hit(p.name, p.category) && (filter === 'all' || filter === 'mine' || (filter === 'star' ? p.favorite : p.category === filter)),
  );
  const factory = synthPresets().filter(
    (p) =>
      hit(p.name, p.group) && filter !== 'mine' && (filter === 'all' || (filter === 'star' ? stars.includes(p.id) : p.group === filter)),
  );
  const cats = [...new Set([...PRO_GROUPS, ...categoriesOf(mine)])];
  const now = src.state;
  const groups = PRO_GROUPS.map((g) => ({ g, items: factory.filter((p) => p.group === g) })).filter((x) => x.items.length);
  return (
    <div className={clsx('flex min-h-0 flex-col', className)}>
      <div className="flex flex-col gap-2 p-2.5 pb-2">
        <label className="relative block">
          <Search size={14} className="absolute top-1/2 left-2.5 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="ค้นหาพรีเซ็ตซินธ์"
            placeholder="ค้นหาพรีเซ็ต"
            className="field w-full pl-8!"
          />
        </label>
        <div role="group" aria-label="หมวดพรีเซ็ต" className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={clsx(
                'h-6 rounded-xs px-2 text-2xs font-medium transition-colors',
                filter === f.id ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {own.length > 0 && (
          <section aria-label="พรีเซ็ตของฉัน">
            <h3 className="px-2 pt-1.5 pb-0.5 text-2xs font-semibold text-faint">ของฉัน</h3>
            <ul>
              {own.map((p) => (
                <UserPresetRow
                  key={p.id}
                  p={p}
                  categories={cats}
                  active={now.label === p.name && now.presetId === p.data.presetId}
                  current={() => now}
                  onLoad={(x) => {
                    src.load({ ...x.data, label: x.name });
                    onPicked?.();
                  }}
                />
              ))}
            </ul>
          </section>
        )}
        {groups.map(({ g, items }) => (
          <section key={g} aria-label={g}>
            <h3 className="px-2 pt-1.5 pb-0.5 text-2xs font-semibold text-faint">{g}</h3>
            <ul>
              {items.map((p) => {
                const active = now.presetId === p.id && !now.label;
                return (
                  <li
                    key={p.id}
                    className={clsx(
                      'flex items-center rounded-sm pr-0.5 transition-colors',
                      active ? 'bg-accent-low' : 'hover:bg-control/60',
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      data-tip={p.about}
                      onClick={() => {
                        src.pick(p.id);
                        onPicked?.();
                      }}
                      className={clsx('h-8 min-w-0 flex-1 truncate rounded-sm px-2 text-left text-sm', active && 'font-semibold')}
                    >
                      {p.name}
                    </button>
                    <StarButton on={stars.includes(p.id)} name={p.name} onClick={() => toggleFavorite(p.id)} size={26} calm />
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!own.length && !groups.length && (
          <p className="px-2 py-3 text-xs text-dim">
            {q
              ? `ไม่พบพรีเซ็ตที่มีคำว่า “${text.trim()}”`
              : filter === 'mine'
                ? 'ปรับเสียงจนถูกใจแล้วกด “บันทึกพรีเซ็ต” เสียงจะมาอยู่ตรงนี้'
                : 'กดดาวที่พรีเซ็ตเพื่อเก็บไว้ในรายการโปรด'}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-1.5 border-t border-line p-2">
        <SavePreset
          kind="sound"
          name={now.label ? `${now.label} 2` : `${src.preset.name} ของฉัน`}
          category={PRO_GROUPS.find((g) => g === src.preset.group) ?? ''}
          current={() => now}
          label="บันทึกพรีเซ็ต"
          onSaved={(label) => src.load({ ...now, label }, 'บันทึกพรีเซ็ต')}
        />
        <button
          type="button"
          onClick={() => src.pick(INIT)}
          data-tip="เริ่มจาก Oscillator ตัวเดียว ไม่มีเอฟเฟกต์"
          className="h-[30px] rounded-sm px-2 text-xs text-dim transition-colors hover:bg-control hover:text-ink"
        >
          เริ่มจากศูนย์
        </button>
      </div>
    </div>
  );
}
