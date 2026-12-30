'use client';
import { clsx } from 'clsx';
import { AudioLines, ChevronLeft, ChevronRight, Library, Piano, Power } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PRO_WAVES, proDefs } from '@/audio/instruments/proParams';
import { b, s } from '@/model/params';
import type { Params, ParamValue } from '@/model/types';
import { useTempo } from '@/studio/metronome';
import { useSource, type Source } from '@/studio/sources';
import { Button, IconButton, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Select } from '@/ui/Fields';
import { Pop } from '@/ui/Overlay';
import type { Tone } from '@/ui/tone';
import { PlayControls } from '../shared/Keyboard';
import { PianoKeys } from '../shared/Piano';
import { PlayOptions, PlayRow } from '../play/PlayBar';
import { ParamControl, type Auto } from '../shared/ParamControls';
import { EnvView, FilterView, LfoView, WaveView } from './graphs';
import { ResetSound } from './KeyboardTool';
import { Playing, SustainButton, useKey, useTouch, Wheels } from './play';
import { SourceBar } from './SourceBar';
import { ArpPanel, FxPanel } from './SynthFx';
import { SynthPresets, synthPresets } from './SynthPresets';

const DEFS = new Map(proDefs.map((d) => [d.key, d]));
type Set = (patch: Params) => void;
interface Ctx {
  params: Params;
  set: Set;
  end: () => void;
  auto?: Auto;
}

/** oscillators keep the colour of the synth; what shapes, moves and finishes the sound has one colour each */
const PART: Record<string, Tone> = {
  filter: 'glass',
  fenv: 'glass',
  amp: 'guitar',
  lfo1: 'bass',
  lfo2: 'bass',
  voice: 'synth',
  arp: 'drums',
  fx: 'keys',
};
function Card({
  id,
  title,
  right,
  children,
  off,
  className,
}: {
  id: string;
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  off?: boolean;
  className?: string;
}) {
  return (
    <section
      data-part={id}
      data-tone={PART[id]}
      aria-label={title}
      className={clsx('flex min-w-0 scroll-mt-2 flex-col rounded-md bg-panel', className)}
    >
      <header className="flex h-9 shrink-0 items-center gap-1.5 pr-1.5 pl-3">
        <h3 className={clsx('flex-1 truncate text-xs font-semibold', off ? 'text-faint' : 'text-accent-high')}>{title}</h3>
        {right}
      </header>
      <div className={clsx('flex min-h-0 flex-1 flex-col gap-2.5 px-3 pb-3 transition-opacity', off && 'opacity-55')}>{children}</div>
    </section>
  );
}
function Knobs({ c, keys, className }: { c: Ctx; keys: string[]; className?: string }) {
  return (
    <div className={clsx('-mx-2 flex flex-wrap gap-y-2', className)}>
      {keys.map((k) => {
        const d = DEFS.get(k);
        return (
          d && (
            <ParamControl
              key={k}
              def={d}
              params={c.params}
              auto={c.auto}
              onChange={(key, v: ParamValue) => c.set({ [key]: v })}
              onEnd={c.end}
            />
          )
        );
      })}
    </div>
  );
}
function Choice({ c, k, className }: { c: Ctx; k: string; className?: string }) {
  const d = DEFS.get(k);
  if (d?.kind !== 'select') return null;
  return (
    <Select
      label={d.label}
      value={s(c.params, k, d.default)}
      onChange={(e) => {
        c.set({ [k]: e.target.value });
        c.end();
      }}
      className={clsx('h-7!', className)}
    >
      {d.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}

function Osc({ i, c }: { i: number; c: Ctx }) {
  const on = b(c.params, `osc${i}On`);
  const wave = s(c.params, `osc${i}Wave`, 'sawtooth');
  const at = PRO_WAVES.findIndex(([w]) => w === wave);
  const step = (d: number): void => {
    c.set({ [`osc${i}Wave`]: PRO_WAVES[(at + d + PRO_WAVES.length) % PRO_WAVES.length][0] });
    c.end();
  };
  return (
    <Card
      id={`osc${i}`}
      title={`OSC ${i}`}
      off={!on}
      right={
        <>
          <IconButton label={`คลื่นก่อนหน้าของ OSC ${i}`} size={24} onClick={() => step(-1)}>
            <ChevronLeft size={14} />
          </IconButton>
          <Select
            label={`Waveform ของ OSC ${i}`}
            value={wave}
            onChange={(e) => {
              c.set({ [`osc${i}Wave`]: e.target.value });
              c.end();
            }}
            className="h-7! w-24"
          >
            {PRO_WAVES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </Select>
          <IconButton label={`คลื่นถัดไปของ OSC ${i}`} size={24} onClick={() => step(1)}>
            <ChevronRight size={14} />
          </IconButton>
          <IconButton
            label={on ? `ปิด OSC ${i}` : `เปิด OSC ${i}`}
            size={26}
            active={on}
            onClick={() => {
              c.set({ [`osc${i}On`]: !on });
              c.end();
            }}
          >
            <Power size={13} strokeWidth={2.4} />
          </IconButton>
        </>
      }
    >
      <WaveView params={c.params} i={i} className="h-20 rounded-sm bg-well" />
      <Knobs
        c={c}
        keys={['Level', 'Octave', 'Semi', 'Fine', 'Unison', 'Detune', 'Phase'].map((k) => `osc${i}${k}`)}
        className="justify-center"
      />
    </Card>
  );
}

function Lfo({ i, c }: { i: 1 | 2; c: Ctx }) {
  const { bpm } = useTempo();
  const on = s(c.params, `lfo${i}To`, 'off') !== 'off';
  const sync = b(c.params, `lfo${i}Sync`);
  const shape = DEFS.get(`lfo${i}Shape`);
  return (
    <Card
      id={`lfo${i}`}
      title={`LFO ${i}`}
      off={!on}
      right={
        <label className="flex items-center gap-1.5 text-2xs text-dim">
          คุม
          <Choice c={c} k={`lfo${i}To`} className="w-28" />
        </label>
      }
    >
      <LfoView params={c.params} i={i} bpm={bpm} className="h-16 rounded-sm bg-well" />
      {shape?.kind === 'select' && (
        <Segmented
          size="sm"
          label={`Shape ของ LFO ${i}`}
          className="w-full"
          value={s(c.params, shape.key, shape.default)}
          onChange={(v) => {
            c.set({ [shape.key]: v });
            c.end();
          }}
          options={shape.options.map((o) => ({ value: o.value, tip: o.label, label: <ShapeIcon shape={o.value} /> }))}
        />
      )}
      <div className="flex flex-wrap items-end gap-y-2">
        <Knobs c={c} keys={sync ? [`lfo${i}Depth`, `lfo${i}Fade`] : [`lfo${i}Rate`, `lfo${i}Depth`, `lfo${i}Fade`]} />
        <div className="ml-auto flex flex-col items-end gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={sync}
            aria-label={`Sync BPM ของ LFO ${i}`}
            onClick={() => {
              c.set({ [`lfo${i}Sync`]: !sync });
              c.end();
            }}
            className={clsx(
              'h-7 rounded-sm px-2.5 text-2xs font-semibold transition-colors',
              sync ? 'bg-accent-low text-accent-high' : 'bg-control text-dim hover:bg-hover',
            )}
          >
            Sync BPM
          </button>
          {sync && <Choice c={c} k={`lfo${i}Div`} className="w-24" />}
        </div>
      </div>
    </Card>
  );
}
const SHAPE_PATH: Record<string, string> = {
  sine: 'M1 7C4 -1 7 -1 10 7S16 15 19 7',
  triangle: 'M1 7L5.5 2L14.5 12L19 7',
  sawup: 'M1 12L10 2V12L19 2',
  sawdown: 'M1 2L10 12V2L19 12',
  square: 'M1 12V2H10V12H19V2',
  random: 'M1 9H5V3H9V11H13V5H17V8H19',
};
const ShapeIcon = ({ shape }: { shape: string }) => (
  <svg viewBox="0 0 20 14" width="20" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
    <path d={SHAPE_PATH[shape]} />
  </svg>
);

const JUMPS: [string, string][] = [
  ['osc1', 'Oscillator'],
  ['filter', 'Filter'],
  ['amp', 'Envelope'],
  ['lfo1', 'LFO'],
  ['voice', 'Voice'],
  ['arp', 'Arpeggiator'],
  ['fx', 'Effects'],
];

/** all controls of the synth, in the order in which the sound is made */
export function SynthControls({ src, columns }: { src: Source; columns: number }) {
  const c: Ctx = { params: src.params, set: src.set, end: src.end, auto: src.track ? { track: src.track, prefix: 'inst' } : undefined };
  const filter = s(src.params, 'filterType', 'lowpass');
  const two = columns > 1;
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      <Osc i={1} c={c} />
      <Osc i={2} c={c} />
      <Osc i={3} c={c} />
      <Card
        id="filter"
        title="Filter"
        right={
          <>
            <Segmented
              size="sm"
              label="ชนิดฟิลเตอร์"
              value={filter}
              onChange={(v) => {
                c.set({ filterType: v });
                c.end();
              }}
              options={[
                { value: 'lowpass', label: 'LP', tip: 'Low Pass' },
                { value: 'bandpass', label: 'BP', tip: 'Band Pass' },
                { value: 'highpass', label: 'HP', tip: 'High Pass' },
              ]}
            />
            <Choice c={c} k="slope" className="w-[4.6rem]" />
          </>
        }
      >
        <FilterView params={src.params} onChange={src.set} onEnd={src.end} className="h-24 rounded-sm bg-well" />
        <Knobs c={c} keys={['cutoff', 'resonance', 'envAmount', 'drive', 'keytrack']} className="justify-center" />
      </Card>
      <Card id="fenv" title="Filter Envelope">
        <EnvView
          params={src.params}
          keys={['fAttack', 'fDecay', 'fSustain', 'fRelease']}
          onChange={src.set}
          onEnd={src.end}
          className="h-24 rounded-sm bg-well"
        />
        <Knobs c={c} keys={['fAttack', 'fDecay', 'fSustain', 'fRelease', 'pitchEnv']} className="justify-center" />
      </Card>
      <Card id="amp" title="Amp Envelope">
        <EnvView
          params={src.params}
          keys={['attack', 'decay', 'sustain', 'release']}
          onChange={src.set}
          onEnd={src.end}
          className="h-24 rounded-sm bg-well"
        />
        <Knobs c={c} keys={['attack', 'decay', 'sustain', 'release', 'hold']} className="justify-center" />
      </Card>
      <Lfo i={1} c={c} />
      <Lfo i={2} c={c} />
      <Card
        id="voice"
        title="Voice"
        right={
          <Segmented
            size="sm"
            label="การเล่น"
            value={s(src.params, 'mode', 'poly')}
            onChange={(v) => {
              c.set({ mode: v });
              c.end();
            }}
            options={[
              { value: 'poly', label: 'Poly', tip: 'Poly: หลายโน้ตพร้อมกัน' },
              { value: 'mono', label: 'Mono', tip: 'Mono: ทีละโน้ต' },
              { value: 'legato', label: 'Legato', tip: 'Legato: ทีละโน้ต ไม่เริ่ม Envelope ใหม่เมื่อเล่นต่อเนื่อง' },
            ]}
          />
        }
      >
        <Knobs
          c={c}
          keys={['level', 'tone', 'glide', 'voices', 'width', 'wide', 'fm', 'fmEnv', 'dynamics', 'transpose', 'bendRange']}
          className="justify-center"
        />
        <label className="flex items-center justify-between gap-2 text-xs text-dim">
          Mod Wheel คุม
          <Choice c={c} k="wheelTo" className="w-36" />
        </label>
      </Card>
      <Card
        id="arp"
        title="Arpeggiator"
        right={
          <IconButton
            label={src.arp.enabled ? 'ปิด Arpeggiator' : 'เปิด Arpeggiator'}
            size={26}
            active={src.arp.enabled}
            onClick={() => src.setArp({ enabled: !src.arp.enabled })}
          >
            <Power size={13} strokeWidth={2.4} />
          </IconButton>
        }
      >
        <ArpPanel src={src} />
      </Card>
      <Card id="fx" title="Effects" className={two ? 'col-span-2' : ''}>
        <FxPanel src={src} />
      </Card>
    </div>
  );
}

/** the whole instrument: presets, controls, wheels and keys */
export function SynthView({
  src,
  bar,
  extra,
  className,
}: {
  src: Source;
  bar?: React.ReactNode;
  extra?: React.ReactNode;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const scroll = useRef<HTMLDivElement>(null);
  const key = useKey();
  const touch = useTouch();
  const { preset, to } = src;
  const [shown, show] = useState<boolean | null>(null);
  // in a low panel the controls need the room; the computer keyboard plays either way
  const keys = shown ?? h > 330;
  const side = w >= 820;
  const room = w - (side ? 224 : 0);
  const columns = room >= 900 ? 3 : room >= 560 ? 2 : 1;
  const all = synthPresets();
  const at = all.findIndex((p) => p.id === preset.id);
  const step = (d: number): void => src.pick(all[(Math.max(0, at) + d + all.length) % all.length].id);
  const jump = (id: string): void => {
    const el = scroll.current?.querySelector(`[data-part="${id}"]`);
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  };
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
  }, [src.track?.id]);
  return (
    <div ref={box} className={clsx('flex min-h-0 min-w-0 flex-1 flex-col bg-base', className)}>
      {bar}
      <div className="flex min-h-0 flex-1">
        {side && <SynthPresets src={src} className="w-56 shrink-0 bg-panel" />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center gap-1 px-2.5">
            <AudioLines size={17} className="mr-1 shrink-0 text-accent max-sm:hidden" />
            <IconButton label="พรีเซ็ตก่อนหน้า" size={28} onClick={() => step(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <h2 className="min-w-0 truncate text-md font-semibold">{src.name}</h2>
            <IconButton label="พรีเซ็ตถัดไป" size={28} onClick={() => step(1)}>
              <ChevronRight size={16} />
            </IconButton>
            {!side && (
              <Pop
                align="start"
                className="flex h-[26rem] w-72 flex-col p-0!"
                trigger={
                  <Button size="sm" className="h-[30px]!" icon={<Library size={14} />}>
                    พรีเซ็ต
                  </Button>
                }
              >
                <SynthPresets src={src} className="flex-1" />
              </Pop>
            )}
            <span className="min-w-1 flex-1" />
            <ResetSound src={src} />
            {extra}
            {columns > 1 ? (
              <nav aria-label="ส่วนของซินธ์" className="flex items-center">
                {JUMPS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => jump(id)}
                    className="h-7 rounded-sm px-1.5 text-2xs text-dim transition-colors hover:bg-control hover:text-ink"
                  >
                    {label}
                  </button>
                ))}
              </nav>
            ) : (
              <Select label="ไปที่ส่วน" value="" onChange={(e) => jump(e.target.value)} className="h-[30px]! w-28">
                <option value="" disabled>
                  ไปที่…
                </option>
                {JUMPS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </Select>
            )}
          </div>
          <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto p-2">
            <SynthControls src={src} columns={columns} />
          </div>
        </div>
      </div>
      <PlayRow>
        <PlayControls drum={false} plain />
        <SustainButton />
        <Playing to={to} className="min-w-0 flex-1 justify-end" />
        <IconButton
          label={keys ? 'ซ่อนคีย์' : 'แสดงคีย์'}
          size={32}
          className="pointer-coarse:size-10!"
          active={keys}
          onClick={() => show(!keys)}
        >
          <Piano size={16} />
        </IconButton>
        <PlayOptions src={src} />
      </PlayRow>
      {keys && (
        <div className="flex shrink-0" style={{ height: Math.round(Math.min(170, Math.max(84, h * 0.23))) }}>
          <Wheels to={to} />
          <PianoKeys preset={preset} songKey={key} to={to} velocity={touch} className="h-full min-w-0 flex-1" />
        </div>
      )}
    </div>
  );
}
export function SynthTool({ page }: { page?: boolean }) {
  const src = useSource('synth');
  return <SynthView src={src} bar={<SourceBar kind="synth" src={src} page={page} />} />;
}
