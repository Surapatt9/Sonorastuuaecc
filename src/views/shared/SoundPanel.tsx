'use client';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { targetOf } from '@/audio/automation/targets';
import { KEY_CONTROL_GROUPS, MORE_CONTROLS, PAD_CONTROLS } from '@/audio/instruments/keyControls';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import type { Source } from '@/studio/sources';
import { keyControl, paramControl, type SoundControl } from '@/studio/soundControls';
import { setSettings, useSettings } from '@/store/settings';
import { Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { Knob } from '@/ui/Knob';
import { AutoKnob } from './ParamControls';

/** a control of the sound; on a track it also shows the curve that moves it and writes one while automation is recorded */
export function ControlKnob({ src, c, className }: { src: Source; c: SoundControl | null; className?: string }) {
  if (!c) return null;
  const p = {
    def: c.def,
    value: c.value,
    onChange: c.set,
    onEnd: src.end,
    className: clsx(className, c.idle && '[&_[role=slider]]:opacity-40'),
  };
  return src.track && c.target && targetOf(src.track, c.target) ? <AutoKnob track={src.track} target={c.target} {...p} /> : <Knob {...p} />;
}

/** has this sound a panel like the others of the keyboard library? One that is made of oscillators has more to set than fits in it */
export const isKeyboard = (p: InstrumentPreset): boolean =>
  ['keys', 'glass'].includes(p.category) && ['sampler', 'crystal'].includes(p.engine);

/** the settings of a pad, by the names players know them by */
const PAD_GROUPS: { title: string; controls: [key: string, label: string, hint: string][] }[] = [
  {
    title: 'Envelope',
    controls: [
      ['attack', 'Attack', 'เสียงขึ้นทันทีหรือค่อย ๆ ลอยมา'],
      ['decay', 'Decay', 'หลังดังสุด เสียงลดลงมาที่ Sustain เร็วหรือช้า'],
      ['sustain', 'Sustain', 'ระดับเสียงขณะกดค้าง'],
      ['release', 'Release', 'ปล่อยคีย์แล้วเสียงค่อย ๆ หายไปในเวลาเท่านี้'],
    ],
  },
  {
    title: 'Filter',
    controls: [
      ['cutoff', 'Cutoff', 'ซ้ายอุ่นและทึบ ขวาสว่างและโปร่ง'],
      ['resonance', 'Resonance', 'เน้นย่านตรงจุดตัดของฟิลเตอร์'],
    ],
  },
  {
    title: 'Voice',
    controls: [
      ['detune', 'Detune', 'Oscillator เพี้ยนใส่กันมากแค่ไหน 0% คือตรงกันหมด ยิ่งมากยิ่งหนา'],
      ['width', 'Stereo Width', 'เสียงกว้างออกซ้ายขวาแค่ไหน'],
      ['level', 'Volume', 'ความดังของ Pad'],
    ],
  },
];
interface Group {
  title: string;
  knobs: React.ReactNode[];
}
/** in a card the knobs stand a little closer; one of them has a name of two long words */
const WIDTH = 'w-[4.5rem]!';
const LONG = 'w-[6.75rem]!';
function groupsOf(src: Source): { main: Group[]; more: React.ReactNode[] } {
  const others = (keys: string[]): React.ReactNode[] =>
    keys
      .map((k) => paramControl(src, k))
      .filter((c): c is SoundControl => !!c)
      .map((c) => <ControlKnob key={c.def.key} src={src} c={c} />);
  if (src.preset.category === 'pad')
    return {
      main: PAD_GROUPS.map((g) => ({
        title: g.title,
        knobs: g.controls.map(([key, label, hint]) => {
          const c = key === 'width' ? keyControl(src, 'width') : paramControl(src, key, label, hint);
          return <ControlKnob key={key} src={src} c={c} className={key === 'width' ? 'w-[5.25rem]!' : WIDTH} />;
        }),
      })),
      more: others(PAD_CONTROLS),
    };
  const main = KEY_CONTROL_GROUPS.map((g) => ({
    title: g.title,
    knobs: g.controls.map((c) => (
      <ControlKnob key={c.id} src={src} c={keyControl(src, c.id)} className={c.id === 'velocity' ? LONG : WIDTH} />
    )),
  }));
  main[main.length - 1].knobs.push(<ControlKnob key="level" src={src} c={paramControl(src, 'level', 'Volume')} className={WIDTH} />);
  return { main, more: others(MORE_CONTROLS[src.preset.engine]) };
}

const Card = ({
  title,
  action,
  wrap,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  wrap?: boolean;
  children: React.ReactNode;
}) => (
  <section aria-label={title} className="flex grow flex-col rounded-md bg-panel px-1.5 py-2">
    <div className="mb-0.5 flex h-5 items-center justify-between gap-2 pl-2">
      <h3 className="text-xs font-semibold text-dim">{title}</h3>
      {action}
    </div>
    <div className={clsx('flex flex-1 items-center justify-around gap-y-2', wrap && 'flex-wrap')}>{children}</div>
  </section>
);
/** px of height that a row of cards takes, with the gap below it */
export const CARD_ROW = 123;
/** how the four cards lie in one, two or three rows, and the px of width that takes */
const ROWS: { width: number; rows: number[][] }[] = [
  { width: 1116, rows: [[0, 1, 2, 3]] },
  {
    width: 664,
    rows: [
      [0, 1],
      [2, 3],
    ],
  },
  { width: 432, rows: [[0], [1, 3], [2]] },
];
const PAD_ROWS: typeof ROWS = [
  { width: 690, rows: [[0, 1, 2]] },
  { width: 400, rows: [[0], [1, 2]] },
];
const PLACE = 'sound';

/**
 * The thirteen controls of a keyboard and its volume, sorted by what they do. Everything is in view where there is room;
 * a small screen shows one group at a time.
 */
export function SoundPanel({
  src,
  rows = 3,
  extra,
  className,
}: {
  src: Source;
  /** rows of cards there is height for */ rows?: number;
  /** what else can be done with the sound, after the knobs that are needed less often */ extra?: React.ReactNode;
  className?: string;
}) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const [tab, setTab] = useState(0);
  const open = useSettings((s) => s.open.includes(PLACE));
  const { main, more } = groupsOf(src);
  const lay = (src.preset.category === 'pad' ? PAD_ROWS : ROWS).find((r) => w >= r.width);
  const cards = lay && lay.rows.length <= rows ? lay.rows : null;
  const rest = (
    <>
      {more}
      {extra}
    </>
  );
  const tabs: { title: string; knobs: React.ReactNode }[] = [...main, ...(more.length ? [{ title: 'เพิ่มเติม', knobs: rest }] : [])];
  const now = tabs[Math.min(tab, tabs.length - 1)];
  const others = (s: string[]): string[] => s.filter((x) => x !== PLACE);
  const toggle = more.length > 0 && (
    <button
      type="button"
      aria-expanded={open}
      aria-label={open ? 'ย่อปุ่มปรับเสียง' : `ปุ่มปรับเสียงเพิ่มเติม ${more.length} ปุ่ม`}
      onClick={() => {
        const all = useSettings.getState().open;
        setSettings({ open: open ? others(all) : [...others(all), PLACE] });
      }}
      className="-mr-1 flex h-7 items-center gap-1 rounded-sm px-1.5 text-xs font-medium whitespace-nowrap text-dim transition-colors hover:bg-control hover:text-ink"
    >
      {open ? 'ย่อ' : `อีก ${more.length} ปุ่ม`}
      <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
    </button>
  );
  return (
    <div ref={box} role="group" aria-label="ปรับเสียง" className={clsx('min-w-0 shrink-0', className)}>
      {!w ? null : cards ? (
        <div className="flex flex-col gap-2">
          {cards.map((row) => (
            <div key={row.join()} className="flex gap-2">
              {row.map((i) => (
                <Card key={main[i].title} title={main[i].title} action={i === main.length - 1 && toggle}>
                  {main[i].knobs}
                </Card>
              ))}
            </div>
          ))}
          {open && more.length > 0 && (
            <Card title="เพิ่มเติม" wrap>
              {rest}
            </Card>
          )}
        </div>
      ) : (
        <>
          <Segmented
            size="bar"
            className="w-full"
            label="กลุ่มของปุ่มปรับเสียง"
            value={now.title}
            onChange={(t) => setTab(tabs.findIndex((g) => g.title === t))}
            options={tabs.map((g) => ({ value: g.title, label: g.title }))}
          />
          <div className="mt-2.5 flex min-h-[4.75rem] flex-wrap justify-center gap-y-2">{now.knobs}</div>
        </>
      )}
    </div>
  );
}
