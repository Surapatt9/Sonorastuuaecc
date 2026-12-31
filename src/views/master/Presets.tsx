'use client';
import { clsx } from 'clsx';
import { useState } from 'react';
import { MASTER_PRESETS, PRESET_ORDER } from '@/audio/master/presets';
import { defaultSettings } from '@/model/mastering';
import {
  loudnessNow,
  pickPreset,
  resetMastering,
  sameSettings,
  setIntensity,
  setMasterOn,
  useMastering,
  useSongMastering,
} from '@/studio/mastering';
import { endGesture } from '@/store/project';
import { Card, lufs, Scroll, Slide } from './bits';
import { KnobIcon, PRESET_LOOK } from './icons';

const FRESH = defaultSettings();

/** on and off, back to the start, and the way to the equaliser */
export function PresetCard({
  onEq,
  eqOpen,
  children,
  className,
}: {
  onEq: () => void;
  eqOpen: boolean;
  children?: React.ReactNode;
  className?: string;
}) {
  const { on, settings, applied } = useSongMastering();
  const [scrolled, setScrolled] = useState(false);
  const fresh = !applied && sameSettings(settings, FRESH);
  return (
    <Card aria-label="Mastering Preset" className={clsx('flex min-h-0 flex-col overflow-hidden', className)}>
      <header className={clsx('flex shrink-0 items-center gap-3 border-b px-4 py-3', scrolled ? 'border-line' : 'border-transparent')}>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Mastering"
          data-tip={on ? 'ปิด Mastering กลับไปฟังเสียงมิกซ์' : 'เปิด Mastering'}
          onClick={() => setMasterOn(!on)}
          className={clsx('flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors', on ? 'bg-accent' : 'bg-hover')}
        >
          <i aria-hidden className={clsx('size-5 rounded-full transition-transform', on ? 'translate-x-5 bg-on-accent' : 'bg-dim')} />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">Mastering</h2>
        <button
          type="button"
          disabled={fresh}
          onClick={resetMastering}
          className="h-10 rounded-sm px-2 text-sm font-medium text-dim transition-colors enabled:hover:text-ink disabled:text-edge"
        >
          Reset
        </button>
        <button
          type="button"
          aria-expanded={eqOpen}
          onClick={onEq}
          className={clsx(
            'flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-md font-semibold transition-colors',
            eqOpen ? 'bg-accent-low text-accent-high' : 'bg-control hover:bg-hover',
          )}
        >
          <KnobIcon />
          EQ
        </button>
      </header>
      <Scroll className="px-4 pb-4" onScrolled={setScrolled}>
        <Tiles on={on} preset={settings.preset} />
        {children}
      </Scroll>
    </Card>
  );
}

function Tiles({ on, preset }: { on: boolean; preset: keyof typeof MASTER_PRESETS }) {
  return (
    <div
      role="radiogroup"
      aria-label="Mastering Preset"
      className={clsx('grid grid-cols-2 gap-2.5 transition-opacity sm:grid-cols-4 lg:grid-cols-2', !on && 'opacity-50')}
    >
      {PRESET_ORDER.map((id, i) => {
        const { icon: I, tone } = PRESET_LOOK[id];
        const p = MASTER_PRESETS[id];
        const chosen = id === preset;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={chosen}
            data-tone={tone}
            data-tip={p.does}
            tabIndex={chosen ? 0 : -1}
            onClick={() => pickPreset(id)}
            onKeyDown={(e) => {
              const columns = getComputedStyle(e.currentTarget.parentElement!).gridTemplateColumns.split(' ').length;
              const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
              if (!d) return;
              e.preventDefault();
              e.stopPropagation();
              const n = (i + d + PRESET_ORDER.length) % PRESET_ORDER.length;
              pickPreset(PRESET_ORDER[n]);
              (e.currentTarget.parentElement?.children[n] as HTMLElement | undefined)?.focus();
            }}
            className={clsx(
              'flex h-26 flex-col items-center justify-center gap-2 rounded-lg outline-offset-2 transition-colors',
              chosen ? 'bg-accent/8 ring-2 ring-accent ring-inset' : 'ring-1 ring-line ring-inset hover:bg-raised',
            )}
          >
            <I size={44} className="text-accent" />
            <span className="text-md font-semibold">{p.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export function IntensityCard() {
  const { on, settings } = useSongMastering();
  const p = MASTER_PRESETS[settings.preset];
  const state = useMastering();
  const out = loudnessNow(state);
  const words = settings.intensity < 34 ? 'Light' : settings.intensity > 66 ? 'Heavy' : 'Normal';
  return (
    <Card data-tone={PRESET_LOOK[settings.preset].tone} aria-label="Intensity" className="shrink-0 px-4 pt-3 pb-2.5">
      <div className="flex items-baseline gap-2">
        <h2 className="text-md font-semibold">Intensity</h2>
        <span className="text-sm text-dim tabular-nums">{settings.intensity}%</span>
        {state.mix && out !== null && (
          <p
            aria-busy={state.thinking}
            className="ml-auto truncate text-xs text-dim tabular-nums"
            data-tip="ความดังเฉลี่ยของทั้งเพลง: มิกซ์เดิมวัดจริงทั้งเพลง ส่วนหลัง Mastering ประมาณจากท่อนตัวอย่าง กด Apply เพื่อวัดทั้งเพลง"
          >
            {lufs(state.mix.report.lufs)} → <span className="text-ink">{on ? `≈ ${lufs(out)}` : lufs(state.mix.report.lufs)}</span> LUFS
          </p>
        )}
      </div>
      <Slide
        label="Intensity"
        value={settings.intensity}
        valueText={`${settings.intensity}% ${words}`}
        onChange={setIntensity}
        onEnd={endGesture}
        disabled={!on}
      />
      <div className="flex justify-between text-xs">
        {(
          [
            ['Light', 0],
            ['Normal', 50],
            ['Heavy', 100],
          ] as const
        ).map(([name, v]) => (
          <button
            key={name}
            type="button"
            disabled={!on}
            aria-pressed={settings.intensity === v}
            onClick={() => {
              setIntensity(v);
              endGesture();
            }}
            className={clsx(
              '-mx-2 h-8 rounded-xs px-2 transition-colors disabled:opacity-45',
              words === name ? 'text-ink' : 'text-dim enabled:hover:text-ink',
            )}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="mt-1 text-xs text-dim max-sm:hidden">
        {p.name}: {p.does}
      </p>
    </Card>
  );
}
