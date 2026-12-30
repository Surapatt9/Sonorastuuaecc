'use client';
import { useState } from 'react';
import type { Fretted } from '@/model/fretting';
import type { EffectType } from '@/model/types';
import { mixControl, paramControl } from '@/studio/soundControls';
import { useSource } from '@/studio/sources';
import { useSize } from '@/ui/canvas';
import { ChordBar } from '../play/ChordBar';
import { KeyLearning, PlayOptions, PlayRow } from '../play/PlayBar';
import { NeckBar, Surface, useFace, useNeckMode } from '../play/Stage';
import { PlayControls } from '../shared/Keyboard';
import { MoreKnobs } from '../shared/MoreKnobs';
import { ControlKnob } from '../shared/SoundPanel';
import { ResetSound, SoundHeader, SoundStatus } from './KeyboardTool';
import { KeyChoice, Playing, SustainButton, useKey, useTouch, Wheels } from './play';
import { SoundColumn, SoundSelect, SoundShelf } from './SoundColumn';
import { useLowOctave } from './Fretboard';
import { SourceBar } from './SourceBar';

/** settings of the instrument, and `fx.` for the amount of an effect: those that are always in view, and the others */
const KNOBS: Record<Fretted, { main: string[]; more: string[] }> = {
  bass: {
    main: ['level', 'attack', 'sustain', 'release', 'tone', 'fx.reverb', 'fx.chorus', 'fx.delay'],
    more: ['cutoff', 'decay', 'brightness', 'resonance', 'body', 'drive', 'width', 'vibrato', 'glide', 'dynamics'],
  },
  guitar: {
    main: ['level', 'attack', 'sustain', 'release', 'drive', 'fx.reverb', 'fx.chorus', 'fx.delay'],
    more: ['tone', 'decay', 'brightness', 'resonance', 'body', 'width', 'vibrato', 'tremolo', 'lfoRate', 'glide', 'dynamics'],
  },
};
const LABELS: Record<string, string> = { level: 'Volume', release: 'Release', tone: 'Tone', dynamics: 'Velocity Response' };

/** A bass or a guitar: a list of sounds, their controls, and a neck or a keyboard to play them. */
export function FrettedTool({ page, kind }: { page?: boolean; kind: Fretted }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const src = useSource(kind);
  useLowOctave(kind);
  const mode = useNeckMode(kind);
  const face = useFace(kind);
  const [learning, learn] = useState(false);
  const key = useKey();
  const touch = useTouch();
  const { to } = src;
  const wide = w >= 760;
  const narrow = w < 640;
  const knob = (k: string) => {
    const c = k.startsWith('fx.')
      ? mixControl(src, k.slice(3) as EffectType)
      : paramControl(src, k, k === 'drive' && kind === 'guitar' ? 'Gain' : LABELS[k]);
    return c && <ControlKnob key={k} src={src} c={c} />;
  };
  // the instrument itself comes first: half of the window, and less only where the chords need their row
  const share = narrow || h < 560 || mode !== 'single' ? 0.44 : 0.5;
  // the notes that sound are named in the middle of the page where it has the room, or else beside the controls
  const shown = h > 620 && wide;
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind={kind} src={src} page={page}>
        {!wide && <SoundSelect kind={kind} src={src} />}
      </SourceBar>
      <div className="flex min-h-0 flex-1">
        {wide && <SoundColumn kind={kind} src={src} />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-5 max-sm:gap-4 max-sm:p-3">
          {wide ? (
            <SoundHeader src={src} />
          ) : (
            <div className="flex flex-wrap items-center gap-3 empty:hidden">
              <SoundStatus id={src.preset.id} />
              <ResetSound src={src} />
            </div>
          )}
          <div role="group" aria-label="ปรับเสียง" className="-ml-2 flex flex-wrap gap-y-3">
            {KNOBS[kind].main.map(knob)}
            <MoreKnobs id={kind}>{KNOBS[kind].more.map(knob).filter(Boolean)}</MoreKnobs>
          </div>
          {shown && <Playing to={to} big className="min-h-24 flex-1" />}
          {!wide && <SoundShelf kind={kind} src={src} />}
        </div>
      </div>
      <PlayRow>
        <div className="flex items-center gap-x-3 max-sm:w-full max-sm:justify-between max-sm:gap-x-1.5">
          <NeckBar kind={kind} />
        </div>
        <KeyChoice />
        <PlayControls drum={false} plain />
        <SustainButton />
        {learning ? (
          <KeyLearning box={box} to={to} onDone={() => learn(false)} />
        ) : (
          <span className="flex min-w-0 flex-1 justify-end">{!shown && <Playing to={to} className="justify-end" />}</span>
        )}
        <PlayOptions src={src} neck={face === 'neck' ? kind : null} onLearn={() => learn(true)} />
      </PlayRow>
      {mode !== 'single' && (
        <ChordBar to={to} songKey={key} mode={mode} narrow={narrow} className="shrink-0 bg-panel px-3 pb-2 max-sm:px-2" />
      )}
      <div className="flex shrink-0" style={{ height: Math.round(Math.min(420, Math.max(150, h * share))) }}>
        {!narrow && <Wheels to={to} />}
        <Surface kind={kind} preset={src.preset} songKey={key} to={to} velocity={touch} range className="h-full min-w-0 flex-1" />
      </div>
    </div>
  );
}
