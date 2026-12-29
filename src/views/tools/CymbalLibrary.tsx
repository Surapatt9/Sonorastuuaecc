'use client';
import { clsx } from 'clsx';
import { Check, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { kitOf } from '@/audio/instruments/gear';
import { KITS, type Piece } from '@/audio/instruments/kits';
import { getPreset, instrumentFromPreset } from '@/audio/instruments/presets';
import { engineNow, getEngine } from '@/studio/engine';
import { PIECES, piecesOf } from '@/studio/padKeys';
import type { Source } from '@/studio/sources';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { Button } from '@/ui/Button';

const GROUPS: { title: string; pieces: Piece[] }[] = [
  { title: 'Hi-Hat', pieces: ['hatClosed', 'hatHalf', 'hatOpen', 'hatPedal'] },
  { title: 'Crash', pieces: ['crash', 'crash18', 'crash20'] },
  { title: 'Ride', pieces: ['ride', 'rideBell'] },
  { title: 'Effect', pieces: ['splash', 'china', 'stack', 'sizzle'] },
  { title: 'กลอง', pieces: ['kick', 'snare', 'sideStick', 'tomHigh', 'tomMid', 'tomLow', 'tomFloor', 'kickE', 'snareE'] },
];
const NAME = Object.fromEntries(PIECES.map((p) => [p.id, p.name])) as Record<Piece, string>;

/** Every cymbal and drum of every kit, to be heard one after the other and put into the kit that is being played. */
export function CymbalLibrary({ src, onSelect }: { src: Source; onSelect: (note: number) => void }) {
  const [piece, setPiece] = useState<Piece>('crash');
  const { preset, state } = src;
  const mine = kitOf(preset.source!, state.gear);
  const place = piecesOf(mine)[piece];
  const from = place === undefined ? undefined : state.pads?.[place]?.from;
  const sounds = Object.values(KITS).flatMap((k) => {
    const note = piecesOf(k)[piece];
    return note === undefined || k.id === 'kit-perc' ? [] : [{ kit: k.id, note, id: `${k.id}:${note}` }];
  });
  const current = from ?? `${mine.id}:${place}`;
  const hear = (kit: string, note: number): void => {
    void getEngine()
      .then(async (e) => {
        await e.resume();
        const sound = instrumentFromPreset(kit);
        await e.preview.phrase(sound, [[0, note, useSettings.getState().typingVelocity, 0.3]], `cymbal-${kit}-${note}`);
      })
      .catch(() => toast('error', 'โหลดเสียงไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'));
  };
  const use = (kit: string, note: number, id: string): void => {
    if (place === undefined) return;
    src.setPad(place, { from: kit === mine.id && note === place ? undefined : id });
    src.end();
    onSelect(place);
    engineNow()?.preview.stop();
  };
  return (
    <div className="flex min-h-0 flex-1 max-sm:flex-col">
      <div
        role="radiogroup"
        aria-label="ชนิดฉาบและกลอง"
        className="w-52 shrink-0 overflow-y-auto border-r border-line bg-panel p-2 max-sm:flex max-sm:w-full max-sm:gap-3 max-sm:overflow-x-auto max-sm:border-r-0 max-sm:border-b"
      >
        {GROUPS.map((g) => (
          <section key={g.title} className="mb-2 max-sm:mb-0 max-sm:shrink-0">
            <h3 className="px-2 pb-0.5 text-2xs font-semibold text-dim">{g.title}</h3>
            <div className="max-sm:flex">
              {g.pieces.map((p) => (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={piece === p}
                  onClick={() => setPiece(p)}
                  className={clsx(
                    'block h-7 w-full truncate rounded-xs px-2 text-left text-xs whitespace-nowrap transition-colors',
                    piece === p ? 'bg-accent-low font-semibold' : 'hover:bg-control/60',
                  )}
                >
                  {NAME[p]}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3">
        <p className="mb-2 text-xs text-dim">
          {place === undefined
            ? `${preset.name} ไม่มีตำแหน่งของ ${NAME[piece]} กดฟังได้ ถ้าจะใช้ให้เลือกชุดกลองอื่น`
            : `กดชื่อเพื่อฟัง ${NAME[piece]} ของแต่ละชุด แล้วเลือกใส่ใน ${preset.name}`}
        </p>
        <ul aria-label={`เสียง ${NAME[piece]}`} className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1.5">
          {sounds.map((s) => {
            const on = place !== undefined && s.id === current;
            const name = getPreset(s.kit).name;
            return (
              <li key={s.id} className={clsx('flex items-center gap-1 rounded-sm pr-1', on ? 'bg-accent-low' : 'bg-control')}>
                <button
                  type="button"
                  aria-label={`ฟัง ${NAME[piece]} ของ ${name}`}
                  onClick={() => hear(s.kit, s.note)}
                  className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-sm px-2.5 text-left text-xs hover:bg-hover active:bg-accent active:text-on-accent"
                >
                  <Volume2 size={14} className="shrink-0 text-dim" />
                  <span className="truncate">{name}</span>
                </button>
                {on ? (
                  <span className="flex items-center gap-1 px-2 text-2xs font-semibold text-accent-high">
                    <Check size={13} />
                    ใช้อยู่
                  </span>
                ) : (
                  <Button size="sm" look="quiet" disabled={place === undefined} onClick={() => use(s.kit, s.note, s.id)}>
                    ใช้เสียงนี้
                    <span className="sr-only"> {name}</span>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
