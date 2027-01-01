'use client';
import { clsx } from 'clsx';
import { useEffect, useRef } from 'react';
import { noteName, usesFlats } from '@/model/theory';
import { keyLetter, liftTyped, pressTyped, shiftOctave } from '@/studio/keys';
import { KEY_LAYOUTS, KEY_ROWS, useKeyNotes } from '@/studio/noteKeys';
import { useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { setUi, useUi } from '@/store/ui';
import { Modal } from '@/ui/Overlay';

export const openKeyLayouts = (): void => setUi({ dialog: 'keys' });

/** the computer keyboard with what every key plays; it can be tried with the keys themselves, the mouse or fingers */
function KeyMap() {
  const notes = useKeyNotes();
  const octave = useUi((s) => s.octave);
  const key = useProject((s) => s.project?.key);
  const free = useSettings((s) => s.freeKey);
  const flats = usesFlats(key ?? free);
  const box = useRef<HTMLDivElement>(null);
  const base = (octave + 1) * 12;
  const light = (code: string, on: boolean): void => {
    box.current?.querySelector(`[data-code="${code}"]`)?.toggleAttribute('data-down', on);
  };
  useEffect(() => {
    const root = box.current;
    const win = root?.ownerDocument.defaultView ?? window;
    const down = new Set<string>();
    const press = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing) return;
      if (useSettings.getState().keyLayout !== 'row' && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        if ((e.target as HTMLElement).closest('[role="radio"]')) return;
        shiftOctave(e.code === 'ArrowUp' ? 1 : -1);
        e.preventDefault();
      } else if (root?.querySelector(`[data-code="${e.code}"]`) && pressTyped(e.code, performance.now())) {
        down.add(e.code);
        light(e.code, true);
        e.preventDefault();
      }
    };
    const lift = (e: KeyboardEvent): void => {
      if (!down.delete(e.code)) return;
      liftTyped(e.code, performance.now());
      light(e.code, false);
    };
    const all = (): void => {
      for (const c of down) {
        liftTyped(c, performance.now());
        light(c, false);
      }
      down.clear();
    };
    win.addEventListener('keydown', press);
    win.addEventListener('keyup', lift);
    win.addEventListener('blur', all);
    return () => {
      all();
      win.removeEventListener('keydown', press);
      win.removeEventListener('keyup', lift);
      win.removeEventListener('blur', all);
    };
  }, []);
  const up = (e: React.PointerEvent<HTMLElement>): void => {
    const { code } = e.currentTarget.dataset;
    liftTyped(code!, performance.now());
    light(code!, false);
  };
  return (
    <div ref={box} role="group" aria-label="ปุ่มที่ใช้เล่น" className="flex flex-col gap-1 select-none">
      {KEY_ROWS.map((row, r) => (
        <div key={r} className="flex gap-1" style={{ paddingLeft: `${[0, 2, 4, 7][r]}%` }}>
          {row.map((code) => {
            const x = notes.find((k) => k.code === code);
            const name = x && (x.chord ?? noteName(base + x.offsets[0], flats));
            return (
              <button
                key={code}
                type="button"
                tabIndex={-1}
                disabled={!x}
                data-code={code}
                aria-label={x ? `${keyLetter(code)} เล่น ${name}` : keyLetter(code)}
                onPointerDown={(e) => {
                  if (e.button) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  if (pressTyped(code, performance.now())) light(code, true);
                }}
                onPointerUp={up}
                onPointerCancel={up}
                className={clsx(
                  'flex h-12 w-[7.2%] touch-none flex-col items-center justify-center gap-0.5 rounded-xs leading-none transition-colors data-down:bg-accent data-down:text-on-accent max-sm:h-14',
                  !x ? 'bg-control/25 text-faint' : x.chord ? 'bg-accent-low text-accent-high' : 'bg-control text-ink',
                )}
              >
                <span className="text-sm font-semibold max-sm:text-xs">{keyLetter(code)}</span>
                <span className="max-w-full overflow-hidden text-2xs whitespace-nowrap opacity-75 max-sm:text-[9px]">{name ?? ' '}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function Body() {
  const layout = useSettings((s) => s.keyLayout);
  return (
    <>
      <div role="radiogroup" aria-label="ผังปุ่ม" className="grid grid-cols-4 gap-1.5 max-sm:grid-cols-2">
        {KEY_LAYOUTS.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={l.id === layout}
            onClick={() => {
              setSettings({ keyLayout: l.id });
              if (!window.matchMedia('(pointer: coarse)').matches) setUi({ typing: true });
            }}
            className={clsx(
              'h-10 rounded-sm px-2 text-sm transition-colors',
              l.id === layout ? 'bg-accent-low font-semibold text-accent-high' : 'bg-control/60 text-dim hover:bg-control hover:text-ink',
            )}
          >
            {l.label}
          </button>
        ))}
      </div>
      <p className="my-3 min-h-10 text-sm text-dim">{KEY_LAYOUTS.find((l) => l.id === layout)!.about}</p>
      <KeyMap />
      <p className="mt-3 text-xs text-dim">
        {layout === 'row' ? 'Z X เลื่อนคู่แปด · C V ปรับน้ำหนักเสียง · R บันทึก' : '↑ ↓ เลื่อนคู่แปด · Shift R บันทึก · Shift กับตัวอักษรใช้คีย์ลัดเดิมได้'} ·
        ลองกดได้เลย
      </p>
    </>
  );
}
/** the ways to play with the computer keyboard */
export function KeyLayouts() {
  const open = useUi((s) => s.dialog === 'keys');
  return (
    <Modal open={open} onClose={() => setUi({ dialog: null })} title="ผังปุ่มคีย์บอร์ด" wide>
      <Body />
    </Modal>
  );
}
