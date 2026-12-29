'use client';
import { clsx } from 'clsx';
import { LoaderCircle, RotateCcw } from 'lucide-react';
import { createEffect, EFFECTS } from '@/audio/effects/defs';
import {
  CATEGORIES,
  ENGINE_PARAMS,
  getPreset,
  instrumentFromPreset,
  KEYBOARD_SOUNDS,
  presetsIn,
  type InstrumentPreset,
} from '@/audio/instruments/presets';
import { n, num, type NumberParam } from '@/model/params';
import type { EffectType, InstrumentState } from '@/model/types';
import { kept } from '@/studio/actions/tracks';
import { toggleFavorite, useFavorite } from '@/studio/presets';
import { plays, useSource, type Source, type SourceKind } from '@/studio/sources';
import { retrySound, useSoundState } from '@/studio/useSound';
import { useSettings } from '@/store/settings';
import { Button } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { useState } from 'react';
import { Select } from '@/ui/Fields';
import { CATEGORY_ICON } from '@/ui/icons';
import { Knob } from '@/ui/Knob';
import { ChordBar } from '../play/ChordBar';
import { KeyLearning, PlayOptions, PlayRow } from '../play/PlayBar';
import { NeckBar, Surface, useFace, useNeckMode } from '../play/Stage';
import { PlayControls } from '../shared/Keyboard';
import { MoreKnobs } from '../shared/MoreKnobs';
import { ParamKnob, type Auto } from '../shared/ParamControls';
import { PresetShelf, StarButton } from '../shared/PresetShelf';
import { ChordRow, KeyChoice, Playing, SustainButton, useKey, useTouch, Wheels } from './play';
import { useLowOctave } from './Fretboard';
import { SourceBar } from './SourceBar';

const def = (p: InstrumentPreset, key: string): NumberParam | undefined =>
  ENGINE_PARAMS[p.engine].find((d): d is NumberParam => d.kind === 'number' && d.key === key);
const MIX = (type: EffectType): NumberParam => num(`${type}Mix`, EFFECTS[type].name, 0, 100, 0, { unit: '%', step: 1 });

/** how much of one effect is in the sound; the first turn brings the effect along */
export function MixKnob({ src, type }: { src: Source; type: EffectType }) {
  const e = src.fx.find((x) => x.type === type);
  const base = EFFECTS[type].params.find((d) => d.key === 'mix');
  const value = e?.enabled ? n(e.params, 'mix', base?.kind === 'number' ? base.default : 0) : 0;
  return (
    <Knob
      def={MIX(type)}
      value={value}
      onChange={(v) =>
        src.setFx(
          `ปรับ ${EFFECTS[type].name}`,
          (fx) => {
            let x = fx.find((k) => k.type === type);
            if (!x) {
              x = { ...createEffect(type), id: `own-${type}` };
              fx.push(x);
            }
            x.enabled = v > 0;
            if (v > 0) x.params.mix = v;
          },
          `mix.${type}`,
        )
      }
      onEnd={src.end}
    />
  );
}
/** has anything been changed since the sound was chosen? */
export function touched(s: InstrumentState): boolean {
  const base = instrumentFromPreset(s.presetId);
  return !!s.fx || (!!s.pads && Object.keys(s.pads).length > 0) || Object.entries(base.params).some(([k, v]) => (s.params[k] ?? v) !== v);
}
export function ResetSound({ src }: { src: Source }) {
  if (!touched(src.state)) return null;
  return (
    <Button
      size="sm"
      look="quiet"
      className="h-[30px]!"
      icon={<RotateCcw size={13} />}
      onClick={() => src.load({ ...instrumentFromPreset(src.preset.id), ...kept(src.state, src.preset.id) }, 'คืนค่าเดิมของเสียง')}
    >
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

function Sound({ id, active, onPick }: { id: string; active: boolean; onPick: (id: string) => void }) {
  const p = getPreset(id);
  const star = useFavorite(id);
  return (
    <li className={clsx('group flex items-center rounded-sm pr-0.5 transition-colors', active ? 'bg-accent-low' : 'hover:bg-control/60')}>
      <button
        type="button"
        aria-pressed={active}
        data-tip={p.about}
        onClick={() => onPick(id)}
        className={clsx('h-8 min-w-0 flex-1 truncate rounded-sm px-2 text-left text-sm', active && 'font-semibold text-ink')}
      >
        {p.name}
      </button>
      <StarButton on={star} name={p.name} onClick={() => toggleFavorite(id)} size={26} calm />
    </li>
  );
}
/** instruments of every other kind that is played with keys */
function Others({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  const groups = CATEGORIES.filter((c) => !['drums', 'pro'].includes(c.id)).map((c) => ({
    ...c,
    list: presetsIn(c.id).filter((p) => !KEYBOARD_SOUNDS.includes(p.id)),
  }));
  const own = groups.some((g) => g.list.some((p) => p.id === value));
  return (
    <Select label="เครื่องดนตรีอื่น" value={own ? value : ''} onChange={(e) => onPick(e.target.value)} className="h-[30px]! w-full">
      <option value="" disabled>
        เครื่องดนตรีอื่น…
      </option>
      {groups
        .filter((g) => g.list.length)
        .map((g) => (
          <optgroup key={g.id} label={g.label}>
            {g.list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        ))}
    </Select>
  );
}

type Pitched = Exclude<SourceKind, 'synth' | 'drums'>;
interface Face {
  /** name of the list of sounds */
  list: string;
  sounds: () => string[];
  shelf: string;
  /** controls that are always in view, after the volume; `fx.` is the amount of an effect */
  main: string[];
  /** the others, in the order they are shown */
  knobs: string[];
}
const USUAL = ['cutoff', 'body', 'drive', 'tremolo', 'dynamics'];
const FACES: Record<Pitched, Face> = {
  keys: {
    list: 'เสียงคีย์บอร์ด',
    sounds: () => [...KEYBOARD_SOUNDS],
    shelf: 'Piano Preset ของฉัน',
    main: ['attack', 'release', 'tone', 'fx.reverb', 'fx.chorus'],
    knobs: USUAL,
  },
  glass: {
    list: 'เสียง Glass & Crystal',
    sounds: () => presetsIn('glass').map((p) => p.id),
    shelf: 'Glass Preset ของฉัน',
    main: ['attack', 'decay', 'sustain', 'release', 'brightness', 'reverb'],
    knobs: ['resonance', 'space', 'chorus', 'width', 'dynamics', 'tremolo', 'lfoRate', 'body', 'transpose'],
  },
  bass: {
    list: 'เสียงเบส',
    sounds: () => presetsIn('bass').map((p) => p.id),
    shelf: 'Bass Preset ของฉัน',
    main: ['attack', 'sustain', 'release', 'tone', 'fx.reverb', 'fx.chorus', 'fx.delay'],
    knobs: ['cutoff', 'resonance', 'body', 'drive', 'vibrato', 'glide', 'dynamics'],
  },
  guitar: {
    list: 'เสียงกีตาร์',
    sounds: () => presetsIn('guitar').map((p) => p.id),
    shelf: 'Guitar Preset ของฉัน',
    main: ['attack', 'sustain', 'release', 'drive', 'fx.reverb', 'fx.chorus', 'fx.delay'],
    knobs: ['tone', 'body', 'vibrato', 'tremolo', 'lfoRate', 'glide', 'dynamics'],
  },
};

/** Every instrument that is played with pitches: a list of sounds, their controls, and a keyboard or a neck to play them. */
export function KeyboardTool({ page, kind = 'keys' }: { page?: boolean; kind?: Pitched }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const src = useSource(kind);
  const face = FACES[kind];
  const fretted = kind === 'bass' || kind === 'guitar' ? kind : null;
  useLowOctave(fretted);
  const mode = useNeckMode(fretted);
  const neck = useFace(fretted ?? 'bass');
  const [learning, learn] = useState(false);
  const key = useKey();
  const touch = useTouch();
  const favorites = useSettings((s) => s.favorites);
  const { preset, params, track, to } = src;
  const Icon = CATEGORY_ICON[preset.category];
  const wide = w >= 760;
  const narrow = w < 640;
  const auto: Auto | undefined = track ? { track, prefix: 'inst' } : undefined;
  const offered = face.sounds();
  const groups = kind === 'keys' ? [''] : [...new Set(offered.map((id) => getPreset(id).group))];
  const sounds = (group: string): string[] =>
    offered
      .filter((id) => !group || getPreset(id).group === group)
      .sort((a, b) => Number(favorites.includes(b)) - Number(favorites.includes(a)));
  const knob = (k: string) => {
    if (k.startsWith('fx.')) return <MixKnob key={k} src={src} type={k.slice(3) as EffectType} />;
    const d = def(preset, k);
    const label = k === 'level' ? 'Volume' : k === 'release' ? 'Release' : k === 'drive' && kind === 'guitar' ? 'Gain' : undefined;
    return (
      d && (
        <ParamKnob
          key={k}
          auto={auto}
          def={label ? { ...d, label } : d}
          value={n(params, k, d.default)}
          onChange={(v) => src.set({ [k]: v })}
          onEnd={src.end}
        />
      )
    );
  };
  const shelf = (
    <PresetShelf
      kind="sound"
      title={face.shelf}
      name={src.name}
      current={() => src.state}
      filter={(p) => plays(kind, p.data.presetId)}
      detail={(p) => getPreset(p.data.presetId).name}
      active={(p) => src.state.label === p.name && src.state.presetId === p.data.presetId}
      onLoad={(p) => src.load({ ...p.data, label: p.name })}
      empty="ปรับเสียงจนถูกใจแล้วกดบันทึก เรียกใช้ได้ในทุกเพลง"
    />
  );
  const chords = !fretted && (
    <div className="flex items-center gap-2">
      <KeyChoice tall />
      <ChordRow to={to} low={Math.max(48, preset.low)} />
    </div>
  );
  // the instrument itself comes first: half of the window, and more where there is little of it
  const share = fretted ? (narrow ? 0.44 : h < 560 || mode !== 'single' ? 0.44 : 0.5) : h > 620 ? (narrow ? 0.4 : 0.37) : 0.31;
  // the notes that sound are named in the middle of the page where it has the room, or else beside the controls
  const shown = h > 620 && wide;
  const tall = Math.round(Math.min(fretted ? 420 : 300, Math.max(fretted ? 150 : 112, h * share)));
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col bg-base">
      <SourceBar kind={kind} src={src} page={page}>
        {!wide && (
          <Select
            label="เลือกเสียง"
            value={offered.includes(preset.id) ? preset.id : ''}
            onChange={(e) => src.pick(e.target.value)}
            className="h-9! w-56 text-sm! max-sm:w-auto max-sm:flex-1"
          >
            {!offered.includes(preset.id) && <option value="">{preset.name}</option>}
            {groups.map((g) => {
              const list = offered
                .filter((id) => !g || getPreset(id).group === g)
                .map((id) => (
                  <option key={id} value={id}>
                    {getPreset(id).name}
                  </option>
                ));
              return g ? (
                <optgroup key={g} label={g}>
                  {list}
                </optgroup>
              ) : (
                list
              );
            })}
          </Select>
        )}
      </SourceBar>
      <div className="flex min-h-0 flex-1">
        {wide && (
          <div className="flex w-60 shrink-0 flex-col gap-4 overflow-y-auto bg-panel p-2.5 pt-1">
            {groups.map((g) => (
              <section key={g}>
                {g && <h3 className="px-2 pb-1 text-xs font-semibold text-dim">{g}</h3>}
                <ul aria-label={g ? `${face.list} ${g}` : face.list}>
                  {sounds(g).map((id) => (
                    <Sound key={id} id={id} active={preset.id === id} onPick={src.pick} />
                  ))}
                </ul>
              </section>
            ))}
            {kind === 'keys' && <Others value={preset.id} onPick={src.pick} />}
            <div className="border-t border-line pt-3">{shelf}</div>
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto p-5 max-sm:gap-4 max-sm:p-3">
          <header className={clsx('flex flex-wrap items-center gap-x-3', !wide && 'empty:hidden')}>
            {wide && (
              <>
                <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent">
                  <Icon size={24} />
                </span>
                <div className="min-w-0 flex-1 basis-60">
                  <h2 className="text-xl leading-tight font-semibold tracking-tight">{src.name}</h2>
                  <p className="text-xs text-dim">{src.state.label ? preset.name : preset.about}</p>
                </div>
              </>
            )}
            <SoundStatus id={preset.id} />
            <ResetSound src={src} />
          </header>
          {!wide && chords}
          <div role="group" aria-label="ปรับเสียง" className="-ml-2 flex flex-wrap gap-y-3">
            {['level', ...face.main].map(knob)}
            <MoreKnobs id={kind}>{face.knobs.map(knob).filter(Boolean)}</MoreKnobs>
          </div>
          {wide && chords}
          {shown && <Playing to={to} big className="min-h-24 flex-1" />}
          {!wide && (
            <div className="flex flex-col gap-3">
              {kind === 'keys' && <Others value={preset.id} onPick={src.pick} />}
              {shelf}
            </div>
          )}
        </div>
      </div>
      <PlayRow>
        {fretted && (
          <div className="flex items-center gap-x-3 max-sm:w-full max-sm:justify-between max-sm:gap-x-1.5">
            <NeckBar kind={fretted} />
          </div>
        )}
        {fretted && <KeyChoice />}
        <PlayControls drum={false} plain />
        <SustainButton />
        {learning ? (
          <KeyLearning box={box} to={to} onDone={() => learn(false)} />
        ) : (
          <span className="flex min-w-0 flex-1 justify-end">{!shown && <Playing to={to} className="justify-end" />}</span>
        )}
        <PlayOptions src={src} neck={fretted && neck === 'neck' ? fretted : null} onLearn={() => learn(true)} />
      </PlayRow>
      {mode !== 'single' && (
        <ChordBar to={to} songKey={key} mode={mode} narrow={narrow} className="shrink-0 bg-panel px-3 pb-2 max-sm:px-2" />
      )}
      <div className="flex shrink-0" style={{ height: tall }}>
        {!(fretted && narrow) && <Wheels to={to} />}
        <Surface kind={fretted} preset={preset} songKey={key} to={to} velocity={touch} className="h-full min-w-0 flex-1" />
      </div>
    </div>
  );
}
