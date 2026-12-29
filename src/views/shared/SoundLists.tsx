'use client';
import { clsx } from 'clsx';
import { LoaderCircle, Play, Plus, Square } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { CATEGORIES, presetsIn, type InstrumentCategory, type InstrumentPreset } from '@/audio/instruments/presets';
import { GROOVES, GROOVE_GENRES, grooveClip, type Groove } from '@/library/grooves';
import { HARMONY_STYLES, harmonyClip, PROGRESSIONS, type HarmonyStyle, type Progression } from '@/library/harmony';
import { SAMPLES, SAMPLE_CATEGORIES, type SampleDef } from '@/library/samples';
import { diatonicChords, keyName } from '@/model/theory';
import type { MusicalKey } from '@/model/types';
import { auditionClip, auditionPreset, auditionSample, songContext, useAudition } from '@/studio/audition';
import { endDrag, insert, startDrag, type Payload } from '@/studio/insert';
import { useSoundState } from '@/studio/useSound';
import { useProject } from '@/store/project';
import { IconButton } from '@/ui/Button';
import { Select } from '@/ui/Fields';
import { CATEGORY_ICON } from '@/ui/icons';

/** one column in the studio's side panel, more where there is room */
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-3';

interface RowProps {
  name: string;
  detail: string;
  playKey: string;
  onPlay: () => void | Promise<void>;
  payload?: Payload;
  onAdd?: () => void;
  addLabel?: string;
  trailing?: ReactNode;
  loading?: boolean;
}
/** one sound: click to hear it, drag it onto the timeline, or press + */
export function SoundRow({ name, detail, playKey, onPlay, payload, onAdd, addLabel, trailing, loading }: RowProps) {
  const playing = useAudition() === playKey;
  const [busy, setBusy] = useState(false);
  return (
    <li
      draggable={!!payload}
      onDragStart={payload ? (e) => startDrag(e, payload, name) : undefined}
      onDragEnd={endDrag}
      className={clsx(
        'row-hover group flex items-center gap-2 rounded-sm pr-1',
        payload && 'cursor-grab active:cursor-grabbing',
        playing && 'bg-raised',
      )}
    >
      <button
        type="button"
        aria-label={playing ? `หยุด ${name}` : `ฟัง ${name}`}
        aria-pressed={playing}
        onClick={async () => {
          setBusy(true);
          try {
            await onPlay();
          } finally {
            setBusy(false);
          }
        }}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-sm py-1.5 pl-1.5 text-left"
      >
        <span
          className={clsx(
            'flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors',
            playing ? 'bg-accent text-on-accent' : 'text-accent group-hover:bg-accent-low',
          )}
        >
          {(busy && !playing) || loading ? (
            <LoaderCircle size={14} className="animate-spin" />
          ) : playing ? (
            <Square size={11} fill="currentColor" />
          ) : (
            <Play size={12} fill="currentColor" strokeLinejoin="round" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium">{name}</span>
          <span className="block truncate text-2xs text-dim">{detail}</span>
        </span>
      </button>
      {trailing}
      {onAdd && (
        <IconButton label={addLabel ?? `เพิ่ม ${name} ลงเพลง`} size={28} onClick={onAdd} className="group-hover:text-ink">
          <Plus size={16} />
        </IconButton>
      )}
    </li>
  );
}

const hit = (q: string, ...parts: string[]): boolean => {
  const w = q.trim().toLowerCase();
  return !w || parts.some((p) => p.toLowerCase().includes(w));
};
export const searchPresets = (q: string, c: InstrumentCategory | 'all'): InstrumentPreset[] =>
  CATEGORIES.filter((x) => c === 'all' || x.id === c).flatMap((x) =>
    presetsIn(x.id).filter((p) => hit(q, p.name, p.about, p.group, x.label)),
  );

function PresetRow({ p, onAdd, addLabel }: { p: InstrumentPreset; onAdd?: (p: InstrumentPreset) => void; addLabel?: string }) {
  return (
    <SoundRow
      name={p.name}
      detail={p.about}
      playKey={`preset-${p.id}`}
      loading={useSoundState(p.id) === 'loading'}
      onPlay={() => auditionPreset(p.id)}
      payload={{ kind: 'preset', id: p.id }}
      onAdd={onAdd && (() => onAdd(p))}
      addLabel={addLabel}
    />
  );
}
export function PresetList({
  query,
  category,
  onAdd,
}: {
  query: string;
  category: InstrumentCategory | 'all';
  onAdd?: (p: InstrumentPreset) => void;
}) {
  const list = searchPresets(query, category);
  if (!list.length) return <None query={query} />;
  return CATEGORIES.map((c) => {
    const mine = list.filter((p) => p.category === c.id);
    const Icon = CATEGORY_ICON[c.id];
    if (!mine.length) return null;
    return (
      <section key={c.id} data-tone={c.id} className="pb-3">
        {category === 'all' && (
          <h3 className="flex items-center gap-2 px-1.5 pb-1 text-xs font-semibold text-dim">
            <Icon size={15} className="text-accent" />
            {c.label}
          </h3>
        )}
        <ul className={GRID}>
          {mine.map((p) => (
            <PresetRow key={p.id} p={p} onAdd={onAdd} />
          ))}
        </ul>
      </section>
    );
  });
}
export const None = ({ query }: { query: string }) => (
  <p className="px-2 py-6 text-center text-xs text-dim">ไม่พบ “{query}” ลองคำอื่น เช่น เปียโน, bass หรือ pad</p>
);

/** beats that suit the metre of the song come first */
export function GrooveList({ query, canAdd }: { query: string; canAdd: boolean }) {
  const ts = useProject((s) => s.project?.timeSignature);
  const [genre, setGenre] = useState('all');
  const fits = (g: Groove): boolean => !ts || (g.ts.beats === ts.beats && g.ts.unit === ts.unit);
  const list = GROOVES.filter((g) => (genre === 'all' || g.genre === genre) && hit(query, g.name, g.genre)).sort(
    (a, b) => Number(fits(b)) - Number(fits(a)),
  );
  return (
    <>
      <Select label="แนวเพลง" value={genre} onChange={(e) => setGenre(e.target.value)} className="mb-2 w-full max-w-72">
        <option value="all">ทุกแนวเพลง</option>
        {GROOVE_GENRES.map((g) => (
          <option key={g}>{g}</option>
        ))}
      </Select>
      {!list.length && <None query={query} />}
      <ul className={GRID}>
        {list.map((g) => (
          <SoundRow
            key={g.id}
            name={g.name}
            detail={`${/\d/.test(g.genre) ? '' : `${g.genre} · `}${g.ts.beats}/${g.ts.unit} · เหมาะกับ ${g.bpm} BPM`}
            playKey={`groove-${g.id}`}
            onPlay={() => auditionClip(grooveClip(g), g.kit, `groove-${g.id}`)}
            payload={{ kind: 'groove', id: g.id }}
            onAdd={canAdd ? () => void insert({ kind: 'groove', id: g.id }) : undefined}
          />
        ))}
      </ul>
    </>
  );
}

const chordNames = (p: Progression, key: MusicalKey): string => {
  const c = diatonicChords(key);
  return p.degrees.map((d) => c[d % 7].name).join(' – ');
};
const soundFor = (s: HarmonyStyle): string =>
  HARMONY_STYLES.find((x) => x.id === s)?.bass ? 'finger-bass' : s === 'strum' ? 'steel-guitar' : 'grand-piano';
export function HarmonyList({ query, canAdd }: { query: string; canAdd: boolean }) {
  const song = useProject((s) => s.project?.key);
  const key = song ?? songContext().key;
  const [style, setStyle] = useState<HarmonyStyle>('pad');
  const list = PROGRESSIONS.filter((p) => (p.mode === 'any' || p.mode === key.mode) && hit(query, p.name, p.mood));
  const about = HARMONY_STYLES.find((s) => s.id === style);
  return (
    <>
      <Select label="รูปแบบการเล่น" value={style} onChange={(e) => setStyle(e.target.value as HarmonyStyle)} className="w-full max-w-72">
        {HARMONY_STYLES.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>
      <p className="px-1 pt-1.5 pb-2 text-2xs text-dim">
        {about?.about} ในคีย์ {keyName(key)}
      </p>
      {!list.length && <None query={query} />}
      <ul className={GRID}>
        {list.map((p) => {
          const k = `harmony-${p.id}-${style}`;
          return (
            <SoundRow
              key={p.id}
              name={chordNames(p, key)}
              detail={`${p.name} · ${p.mood}`}
              playKey={k}
              onPlay={() => auditionClip(harmonyClip(p, style, key, songContext().timeSignature), soundFor(style), k)}
              payload={{ kind: 'harmony', id: p.id, style }}
              onAdd={canAdd ? () => void insert({ kind: 'harmony', id: p.id, style }) : undefined}
            />
          );
        })}
      </ul>
    </>
  );
}

export function SampleList({
  query,
  canAdd,
  category = 'all',
}: {
  query: string;
  canAdd: boolean;
  category?: SampleDef['category'] | 'all';
}) {
  const [adding, setAdding] = useState<string | null>(null);
  const list = SAMPLES.filter((s) => (category === 'all' || s.category === category) && hit(query, s.name, s.about));
  if (!list.length) return <None query={query} />;
  return SAMPLE_CATEGORIES.map((c) => {
    const mine = list.filter((s) => s.category === c.id);
    if (!mine.length) return null;
    return (
      <section key={c.id} className="pb-3">
        {category === 'all' && <h3 className="px-1.5 pb-1 text-xs font-semibold text-dim">{c.label}</h3>}
        <ul className={GRID}>
          {mine.map((s) => (
            <SoundRow
              key={s.id}
              name={s.name}
              detail={s.about}
              loading={adding === s.id}
              playKey={`sample-${s.id}`}
              onPlay={() => auditionSample(s)}
              payload={{ kind: 'sample', id: s.id }}
              onAdd={
                canAdd
                  ? () => {
                      setAdding(s.id);
                      void insert({ kind: 'sample', id: s.id }).finally(() => setAdding(null));
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      </section>
    );
  });
}
