'use client';
import { clsx } from 'clsx';
import { ChevronDown, Hand, Play, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { targetKey, type Target } from '@/audio/engine/performer';
import { patternsFor } from '@/audio/engine/strummer';
import { QUALITIES, splitChord } from '@/model/fretting';
import { diatonicChords, pitchClassName, usesFlats, type Chord } from '@/model/theory';
import { barLength } from '@/model/time';
import type { MusicalKey } from '@/model/types';
import { engineNow } from '@/studio/engine';
import { chooseChord, damp, heldName, patternNow, setStage, startStrumming, stopStrumming, strum, useHands } from '@/studio/guitar';
import { addOwnKeys } from '@/studio/keys';
import { useTempo } from '@/studio/metronome';
import { setSettings, useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { Button, IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { useLatest } from '@/ui/frame';
import { Pop } from '@/ui/Overlay';

/** at the touch, not when the finger is lifted again; Enter and Space arrive as a click without a pointer */
const onPress = (down: () => void, up?: () => void) => ({
  onPointerDown: (e: React.PointerEvent) => {
    if (e.button) return;
    if (up) e.currentTarget.setPointerCapture(e.pointerId);
    down();
  },
  onPointerUp: up,
  onPointerCancel: up,
  onClick: (e: React.MouseEvent) => {
    if (e.detail) return;
    down();
    if (up) setTimeout(up, 500);
  },
});

/** every other chord: a root and what stands on it */
function ChordPicker({ flats, play }: { flats: boolean; play: () => void }) {
  const { root, quality, own } = useHands();
  const cls = (on: boolean): string =>
    clsx(
      'h-9 rounded-sm text-sm font-semibold transition-colors',
      on ? 'bg-accent-low text-accent-high' : 'bg-control hover:bg-hover active:bg-accent active:text-on-accent',
    );
  return (
    <Pop
      align="end"
      className="flex w-[19.5rem] flex-col gap-3"
      trigger={
        <Button className="h-11!" icon={<ChevronDown size={15} className="order-last" />}>
          คอร์ดอื่น
        </Button>
      }
    >
      <div role="group" aria-label="รูทของคอร์ด" className="grid grid-cols-6 gap-1">
        {Array.from({ length: 12 }, (_, pc) => (
          <button
            key={pc}
            type="button"
            aria-pressed={!own && pc === root}
            className={cls(!own && pc === root)}
            onClick={() => {
              chooseChord(pc, quality);
              play();
            }}
          >
            {pitchClassName(pc, flats)}
          </button>
        ))}
      </div>
      <div role="group" aria-label="ชนิดของคอร์ด" className="grid grid-cols-3 gap-1">
        {QUALITIES.map((q) => (
          <button
            key={q.id}
            type="button"
            aria-pressed={!own && q.id === quality}
            className={clsx(cls(!own && q.id === quality), 'text-xs!')}
            onClick={() => {
              chooseChord(root, q.id);
              play();
            }}
          >
            {q.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-dim">หรือแตะบนคอกีตาร์เพื่อวางนิ้วเอง แตะสายเปล่าซ้ำเพื่ออุดสาย</p>
    </Pop>
  );
}

/** how long the hand needs across all strings */
export function StrumSpeed() {
  const spread = useSettings((s) => s.strumSpread);
  return (
    <label className="flex items-center gap-1.5 text-xs text-dim" data-tip="เวลาที่มือลากผ่านสายทั้งหมด ซ้ายเร็ว ขวาช้า">
      ความเร็วดีด
      <input
        type="range"
        aria-label="ความเร็วดีด"
        min={5}
        max={260}
        step={5}
        value={spread}
        onChange={(e) => setSettings({ strumSpread: Number(e.target.value) })}
        className="w-20"
      />
      <span className="w-12 text-ink tabular-nums">{spread} ms</span>
    </label>
  );
}

/**
 * The chords of the guitar. In chord mode a button sounds the chord while it is held; in strum mode it changes the left
 * hand, and the right hand strums: once at a touch, by dragging across the strings, or by itself in a pattern.
 */
export function ChordBar({
  to,
  songKey,
  mode,
  narrow,
  className,
}: {
  to: Target;
  songKey: MusicalKey;
  mode: 'chord' | 'strum';
  /** the speed of the hand is then set with the view of the neck */
  narrow?: boolean;
  className?: string;
}) {
  const v = useSettings((s) => s.typingVelocity);
  const spread = useSettings((s) => s.strumSpread);
  const typing = useUi((s) => s.typing);
  const hands = useHands();
  const [seventh, setSeventh] = useState(false);
  const { ts } = useTempo();
  const flats = usesFlats(songKey);
  const chords = diatonicChords(songKey, seventh);
  const strumMode = mode === 'strum';
  const is = (c: Chord): boolean => {
    const x = splitChord(c);
    return !hands.own && x.root === hands.root && x.quality === hands.quality;
  };
  const press = (c: Chord): void => {
    const { root, quality } = splitChord(c);
    chooseChord(root, quality);
    if (!useHands.getState().strumming) strum(false, v, to, strumMode ? spread : 14);
  };
  const lift = strumMode ? undefined : damp;
  useEffect(() => setStage(to), [to]);
  useEffect(
    () => () => {
      stopStrumming();
      damp();
    },
    [mode],
  );
  // number keys are the chords of the key, the arrows are the right hand
  const live = useLatest({ chords, press, to, v, strumMode, lift });
  useEffect(
    () =>
      addOwnKeys((code, down) => {
        const x = live.current;
        if (targetKey(engineNow()?.target ?? null) !== targetKey(x.to)) return false;
        const i = /^Digit[1-7]$/.test(code) ? Number(code.slice(5)) - 1 : -1;
        if (i >= 0) {
          if (down) x.press(x.chords[i]);
          else x.lift?.();
          return true;
        }
        if (code === 'Digit0') {
          if (down) damp();
          return true;
        }
        if (!x.strumMode || (code !== 'ArrowDown' && code !== 'ArrowUp')) return false;
        if (down) strum(code === 'ArrowUp', x.v, x.to);
        return true;
      }),
    [live],
  );
  const name = heldName(hands, flats);
  const patterns = patternsFor(barLength(ts));
  const pattern = patternNow();
  return (
    <div className={clsx('flex flex-wrap items-center gap-1.5', className)}>
      <div role="group" aria-label={strumMode ? 'ตีคอร์ด' : 'จับคอร์ด'} className="flex min-w-0 flex-[1_1_20rem] items-center gap-1">
        <div className="grid min-w-0 flex-1 grid-cols-7 gap-1">
          {chords.map((c, i) => (
            <button
              key={i}
              type="button"
              aria-label={`${strumMode ? 'ตีคอร์ด' : 'เล่นคอร์ด'} ${c.name}`}
              aria-pressed={is(c)}
              {...onPress(() => press(c), lift)}
              className={clsx(
                'flex h-11 min-w-0 touch-none flex-col items-center justify-center rounded-sm leading-tight transition-colors select-none active:bg-accent active:text-on-accent',
                is(c) ? 'bg-accent-low text-accent-high' : 'bg-control hover:bg-hover',
              )}
            >
              <span className="max-w-full truncate px-0.5 text-sm font-semibold max-sm:text-xs">{c.name}</span>
              <span className="text-2xs opacity-65">
                {c.roman}
                {typing && <span className="pointer-coarse:hidden"> · {i + 1}</span>}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-pressed={seventh}
          data-tip="เติมเสียงที่ 7 ให้ทุกคอร์ด"
          onClick={() => setSeventh(!seventh)}
          className={clsx(
            'h-11 w-9 shrink-0 rounded-sm text-sm font-semibold transition-colors',
            seventh ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover hover:text-ink',
          )}
        >
          +7
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <ChordPicker flats={flats} play={() => !useHands.getState().strumming && strum(false, v, to, strumMode ? spread : 14)} />
        <output
          aria-label="คอร์ดที่จับอยู่"
          className="flex h-11 min-w-14 items-center justify-center readout rounded-sm px-2 text-md font-semibold tabular-nums"
        >
          {name || <span className="text-xs font-medium text-dim">จับเอง</span>}
        </output>
        {strumMode && (
          <>
            {[false, true].map((up) => (
              <button
                key={String(up)}
                type="button"
                aria-label={up ? 'ตีขึ้น' : 'ตีลง'}
                data-keys={up ? '↑' : '↓'}
                {...onPress(() => strum(up, v, to))}
                className="h-11 rounded-sm bg-control px-3 text-sm font-semibold transition-colors select-none hover:bg-hover active:bg-accent active:text-on-accent"
              >
                {up ? 'ขึ้น' : 'ลง'}
              </button>
            ))}
            <span className="flex h-11 items-center gap-1 rounded-sm bg-control/50 pr-1.5 pl-1">
              <IconButton
                label={hands.strumming ? 'หยุดแพตเทิร์น' : 'เล่นแพตเทิร์นต่อเนื่องตาม BPM'}
                size={34}
                active={hands.strumming}
                onClick={() => (hands.strumming ? stopStrumming() : void startStrumming(to))}
              >
                {hands.strumming ? <Square size={13} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
              </IconButton>
              <Select
                label="แพตเทิร์นการตี"
                value={pattern.id}
                onChange={(e) => useHands.setState({ pattern: e.target.value })}
                className="h-[30px]! w-32"
              >
                {patterns.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </span>
            {!narrow && <StrumSpeed />}
          </>
        )}
        <IconButton
          label="อุดสาย"
          keys="0"
          size={44}
          className="bg-control"
          onClick={() => {
            stopStrumming();
            damp();
          }}
        >
          <Hand size={17} />
        </IconButton>
      </div>
    </div>
  );
}
