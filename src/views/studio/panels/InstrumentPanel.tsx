'use client';
import { clsx } from 'clsx';
import { AppWindow, BookmarkPlus, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { kitOf } from '@/audio/instruments/gear';
import { familyOf, KEYBOARD_LIBRARY } from '@/audio/instruments/keyboardLibrary';
import {
  CATEGORIES,
  getPreset,
  paramDefs,
  presetsIn,
  resolveParams,
  SYNTH_GROUPS,
  type InstrumentPreset,
} from '@/audio/instruments/presets';
import { num, type NumberParam, type ParamDef } from '@/model/params';
import type { InstrumentState, PadState, ParamValue, Project, Track } from '@/model/types';
import type { UserPreset } from '@/model/userPresets';
import { ChordPad } from '../../play/PadChords';
import { FadeButtons, HoldButton } from '../../tools/PadTool';
import { exchanged, setInstrument, setInstrumentState, setTrack } from '@/studio/actions/tracks';
import { getEngine } from '@/studio/engine';
import { fitsPreset } from '@/studio/insert';
import { isLiveWay } from '@/studio/live';
import { kindOf, trackSource, type Source } from '@/studio/sources';
import { openTool } from '@/studio/tools';
import { useMidi } from '@/studio/useInputs';
import { retrySound, useSoundState } from '@/studio/useSound';
import { endGesture } from '@/store/project';
import type { ToolId } from '@/store/windows';
import { BAR_BUTTON, Button, IconButton } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Select } from '@/ui/Fields';
import { CATEGORY_ICON } from '@/ui/icons';
import { Knob } from '@/ui/Knob';
import { formatPan } from '@/ui/level';
import { Pop } from '@/ui/Overlay';
import { ChordBar } from '../../play/ChordBar';
import { KeyLearning, PlayOptions, PlayRow } from '../../play/PlayBar';
import { DrumFace, NeckBar, Surface, useFace, useNeckMode } from '../../play/Stage';
import { DrumPads, PlayControls } from '../../shared/Keyboard';
import { MoreKnobs } from '../../shared/MoreKnobs';
import { ParamControl, type Auto } from '../../shared/ParamControls';
import { PianoKeys } from '../../shared/Piano';
import { PresetShelf } from '../../shared/PresetShelf';
import { CARD_ROW, isKeyboard, SoundPanel } from '../../shared/SoundPanel';
import { PadMuteSolo, STRIP_KNOBS } from '../../tools/DrumMixer';
import { touched } from '../../tools/KeyboardTool';
import { DrumSet } from '../../tools/DrumSet';
import { GearChooser } from '../../tools/GearChooser';
import { useLowOctave } from '../../tools/Fretboard';
import { Playing, SustainButton, useTouch, Wheels } from '../../tools/play';
import { SynthView } from '../../tools/SynthTool';
import { TrackWay } from '../../shared/WaySwitch';
import { InputPanel } from './InputPanel';

const PAD_KNOBS: NumberParam[] = [
  num('gain', 'ความดัง', -60, 12, 0, { unit: 'dB', step: 0.5, origin: 0 }),
  num('pan', 'Pan', -1, 1, 0, { step: 0.02, origin: 0 }),
  num('tune', 'จูน', -12, 12, 0, { unit: 'st', step: 0.5, origin: 0 }),
  num('decay', 'ความยาว', 5, 100, 100, { unit: '%', step: 1 }),
];
/** turned most often; the others are behind one button */
const MAIN = new Set(['level', 'tone', 'attack', 'decay', 'sustain', 'release', 'tune', 'brightness', 'reverb']);

/** knobs of any instrument; the same panel serves tracks and the library page */
export function InstrumentKnobs({
  state,
  onChange,
  onEnd,
  auto,
}: {
  state: InstrumentState;
  onChange: (key: string, v: ParamValue) => void;
  onEnd?: () => void;
  auto?: Auto;
}) {
  const p = getPreset(state.presetId);
  const defs = paramDefs(p);
  const params = resolveParams(state);
  const control = (d: ParamDef) => <ParamControl key={d.key} def={d} params={params} auto={auto} onChange={onChange} onEnd={onEnd} />;
  if (p.engine !== 'synth')
    return (
      <div className="flex flex-wrap gap-x-1 gap-y-3">
        {defs.filter((d) => MAIN.has(d.key)).map(control)}
        <MoreKnobs id="sound">{defs.filter((d) => !MAIN.has(d.key)).map(control)}</MoreKnobs>
      </div>
    );
  return (
    <div className="flex flex-wrap gap-x-7 gap-y-4">
      {SYNTH_GROUPS.map((g) => (
        <section key={g.title}>
          <h3 className="legend mb-1 pl-2">{g.title}</h3>
          <div className="flex flex-wrap gap-x-0.5 gap-y-2">
            {g.keys.map((k) => {
              const d = defs.find((x) => x.key === k);
              return d && control(d);
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
export function PadKnobs({
  state,
  note,
  onChange,
  onEnd,
}: {
  state: InstrumentState;
  note: number;
  onChange: (patch: Partial<PadState>) => void;
  onEnd?: () => void;
}) {
  const pad = state.pads?.[note];
  const name = kitOf(getPreset(state.presetId).source!, state.gear)?.pads.find((x) => x.note === note)?.name;
  const knob = (d: NumberParam) => {
    const k = d.key as Exclude<keyof PadState, 'mute' | 'solo' | 'from'>;
    const v = k === 'decay' ? (pad?.decay ?? 1) * 100 : (pad?.[k] ?? d.default);
    return (
      <Knob
        key={k}
        def={d}
        value={v}
        onChange={(x) => onChange({ [k]: k === 'decay' ? x / 100 : x })}
        onEnd={onEnd}
        format={k === 'pan' ? formatPan : undefined}
      />
    );
  };
  return (
    <section aria-label={`ปรับเสียง ${name}`}>
      <div className="mb-1 flex items-center gap-1 pl-2">
        <h3 className="min-w-0 flex-1 truncate text-xs font-semibold">{name}</h3>
        <PadMuteSolo name={name ?? ''} pad={pad} onChange={onChange} onEnd={onEnd} />
      </div>
      <div className="flex flex-wrap gap-y-2">
        {PAD_KNOBS.map(knob)}
        <MoreKnobs id="pad">{STRIP_KNOBS.map(knob)}</MoreKnobs>
      </div>
    </section>
  );
}

interface Choice {
  id: string;
  label: string;
  list: InstrumentPreset[];
}
/** what a track can play instead, by kind; keyboards are sorted like in their own library */
const choices = (track: Track, now?: string): Choice[] =>
  CATEGORIES.flatMap((c): Choice[] => {
    const list = presetsIn(c.id).filter((p) => p.id === now || fitsPreset(track, p.id));
    return c.id === 'keys'
      ? KEYBOARD_LIBRARY.map((f) => ({ id: f.id, label: f.label, list: list.filter((p) => familyOf(p.id) === f) }))
      : [{ id: c.id, label: c.label, list }];
  }).filter((g) => g.list.length);

/** name, kind and previous/next of the sound a track plays */
function PresetPicker({ track, preset, name, compact }: { track: Track; preset: InstrumentPreset; name: string; compact?: boolean }) {
  const Icon = CATEGORY_ICON[preset.category];
  const groups = choices(track, preset.id);
  const all = groups.flatMap((g) => g.list);
  const i = all.findIndex((p) => p.id === preset.id);
  const step = (d: number): void => setInstrument(track.id, all[(i + d + all.length) % all.length].id);
  const sound = useSoundState(preset.id);
  return (
    <div className="min-w-0 flex-1">
      <div className={clsx('flex items-center gap-2.5', compact && 'sr-only')}>
        <span className="readout flex size-10 shrink-0 items-center justify-center rounded-sm" style={{ color: track.color }}>
          <Icon size={22} strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-md leading-tight font-semibold">{name}</h2>
          <p className="truncate text-2xs text-dim">
            {sound === 'loading' ? 'กำลังโหลดเสียง…' : name === preset.name ? preset.group : preset.name}
          </p>
        </div>
      </div>
      <div className={clsx('flex items-center gap-0.5', !compact && 'mt-2.5')}>
        <IconButton label="เสียงก่อนหน้า" size={30} onClick={() => step(-1)}>
          <ChevronLeft size={16} />
        </IconButton>
        <Select label="เลือกเสียง" value={preset.id} onChange={(e) => setInstrument(track.id, e.target.value)} className="min-w-0 flex-1">
          {groups.map(({ id, label, list }) => (
            <optgroup key={id} label={label}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <IconButton label="เสียงถัดไป" size={30} onClick={() => step(1)}>
          <ChevronRight size={16} />
        </IconButton>
      </div>
      {!compact && <p className="mt-2 text-xs text-dim">{preset.about}</p>}
      {sound === 'error' && (
        <Button size="sm" className="mt-2" onClick={() => retrySound(preset.id)}>
          โหลดเสียงไม่สำเร็จ ลองใหม่
        </Button>
      )}
    </div>
  );
}

function MidiRouting({ track, project }: { track: Track; project: Project }) {
  const midi = useMidi();
  const out = track.midiOut ?? { type: 'internal' as const };
  const value = out.type === 'internal' ? 'internal' : out.type === 'track' ? `t:${out.trackId}` : `d:${out.deviceId}`;
  const targets = project.tracks.filter(
    (t) => t.id !== track.id && t.instrument && t.midiOut?.type !== 'track' && t.midiOut?.type !== 'device',
  );
  return (
    <div className="flex flex-col gap-2 text-xs text-dim">
      <label>
        ส่งโน้ตไปที่
        <Select
          label="ส่งโน้ตไปที่"
          value={value}
          className="mt-1 w-full text-ink"
          onChange={(e) => {
            const v = e.target.value;
            const d = midi.outputs.find((o) => `d:${o.id}` === v);
            setTrack(track.id, {
              midiOut:
                v === 'internal'
                  ? { type: 'internal' }
                  : v.startsWith('t:')
                    ? { type: 'track', trackId: v.slice(2) }
                    : {
                        type: 'device',
                        deviceId: v.slice(2),
                        deviceName: d?.name ?? 'MIDI',
                        channel: out.type === 'device' ? out.channel : 1,
                      },
            });
          }}
        >
          <option value="internal">เครื่องดนตรีในแทร็กนี้</option>
          {targets.length > 0 && (
            <optgroup label="แทร็กอื่น">
              {targets.map((t) => (
                <option key={t.id} value={`t:${t.id}`}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          )}
          {(midi.outputs.length > 0 || out.type === 'device') && (
            <optgroup label="อุปกรณ์ MIDI">
              {midi.outputs.map((o) => (
                <option key={o.id} value={`d:${o.id}`}>
                  {o.name}
                </option>
              ))}
              {out.type === 'device' && !midi.outputs.some((o) => o.id === out.deviceId) && (
                <option value={`d:${out.deviceId}`}>{out.deviceName} (ไม่ได้เสียบอยู่)</option>
              )}
            </optgroup>
          )}
        </Select>
      </label>
      {out.type === 'device' && (
        <label>
          MIDI Channel
          <Select
            label="MIDI Channel"
            value={out.channel}
            onChange={(e) => setTrack(track.id, { midiOut: { ...out, channel: Number(e.target.value) } })}
            className="mt-1 w-full text-ink"
          >
            {Array.from({ length: 16 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}
              </option>
            ))}
          </Select>
        </label>
      )}
      {midi.state === 'idle' && (
        <Button size="sm" onClick={() => void getEngine().then((e) => e.midi.connect())}>
          เชื่อมต่ออุปกรณ์ MIDI
        </Button>
      )}
      {midi.state === 'unsupported' && <p>เบราว์เซอร์นี้ไม่รองรับอุปกรณ์ MIDI ภายนอก ส่งโน้ตไปแทร็กอื่นได้ตามปกติ</p>}
    </div>
  );
}
/** the user's own sounds for this kind of instrument */
function MyPresets({ src }: { src: Source }) {
  const kind = kindOf(src.preset.id);
  const shelf = {
    name: src.name,
    current: () => src.state,
    detail: (p: UserPreset<'sound' | 'drumkit'>) => getPreset(p.data.presetId).name,
    active: (p: UserPreset<'sound' | 'drumkit'>) => src.state.label === p.name && src.state.presetId === p.data.presetId,
    onLoad: (p: UserPreset<'sound' | 'drumkit'>) => src.load({ ...p.data, label: p.name }),
    empty: 'ปรับเสียงจนถูกใจแล้วกดบันทึก เรียกใช้ได้ในทุกเพลง',
  };
  return (
    <Pop
      align="start"
      className="w-72"
      trigger={
        <Button size="sm" aria-label="พรีเซ็ตของฉัน" icon={<BookmarkPlus size={14} />}>
          {/* on a phone the name of the sound needs the room */}
          <span className="max-md:hidden">พรีเซ็ตของฉัน</span>
        </Button>
      }
    >
      {kind === 'drums' ? (
        <PresetShelf kind="drumkit" {...shelf} />
      ) : (
        <PresetShelf kind="sound" filter={(p) => kindOf(p.data.presetId) === kind} {...shelf} />
      )}
    </Pop>
  );
}
const OpenWindow = ({ id, size = 30 }: { id: ToolId; size?: number }) => (
  <IconButton label="เปิดเป็นหน้าต่างลอย" size={size} onClick={() => openTool(id)}>
    <AppWindow size={15} />
  </IconButton>
);

/** the synth in the lower half of the studio: its own panel, with the choice of another instrument above it */
function SynthPanel({ project, track, src }: { project: Project; track: Track; src: Source }) {
  const groups = choices(track);
  return (
    <SynthView
      src={src}
      extra={
        <>
          <TrackWay track={track} />
          {track.type === 'midi' && (
            <Pop align="end" className="w-64" trigger={<Button size="sm">ปลายทาง MIDI</Button>}>
              <MidiRouting track={track} project={project} />
            </Pop>
          )}
          <Select label="เลือกเสียง" value="" onChange={(e) => src.pick(e.target.value)} className="h-[30px]! w-32">
            <option value="">เครื่องดนตรีอื่น…</option>
            {groups.map(({ id, label, list }) => (
              <optgroup key={id} label={label}>
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
          <OpenWindow id="synth" />
        </>
      }
    />
  );
}

export function InstrumentPanel({ project, track, compact }: { project: Project; track: Track; compact: boolean }) {
  if (track.type === 'audio')
    return <InputPanel track={track} way={isLiveWay(track.live) ? <TrackWay track={track} className="w-full" /> : undefined} />;
  return <Playable project={project} track={track} compact={compact} />;
}
function Playable({ project, track, compact }: { project: Project; track: Track; compact: boolean }) {
  const [pad, setPadNote] = useState<number | null>(null);
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [learning, learn] = useState(false);
  // knobs give way to the neck where there is not room for both
  const [tuning, tune] = useState<boolean | null>(null);
  const face = useFace('drums');
  const touch = useTouch();
  const src = trackSource(track);
  const kind = kindOf(src.preset.id);
  const fretted = (kind === 'bass' || kind === 'guitar') && !(track.type === 'midi' && track.midiOut?.type !== 'internal') ? kind : null;
  const mode = useNeckMode(fretted);
  const neck = useFace(fretted ?? 'bass');
  useLowOctave(fretted);
  const { state, preset } = src;
  const drum = preset.engine === 'drum';
  const remote = track.type === 'midi' && track.midiOut?.type !== 'internal';
  const synthPad = preset.category === 'pad' && !remote;
  if (preset.engine === 'pro' && !remote && !synthPad) return <SynthPanel project={project} track={track} src={src} />;
  const change = (k: string, v: ParamValue): void => src.set({ [k]: v });
  // the keys take what the bar and one row of knobs leave; in a high panel the knobs may have more rows
  const keysHeight = Math.min(256, Math.max(88, h - 192));
  const rows = Math.floor((h - 66 - keysHeight + 8) / CARD_ROW);
  const knobs =
    isKeyboard(preset) || synthPad ? (
      <SoundPanel src={src} rows={rows} />
    ) : (
      <InstrumentKnobs state={state} onChange={change} onEnd={endGesture} auto={{ track, prefix: 'inst' }} />
    );
  const pads = drum ? kitOf(preset.source!, state.gear).pads : [];
  const note = pads.some((p) => p.note === pad && !p.off) ? pad! : (pads[0]?.note ?? 36);
  const full = w >= 900 && h >= 420;
  // on a phone on its side there is only room for the keys or the knobs
  const slim = !compact && !drum && !fretted && !remote && h > 0 && h < 250;
  const roomy = !fretted ? !slim : compact || h >= (mode === 'single' ? 420 : 520);
  const showKnobs = remote || (tuning ?? roomy);
  const tight = compact || (w > 0 && w < 900 && !drum);
  const big = drum && face === 'kit';
  return (
    <div ref={box} className="flex min-h-0 flex-1 bg-base max-md:flex-col max-md:overflow-y-auto">
      <div className="flex w-56 shrink-0 flex-col gap-3 overflow-y-auto bg-panel p-3 max-md:w-full max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-2 max-md:overflow-visible max-md:p-2">
        {track.type === 'midi' && <MidiRouting track={track} project={project} />}
        {!remote && <TrackWay track={track} className="shrink-0" />}
        {!remote && <PresetPicker track={track} preset={preset} name={src.name} compact={compact} />}
        {!remote && (
          <div className="flex items-center gap-1.5">
            <MyPresets src={src} />
            <OpenWindow id={kind} />
          </div>
        )}
        <div className="mt-auto flex flex-col items-start gap-2 max-md:mt-0 max-md:empty:hidden">
          {!remote && touched(state) && (
            <Button
              size="sm"
              look="quiet"
              icon={<RotateCcw size={13} />}
              className="-ml-2.5"
              onClick={() => setInstrumentState(track.id, exchanged(state, preset.id))}
            >
              คืนค่าเดิมของ {preset.name}
            </Button>
          )}
        </div>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PlayRow>
          {!remote && drum && <DrumFace short={compact} />}
          {!remote && drum && <GearChooser src={src} view={face === 'pads' ? 'pads' : full ? 'full' : 'small'} onSelect={setPadNote} />}
          {fretted && <NeckBar kind={fretted} />}
          {!(compact && drum) && <PlayControls drum={drum} plain />}
          {!drum && !remote && <SustainButton />}
          {synthPad && <HoldButton />}
          {synthPad && <FadeButtons />}
          {learning ? (
            <KeyLearning box={box} to={src.to} onDone={() => learn(false)} />
          ) : drum || remote ? (
            <span className="flex-1" />
          ) : (
            <Playing to={src.to} className="min-w-0 flex-1 justify-end" />
          )}
          {!remote && !compact && (
            <button
              type="button"
              aria-pressed={showKnobs}
              onClick={() => tune(!showKnobs)}
              className={clsx(BAR_BUTTON, showKnobs ? 'text-ink' : 'text-dim', 'hover:bg-control hover:text-ink')}
            >
              {showKnobs ? 'ซ่อนปุ่มปรับเสียง' : 'ปรับเสียง'}
            </button>
          )}
          <PlayOptions
            src={src}
            drum={drum}
            remote={remote}
            neck={fretted && neck === 'neck' ? fretted : null}
            onLearn={drum || remote || compact ? undefined : () => learn(true)}
          />
        </PlayRow>
        {drum && !remote ? (
          <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
            {big ? (
              <DrumSet
                key={preset.id}
                preset={preset}
                to={src.to}
                selected={note}
                onSelect={setPadNote}
                gear={state.gear}
                full={full}
                className="min-h-64 min-w-0 flex-1 max-lg:shrink-0"
              />
            ) : (
              <DrumPads
                preset={preset}
                gear={state.gear}
                selected={note}
                onSelect={setPadNote}
                className="min-w-0 flex-1 content-start overflow-y-auto p-3 max-lg:shrink-0 max-lg:overflow-visible"
              />
            )}
            {showKnobs && (
              <div className="flex w-[19.5rem] shrink-0 flex-col gap-3 overflow-y-auto p-3 max-lg:w-full max-lg:overflow-visible">
                <PadKnobs state={state} note={note} onChange={(patch) => src.setPad(note, patch)} onEnd={endGesture} />
                <section>
                  <h3 className="mb-1 pl-2 text-xs font-semibold text-dim">ทั้งชุด</h3>
                  {knobs}
                </section>
              </div>
            )}
          </div>
        ) : (
          showKnobs && (
            <div
              className={clsx(
                'overflow-y-auto p-3 pt-2.5 max-md:order-last',
                fretted ? 'min-h-24 shrink' : compact ? 'shrink-0' : 'min-h-0 flex-1',
              )}
            >
              {remote ? <p className="p-2 text-sm text-dim">แทร็กนี้ส่งโน้ตไปที่อื่น ปรับเสียงได้ที่แทร็กหรืออุปกรณ์ปลายทาง</p> : knobs}
            </div>
          )
        )}
        {fretted && mode !== 'single' && (
          <ChordBar to={src.to} songKey={project.key} mode={mode} narrow={tight} className="shrink-0 bg-panel px-3 pb-2" />
        )}
        {synthPad && h >= 300 && (
          <div className="shrink-0 px-3 pb-2">
            <ChordPad />
          </div>
        )}
        {!drum && !(slim && showKnobs) && (
          <div
            className={clsx(
              'flex',
              fretted
                ? 'min-h-40 flex-[2_0_10rem] max-md:h-60 max-md:flex-none md:max-h-[26rem]'
                : showKnobs
                  ? compact
                    ? 'min-h-60 flex-1'
                    : 'shrink-0'
                  : 'min-h-0 flex-1',
            )}
            style={!fretted && showKnobs && !compact ? { height: keysHeight } : undefined}
          >
            {!remote && !(fretted && tight) && <Wheels to={src.to} expression={synthPad} />}
            {remote ? (
              <PianoKeys preset={preset} songKey={project.key} className="h-full min-w-0 flex-1" />
            ) : (
              <Surface
                kind={fretted}
                preset={preset}
                songKey={project.key}
                to={src.to}
                velocity={touch}
                range={h >= 300}
                className="min-w-0 flex-1"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
