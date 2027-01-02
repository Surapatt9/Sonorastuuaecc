'use client';
import { clsx } from 'clsx';
import { Minus, Plus, Radio, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PAD_FX } from '@/audio/effects/slots';
import { PAD_LIBRARY } from '@/audio/instruments/padPresets';
import { chordOfStep, padChordName } from '@/model/chords';
import { n } from '@/model/params';
import { chordName, usesFlats } from '@/model/theory';
import { MAX_BPM, MIN_BPM } from '@/model/types';
import { getEngine, engineNow } from '@/studio/engine';
import { changeBpm, useTempo } from '@/studio/metronome';
import { fadeIn, fadeOut, setHold, usePad } from '@/studio/pad';
import { useSource, type Source } from '@/studio/sources';
import { endGesture } from '@/store/project';
import { useSettings } from '@/store/settings';
import { BAR_BUTTON, IconButton, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { NumberInput } from '@/ui/Fields';
import { formatDb } from '@/ui/level';
import { ChordPad, ModeBar, PlayProgression, ProgressionBar, Steps } from '../play/PadChords';
import { KeyLearning, PlayOptions, PlayRow } from '../play/PlayBar';
import { PlayControls, useHeld } from '../shared/Keyboard';
import { PianoKeys } from '../shared/Piano';
import { SoundPanel } from '../shared/SoundPanel';
import {
  FavoriteRow,
  LibraryButton,
  LibraryColumn,
  PAD_CATALOG,
  SaveKeyboard,
  SoundButtons,
  useKeyboardLibrary,
  type KeyboardLibrary,
} from './KeyboardLibrary';
import { ResetSound, SoundHeader, SoundStatus } from './KeyboardTool';
import { KeyChoice, Playing, SustainButton, useKey, useTouch, useWheel, Wheels } from './play';
import { SourceBar } from './SourceBar';
import { FxPanel } from './SynthFx';

/* ---- hands ---- */

const HAND = 'gap-1.5 font-semibold! pointer-coarse:min-w-11';
/** keys that are let go sound on until the next ones are pressed */
export function HoldButton({ large }: { large?: boolean }) {
  const hold = usePad((s) => s.hold);
  return (
    <button
      type="button"
      aria-pressed={hold}
      data-tip="คีย์ที่ปล่อยแล้วดังต่อ จนกว่าจะกดคอร์ดใหม่"
      onClick={() => setHold(!hold)}
      className={clsx(
        BAR_BUTTON,
        HAND,
        large && 'h-12! flex-1 text-sm!',
        hold ? 'bg-accent-low text-accent-high' : large ? 'bg-control hover:bg-hover' : 'text-dim hover:bg-control hover:text-ink',
      )}
    >
      Hold
    </button>
  );
}
export function FadeButtons({ large }: { large?: boolean }) {
  const { fade, fadeTime } = usePad();
  const one = (dir: 'in' | 'out') => (
    <button
      key={dir}
      type="button"
      aria-pressed={fade === dir}
      aria-label={dir === 'in' ? 'Fade In' : 'Fade Out'}
      data-tip={dir === 'in' ? `ค่อย ๆ ดังขึ้นใน ${fadeTime} วินาที` : `ค่อย ๆ เบาลงจนเงียบใน ${fadeTime} วินาที`}
      onClick={dir === 'in' ? fadeIn : fadeOut}
      className={clsx(
        BAR_BUTTON,
        HAND,
        large && 'h-12! flex-1 text-sm!',
        fade === dir ? 'bg-accent-low text-accent-high' : large ? 'bg-control hover:bg-hover' : 'text-dim hover:bg-control hover:text-ink',
      )}
    >
      {dir === 'in' ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
      <span className={clsx(!large && 'max-lg:hidden')}>{dir === 'in' ? 'Fade In' : 'Fade Out'}</span>
    </button>
  );
  return (
    <>
      {one('in')}
      {one('out')}
    </>
  );
}
const TIMES = [1, 2, 4, 8, 16];
function FadeTime() {
  const { fadeTime } = usePad();
  return (
    <Segmented
      size="bar"
      label="เวลา Fade"
      value={String(fadeTime)}
      onChange={(v) => usePad.setState({ fadeTime: Number(v) })}
      options={TIMES.map((t) => ({ value: String(t), label: `${t} วิ` }))}
    />
  );
}

/* ---- on a stage ---- */

const Slide = ({ label, value, text, ...p }: { label: string; text: string } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <label className="flex min-w-48 flex-1 items-center gap-3 text-sm font-medium">
    <span className="w-20 shrink-0">{label}</span>
    <input type="range" aria-label={label} value={value} {...p} className="h-10 min-w-0 flex-1" />
    <span className="w-12 text-right text-xs text-dim tabular-nums">{text}</span>
  </label>
);
function Levels({ src }: { src: Source }) {
  const level = n(src.params, 'level', 0);
  const e = useWheel('expression', src.to);
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-1">
      <Slide
        label="Volume"
        text={`${formatDb(level)} dB`}
        min={-40}
        max={6}
        step={0.5}
        value={level}
        onChange={(x) => src.set({ level: Number(x.target.value) })}
        onPointerUp={src.end}
        onKeyUp={src.end}
      />
      <Slide
        label="Expression"
        text={`${Math.round(e * 100)}%`}
        min={0}
        max={100}
        value={Math.round(e * 100)}
        onChange={(x) => engineNow()?.performer.wheel('expression', Number(x.target.value) / 100, undefined, src.to)}
      />
    </div>
  );
}
function Bpm() {
  const { bpm } = useTempo();
  const set = (v: number): void => {
    changeBpm(v);
    endGesture();
  };
  return (
    <span className="flex h-11 items-center rounded-sm bg-control">
      <IconButton label="ช้าลง 1 BPM" size={40} onClick={() => set(Math.round(bpm) - 1)}>
        <Minus size={16} />
      </IconButton>
      <NumberInput
        label="BPM ของ Pad"
        value={bpm}
        min={MIN_BPM}
        max={MAX_BPM}
        digits={2}
        onCommit={set}
        className="w-12 bg-transparent text-center text-lg font-semibold outline-accent"
      />
      <span className="text-2xs text-dim">BPM</span>
      <IconButton label="เร็วขึ้น 1 BPM" size={40} onClick={() => set(Math.round(bpm) + 1)}>
        <Plus size={16} />
      </IconButton>
    </span>
  );
}
/** what sounds now and what comes next, to be read from the other end of a stage */
function NowNext({ src, narrow }: { src: Source; narrow: boolean }) {
  const key = useKey();
  const flats = usesFlats(key);
  const { now, playing, step } = usePad();
  const { steps } = src.play;
  const by = useSettings((s) => s.transpose);
  const held = useHeld(src.to).map((p) => p + by);
  const name = now ? padChordName(now, flats) : held.length > 1 ? chordName(held, flats) : null;
  const next = playing === 'song' ? steps[(step + 1) % steps.length] : null;
  return (
    <div className={clsx('flex min-w-0 flex-1 items-baseline gap-4', narrow && 'basis-full')}>
      <p data-now className={clsx('text-4xl leading-none font-semibold tracking-tight', !name && 'text-faint')}>
        {name ?? '–'}
      </p>
      {next && <p className="truncate text-md text-dim">ต่อไป {padChordName(chordOfStep(next, key.tonic), flats)}</p>}
    </div>
  );
}
function PresetStrip({ lib, src }: { lib: KeyboardLibrary; src: Source }) {
  const ready = PAD_LIBRARY[0].sounds;
  const { preset } = src;
  const list = ready.some((s) => s.id === preset.id) ? ready : [{ id: preset.id, name: src.name }, ...ready];
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div role="group" aria-label="Preset Pad" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {list.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === preset.id}
            onClick={() => src.pick(s.id)}
            className={clsx(
              'h-11 shrink-0 rounded-sm px-3.5 text-sm font-medium transition-colors',
              s.id === preset.id ? 'bg-accent-low text-accent-high' : 'face bg-control text-dim hover:bg-hover hover:text-ink',
            )}
          >
            {s.name}
          </button>
        ))}
      </div>
      <LibraryButton lib={lib} src={src} short="ทั้งหมด" className="h-11! shrink-0" />
      <LiveButton large />
    </div>
  );
}
/** few controls, all of them large: for playing under a band */
function LiveBand({ src, lib, narrow }: { src: Source; lib: KeyboardLibrary; narrow: boolean }) {
  return (
    <div className={clsx('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto', narrow ? 'p-3' : 'px-6 py-4')}>
      {!narrow && <PresetStrip lib={lib} src={src} />}
      <div className="flex flex-wrap items-center gap-3">
        <NowNext src={src} narrow={narrow} />
        <span className="flex items-center gap-2">
          <Bpm />
          <KeyChoice tall />
          <PlayProgression large />
        </span>
      </div>
      <Steps src={src} large />
      <ChordPad large />
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx('flex gap-2', narrow ? 'w-full' : 'min-w-80 flex-1')}>
          <HoldButton large />
          <FadeButtons large />
        </span>
        <FadeTime />
      </div>
      <Levels src={src} />
    </div>
  );
}

/* ---- the page ---- */

type Tab = 'play' | 'sound' | 'fx';
const TABS: { value: Tab; label: string }[] = [
  { value: 'play', label: 'คอร์ด' },
  { value: 'sound', label: 'ปรับเสียง' },
  { value: 'fx', label: 'เอฟเฟกต์' },
];
const clamp = (v: number, lo: number, hi: number): number => Math.round(Math.min(hi, Math.max(lo, v)));

/**
 * The Synth Pad: a library of pads, chords that sound for as long as they are wanted, and progressions that follow the
 * song. It goes on sounding while other instruments are played.
 */
export function PadTool({ page }: { page?: boolean }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const src = useSource('pad');
  const lib = useKeyboardLibrary(src, PAD_CATALOG);
  const [tab, setTab] = useState<Tab>('play');
  const [learning, learn] = useState(false);
  const live = usePad((s) => s.live);
  const key = useKey();
  const touch = useTouch();
  const { preset, to } = src;
  useEffect(() => void getEngine().catch(() => {}), []);
  const wide = w >= 760 && h >= 480;
  const narrow = w < 640;
  const flat = h > 0 && h < 420;
  const tall = clamp(
    h * (live ? (narrow || h < 900 ? 0.27 : 0.36) : flat ? 0.5 : narrow || h <= 620 ? 0.32 : 0.36),
    live ? 110 : 130,
    live && h < 900 ? 220 : live ? 380 : 300,
  );
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind="pad" src={src} page={page}>
        {(live ? narrow : !wide) && (
          <>
            <LibraryButton lib={lib} src={src} className="min-w-32 flex-1" />
            {!narrow && <SoundButtons lib={lib} src={src} size={40} />}
            <LiveButton />
          </>
        )}
      </SourceBar>
      {live ? (
        <LiveBand src={src} lib={lib} narrow={narrow} />
      ) : (
        <div className="flex min-h-0 flex-1">
          {wide && <LibraryColumn lib={lib} src={src} low={h < 860} />}
          <div className={clsx('flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto', wide ? 'p-4' : 'p-3')}>
            {wide && (
              <SoundHeader src={src} tile={w >= 1000}>
                <ResetSound src={src} small />
                <SoundButtons lib={lib} src={src} />
                <SaveKeyboard src={src} />
              </SoundHeader>
            )}
            {!wide && !flat && <FavoriteRow lib={lib} src={src} />}
            <div className="flex shrink-0 items-center justify-between gap-2">
              <Segmented label="ส่วนของ Synth Pad" className={clsx(!wide && 'w-full')} value={tab} onChange={setTab} options={TABS} />
              {wide && <LiveButton />}
            </div>
            {tab === 'play' && (
              <>
                <ModeBar src={src} />
                <ChordPad />
                <ProgressionBar src={src} />
              </>
            )}
            {tab === 'sound' && (
              <>
                <SoundPanel src={src} />
                {!wide && (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <SoundStatus id={preset.id} />
                    <ResetSound src={src} />
                    <SaveKeyboard src={src} />
                  </div>
                )}
              </>
            )}
            {tab === 'fx' && <FxPanel src={src} slots={PAD_FX} />}
          </div>
        </div>
      )}
      <PlayRow>
        <PlayControls drum={false} plain />
        <SustainButton />
        {!live && <HoldButton />}
        {!live && !narrow && <FadeButtons />}
        {learning ? (
          <KeyLearning box={box} to={to} onDone={() => learn(false)} />
        ) : (
          <Playing to={to} className={clsx('flex-1 justify-end', narrow && 'hidden')} />
        )}
        <PlayOptions src={src} onLearn={() => learn(true)} />
      </PlayRow>
      <div className="flex shrink-0" style={{ height: tall }}>
        <Wheels to={to} expression />
        <PianoKeys range preset={preset} songKey={key} to={to} velocity={touch} className="h-full min-w-0 flex-1" />
      </div>
    </div>
  );
}
function LiveButton({ large }: { large?: boolean }) {
  const live = usePad((s) => s.live);
  return (
    <button
      type="button"
      aria-pressed={live}
      data-tip="หน้าจอสำหรับเล่นคลอวงสด มีเฉพาะปุ่มใหญ่ที่ต้องใช้"
      onClick={() => usePad.setState({ live: !live })}
      className={clsx(
        'flex h-8 shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold transition-colors pointer-coarse:h-10',
        large && 'h-11!',
        live ? 'bg-accent-low text-accent-high' : 'face bg-control hover:bg-hover',
      )}
    >
      <Radio size={14} />
      Live Band
    </button>
  );
}
