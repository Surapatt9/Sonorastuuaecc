'use client';
import { clsx } from 'clsx';
import { Hand, Minus, Play, Plus, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CLICK_SOUNDS } from '@/audio/engine/metronome';
import { accentsFor, canSwing, type ClickAccent } from '@/model/click';
import type { MetronomeSetup } from '@/model/songs';
import { MAX_BPM, MIN_BPM } from '@/model/types';
import { TapTempo } from '@/studio/actions/project';
import { getEngine } from '@/studio/engine';
import {
  applyMetronome,
  changeBpm,
  changeTimeSignature,
  clickPosition,
  metronomeSetup,
  toggleClick,
  useClicking,
  useTempo,
} from '@/studio/metronome';
import { useRecording } from '@/studio/recording';
import { endGesture } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { Button, Segmented } from '@/ui/Button';
import { useSize } from '@/ui/canvas';
import { NumberInput, Select } from '@/ui/Fields';
import { useFrame } from '@/ui/frame';
import { PresetShelf } from '../shared/PresetShelf';

export const METERS = ['2/4', '3/4', '4/4', '5/4', '6/8', '7/8', '12/8'];
const TEMPO: [number, string][] = [
  [60, 'Largo · ช้ามาก'],
  [76, 'Adagio · ช้า'],
  [108, 'Andante · เดินสบาย'],
  [120, 'Moderato · ปานกลาง'],
  [156, 'Allegro · เร็ว'],
  [176, 'Vivace · เร็วสดใส'],
  [Infinity, 'Presto · เร็วมาก'],
];
const ACCENT_NAME: Record<ClickAccent, string> = { 2: 'เน้นหนัก', 1: 'เน้น', 0: 'ปกติ', '-1': 'เงียบ' };
const NEXT: Record<ClickAccent, ClickAccent> = { 2: 1, 1: 0, 0: -1, '-1': 2 };

const at = (deg: number, r: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [150 + r * Math.cos(a), 150 + r * Math.sin(a)];
};
const arc = (from: number, to: number, r: number): string => {
  const [x0, y0] = at(from, r);
  const [x1, y1] = at(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** one turn of the circle is one bar: an arc per beat, a hand that shows where the click is right now */
function Dial({ accents, children }: { accents: ClickAccent[]; children: React.ReactNode }) {
  const hand = useRef<SVGGElement>(null);
  const beats = useRef<SVGGElement>(null);
  const face = useRef<SVGCircleElement>(null);
  const n = accents.length;
  const step = 360 / n;
  const gap = n > 1 ? Math.min(7, step * 0.16) : 0;
  useFrame(() => {
    const p = clickPosition();
    const now = p ? p.index : -1;
    beats.current?.childNodes.forEach((c, i) => {
      const el = c as SVGPathElement;
      const on = i === now ? '1' : '0';
      if (el.dataset.on !== on) el.dataset.on = on;
    });
    if (hand.current) {
      hand.current.style.opacity = p ? '1' : '0.35';
      hand.current.setAttribute('transform', `rotate(${p ? (p.index + p.phase) * step : 0} 150 150)`);
    }
    // the face lights up with the click and fades until the next one
    if (face.current) face.current.style.opacity = p && accents[p.index] >= 0 ? String(Math.max(0, 0.5 - p.phase * 1.4)) : '0';
  });
  return (
    <div className="relative aspect-square w-full max-w-[300px]">
      <svg viewBox="0 0 300 300" className="absolute inset-0 size-full" aria-hidden>
        <circle cx="150" cy="150" r="104" fill="var(--color-panel)" />
        <circle ref={face} cx="150" cy="150" r="104" fill="var(--color-accent-low)" style={{ opacity: 0 }} />
        <g ref={beats} fill="none">
          {accents.map((a, i) => (
            <path
              key={i}
              d={arc(i * step + gap / 2, (i + 1) * step - gap / 2, 130)}
              strokeWidth={a === 2 ? 20 : a === 1 ? 15 : a === 0 ? 10 : 3}
              className={clsx(
                'transition-[stroke] duration-75',
                a === 2 ? 'stroke-accent/55 data-[on="1"]:stroke-accent-high' : 'stroke-edge data-[on="1"]:stroke-accent',
              )}
            />
          ))}
        </g>
        <g ref={hand}>
          <circle cx="150" cy="34" r="7" fill="var(--color-ink)" />
          <path d="M150 41V56" stroke="var(--color-ink)" strokeWidth="2.5" strokeLinecap="round" />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

/** a lamp per beat; pressing one changes how that beat is played */
function BeatLights({ accents }: { accents: ClickAccent[] }) {
  const row = useRef<HTMLDivElement>(null);
  useFrame(() => {
    const now = clickPosition()?.index ?? -1;
    row.current?.childNodes.forEach((c, i) => {
      const el = c as HTMLElement;
      if (i === now) el.dataset.on = '';
      else delete el.dataset.on;
    });
  });
  return (
    <div ref={row} role="group" aria-label="ความหนักของแต่ละจังหวะ" className="flex w-full max-w-md justify-center gap-1">
      {accents.map((a, i) => (
        <button
          key={i}
          type="button"
          aria-label={`จังหวะที่ ${i + 1}: ${ACCENT_NAME[a]}`}
          data-tip={`จังหวะที่ ${i + 1} ${ACCENT_NAME[a]} กดเพื่อเปลี่ยน`}
          onClick={() => setSettings({ clickAccents: accents.map((x, k) => (k === i ? NEXT[a] : x)) })}
          className="group flex h-14 max-w-12 min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-sm bg-panel pb-1 transition-colors hover:bg-control data-on:bg-accent-low"
        >
          <span className="flex h-7 w-full items-end justify-center gap-[3px] px-2">
            {[0, 1, 2].map((k) => (
              <i
                key={k}
                className={clsx(
                  'w-full max-w-2 rounded-[1px] transition-colors duration-75',
                  a >= k ? 'bg-dim group-data-on:bg-accent-high' : 'bg-control group-hover:bg-hover group-data-on:bg-accent-low',
                )}
                style={{ height: `${(k + 1) * 33}%` }}
              />
            ))}
          </span>
          <span className="text-2xs leading-none text-dim tabular-nums group-data-on:font-semibold group-data-on:text-ink">{i + 1}</span>
        </button>
      ))}
    </div>
  );
}
function Count() {
  const ref = useRef<HTMLParagraphElement>(null);
  useFrame(() => {
    const p = clickPosition();
    const text = p ? `${p.counting ? 'นับเข้า ' : 'ห้อง '}${p.bar + 1} · จังหวะ ${p.index + 1}` : 'ห้อง 1 · จังหวะ 1';
    if (ref.current && ref.current.textContent !== text) ref.current.textContent = text;
  });
  return (
    <p ref={ref} role="timer" aria-label="ตำแหน่งจังหวะ" className="text-sm text-dim tabular-nums">
      ห้อง 1 · จังหวะ 1
    </p>
  );
}

function Tap() {
  const tap = useRef(new TapTempo());
  const [n, set] = useState(0);
  const locked = useRecording((s) => s.status !== 'idle');
  const hit = (): void => {
    const v = tap.current.tap(performance.now());
    set((x) => x + 1);
    if (v) changeBpm(v);
  };
  return (
    <Button
      size="lg"
      disabled={locked}
      aria-label="Tap Tempo"
      data-tip="เคาะตามจังหวะเพลงเพื่อหา BPM"
      icon={<Hand key={n} size={17} className={n ? 'animate-pop' : ''} />}
      onPointerDown={hit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) hit();
      }}
      className="px-4! active:bg-accent! active:text-on-accent!"
    >
      Tap
    </Button>
  );
}

const Row = ({ label, children, hint }: { label: string; hint?: string; children: React.ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
    <span className="text-xs text-dim" data-tip={hint}>
      {label}
    </span>
    {children}
  </div>
);
/** hear the sound that was just chosen */
const hearClick = (kind: 'bar' | 'beat'): void =>
  void getEngine().then(async (e) => {
    await e.resume();
    if (!e.click.running && !e.transport.rolling) e.metronome.click(e.ctx.currentTime + 0.02, { level: kind === 'bar' ? 2 : 0, kind });
  });

/** everything the click can do; the same settings are used by the song and by the count-in */
export function ClickSettings() {
  useSettings();
  const now = metronomeSetup();
  return <ClickFields value={now} onChange={(patch) => applyMetronome({ ...metronomeSetup(), ...patch })} />;
}
export function ClickFields({ value: s, onChange }: { value: MetronomeSetup; onChange: (patch: Partial<MetronomeSetup>) => void }) {
  const swing = canSwing(s.subdivision);
  return (
    <div className="flex flex-col gap-3.5">
      <Row label="เสียงคลิก">
        <Select
          label="เสียงคลิก"
          value={s.sound}
          onChange={(e) => {
            onChange({ sound: e.target.value });
            hearClick('beat');
          }}
          className="w-40"
        >
          {CLICK_SOUNDS.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      </Row>
      <Row label="เสียงจังหวะแรก">
        <Select
          label="เสียงจังหวะแรก"
          value={s.accentSound}
          onChange={(e) => {
            onChange({ accentSound: e.target.value });
            hearClick('bar');
          }}
          className="w-40"
        >
          <option value="same">เสียงเดิม สูงและดังกว่า</option>
          {CLICK_SOUNDS.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
      </Row>
      <Row label="ความดังคลิก">
        <span className="flex items-center gap-2">
          <input
            type="range"
            aria-label="ความดังคลิก"
            min={0}
            max={1}
            step={0.01}
            value={s.volume}
            onChange={(e) => onChange({ volume: Number(e.target.value) })}
            className="w-32"
          />
          <span className="w-9 text-right text-xs tabular-nums">{Math.round(s.volume * 100)}%</span>
        </span>
      </Row>
      <Row label="แบ่งย่อย (Subdivision)" hint="จำนวนคลิกในหนึ่งจังหวะ">
        <Segmented
          size="sm"
          label="Subdivision"
          value={String(s.subdivision)}
          onChange={(v) => onChange({ subdivision: Number(v) })}
          options={[
            { value: '1', label: 'ไม่แบ่ง' },
            { value: '2', label: '÷2', tip: '2 คลิกต่อจังหวะ' },
            { value: '3', label: '÷3', tip: '3 คลิกต่อจังหวะ' },
            { value: '4', label: '÷4', tip: '4 คลิกต่อจังหวะ' },
          ]}
        />
      </Row>
      <Row label="Swing" hint="ดันคลิกย่อยตัวที่สองให้ช้าลง ใช้เมื่อแบ่งย่อย 2 หรือ 4">
        <span className={clsx('flex items-center gap-2', !swing && 'opacity-45')}>
          <input
            type="range"
            aria-label="Swing ของคลิก"
            min={0}
            max={100}
            step={1}
            disabled={!swing}
            value={s.swing}
            onChange={(e) => onChange({ swing: Number(e.target.value) })}
            className="w-32"
          />
          <span className="w-9 text-right text-xs tabular-nums">{s.swing}%</span>
        </span>
      </Row>
      <Row label="นับเข้าก่อนบันทึก (Count-in)">
        <Segmented
          size="sm"
          label="นับถอยหลังก่อนบันทึก"
          value={String(s.countInBars)}
          onChange={(v) => onChange({ countInBars: Number(v) })}
          options={[
            { value: '0', label: 'ไม่นับ' },
            { value: '1', label: '1 ห้อง' },
            { value: '2', label: '2 ห้อง' },
            { value: '4', label: '4 ห้อง' },
          ]}
        />
      </Row>
    </div>
  );
}

export function MetronomeTool() {
  const [box, { w }] = useSize<HTMLDivElement>();
  const { bpm, ts, song } = useTempo();
  const s = useSettings();
  const on = useClicking();
  const locked = useRecording((x) => x.status !== 'idle');
  const accents = accentsFor({ subdivision: 1, swing: 0, accents: s.clickAccents }, ts);
  const step = (d: number): void => {
    changeBpm(d > 0 ? Math.floor(bpm) + d : Math.ceil(bpm) + d);
    endGesture();
  };
  const wide = w >= 700;
  const usual = s.clickAccents.length === ts.beats;
  // holding a button keeps going
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(step);
  useEffect(() => {
    live.current = step;
  });
  const hold = (d: number): void => {
    const again = (ms: number): void => {
      timer.current = setTimeout(() => {
        live.current(d);
        again(70);
      }, ms);
    };
    again(420);
  };
  const letGo = (): void => clearTimeout(timer.current);
  useEffect(() => letGo, []);
  const nudge = (d: number, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      aria-label={label}
      disabled={locked}
      onClick={() => step(d)}
      onPointerDown={() => hold(d)}
      onPointerUp={letGo}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
      className="face flex size-11 items-center justify-center rounded-sm bg-control text-ink transition-colors hover:bg-hover active:bg-raised disabled:opacity-40"
    >
      {icon}
    </button>
  );
  return (
    <div ref={box} className="min-h-0 flex-1 overflow-y-auto bg-base">
      <div
        className={clsx(
          'mx-auto flex max-w-5xl gap-x-6 gap-y-5 p-5 max-sm:p-3',
          wide ? 'items-start justify-center py-8' : 'flex-col items-center',
        )}
      >
        <section aria-label="จังหวะ" className={clsx('flex w-full flex-col items-center gap-4', wide && 'max-w-md')}>
          <div className="readout flex w-full max-w-md flex-col items-center gap-5 rounded-md p-5 max-sm:p-4">
            <Dial accents={accents}>
              <NumberInput
                label="BPM"
                value={bpm}
                min={MIN_BPM}
                max={MAX_BPM}
                digits={2}
                disabled={locked}
                onCommit={(v) => {
                  changeBpm(v);
                  endGesture();
                }}
                style={{ fontSize: bpm % 1 ? 44 : 64 }}
                className="w-44 rounded-sm bg-transparent text-center leading-none font-semibold tracking-tight tabular-nums outline-accent"
              />
              <span className="mt-1 text-xs text-dim">BPM</span>
              <Count />
            </Dial>
            <BeatLights accents={accents} />
          </div>
          <div className="flex w-full max-w-md items-center gap-3">
            {nudge(-1, 'ลด 1 BPM', <Minus size={19} />)}
            <div className="min-w-0 flex-1">
              <input
                type="range"
                aria-label="ความเร็ว"
                min={40}
                max={240}
                step={1}
                disabled={locked}
                value={Math.min(240, Math.max(40, bpm))}
                onChange={(e) => changeBpm(Number(e.target.value))}
                onPointerUp={endGesture}
                className="block w-full"
              />
              <p className="mt-0.5 text-center text-2xs text-faint">{TEMPO.find(([max]) => bpm < max)?.[1]}</p>
            </div>
            {nudge(1, 'เพิ่ม 1 BPM', <Plus size={19} />)}
          </div>
          <div className="flex w-full max-w-md gap-2">
            <Button
              look={on ? 'normal' : 'primary'}
              size="lg"
              className="flex-1"
              icon={on ? <Square size={14} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
              onClick={() => void toggleClick()}
            >
              {on ? 'หยุดเคาะ' : 'เริ่มเคาะ'}
            </Button>
            <Tap />
          </div>
          <Segmented
            label="Time Signature"
            size="sm"
            className="w-full max-w-md"
            value={`${ts.beats}/${ts.unit}`}
            onChange={(v) => {
              if (locked) return;
              const [beats, unit] = v.split('/').map(Number);
              changeTimeSignature({ beats, unit });
            }}
            options={[...new Set([...METERS, `${ts.beats}/${ts.unit}`])].map((m) => ({ value: m, label: m }))}
          />
          {song && <p className="text-center text-2xs text-faint">BPM และ Time Signature ตรงกับเพลงที่เปิดอยู่ เปลี่ยนที่นี่เพลงเปลี่ยนตาม</p>}
        </section>
        <section aria-label="ตั้งค่าคลิก" className="module flex w-full max-w-md flex-col gap-6 p-5 max-sm:p-4">
          <ClickSettings />
          {usual && (
            <Button size="sm" look="quiet" className="-mt-3 self-start" onClick={() => setSettings({ clickAccents: [] })}>
              คืนค่าการเน้นจังหวะตาม {ts.beats}/{ts.unit}
            </Button>
          )}
          <div className="border-t border-line pt-4">
            <PresetShelf
              kind="metronome"
              title="พรีเซ็ต Metronome"
              name={`${Math.round(bpm)} BPM ${ts.beats}/${ts.unit}`}
              current={() => ({ ...metronomeSetup(), bpm, ts })}
              detail={(p) =>
                `${p.data.bpm ? `${Math.round(p.data.bpm)} BPM` : ''}${p.data.ts ? ` ${p.data.ts.beats}/${p.data.ts.unit}` : ''}`
              }
              onLoad={(p) => {
                applyMetronome(p.data);
                if (locked) return;
                if (p.data.ts) changeTimeSignature(p.data.ts);
                if (p.data.bpm) changeBpm(p.data.bpm);
                endGesture();
              }}
              empty="ตั้งความเร็ว เสียง และการเน้นจังหวะไว้ แล้วกดบันทึกเพื่อเรียกใช้ทีหลัง"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
