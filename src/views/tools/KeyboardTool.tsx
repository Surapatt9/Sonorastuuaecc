'use client';
import { clsx } from 'clsx';
import { AudioLines, LoaderCircle, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { familyOf } from '@/audio/instruments/keyboardLibrary';
import { instrumentFromPreset } from '@/audio/instruments/presets';
import type { InstrumentState } from '@/model/types';
import { kept } from '@/studio/actions/tracks';
import { go } from '@/studio/route';
import { intoSynth, useSource, type Source } from '@/studio/sources';
import { openTool } from '@/studio/tools';
import { retrySound, useSoundState } from '@/studio/useSound';
import { toast } from '@/store/toasts';
import { Button, IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { CATEGORY_ICON } from '@/ui/icons';
import { KeyLearning, PlayOptions, PlayRow } from '../play/PlayBar';
import { PlayControls } from '../shared/Keyboard';
import { PianoKeys } from '../shared/Piano';
import { CARD_ROW, SoundPanel } from '../shared/SoundPanel';
import { FavoriteRow, LibraryButton, LibraryColumn, SaveKeyboard, SoundButtons, useKeyboardLibrary } from './KeyboardLibrary';
import { ChordRow, KeyChoice, Playing, SustainButton, useKey, useTouch, Wheels } from './play';
import { SoundColumn, SoundSelect, SoundShelf } from './SoundColumn';
import { SourceBar } from './SourceBar';

/** has anything been changed since the sound was chosen? */
export function touched(s: InstrumentState): boolean {
  const base = instrumentFromPreset(s.presetId);
  return !!s.fx || (!!s.pads && Object.keys(s.pads).length > 0) || Object.entries(base.params).some(([k, v]) => (s.params[k] ?? v) !== v);
}
export function ResetSound({ src, small }: { src: Source; /** without its name, where a row must not grow */ small?: boolean }) {
  if (!touched(src.state)) return null;
  const run = (): void => src.load({ ...instrumentFromPreset(src.preset.id), ...kept(src.state, src.preset.id) }, 'คืนค่าเดิมของเสียง');
  return small ? (
    <IconButton label="คืนค่าเดิม" onClick={run}>
      <RotateCcw size={15} />
    </IconButton>
  ) : (
    <Button size="sm" look="quiet" className="h-[30px]!" icon={<RotateCcw size={13} />} onClick={run}>
      คืนค่าเดิม
    </Button>
  );
}
export function SoundStatus({ id }: { id: string }) {
  const s = useSoundState(id);
  if (s === 'loading')
    return (
      <span className="flex items-center gap-1.5 text-xs text-dim">
        <LoaderCircle size={13} className="animate-spin" />
        กำลังโหลดเสียง
      </span>
    );
  return s === 'error' ? (
    <Button size="sm" onClick={() => retrySound(id)}>
      โหลดเสียงไม่สำเร็จ ลองใหม่
    </Button>
  ) : null;
}
/** the sound that is played and what it is */
export function SoundHeader({ src, tile = true, children }: { src: Source; tile?: boolean; children?: React.ReactNode }) {
  const { preset, state } = src;
  const Icon = CATEGORY_ICON[preset.category];
  const family = children ? familyOf(preset.id) : undefined;
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
      {tile && (
        <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent">
          <Icon size={24} />
        </span>
      )}
      <div className="min-h-11 min-w-0 flex-1 basis-40">
        <h2 className="truncate text-xl leading-tight font-semibold tracking-tight">{src.name}</h2>
        <p className="truncate text-xs text-dim" data-tip={preset.about}>
          {state.label ? preset.name : family ? `${family.label} · ${preset.about}` : preset.about}
        </p>
      </div>
      <SoundStatus id={preset.id} />
      {children ?? <ResetSound src={src} />}
    </header>
  );
}

const clamp = (v: number, lo: number, hi: number): number => Math.round(Math.min(hi, Math.max(lo, v)));

/**
 * The Virtual Keyboard with its sound library, and the glass keys: sounds to choose from, everything that shapes them,
 * chords, and a keyboard as large as the window allows.
 */
export function KeyboardTool({ page, kind = 'keys' }: { page?: boolean; kind?: 'keys' | 'glass' }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [middle, { h: room }] = useSize<HTMLDivElement>();
  const [rest, { h: free }] = useSize<HTMLDivElement>();
  const src = useSource(kind);
  const lib = useKeyboardLibrary(src);
  const library = kind === 'keys';
  const [learning, learn] = useState(false);
  const key = useKey();
  const touch = useTouch();
  const { preset, to } = src;
  // the list of sounds stands beside the controls, or behind the name of the sound where it would only be a few lines
  const wide = w >= 760 && h >= 480;
  // a phone on its side: everything that is not played has one row
  const flat = h > 0 && h < 420 && w >= 640;
  const chords = (
    <div className="flex shrink-0 items-center gap-2">
      <KeyChoice tall />
      <ChordRow to={to} low={Math.max(48, preset.low)} />
    </div>
  );
  const choice = library ? (
    <>
      <LibraryButton lib={lib} src={src} className="min-w-32 flex-1" />
      <SoundButtons lib={lib} src={src} size={40} />
    </>
  ) : (
    <SoundSelect kind="glass" src={src} />
  );
  // the keys come first; what is left decides how many of the controls are in view at once
  const tall = clamp(h * (flat ? 0.5 : w < 640 || h <= 620 ? 0.4 : 0.365), 140, 320);
  const snug = room < 440;
  const rows = wide ? Math.floor((room - (snug ? 152 : 168) + 8) / CARD_ROW) : 0;
  // the notes that sound are named in the middle of the page where it has the room, or else beside the controls
  const shown = free >= 72;
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind={kind} src={src} page={page}>
        {!wide && !flat && choice}
      </SourceBar>
      <div className="flex min-h-0 flex-1">
        {wide && (library ? <LibraryColumn lib={lib} src={src} low={room < 560} /> : <SoundColumn kind="glass" src={src} />)}
        <div
          ref={middle}
          className={clsx('flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto', !wide ? 'gap-4 p-3' : snug ? 'gap-4 p-4' : 'gap-5 p-5')}
        >
          {wide && (
            <SoundHeader src={src} tile={w >= 1000}>
              {library && (
                <>
                  <ResetSound src={src} small />
                  <SoundButtons lib={lib} src={src} />
                  <SaveKeyboard src={src} />
                </>
              )}
            </SoundHeader>
          )}
          {!wide && library && <FavoriteRow lib={lib} src={src} />}
          {!wide && chords}
          <SoundPanel
            src={src}
            rows={rows}
            extra={
              preset.engine === 'pro' && (
                <Button
                  size="sm"
                  className="mx-2 self-center"
                  icon={<AudioLines size={14} />}
                  data-tip="ปรับ Oscillator ฟิลเตอร์ และ LFO ของเสียงนี้"
                  onClick={() => {
                    if (!intoSynth(src)) toast('info', 'เพลงนี้มีแทร็กของ Pro Synth อยู่แล้ว เพิ่มเสียงนี้ลงเพลงก่อน จึงจะเปิดใน Pro Synth ได้');
                    else if (page) go({ page: 'synth' });
                    else openTool('synth');
                  }}
                >
                  แก้ใน Pro Synth
                </Button>
              )
            }
          />
          {wide && chords}
          <div ref={rest} className="min-h-0 flex-1">
            {shown && <Playing to={to} big className="h-full" />}
          </div>
          {!wide && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <SoundStatus id={preset.id} />
              <ResetSound src={src} />
              {library && <SaveKeyboard src={src} />}
            </div>
          )}
          {!wide && !library && <SoundShelf kind="glass" src={src} />}
        </div>
      </div>
      <PlayRow>
        <PlayControls drum={false} plain />
        <SustainButton />
        {learning ? (
          <KeyLearning box={box} to={to} onDone={() => learn(false)} />
        ) : flat ? (
          choice
        ) : (
          <span className="flex min-w-0 flex-1 justify-end">{!shown && <Playing to={to} className="justify-end" />}</span>
        )}
        <PlayOptions src={src} onLearn={() => learn(true)} />
      </PlayRow>
      <div className="flex shrink-0" style={{ height: tall }}>
        <Wheels to={to} />
        <PianoKeys range preset={preset} songKey={key} to={to} velocity={touch} className="h-full min-w-0 flex-1" />
      </div>
    </div>
  );
}
