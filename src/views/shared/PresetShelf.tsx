'use client';
import { clsx } from 'clsx';
import { CopyPlus, Ellipsis, Pencil, RefreshCw, Save, Search, Star, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { PRESET_KIND_NAMES, type PresetData, type PresetKind, type UserPreset } from '@/model/userPresets';
import { copyPreset, loadPresets, removePreset, savePreset, updatePreset, useUserPresets } from '@/studio/presets';
import { Button, IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { Menu } from '@/ui/Menu';
import { Modal } from '@/ui/Overlay';

/** name and category, for saving and for changing them later */
export function PresetDialog({
  open,
  title,
  name,
  category,
  categories,
  action,
  onClose,
  onDone,
}: {
  open: boolean;
  title: string;
  name: string;
  category: string;
  categories: string[];
  action: string;
  onClose: () => void;
  onDone: (name: string, category: string) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <PresetForm key={`${name}.${open}`} {...{ name, category, categories, action }} onDone={onDone} />
    </Modal>
  );
}
function PresetForm({
  name,
  category,
  categories,
  action,
  onDone,
}: {
  name: string;
  category: string;
  categories: string[];
  action: string;
  onDone: (name: string, category: string) => void;
}) {
  const [n, setN] = useState(name);
  const [c, setC] = useState(category);
  const list = useId();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (n.trim()) onDone(n, c);
      }}
    >
      <label className="text-xs text-dim">
        ชื่อพรีเซ็ต
        <input
          value={n}
          maxLength={60}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setN(e.target.value)}
          className="field mt-1 h-10! w-full text-sm!"
        />
      </label>
      <label className="text-xs text-dim">
        หมวดหมู่
        <input
          value={c}
          maxLength={40}
          list={list}
          placeholder="เช่น เพลงช้า, เวทีใหญ่"
          onChange={(e) => setC(e.target.value)}
          className="field mt-1 h-10! w-full text-sm!"
        />
        <datalist id={list}>
          {categories.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </label>
      <Button type="submit" look="primary" size="lg" disabled={!n.trim()} icon={<Save size={16} />}>
        {action}
      </Button>
    </form>
  );
}
export const categoriesOf = (list: { category: string }[]): string[] => [...new Set(list.map((p) => p.category).filter(Boolean))].sort();

export function SavePreset<K extends PresetKind>({
  kind,
  current,
  name,
  category = '',
  label = 'บันทึกเป็นพรีเซ็ต',
  look = 'normal',
  disabled,
  onSaved,
}: {
  kind: K;
  current: () => PresetData[K];
  name: string;
  category?: string;
  label?: string;
  look?: 'normal' | 'quiet' | 'primary';
  disabled?: boolean;
  onSaved?: (name: string) => void;
}) {
  const [open, set] = useState(false);
  const list = useUserPresets(kind);
  return (
    <>
      <Button
        size="sm"
        look={look}
        className="h-[30px]!"
        disabled={disabled}
        icon={<Save size={14} />}
        onClick={() => {
          void loadPresets();
          set(true);
        }}
      >
        {label}
      </Button>
      <PresetDialog
        open={open}
        title={`บันทึก${PRESET_KIND_NAMES[kind]}`}
        name={name}
        category={category}
        categories={categoriesOf(list)}
        action="บันทึก"
        onClose={() => set(false)}
        onDone={(n, c) => {
          set(false);
          void savePreset(kind, n, c, current()).then((id) => {
            if (id) onSaved?.(n.trim());
          });
        }}
      />
    </>
  );
}

export function StarButton({
  on,
  name,
  onClick,
  size = 28,
  calm,
  className,
}: {
  on: boolean;
  name: string;
  onClick: () => void;
  size?: number;
  /** only the chosen ones are in view until the mouse is on the row, a `group` */ calm?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? `เอา ${name} ออกจากรายการโปรด` : `เพิ่ม ${name} ในรายการโปรด`}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={clsx(
        'flex shrink-0 items-center justify-center rounded-sm transition hover:bg-hover',
        calm && !on && 'pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100',
        on ? 'text-copper' : 'text-faint hover:text-ink',
        className,
      )}
    >
      <Star size={14} fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}

/** one thing the user saved: press it to use it */
export function UserPresetRow<K extends PresetKind>({
  p,
  active,
  categories,
  detail,
  current,
  onLoad,
  leading,
  extra,
}: {
  p: UserPreset<K>;
  active?: boolean;
  categories: string[];
  detail?: string;
  /** the settings on screen, to write them over the old ones */
  current?: () => PresetData[K];
  onLoad: (p: UserPreset<K>) => void;
  leading?: React.ReactNode;
  /** another button before the star */
  extra?: React.ReactNode;
}) {
  const [editing, edit] = useState(false);
  return (
    <li className={clsx('group flex items-center rounded-sm pr-0.5 transition-colors', active ? 'bg-accent-low' : 'hover:bg-control/60')}>
      {leading}
      <button
        type="button"
        onClick={() => onLoad(p)}
        aria-pressed={active}
        className="flex h-9 min-w-0 flex-1 items-baseline gap-2 rounded-sm px-2 pt-2 text-left"
      >
        <span className={clsx('truncate text-sm leading-tight', active && 'font-semibold')}>{p.name}</span>
        {(detail || p.category) && (
          <span className="min-w-0 truncate text-2xs text-dim">{[detail, p.category].filter(Boolean).join(' · ')}</span>
        )}
      </button>
      {extra}
      <StarButton on={p.favorite} name={p.name} onClick={() => void updatePreset(p.id, { favorite: !p.favorite })} />
      <Menu
        align="end"
        items={() => [
          { label: 'เปลี่ยนชื่อและหมวดหมู่', icon: <Pencil size={15} />, run: () => edit(true) },
          !!current && { label: 'บันทึกค่าปัจจุบันทับ', icon: <RefreshCw size={15} />, run: () => void updatePreset(p.id, { data: current() }) },
          { label: 'ทำสำเนา', icon: <CopyPlus size={15} />, run: () => void copyPreset(p.id) },
          'sep',
          { label: 'ลบ', icon: <Trash2 size={15} />, danger: true, run: () => void removePreset(p.id) },
        ]}
      >
        <IconButton label={`เมนูของ ${p.name}`} size={28}>
          <Ellipsis size={15} />
        </IconButton>
      </Menu>
      <PresetDialog
        open={editing}
        title="แก้ไขพรีเซ็ต"
        name={p.name}
        category={p.category}
        categories={categories}
        action="บันทึก"
        onClose={() => edit(false)}
        onDone={(name, category) => {
          edit(false);
          void updatePreset(p.id, { name: name.trim(), category: category.trim() });
        }}
      />
    </li>
  );
}

/** the user's own presets of one kind, with search and categories once there are more than a few */
export function PresetShelf<K extends PresetKind>({
  kind,
  current,
  onLoad,
  name,
  detail,
  filter,
  empty,
  active,
  title = 'พรีเซ็ตของฉัน',
}: {
  kind: K;
  current: () => PresetData[K];
  onLoad: (p: UserPreset<K>) => void;
  name: string;
  detail?: (p: UserPreset<K>) => string;
  filter?: (p: UserPreset<K>) => boolean;
  empty: string;
  active?: (p: UserPreset<K>) => boolean;
  title?: string;
}) {
  const all = useUserPresets(kind);
  const [text, setText] = useState('');
  const [cat, setCat] = useState('');
  useEffect(() => {
    void loadPresets();
  }, []);
  const mine = filter ? all.filter(filter) : all;
  const cats = categoriesOf(mine);
  const q = text.trim().toLocaleLowerCase();
  const list = mine.filter(
    (p) => (!cat || (cat === '★' ? p.favorite : p.category === cat)) && (!q || `${p.name} ${p.category}`.toLocaleLowerCase().includes(q)),
  );
  return (
    <section aria-label={title}>
      <div className="flex items-center justify-between gap-2 pb-1">
        <h3 className="text-xs font-semibold text-dim">{title}</h3>
        <SavePreset kind={kind} current={current} name={name} label="บันทึก" look="quiet" />
      </div>
      {mine.length > 4 && (
        <div className="mb-1.5 flex gap-1.5">
          <label className="relative min-w-0 flex-1">
            <Search size={13} className="absolute top-1/2 left-2 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              aria-label={`ค้นหา${title}`}
              placeholder="ค้นหา"
              className="field h-[30px]! w-full pl-7!"
            />
          </label>
          <Select label="หมวดหมู่" value={cat} onChange={(e) => setCat(e.target.value)} className="h-[30px]! w-28">
            <option value="">ทุกหมวด</option>
            <option value="★">รายการโปรด</option>
            {cats.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </div>
      )}
      {list.length ? (
        <ul className="-mx-1">
          {list.map((p) => (
            <UserPresetRow key={p.id} p={p} categories={cats} current={current} onLoad={onLoad} detail={detail?.(p)} active={active?.(p)} />
          ))}
        </ul>
      ) : (
        <p className="pb-1 text-xs text-faint">{mine.length ? 'ไม่พบพรีเซ็ตที่ตรงกับที่ค้นหา' : empty}</p>
      )}
    </section>
  );
}
