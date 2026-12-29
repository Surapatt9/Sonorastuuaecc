'use client';
import { ChevronDown } from 'lucide-react';
import { Children } from 'react';
import { setSettings, useSettings } from '@/store/settings';

/** Controls that are used less often: one press away, and in view for good once they were asked for. */
export function MoreKnobs({ id, children }: { /** the place, remembered by this name */ id: string; children: React.ReactNode }) {
  const open = useSettings((s) => s.open.includes(id));
  const count = Children.toArray(children).length;
  if (!count) return null;
  return (
    <>
      {open && children}
      <button
        type="button"
        aria-expanded={open}
        aria-label={open ? 'ย่อปุ่มปรับเสียง' : `ปุ่มปรับเสียงเพิ่มเติม ${count} ปุ่ม`}
        onClick={() =>
          setSettings({ open: open ? useSettings.getState().open.filter((x) => x !== id) : [...useSettings.getState().open, id] })
        }
        className="mx-2 flex h-9 items-center gap-1 self-center rounded-sm px-2 text-xs font-medium whitespace-nowrap text-dim transition-colors hover:bg-control hover:text-ink"
      >
        {open ? 'ย่อ' : `อีก ${count} ปุ่ม`}
        <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
      </button>
    </>
  );
}
