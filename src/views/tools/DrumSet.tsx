'use client';
import { clsx } from 'clsx';
import { useId, useMemo } from 'react';
import type { Target } from '@/audio/engine/performer';
import { drawnNotes, extrasOf, kitOf, type Gear } from '@/audio/instruments/gear';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { engineNow, getEngine } from '@/studio/engine';
import { keyLetter, padKeyMap, PIECE_NAME, piecesOf, type Piece } from '@/studio/padKeys';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { useSize } from '@/ui/canvas';
import { useDown, usePointers } from '../shared/Keyboard';
import { arrange, CYMBALS, ROOM, vacancies, type Placed, type Stage } from './drumLayout';
import { ALONE, DRUMS, lookOf, onFloor, PERCUSSION, Plate, PLATES, SHAPES, type Look } from './drumShapes';

interface PartProps {
  note: number;
  name: string;
  letter?: string;
  selected: boolean;
  look: Look;
  fs: number;
  uid: string;
}
/** one thing that can be hit; its parts move when it sounds, however it was played */
function Hit({ note, name, selected, children }: { note: number; name: string; selected: boolean; children: React.ReactNode }) {
  const play = (on: boolean): void => {
    if (!on) {
      engineNow()?.performer.noteOff(note, 'tab');
      return;
    }
    void getEngine()
      .then(async (e) => {
        await e.resume();
        e.performer.noteOn(note, useSettings.getState().typingVelocity, 'tab');
      })
      .catch(() => {});
  };
  return (
    <g
      data-key={note}
      role="button"
      tabIndex={0}
      aria-label={name}
      aria-pressed={selected}
      className="group/d cursor-pointer outline-none"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) play(true);
      }}
      onKeyUp={(e) => {
        if (e.key === 'Enter' || e.key === ' ') play(false);
      }}
    >
      {children}
    </g>
  );
}
/** about how wide a name is; vowels and tone marks above and below a Thai letter take no room */
const widthOf = (name: string, letter: string | undefined, fs: number): number =>
  (name.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, '').length + (letter ? 1.8 : 0)) * 0.54 * fs;
const Room = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) => (
  <rect x={x - w / 2} y={y - h / 2} width={w} height={h} fill="transparent" />
);
const FLASH = 'pointer-events-none fill-accent opacity-0 group-focus-visible/d:opacity-25';
function Label({
  x,
  y,
  fs,
  ink,
  name,
  letter,
  flat,
}: {
  x: number;
  y: number;
  fs: number;
  ink: string;
  name: string;
  letter?: string;
  flat?: boolean;
}) {
  return (
    <text x={x} y={y} textAnchor="middle" fill={ink} fontSize={fs} fontWeight={600} className="pointer-events-none select-none">
      {name}
      {letter && (
        <tspan {...(flat ? { dx: fs * 0.4 } : { x, dy: fs * 1.15 })} fontSize={fs * 0.92} fontWeight={500} opacity={0.7}>
          {letter}
        </tspan>
      )}
    </text>
  );
}

function Drum({
  x,
  y,
  rx,
  ry,
  depth,
  note,
  name,
  letter,
  selected,
  look,
  fs,
  uid,
  legs,
}: PartProps & { x: number; y: number; rx: number; ry: number; depth: number; legs?: boolean }) {
  const lugs = [-0.78, -0.4, 0.4, 0.78];
  return (
    <Hit note={note} name={name} selected={selected}>
      {legs &&
        [-0.86, 0.86].map((k) => (
          <path
            key={k}
            d={`M${x + rx * k} ${y + depth * 0.4}V${y + depth + 46}l${k * 14} 8`}
            stroke={look.hoop}
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
            opacity="0.75"
          />
        ))}
      <g data-part="drum">
        <path d={`M${x - rx} ${y}v${depth}a${rx} ${ry} 0 0 0 ${2 * rx} 0v${-depth}`} fill={`url(#${uid}-shell)`} />
        <path
          d={`M${x - rx} ${y + depth - 7}a${rx} ${ry} 0 0 0 ${2 * rx} 0v7a${rx} ${ry} 0 0 1 ${-2 * rx} 0z`}
          fill={look.hoop}
          opacity="0.85"
        />
        {!look.pads &&
          lugs.map((k) => {
            const dy = Math.sqrt(1 - k * k) * ry;
            return <rect key={k} x={x + rx * k - 3} y={y + dy + depth * 0.3} width="6" height={depth * 0.4} rx="3" fill={look.hoop} />;
          })}
        <ellipse cx={x} cy={y} rx={rx + 4} ry={ry + 3} fill={look.hoop} />
        <g data-part="head">
          <ellipse cx={x} cy={y - 1} rx={rx - 3} ry={ry - 2.5} fill={`url(#${uid}-head)`} />
          {look.pads && (
            <ellipse cx={x} cy={y - 1} rx={rx - 12} ry={ry - 7} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" opacity="0.75" />
          )}
          <ellipse data-part="flash" cx={x} cy={y - 1} rx={rx - 3} ry={ry - 2.5} className={FLASH} />
          {selected && <ellipse cx={x} cy={y} rx={rx + 5} ry={ry + 4} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
          <Label x={x} y={y + (letter ? -fs * 0.1 : fs * 0.35)} fs={fs} ink={look.ink} name={name} letter={letter} />
        </g>
      </g>
    </Hit>
  );
}
function Kick({ x, y, r, note, name, letter, selected, look, fs, uid }: PartProps & { x: number; y: number; r: number }) {
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part="drum">
        <circle cx={x} cy={y} r={r + 9} fill={look.shell} />
        <circle cx={x} cy={y} r={r + 9} fill="none" stroke="#000" strokeOpacity="0.28" strokeWidth="5" />
        {!look.pads &&
          Array.from({ length: 8 }, (_, i) => {
            const a = ((i + 0.5) / 8) * Math.PI * 2;
            return <circle key={i} cx={x + Math.cos(a) * (r + 5)} cy={y + Math.sin(a) * (r + 5)} r="5" fill={look.hoop} />;
          })}
        <g data-part="head">
          <circle cx={x} cy={y} r={r - 4} fill={`url(#${uid}-head)`} />
          <circle
            cx={x}
            cy={y}
            r={r * 0.62}
            fill="none"
            stroke={look.pads ? 'var(--color-accent)' : look.ink}
            strokeOpacity={look.pads ? 0.75 : 0.16}
            strokeWidth="2.5"
          />
          <circle data-part="flash" cx={x} cy={y} r={r - 4} className={FLASH} />
          {selected && <circle cx={x} cy={y} r={r + 9} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
          <Label x={x} y={y + fs * 0.2} fs={fs * 1.1} ink={look.ink} name={name} letter={letter} />
        </g>
      </g>
    </Hit>
  );
}
function Cymbal({
  x,
  y,
  rx,
  ry,
  tilt,
  note,
  name,
  letter,
  selected,
  look,
  fs,
  uid,
  part = 'cymbal',
  rivets,
  curl,
  low,
  on,
  cell,
}: PartProps & {
  x: number;
  y: number;
  rx: number;
  ry: number;
  tilt: number;
  part?: string;
  /** what lies on it */ on?: React.ReactNode;
  /** everything in this much room counts as a hit, so that a finger cannot miss */ cell?: { w: number; h: number };
  /** loose rivets near the edge */ rivets?: boolean;
  /** the upturned edge of a china */ curl?: boolean;
  /** the name sits lower, because the bell in the middle is hit on its own */ low?: boolean;
}) {
  const ink = look.pads ? look.ink : '#2a2013';
  // a name that is wider than the cymbal stands below it
  const below = !!cell && widthOf(name, letter, fs) > rx * 1.4;
  return (
    <Hit note={note} name={name} selected={selected}>
      {cell && <Room x={x} y={y + (below ? 10 : 0)} {...cell} />}
      <g data-part={part}>
        <g transform={`rotate(${tilt} ${x} ${y})`}>
          <Plate x={x} y={y} rx={rx} ry={ry} uid={uid} rivets={rivets} curl={curl} />
          {on}
          <ellipse data-part="flash" cx={x} cy={y} rx={rx} ry={ry} className={FLASH} />
          {selected && <ellipse cx={x} cy={y} rx={rx + 2} ry={ry + 2} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
        </g>
        <Label
          x={x}
          y={y + (below ? ry + fs * 1.05 : ry * (low ? 0.74 : 0.52) + fs * 0.3)}
          fs={fs}
          ink={below ? 'var(--color-ink)' : ink}
          name={name}
          letter={letter}
          flat
        />
      </g>
    </Hit>
  );
}
/** the two plates of the hi-hat: hit the top edge for open, the near edge for half open, the middle for closed */
function HiHat({
  x,
  y,
  rx,
  ry,
  at,
  look,
  fs,
  uid,
}: {
  x: number;
  y: number;
  rx: number;
  ry: number;
  at: (p: Piece) => PartProps;
  look: Look;
  fs: number;
  uid: string;
}) {
  const ink = look.pads ? look.ink : '#2a2013';
  const zones: [Piece, string, string, number][] = [
    ['hatOpen', 'Open', `M${x - rx} ${y}a${rx} ${ry} 0 0 1 ${2 * rx} 0z`, y - ry * 0.56],
    ['hatHalf', 'Half', `M${x - rx} ${y}a${rx} ${ry} 0 0 0 ${2 * rx} 0z`, y + ry * 0.86],
  ];
  const cr = { rx: rx * 0.66, ry: ry * 0.42 };
  const closed = at('hatClosed');
  return (
    <>
      <ellipse
        cx={x}
        cy={y + 22}
        rx={rx * 0.97}
        ry={ry * 0.9}
        fill={`url(#${uid}-metal)`}
        stroke="#000"
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      <g data-hat className="[transform-box:fill-box] [transform-origin:center]">
        {zones.map(([id, name, d, ty]) => {
          const p = at(id);
          return (
            <Hit key={id} {...p}>
              <path d={d} fill={`url(#${uid}-metal)`} />
              <path data-part="flash" d={d} className={FLASH} />
              {p.selected && <path d={d} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
              <Label x={x} y={ty} fs={fs} ink={ink} name={name} letter={p.letter} flat />
            </Hit>
          );
        })}
        {[0.9, 0.78].map((k) => (
          <ellipse
            key={k}
            cx={x}
            cy={y}
            rx={rx * k}
            ry={ry * k}
            fill="none"
            stroke="#000"
            strokeOpacity="0.13"
            strokeWidth="1.5"
            className="pointer-events-none"
          />
        ))}
        <path d={`M${x - rx} ${y}h${rx * 0.34}M${x + rx * 0.66} ${y}h${rx * 0.34}`} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
        <Hit {...closed}>
          <ellipse cx={x} cy={y} {...cr} fill={`url(#${uid}-bell)`} stroke="#000" strokeOpacity="0.3" strokeWidth="1.5" />
          <ellipse data-part="flash" cx={x} cy={y} {...cr} className={FLASH} />
          {closed.selected && <ellipse cx={x} cy={y} {...cr} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
          <Label x={x} y={y + (closed.letter ? -fs * 0.1 : fs * 0.35)} fs={fs} ink={ink} name="Closed" letter={closed.letter} />
        </Hit>
      </g>
    </>
  );
}
/** the bell of the ride, lying on the cymbal */
function Bell({ x, y, k = 1, note, name, letter, selected, look, fs, uid }: PartProps & { x: number; y: number; k?: number }) {
  const at = { cx: x, cy: y, rx: 50 * k, ry: 21 * k };
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part="small">
        <ellipse {...at} fill={`url(#${uid}-bell)`} stroke="#000" strokeOpacity="0.35" strokeWidth="2" />
        <ellipse data-part="flash" {...at} className={FLASH} />
        {selected && <ellipse {...at} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
        <Label x={x} y={y + fs * 0.35} fs={fs * 0.9} ink={look.pads ? look.ink : '#2a2013'} name="Bell" letter={letter} flat />
      </g>
    </Hit>
  );
}
/** a stick laid across the snare: hitting it clicks on the rim */
function SideStick({ x, y, note, name, letter, selected, fs }: PartProps & { x: number; y: number }) {
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part="small">
        <path d={`M${x - 92} ${y + 20}L${x + 92} ${y - 20}`} stroke="transparent" strokeWidth="40" />
        <path d={`M${x - 92} ${y + 20}L${x + 92} ${y - 20}`} stroke="#000" strokeOpacity="0.35" strokeWidth="25" strokeLinecap="round" />
        <path
          d={`M${x - 92} ${y + 20}L${x + 92} ${y - 20}`}
          stroke={selected ? '#fff3d6' : '#d6b27a'}
          strokeWidth="21"
          strokeLinecap="round"
        />
        <path
          data-part="flash"
          d={`M${x - 92} ${y + 20}L${x + 92} ${y - 20}`}
          className="pointer-events-none stroke-accent opacity-0 group-focus-visible/d:opacity-40"
          strokeWidth="21"
          strokeLinecap="round"
        />
        <g transform={`rotate(-12.3 ${x} ${y})`}>
          <Label x={x} y={y + fs * 0.3} fs={fs * 0.8} ink="#2a2013" name="Side Stick" letter={letter} flat />
        </g>
      </g>
    </Hit>
  );
}
/** rubber trigger pads and the foot of the hi-hat */
function Box({
  x,
  y,
  w,
  h,
  note,
  name,
  short,
  letter,
  selected,
  fs,
  foot,
}: PartProps & { x: number; y: number; w: number; h: number; short: string; foot?: boolean }) {
  const r = { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 12 };
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part="drum">
        <rect {...r} y={r.y + 7} fill="#000" opacity="0.4" />
        <rect {...r} fill={foot ? '#6d6962' : '#26282b'} stroke={foot ? '#96918a' : '#45494e'} strokeWidth="3" />
        <g data-part="head">
          {foot ? (
            <path
              d={`M${x - w * 0.3} ${y - h * 0.32}h${w * 0.6}M${x - w * 0.3} ${y + h * 0.36}h${w * 0.6}`}
              stroke="#000"
              strokeOpacity="0.35"
              strokeWidth="4"
            />
          ) : (
            <rect
              x={r.x + 9}
              y={r.y + 9}
              width={w - 18}
              height={h - 18}
              rx="8"
              fill="#17191b"
              stroke="var(--color-accent)"
              strokeOpacity="0.7"
              strokeWidth="2"
            />
          )}
          <rect data-part="flash" {...r} className={FLASH} />
          {selected && <rect {...r} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
          <Label x={x} y={y + (letter ? -fs * 0.1 : fs * 0.35)} fs={fs} ink={foot ? '#171513' : '#e6e1d6'} name={short} letter={letter} />
        </g>
      </g>
    </Hit>
  );
}
/** a stand from what hangs on it to the floor; `foot` is where it stands, when that is not right below */
const Stand = ({ x, from, to, spread = 40, foot = x }: { x: number; from: number; to: number; spread?: number; foot?: number }) => (
  <path
    d={`M${x} ${from}${foot === x ? '' : `L${foot} ${from + 64}`}V${to}M${foot} ${to - 44}l${-spread} 50M${foot} ${to - 44}l${spread} 50`}
  />
);
/** all stands are one shape, so that they do not get brighter where they cross */
const Stands = ({ children }: { children: React.ReactNode }) => (
  <g stroke="#8d897f" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" opacity="0.5" fill="none">
    {children}
  </g>
);

/* ---- the percussion corner ---- */

const SMALL: Record<number, { id: string; name: string; x: number; y: number }> = {
  54: { id: 'tambourine', name: 'Tambourine', x: 120, y: 110 },
  56: { id: 'cowbell', name: 'Cowbell', x: 312, y: 108 },
  76: { id: 'woodblock', name: 'Woodblock', x: 500, y: 108 },
  75: { id: 'clave', name: 'Clave', x: 688, y: 108 },
  81: { id: 'triangle', name: 'Triangle', x: 878, y: 104 },
  69: { id: 'cabasa', name: 'Cabasa', x: 890, y: 292 },
  70: { id: 'maracas', name: 'Maracas', x: 890, y: 480 },
  39: { id: 'clap', name: 'Clap', x: 110, y: 480 },
  37: { id: 'sideStick', name: 'Side Stick', x: 110, y: 294 },
};
function Percussion({ part, has }: { part: (note: number) => PartProps; has: (note: number) => boolean }) {
  return (
    <>
      {has(64) && <Drum {...part(64)} name="Conga ต่ำ" x={330} y={300} rx={92} ry={36} depth={196} />}
      {has(63) && <Drum {...part(63)} name="Conga สูง" x={545} y={300} rx={82} ry={32} depth={190} />}
      {has(61) && <Drum {...part(61)} name="Bongo ต่ำ" x={722} y={276} rx={66} ry={27} depth={72} />}
      {has(60) && <Drum {...part(60)} name="Bongo สูง" x={722} y={436} rx={58} ry={24} depth={62} />}
      {has(36) && (
        <Hit note={36} name="Kick" selected={part(36).selected}>
          <g data-part="drum">
            <path d="M340 596l24 -52h196l24 52z" fill={part(36).look.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
            <path data-part="flash" d="M340 596l24 -52h196l24 52z" className={FLASH} />
            {part(36).selected && <path d="M340 596l24 -52h196l24 52z" fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
            <Label x={462} y={576} fs={part(36).fs} ink="#f3efe7" name={`Kick${part(36).letter ? ` · ${part(36).letter}` : ''}`} />
          </g>
        </Hit>
      )}
      {Object.entries(SMALL).map(([k, s]) => {
        if (!has(Number(k))) return null;
        const p = part(Number(k));
        const inside = k === '39' || k === '37';
        return (
          <Hit key={k} note={p.note} name={s.name} selected={p.selected}>
            <rect
              x={s.x - 88}
              y={s.y - 66}
              width="176"
              height="158"
              rx="10"
              fill="transparent"
              stroke={p.selected ? 'var(--color-ink)' : 'none'}
              strokeWidth="2.5"
            />
            <g data-part="small">{SHAPES[s.id](s.x, s.y, p.look, p.uid)}</g>
            <ellipse data-part="flash" cx={s.x} cy={s.y} rx="80" ry="58" className={FLASH} />
            <Label
              x={s.x}
              y={inside ? s.y + (p.letter ? -2 : p.fs * 0.35) : s.y + 78}
              fs={p.fs}
              ink="var(--color-ink)"
              name={inside ? s.name : `${s.name}${p.letter ? ` · ${p.letter}` : ''}`}
              letter={inside ? p.letter : undefined}
            />
          </Hit>
        );
      })}
    </>
  );
}

/* ---- what was added to the set ---- */

/** colours of the materials, by the name `uid` */
const Paints = ({ uid, look }: { uid: string; look: Look }) => (
  <>
    <linearGradient id={`${uid}-shell`}>
      <stop offset="0" stopColor={look.shell} style={{ stopColor: `color-mix(in oklab, ${look.shell} 45%, #000)` }} />
      <stop offset="0.28" stopColor={look.shell} style={{ stopColor: `color-mix(in oklab, ${look.shell} 78%, #fff)` }} />
      <stop offset="0.55" stopColor={look.shell} />
      <stop offset="1" stopColor={look.shell} style={{ stopColor: `color-mix(in oklab, ${look.shell} 38%, #000)` }} />
    </linearGradient>
    <radialGradient id={`${uid}-head`} cx="0.42" cy="0.36" r="0.75">
      <stop offset="0" stopColor={look.head} style={{ stopColor: `color-mix(in oklab, ${look.head} 86%, #fff)` }} />
      <stop offset="1" stopColor={look.head} style={{ stopColor: `color-mix(in oklab, ${look.head} 84%, #000)` }} />
    </radialGradient>
    <linearGradient id={`${uid}-metal`} x2="1" y2="0.35">
      <stop offset="0" stopColor={look.metal} style={{ stopColor: `color-mix(in oklab, ${look.metal} 62%, #000)` }} />
      <stop offset="0.3" stopColor={look.metal} style={{ stopColor: `color-mix(in oklab, ${look.metal} 72%, #fff)` }} />
      <stop offset="0.6" stopColor={look.metal} />
      <stop offset="1" stopColor={look.metal} style={{ stopColor: `color-mix(in oklab, ${look.metal} 60%, #000)` }} />
    </linearGradient>
    <radialGradient id={`${uid}-bell`} cx="0.4" cy="0.3" r="0.8">
      <stop offset="0" stopColor={look.metal} style={{ stopColor: `color-mix(in oklab, ${look.metal} 55%, #fff)` }} />
      <stop offset="1" stopColor={look.metal} style={{ stopColor: `color-mix(in oklab, ${look.metal} 80%, #000)` }} />
    </radialGradient>
  </>
);

/** what was added stands in the set like the rest of it */
function Added({ id, x, y, rx: most = Infinity, stage, ...p }: PartProps & Placed & { stage: Stage }) {
  const { cell } = ROOM[stage];
  const plate = PLATES[id];
  if (plate) {
    const rx = Math.min(plate.r, most);
    return (
      <Cymbal
        {...p}
        x={x}
        y={y}
        rx={rx}
        ry={rx * 0.35}
        tilt={plate.tilt}
        rivets={plate.rivets}
        curl={plate.curl}
        on={plate.on?.(x, y)}
        cell={cell}
      />
    );
  }
  // rubber pads are nearly black; wood and brass next to them keep their own colours
  const own: { look?: Look; uid?: string } = p.look.pads ? { look: PERCUSSION, uid: `${p.uid}x` } : {};
  const drum = DRUMS[id];
  if (drum) {
    const { rx, depth, legs } = drum;
    const ry = rx * 0.4;
    const fs = Math.min(p.fs, (p.fs * rx * 1.84) / widthOf(p.name, undefined, p.fs));
    return <Drum {...p} {...own} fs={fs} x={x} y={y - depth - (legs ? 54 : ry)} rx={rx} ry={ry} depth={depth} legs={legs} />;
  }
  if (id === 'granCassa') return <Kick {...p} {...own} x={x} y={y - 92} r={84} />;
  if (id === 'kickE' || id === 'snareE')
    return <Box {...p} x={x} y={y - 60} w={156} h={114} short={id === 'kickE' ? 'E-Kick' : 'E-Snare'} />;
  if (id === 'hatPedal') return <Box {...p} x={x} y={y - 60} w={156} h={114} short="Pedal" foot />;
  const shape = ALONE[id] ?? SHAPES[id];
  if (!shape) return null;
  const label = `${p.name}${p.letter ? ` · ${p.letter}` : ''}`;
  const fs = Math.min(p.fs, (p.fs * (cell.w - 14)) / widthOf(label, undefined, p.fs));
  // the drawing above, the name below
  const k = (cell.h - fs * 1.2) / 116;
  return (
    <Hit note={p.note} name={p.name} selected={p.selected}>
      <Room x={x} y={y} {...cell} />
      <g data-part="small">
        <g transform={`translate(${x} ${y - fs * 0.6}) scale(${k})`}>{shape(0, 0, own.look ?? p.look, own.uid ?? p.uid)}</g>
      </g>
      <ellipse data-part="flash" cx={x} cy={y - fs * 0.6} rx={86 * k} ry={56 * k} className={FLASH} />
      {p.selected && (
        <rect
          x={x - 88 * k}
          y={y - cell.h / 2 + 1}
          width={176 * k}
          height={cell.h - fs * 1.2}
          rx="12"
          fill="none"
          stroke="var(--color-ink)"
          strokeWidth="2.5"
        />
      )}
      <Label x={x} y={y + cell.h / 2 - fs * 0.3} fs={fs} ink="var(--color-ink)" name={label} />
    </Hit>
  );
}

/* ---- movement ---- */

const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function animate(el: HTMLElement, velocity: number): void {
  const f = 0.4 + 0.6 * (velocity / 127);
  const get = (n: string): Element | null => el.querySelector(`[data-part="${n}"]`);
  get('flash')?.animate([{ opacity: 0.35 + 0.5 * f }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
  if (calm()) return;
  get('head')?.animate([{ transform: 'none' }, { transform: `translateY(${4 * f}px)`, offset: 0.18 }, { transform: 'none' }], {
    duration: 170,
    easing: 'ease-out',
  });
  get('small')?.animate(
    [{ transform: `rotate(${-7 * f}deg) scale(${1 - 0.05 * f})` }, { transform: `rotate(${4 * f}deg)` }, { transform: 'none' }],
    {
      duration: 260,
      easing: 'ease-out',
    },
  );
  get('cymbal')?.animate(
    [0, 1, -0.75, 0.5, -0.3, 0.14, 0].map((k) => ({ transform: `rotate(${k * 6.5 * f}deg) translateY(${Math.abs(k) * 3 * f}px)` })),
    { duration: 950, easing: 'ease-in-out' },
  );
}
/** the two plates of the hi-hat part when it is hit open, by as much as it is open, and close when it is hit shut */
function moveHat(box: HTMLElement, open: number): void {
  if (calm()) return;
  box
    .querySelector('[data-hat]')
    ?.animate(
      open
        ? [
            { transform: 'none' },
            { transform: `translateY(${-15 * open}px) rotate(${-3 * open}deg)`, offset: 0.12 },
            { transform: `translateY(${-9 * open}px) rotate(${2 * open}deg)`, offset: 0.5 },
            { transform: 'none' },
          ]
        : [{ transform: 'none' }, { transform: 'translateY(4px)', offset: 0.2 }, { transform: 'none' }],
      { duration: open ? 250 + 450 * open : 130, easing: 'ease-out' },
    );
}

/** A drum set drawn the way a drummer sees it. Every piece can be hit with the mouse, fingers, keys or MIDI pads. */
export function DrumSet({
  preset,
  gear,
  to,
  selected,
  onSelect,
  className,
  full = true,
}: {
  /** what was put on the set or taken away */
  gear?: Gear;
  /** every piece; without it only the nine that a small screen has room for */
  full?: boolean;
  preset: InstrumentPreset;
  to: Target;
  selected: number | null;
  onSelect: (note: number) => void;
  className?: string;
}) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const kit = kitOf(preset.source!, gear);
  const chosen = useSettings((s) => s.padKeys);
  const typing = useUi((s) => s.typing);
  const keys = useMemo(() => padKeyMap(kit, chosen), [kit, chosen]);
  const pieces = piecesOf(kit);
  const perc = preset.id === 'kit-perc';
  const look = lookOf(preset.id);
  useDown(box, preset.id, to, (pitch, velocity, el) => {
    animate(el, velocity);
    const hat = [pieces.hatClosed, pieces.hatPedal, pieces.hatHalf, pieces.hatOpen].indexOf(pitch);
    if (box.current && hat >= 0) moveHat(box.current, hat < 2 ? 0 : hat === 2 ? 0.4 : 1);
  });
  const find = (x: number, y: number): { pitch: number; velocity: number } | null => {
    const el = box.current?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-key]');
    if (!el || !box.current?.contains(el)) return null;
    const pitch = Number(el.dataset.key);
    onSelect(pitch);
    const s = useSettings.getState();
    if (s.evenTouch) return { pitch, velocity: s.typingVelocity };
    const b = el.getBoundingClientRect();
    // the middle of a skin is hit harder than its rim
    const r = Math.hypot((x - b.left - b.width / 2) / (b.width / 2), (y - b.top - b.height / 2) / (b.height / 2));
    return { pitch, velocity: Math.round(122 - 48 * Math.min(1, r)) };
  };
  const pointers = usePointers(find, to);
  const all = full && !perc;
  const stage: Stage = perc ? 'perc' : full ? 'full' : 'small';
  const drawn = useMemo(() => drawnNotes(preset.source!, gear, full ? 'full' : 'small'), [preset.source, gear, full]);
  const has = (p: Piece): boolean => drawn.has(pieces[p] ?? -1);
  const { own, free } = vacancies(stage, gear ?? {}, has, (id) => id in PLATES);
  const added = extrasOf(preset.source!, gear, full ? 'full' : 'small').filter((x) => !own(x.id));
  const { placed, bounds } = arrange(
    stage,
    added.map(({ id }) => ({ id, kind: id in PLATES ? 'cymbal' : onFloor(id) ? 'floor' : 'stand', at: free(id) })),
    { w, h },
  );
  const base = ROOM[stage];
  const room = { w: bounds.r - bounds.l, h: bounds.b - bounds.t };
  const scale = Math.min(w / room.w, h / room.h) || 1;
  const fs = Math.min(all ? 23 : 26, Math.max(15, 11.5 / scale));
  const part = (note: number, name = ''): PartProps => ({
    note,
    name: name || (kit.pads.find((p) => p.note === note)?.name ?? ''),
    letter: typing && keys.has(note) ? keyLetter(keys.get(note)!) : undefined,
    selected: selected === note,
    look,
    fs,
    uid,
  });
  const at = (p: Piece): PartProps => part(pieces[p] ?? -1, PIECE_NAME[p]);
  const cymbals = (over: boolean): React.ReactNode =>
    CYMBALS[stage]
      .filter((c) => !!c.over === over && has(c.piece))
      .map(({ piece, x, y, rx, ry, tilt }) => (
        <Cymbal
          key={piece}
          {...at(piece)}
          x={x}
          y={y}
          rx={rx}
          ry={ry}
          tilt={tilt}
          low={piece === 'ride' && has('rideBell')}
          curl={piece === 'stack' || piece === 'china'}
          rivets={piece === 'sizzle'}
        />
      ));
  const extra = (front: boolean): React.ReactNode =>
    placed
      .filter((p) => !!p.front === front)
      .map((p) => {
        const { pad } = added.find((x) => x.id === p.id)!;
        return <Added key={p.id} {...part(pad.note, PIECE_NAME[p.id as Piece])} {...p} stage={stage} />;
      });
  return (
    <div ref={box} className={clsx('relative min-h-0 min-w-0 touch-none overflow-hidden select-none', className)} {...pointers}>
      <div className="absolute inset-0">
        <svg
          viewBox={`${bounds.l} ${bounds.t} ${room.w} ${room.h}`}
          role="group"
          aria-label={`ชุดกลอง ${preset.name}`}
          className="size-full [&_[data-part]]:[transform-box:fill-box] [&_[data-part]]:[transform-origin:center]"
        >
          <defs>
            <Paints uid={uid} look={look} />
            {look.pads && added.length > 0 && <Paints uid={`${uid}x`} look={PERCUSSION} />}
          </defs>
          <ellipse
            cx={(bounds.l + bounds.r) / 2}
            cy={(base.h - 114 + bounds.b - 6) / 2}
            rx={room.w * 0.47}
            ry={(bounds.b - 6 - base.h + 114) / 2}
            fill="var(--color-well)"
          />
          <Stands>
            {placed.map(({ id, x, y, pole }) => pole !== undefined && <Stand key={id} x={x} from={y} to={base.ground} foot={pole} />)}
            {CYMBALS[stage].map(
              (c) => c.pole && has(c.piece) && <Stand key={c.piece} x={c.pole.x} from={c.y} to={base.ground} spread={c.pole.spread} />,
            )}
            {!perc && <Stand x={all ? 150 : 118} from={300} to={base.ground} spread={38} />}
            {stage === 'small' && <Stand x={266} from={420} to={566} />}
          </Stands>
          {extra(false)}
          {perc ? (
            <Percussion part={part} has={(note) => drawn.has(note)} />
          ) : all ? (
            <>
              {has('kick') && <Kick {...at('kick')} x={600} y={500} r={look.kick * 0.98} />}
              {cymbals(false)}
              {has('tomHigh') && <Drum {...at('tomHigh')} x={450} y={286} rx={78} ry={34} depth={60} />}
              {has('tomMid') && <Drum {...at('tomMid')} x={618} y={272} rx={82} ry={35} depth={66} />}
              {has('tomLow') && <Drum {...at('tomLow')} x={792} y={300} rx={88} ry={38} depth={76} />}
              {has('tomFloor') && <Drum {...at('tomFloor')} x={924} y={452} rx={112} ry={46} depth={126} legs />}
              {cymbals(true)}
              {has('rideBell') && <Bell {...at('rideBell')} x={978} y={204} />}
              {has('snare') && <Drum {...at('snare')} x={340} y={462} rx={106} ry={48} depth={52} />}
              {has('sideStick') && <SideStick {...at('sideStick')} x={340} y={522} />}
              <HiHat x={150} y={336} rx={122} ry={70} at={at} look={look} fs={fs} uid={uid} />
              {has('hatPedal') && <Box {...at('hatPedal')} x={150} y={600} w={132} h={74} short="Pedal" foot />}
              {has('snareE') && <Box {...at('snareE')} x={1138} y={476} w={150} h={88} short="E-Snare" />}
              {has('kickE') && <Box {...at('kickE')} x={1138} y={590} w={150} h={88} short="E-Kick" />}
            </>
          ) : (
            <>
              {has('kick') && <Kick {...at('kick')} x={500} y={440} r={look.kick} />}
              {has('tomHigh') && <Drum {...at('tomHigh')} x={404} y={218} rx={84} ry={36} depth={66} />}
              {has('tomMid') && <Drum {...at('tomMid')} x={596} y={218} rx={90} ry={38} depth={74} />}
              {has('tomLow') && <Drum {...at('tomLow')} x={792} y={238} rx={84} ry={34} depth={56} />}
              {has('tomFloor') && <Drum {...at('tomFloor')} x={776} y={378} rx={114} ry={46} depth={128} legs />}
              {has('snare') && <Drum {...at('snare')} x={266} y={402} rx={104} ry={42} depth={50} />}
              {has('sideStick') && <SideStick {...at('sideStick')} x={266} y={456} />}
              {cymbals(true)}
              {has('ride') && has('rideBell') && <Bell {...at('rideBell')} x={772} y={130} k={1.3} />}
              <HiHat x={118} y={284} rx={110} ry={66} at={at} look={look} fs={fs} uid={uid} />
              {has('hatPedal') && <Box {...at('hatPedal')} x={90} y={546} w={150} h={108} short="Pedal" foot />}
            </>
          )}
          {extra(true)}
        </svg>
      </div>
    </div>
  );
}
