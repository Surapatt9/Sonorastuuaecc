'use client';
import { clsx } from 'clsx';
import { ArrowLeft, ArrowRight, ChevronDown, ListPlus, Play, Plus, Square, Trash2 } from 'lucide-react';
import { padPatternsFor } from '@/audio/engine/accompanist';
import { PAD_LIBRARY } from '@/audio/instruments/padPresets';
import { chordOfStep, MAX_STEPS, padChordName, PROGRESSIONS, QUALITIES, type PadChord } from '@/model/chords';
import { pitchClassName, scalePitchClasses, usesFlats } from '@/model/theory';
import { barLength } from '@/model/time';
import type { PadMode, PadPlay, PadStep } from '@/model/types';
import { useTempo } from '@/studio/metronome';
import { chordOn, newLayer, sameChord, setMode, setSteps, stepOf, tapChord, toggleProgression, usePad, writePad } from '@/studio/pad';
import type { Source } from '@/studio/sources';
import { BAR_BUTTON, Button, IconButton, Segmented, Switch } from '@/ui/Button';
import { NumberInput, Select } from '@/ui/Fields';
import { useSize } from '@/ui/canvas';
import { Menu } from '@/ui/Menu';
import { Pop, PopClose } from '@/ui/Overlay';
import { useKey } from '../tools/play';

const ROOTS = Array.from({ length: 12 }, (_, i) => i);
const BARS = [0.5, 1, 2, 4];
const barsText = (n: number): string => `${n === 0.5 ? '½' : n} ห้อง`;

/* ---- which chord ---- */

/** Every root as a button, and the kind of chord they play. A chord sounds until it is tapped again. */
export function ChordPad({ large }: { large?: boolean }) {
  const [box, { w }] = useSize<HTMLDivElement>();
  const narrow = w < 620;
  const key = useKey();
  const flats = usesFlats(key);
  const { quality, chord, playing, now } = usePad();
  const inKey = scalePitchClasses(key);
  const sounding = now ?? (playing === 'chord' ? chord : null);
  return (
    <div ref={box} className="flex min-w-0 flex-col gap-2">
      <div
        role="radiogroup"
        aria-label="ชนิดคอร์ด"
        className={clsx('flex gap-1', narrow ? '-mx-3 overflow-x-auto px-3 [scrollbar-width:none]' : 'flex-wrap')}
      >
        {[{ id: 'auto', name: 'ตามคีย์' }, ...QUALITIES.filter((q) => q.id !== 'dim')].map((q) => (
          <button
            key={q.id}
            type="button"
            role="radio"
            aria-checked={quality === q.id}
            data-tip={q.id === 'auto' ? 'Major หรือ Minor ตามคีย์ของเพลง' : undefined}
            onClick={() => usePad.setState({ quality: q.id })}
            className={clsx(
              'h-8 shrink-0 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors pointer-coarse:h-10 pointer-coarse:px-3',
              quality === q.id ? 'bg-accent-low text-accent-high' : 'text-dim hover:bg-control hover:text-ink',
            )}
          >
            {q.name}
          </button>
        ))}
      </div>
      <div role="group" aria-label="เลือกคอร์ด" className={clsx('grid gap-1.5', narrow ? 'grid-cols-6' : 'grid-cols-12')}>
        {ROOTS.map((root) => {
          const c = chordOn(root, quality, key);
          const on = sameChord(sounding, c);
          const name = padChordName(c, flats);
          return (
            <button
              key={root}
              type="button"
              aria-label={`คอร์ด ${name}`}
              aria-pressed={on}
              onClick={() => tapChord(c)}
              className={clsx(
                'min-w-0 rounded-md px-0.5 font-semibold transition-colors select-none',
                large ? 'h-16 max-sm:h-14' : 'h-12',
                name.length > 5 ? 'text-xs' : large ? 'text-lg' : 'text-md',
                on
                  ? 'bg-accent text-on-accent'
                  : inKey.has(root)
                    ? 'bg-accent-low text-accent-high hover:brightness-125'
                    : 'bg-control text-dim hover:bg-hover hover:text-ink',
              )}
            >
              <span className="block truncate">{name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---- how it is played ---- */

const MODES: { value: PadMode; label: string; tip: string }[] = [
  { value: 'sustain', label: 'Sustain', tip: 'Sustained Chord' },
  { value: 'slow', label: 'Slow', tip: 'Slow Chord Change' },
  { value: 'rhythm', label: 'Rhythm', tip: 'Rhythmic Pad' },
  { value: 'arp', label: 'Arp', tip: 'Arpeggiated Pad' },
  { value: 'layer', label: 'Layer', tip: 'Layered Pad' },
];
const DIVISIONS = ['1/2', '1/4', '1/4T', '1/8', '1/8T', '1/16'];
const ORDERS: [PadPlay['order'], string][] = [
  ['up', 'ขึ้น'],
  ['down', 'ลง'],
  ['updown', 'ขึ้นลง'],
  ['random', 'สุ่ม'],
];
const SMALL = 'h-8! pointer-coarse:h-10!';
/** the way of accompanying, with what can be chosen about it beside it */
export function ModeBar({ src }: { src: Source }) {
  const { play } = src;
  const { ts } = useTempo();
  const patterns = padPatternsFor(barLength(ts));
  const set = (patch: Partial<PadPlay>): void => src.setPlay('ปรับการคลอเพลง', patch);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Segmented
        size="bar"
        className="max-sm:w-full"
        label="โหมดคลอเพลง"
        value={play.mode}
        onChange={(m) => setMode(src, m)}
        options={MODES}
      />
      {play.mode === 'slow' && (
        <Segmented
          size="bar"
          label="เปลี่ยนคอร์ดเมื่อ"
          value={play.change}
          onChange={(change) => set({ change })}
          options={[
            { value: 'beat', label: 'จังหวะถัดไป' },
            { value: 'bar', label: 'ห้องถัดไป' },
          ]}
        />
      )}
      {play.mode === 'rhythm' && (
        <Select
          label="รูปแบบจังหวะ"
          value={patterns.some((p) => p.id === play.pattern) ? play.pattern : patterns[0].id}
          onChange={(e) => set({ pattern: e.target.value })}
          className={clsx(SMALL, 'w-36')}
        >
          {patterns.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      )}
      {play.mode === 'arp' && (
        <>
          <Select
            label="ความถี่โน้ต"
            value={play.division}
            onChange={(e) => set({ division: e.target.value })}
            className={clsx(SMALL, 'w-20')}
          >
            {DIVISIONS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </Select>
          <Select
            label="ลำดับโน้ต"
            value={play.order}
            onChange={(e) => set({ order: e.target.value as PadPlay['order'] })}
            className={clsx(SMALL, 'w-20')}
          >
            {ORDERS.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </Select>
          <Select
            label="ช่วงเสียง Arp"
            value={play.octaves}
            onChange={(e) => set({ octaves: Number(e.target.value) })}
            className={clsx(SMALL, 'w-28')}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n} Octave
              </option>
            ))}
          </Select>
        </>
      )}
      {play.mode === 'layer' && <Layers src={src} />}
      <Voicing src={src} />
    </div>
  );
}
function Layers({ src }: { src: Source }) {
  const { stack } = src;
  const set = (layers: typeof stack.layers, merge?: string): void => src.setStack('ปรับชั้นเสียง Pad', { on: true, layers }, merge);
  return (
    <Pop
      align="start"
      className="flex w-80 flex-col gap-3 p-4!"
      trigger={
        <Button size="sm" className={SMALL}>
          {stack.layers.length + 1} ชั้น
          <ChevronDown size={13} className="text-dim" />
        </Button>
      }
    >
      <p className="text-xs text-dim">ทุกชั้นเล่นคอร์ดเดียวกัน ผ่านเอฟเฟกต์ชุดเดียวกับ {src.name}</p>
      {stack.layers.map((l, i) => {
        const patch = (x: Partial<typeof l>, merge?: string): void =>
          set(
            stack.layers.map((k, j) => (j === i ? { ...k, ...x } : k)),
            merge,
          );
        return (
          <section key={i} aria-label={`ชั้นที่ ${i + 2}`} className="flex flex-col gap-2 border-t border-line pt-3">
            <div className="flex items-center gap-1.5">
              <Select
                label={`เสียงชั้นที่ ${i + 2}`}
                value={l.presetId}
                onChange={(e) => patch({ presetId: e.target.value })}
                className="min-w-0 flex-1"
              >
                {PAD_LIBRARY.map((f) => (
                  <optgroup key={f.id} label={f.label}>
                    {f.sounds.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
              <IconButton label={`ลบชั้นที่ ${i + 2}`} onClick={() => set(stack.layers.filter((_, j) => j !== i))}>
                <Trash2 size={15} />
              </IconButton>
            </div>
            <div className="flex items-center gap-3 text-xs text-dim">
              <input
                type="range"
                aria-label={`ความดังชั้นที่ ${i + 2}`}
                min={0}
                max={100}
                value={l.level}
                onChange={(e) => patch({ level: Number(e.target.value) }, `stack.${i}.level`)}
                onPointerUp={src.end}
                className="min-w-0 flex-1"
              />
              <span className="w-8 text-right tabular-nums">{l.level}%</span>
              <Select
                label={`Octave ชั้นที่ ${i + 2}`}
                value={l.octave}
                onChange={(e) => patch({ octave: Number(e.target.value) })}
                className="h-7! w-24"
              >
                {[-1, 0, 1].map((o) => (
                  <option key={o} value={o}>
                    {o > 0 ? `+${o}` : o < 0 ? `−${-o}` : 0} Octave
                  </option>
                ))}
              </Select>
            </div>
          </section>
        );
      })}
      {stack.layers.length < 2 && (
        <Button size="sm" icon={<Plus size={14} />} className="self-start" onClick={() => set([...stack.layers, newLayer(src)])}>
          เพิ่มอีกชั้น
        </Button>
      )}
    </Pop>
  );
}
const LINE = 'flex min-h-8 items-center justify-between gap-3 text-sm';
/** how the hands lie on the keys; set once and forgotten */
function Voicing({ src }: { src: Source }) {
  const { play } = src;
  const blend = usePad((s) => s.blend);
  const set = (patch: Partial<PadPlay>): void => src.setPlay('ปรับการจัดเสียงคอร์ด', patch);
  return (
    <Pop
      align="end"
      className="flex w-80 flex-col gap-2 p-4!"
      trigger={
        <button type="button" className={clsx(BAR_BUTTON, 'gap-1 text-dim hover:bg-control hover:text-ink')}>
          การจัดเสียง
          <ChevronDown size={13} />
        </button>
      }
    >
      <label className={LINE}>
        ตำแหน่งมือ
        <Select
          label="ตำแหน่งมือ"
          value={play.voicing}
          onChange={(e) => set({ voicing: e.target.value as PadPlay['voicing'] })}
          className="w-40"
        >
          <option value="smooth">ใกล้คอร์ดก่อนหน้า</option>
          <option value="root">Root Position</option>
          <option value="open">เปิดกว้าง</option>
        </Select>
      </label>
      <label className={LINE}>
        ช่วงเสียงคอร์ด
        <Select label="ช่วงเสียงคอร์ด" value={play.octave} onChange={(e) => set({ octave: Number(e.target.value) })} className="w-40">
          {[-1, 0, 1, 2].map((o) => (
            <option key={o} value={o}>
              {o === 0 ? 'กลาง' : o > 0 ? `สูงขึ้น ${o} Octave` : 'ต่ำลง 1 Octave'}
            </option>
          ))}
        </Select>
      </label>
      <Switch label="เติมเสียงเบสของคอร์ด" checked={play.bass} onChange={(bass) => set({ bass })} />
      <label className={clsx(LINE, 'border-t border-line pt-2')} data-tip="เวลาที่เสียงเก่าและใหม่ซ้อนกันเมื่อเปลี่ยน Preset">
        เปลี่ยน Preset นุ่ม
        <Select
          label="เวลาเปลี่ยน Preset"
          value={blend}
          onChange={(e) => usePad.setState({ blend: Number(e.target.value) })}
          className="w-40"
        >
          <option value={0}>ตาม Attack ของเสียง</option>
          {[0.5, 1, 2, 4].map((x) => (
            <option key={x} value={x}>
              {x} วินาที
            </option>
          ))}
        </Select>
      </label>
    </Pop>
  );
}

/* ---- one chord after the other ---- */

function StepEditor({ src, i }: { src: Source; i: number }) {
  const key = useKey();
  const flats = usesFlats(key);
  const { steps } = src.play;
  const s = steps[i];
  if (!s) return null;
  const c = chordOfStep(s, key.tonic);
  const put = (x: PadStep): void =>
    setSteps(
      src,
      steps.map((k, j) => (j === i ? x : k)),
    );
  const move = (d: number): void => {
    const list = [...steps];
    const [x] = list.splice(i, 1);
    list.splice(i + d, 0, x);
    setSteps(src, list, 'ย้ายคอร์ด');
  };
  return (
    <>
      <div className="flex gap-2">
        <Select label="คอร์ด" value={c.root} onChange={(e) => put(stepOf({ ...c, root: Number(e.target.value) }, s.bars))} className="w-20">
          {ROOTS.map((r) => (
            <option key={r} value={r}>
              {pitchClassName(r, flats)}
            </option>
          ))}
        </Select>
        <Select label="ชนิดของคอร์ด" value={s.quality} onChange={(e) => put({ ...s, quality: e.target.value })} className="flex-1">
          {QUALITIES.map((q) => (
            <option key={q.id} value={q.id}>
              {q.name}
            </option>
          ))}
        </Select>
      </div>
      <Segmented
        size="bar"
        label="ความยาวคอร์ด"
        className="w-full"
        value={String(s.bars)}
        onChange={(v) => put({ ...s, bars: Number(v) })}
        options={BARS.map((b) => ({ value: String(b), label: barsText(b) }))}
      />
      <div className="flex items-center gap-1">
        <PopClose asChild>
          <IconButton label="ย้ายไปก่อนหน้า" disabled={i === 0} onClick={() => move(-1)}>
            <ArrowLeft size={16} />
          </IconButton>
        </PopClose>
        <PopClose asChild>
          <IconButton label="ย้ายไปถัดไป" disabled={i === steps.length - 1} onClick={() => move(1)}>
            <ArrowRight size={16} />
          </IconButton>
        </PopClose>
        <span className="flex-1" />
        <PopClose asChild>
          <Button
            size="sm"
            look="quiet"
            icon={<Trash2 size={14} />}
            disabled={steps.length < 2}
            onClick={() =>
              setSteps(
                src,
                steps.filter((_, j) => j !== i),
                'ลบคอร์ด',
              )
            }
          >
            ลบคอร์ดนี้
          </Button>
        </PopClose>
      </div>
    </>
  );
}
/** the chords in a row, as wide as they are long; the one that sounds fills up */
export function Steps({ src, large }: { src: Source; large?: boolean }) {
  const key = useKey();
  const flats = usesFlats(key);
  const { bpm, ts } = useTempo();
  const { playing, step, since, chord } = usePad();
  const { steps } = src.play;
  const name = (c: PadChord): string => padChordName(c, flats);
  return (
    <ol aria-label="ลำดับคอร์ด" className="flex min-w-0 flex-wrap gap-1.5">
      {steps.map((s, i) => {
        const on = playing === 'song' && step === i;
        const label = name(chordOfStep(s, key.tonic));
        return (
          <li key={i} className="min-w-16" style={{ flex: `${Math.sqrt(s.bars)} 1 0` }} aria-current={on || undefined}>
            <Pop
              className="flex w-72 flex-col gap-3 p-4!"
              trigger={
                <button
                  type="button"
                  aria-label={`คอร์ดที่ ${i + 1}: ${label} ${barsText(s.bars)}`}
                  className={clsx(
                    'relative flex w-full flex-col items-center justify-center overflow-hidden rounded-md leading-tight transition-colors',
                    large ? 'h-20 max-sm:h-16' : 'h-14',
                    on ? 'bg-accent-low text-ink' : 'bg-control text-dim hover:bg-hover hover:text-ink',
                  )}
                >
                  {on && (
                    <i
                      key={`${since}`}
                      aria-hidden
                      className="absolute inset-0 origin-left animate-fill bg-accent/45"
                      style={{ animationDuration: `${(s.bars * barLength(ts) * 60) / bpm}s` }}
                    />
                  )}
                  <span className={clsx('relative font-semibold', large ? 'text-2xl max-sm:text-xl' : 'text-lg')}>{label}</span>
                  <span className="relative text-2xs opacity-80">{barsText(s.bars)}</span>
                </button>
              }
            >
              <StepEditor src={src} i={i} />
            </Pop>
          </li>
        );
      })}
      {steps.length < MAX_STEPS && (
        <li>
          <button
            type="button"
            aria-label="เพิ่มคอร์ดต่อท้าย"
            data-tip="เพิ่มคอร์ดที่เล่นล่าสุดต่อท้าย"
            onClick={() => setSteps(src, [...steps, chord ? stepOf(chord) : { ...steps[steps.length - 1] }], 'เพิ่มคอร์ด')}
            className={clsx(
              'flex w-11 items-center justify-center rounded-md text-dim transition-colors hover:bg-control hover:text-ink',
              large ? 'h-20 max-sm:h-16' : 'h-14',
            )}
          >
            <Plus size={18} />
          </button>
        </li>
      )}
    </ol>
  );
}
/** starts and stops the progression */
export function PlayProgression({ large }: { large?: boolean }) {
  const on = usePad((s) => s.playing === 'song');
  return (
    <Button
      size={large ? 'md' : 'sm'}
      look={on ? 'normal' : 'primary'}
      className={clsx(!large && SMALL)}
      icon={on ? <Square size={11} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
      onClick={toggleProgression}
    >
      {on ? 'หยุดคอร์ด' : 'เล่นลำดับคอร์ด'}
    </Button>
  );
}
/** the progression with everything that can be done with it */
export function ProgressionBar({ src }: { src: Source }) {
  const key = useKey();
  const flats = usesFlats(key);
  const follow = usePad((s) => s.follow);
  const { play } = src;
  const same = (a: PadStep[]): boolean => JSON.stringify(a) === JSON.stringify(play.steps);
  const fit = PROGRESSIONS.filter((p) => p.mode === key.mode);
  const now = fit.find((p) => same(p.steps));
  const text = (list: PadStep[]): string => list.map((s) => padChordName(chordOfStep(s, key.tonic), flats)).join(' ');
  return (
    <section aria-label="Chord Progression" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <PlayProgression />
        <Select
          label="ลำดับคอร์ดสำเร็จรูป"
          value={now?.id ?? ''}
          onChange={(e) => {
            const p = fit.find((x) => x.id === e.target.value);
            if (p) setSteps(src, structuredClone(p.steps), 'เลือกลำดับคอร์ด');
          }}
          className={clsx(SMALL, 'w-52 max-sm:flex-1')}
        >
          {!now && <option value="">ที่จัดเอง</option>}
          {fit.map((p) => (
            <option key={p.id} value={p.id}>
              {text(p.steps)}
            </option>
          ))}
        </Select>
        <Pop
          className="flex w-76 flex-col gap-2 p-4!"
          trigger={
            <button type="button" className={clsx(BAR_BUTTON, 'gap-1.5 text-dim hover:bg-control hover:text-ink')}>
              {follow && <i aria-hidden className="size-1.5 rounded-full bg-accent" />}
              ตามเพลง
              <ChevronDown size={13} />
            </button>
          }
        >
          <Switch
            label="เริ่มและหยุดพร้อมเพลง"
            hint="กดเล่นเพลงแล้ว Pad เล่นลำดับคอร์ดให้เอง"
            checked={follow}
            onChange={(on) => usePad.setState({ follow: on })}
          />
          <label className={LINE}>
            คอร์ดแรกอยู่ที่ห้อง
            <NumberInput
              label="ห้องที่คอร์ดแรกเริ่ม"
              value={play.from}
              min={1}
              max={999}
              onCommit={(from) => src.setPlay('เลือกห้องที่เริ่มคอร์ด', { from: Math.round(from) })}
              className="field w-16 text-center"
            />
          </label>
          <p className="text-xs text-dim">ขณะเพลงเล่น คอร์ดเปลี่ยนตามห้องของเพลงเสมอ แม้จะข้ามไปตรงกลางหรือวนลูป</p>
        </Pop>
        <Menu
          items={() =>
            [1, 2, 4].map((n) => ({
              label: n === 1 ? 'หนึ่งรอบ' : `วน ${n} รอบ`,
              run: () => void writePad(n),
            }))
          }
        >
          <button
            type="button"
            aria-label="วางลงเพลง"
            data-tip="เขียนคอร์ดเป็นโน้ตบน Timeline แล้วแก้ต่อใน Piano Roll ได้"
            className={clsx(BAR_BUTTON, 'gap-1.5 text-dim hover:bg-control hover:text-ink')}
          >
            <ListPlus size={15} />
            <span className="max-lg:hidden">วางลงเพลง</span>
          </button>
        </Menu>
      </div>
      <Steps src={src} />
    </section>
  );
}
