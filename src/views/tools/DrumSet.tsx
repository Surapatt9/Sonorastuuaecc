'use client';
import { clsx } from 'clsx';
import { useId, useMemo } from 'react';
import type { Target } from '@/audio/engine/performer';
import { KITS } from '@/audio/instruments/kits';
import type { InstrumentPreset } from '@/audio/instruments/presets';
import { engineNow, getEngine } from '@/studio/engine';
import { keyLetter, padKeyMap, PIECE_NAME, piecesOf, type Piece } from '@/studio/padKeys';
import { useSettings } from '@/store/settings';
import { useUi } from '@/store/ui';
import { useSize } from '@/ui/canvas';
import { useDown, usePointers } from '../shared/Keyboard';

/** materials of each set, so that the one on screen looks like the one that is heard */
interface Look {
  shell: string;
  hoop: string;
  head: string;
  ink: string;
  metal: string;
  /** rubber pads instead of skins */
  pads?: boolean;
  /** size of the bass drum */
  kick: number;
}
const ACOUSTIC = { hoop: '#b9b4aa', head: '#e6e1d6', ink: '#2c2926', metal: '#c39a45', kick: 128 };
const LOOKS: Record<string, Look> = {
  'kit-studio': { ...ACOUSTIC, shell: '#94592f' },
  'kit-rock': { ...ACOUSTIC, shell: '#8f2a22', kick: 138 },
  'kit-pop': { ...ACOUSTIC, shell: '#c7bca8' },
  'kit-club': { ...ACOUSTIC, shell: '#2d6a63', metal: '#a98238', kick: 104 },
  'kit-electronic': { shell: '#26282b', hoop: '#3a3d41', head: '#17191b', ink: '#d9d5cc', metal: '#2b2e32', pads: true, kick: 108 },
  'kit-hiphop': { ...ACOUSTIC, shell: '#33374e', hoop: '#8a8a92', metal: '#b98d3c', kick: 134 },
  'kit-vintage': { ...ACOUSTIC, shell: '#b99a68', head: '#d9cdb2', metal: '#94723a', kick: 118 },
  'kit-perc': { ...ACOUSTIC, shell: '#9a5b2c' },
};
export const lookOf = (kit: string): Look => LOOKS[kit] ?? LOOKS['kit-studio'];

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
}: PartProps & {
  x: number;
  y: number;
  rx: number;
  ry: number;
  tilt: number;
  part?: string;
  /** loose rivets near the edge */ rivets?: boolean;
  /** the upturned edge of a china */ curl?: boolean;
  /** the name sits lower, because the bell in the middle is hit on its own */ low?: boolean;
}) {
  const ink = look.pads ? look.ink : '#2a2013';
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part={part}>
        <g transform={`rotate(${tilt} ${x} ${y})`}>
          <ellipse cx={x} cy={y + 4} rx={rx} ry={ry} fill="#000" opacity="0.32" />
          <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={`url(#${uid}-metal)`} />
          {[0.86, 0.72, 0.58, 0.44].map((k) => (
            <ellipse key={k} cx={x} cy={y} rx={rx * k} ry={ry * k} fill="none" stroke="#000" strokeOpacity="0.13" strokeWidth="1.5" />
          ))}
          {curl && <ellipse cx={x} cy={y} rx={rx * 0.93} ry={ry * 0.9} fill="none" stroke={`url(#${uid}-bell)`} strokeWidth={ry * 0.16} />}
          {rivets &&
            Array.from({ length: 9 }, (_, i) => {
              const a = (i / 9) * Math.PI * 2 + 0.3;
              return (
                <circle
                  key={i}
                  cx={x + Math.cos(a) * rx * 0.86}
                  cy={y + Math.sin(a) * ry * 0.84}
                  r="3.4"
                  fill="#ece7dc"
                  stroke="#000"
                  strokeOpacity="0.4"
                />
              );
            })}
          <ellipse cx={x} cy={y - 2} rx={rx * 0.2} ry={ry * 0.32} fill={`url(#${uid}-bell)`} />
          <circle cx={x} cy={y - ry * 0.16} r="4" fill="#1c1a18" />
          <ellipse data-part="flash" cx={x} cy={y} rx={rx} ry={ry} className={FLASH} />
          {selected && <ellipse cx={x} cy={y} rx={rx + 2} ry={ry + 2} fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
        </g>
        <Label x={x} y={y + ry * (low ? 0.74 : 0.52) + fs * 0.3} fs={fs} ink={ink} name={name} letter={letter} flat />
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
function Bell({ x, y, note, name, letter, selected, look, fs, uid }: PartProps & { x: number; y: number }) {
  return (
    <Hit note={note} name={name} selected={selected}>
      <g data-part="small">
        <ellipse cx={x} cy={y} rx="50" ry="21" fill={`url(#${uid}-bell)`} stroke="#000" strokeOpacity="0.35" strokeWidth="2" />
        <ellipse data-part="flash" cx={x} cy={y} rx="50" ry="21" className={FLASH} />
        {selected && <ellipse cx={x} cy={y} rx="51" ry="22" fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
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
const Stand = ({ x, from, to, spread = 46 }: { x: number; from: number; to: number; spread?: number }) => (
  <g stroke="#8d897f" strokeWidth="5" strokeLinecap="round" opacity="0.55" fill="none">
    <path d={`M${x} ${from}V${to}`} />
    <path d={`M${x} ${to - 44}l${-spread} 50M${x} ${to - 44}l${spread} 50`} strokeWidth="4" />
  </g>
);

/* ---- the percussion corner ---- */

const SMALL: Record<
  number,
  { name: string; x: number; y: number; shape: (x: number, y: number, look: Look, uid: string) => React.ReactNode }
> = {
  54: {
    name: 'Tambourine',
    x: 120,
    y: 110,
    shape: (x, y, l) => (
      <>
        <ellipse cx={x} cy={y} rx="68" ry="46" fill="none" stroke={l.shell} strokeWidth="17" />
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2 + 0.2;
          return (
            <ellipse
              key={i}
              cx={x + Math.cos(a) * 68}
              cy={y + Math.sin(a) * 46}
              rx="10"
              ry="6"
              fill={l.metal}
              stroke="#000"
              strokeOpacity="0.3"
            />
          );
        })}
      </>
    ),
  },
  56: {
    name: 'Cowbell',
    x: 312,
    y: 108,
    shape: (x, y, l, u) => (
      <>
        <path d={`M${x - 40} ${y - 44}h80l22 88h-124z`} fill={`url(#${u}-metal)`} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
        <ellipse cx={x} cy={y + 44} rx="62" ry="11" fill="#1c1a18" stroke={l.metal} strokeWidth="4" />
      </>
    ),
  },
  76: {
    name: 'Woodblock',
    x: 500,
    y: 108,
    shape: (x, y, l) => (
      <>
        <rect x={x - 68} y={y - 34} width="136" height="68" rx="12" fill={l.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
        <rect x={x - 56} y={y + 14} width="112" height="9" rx="4" fill="#1c1a18" />
      </>
    ),
  },
  75: {
    name: 'Clave',
    x: 688,
    y: 108,
    shape: (x, y, l) => (
      <g strokeLinecap="round" strokeWidth="19" stroke={l.shell}>
        <path d={`M${x - 52} ${y + 24}L${x + 50} ${y - 28}`} />
        <path d={`M${x - 50} ${y - 24}L${x + 52} ${y + 28}`} stroke="#b97a42" />
      </g>
    ),
  },
  81: {
    name: 'Triangle',
    x: 878,
    y: 104,
    shape: (x, y, l) => (
      <path
        d={`M${x + 18} ${y + 44}h-76l56 -94 58 94`}
        fill="none"
        stroke={l.hoop}
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
  69: {
    name: 'Cabasa',
    x: 890,
    y: 292,
    shape: (x, y, l, u) => (
      <>
        <rect x={x - 7} y={y + 30} width="14" height="62" rx="7" fill={l.shell} />
        <rect x={x - 50} y={y - 40} width="100" height="74" rx="9" fill={`url(#${u}-metal)`} />
        {[-24, -8, 8, 24].map((d) => (
          <path key={d} d={`M${x - 50} ${y - 3 + d}h100`} stroke="#000" strokeOpacity="0.28" strokeWidth="2" strokeDasharray="5 4" />
        ))}
      </>
    ),
  },
  70: {
    name: 'Maracas',
    x: 890,
    y: 480,
    shape: (x, y, l) => (
      <>
        <path d={`M${x - 30} ${y - 2}l-22 84M${x + 30} ${y - 2}l22 84`} stroke="#c9b28c" strokeWidth="9" strokeLinecap="round" />
        <ellipse cx={x - 31} cy={y - 22} rx="28" ry="36" fill={l.shell} transform={`rotate(14 ${x - 31} ${y - 22})`} />
        <ellipse cx={x + 31} cy={y - 22} rx="28" ry="36" fill="#a8452f" transform={`rotate(-14 ${x + 31} ${y - 22})`} />
      </>
    ),
  },
  39: {
    name: 'Clap',
    x: 110,
    y: 480,
    shape: (x, y, l) => <rect x={x - 62} y={y - 42} width="124" height="84" rx="16" fill="#2b2826" stroke={l.metal} strokeWidth="3" />,
  },
  37: {
    name: 'Side Stick',
    x: 110,
    y: 294,
    shape: (x, y, l) => <rect x={x - 62} y={y - 42} width="124" height="84" rx="16" fill="#2b2826" stroke={l.hoop} strokeWidth="3" />,
  },
};
function Percussion({ part }: { part: (note: number) => PartProps }) {
  return (
    <>
      <Drum {...part(64)} name="Conga ต่ำ" x={330} y={300} rx={92} ry={36} depth={196} />
      <Drum {...part(63)} name="Conga สูง" x={545} y={300} rx={82} ry={32} depth={190} />
      <Drum {...part(61)} name="Bongo ต่ำ" x={722} y={276} rx={66} ry={27} depth={72} />
      <Drum {...part(60)} name="Bongo สูง" x={722} y={436} rx={58} ry={24} depth={62} />
      <Hit note={36} name="Kick" selected={part(36).selected}>
        <g data-part="drum">
          <path d="M340 596l24 -52h196l24 52z" fill={part(36).look.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
          <path data-part="flash" d="M340 596l24 -52h196l24 52z" className={FLASH} />
          {part(36).selected && <path d="M340 596l24 -52h196l24 52z" fill="none" stroke="var(--color-ink)" strokeWidth="3" />}
          <Label x={462} y={576} fs={part(36).fs} ink="#f3efe7" name={`Kick${part(36).letter ? ` · ${part(36).letter}` : ''}`} />
        </g>
      </Hit>
      {Object.entries(SMALL).map(([k, s]) => {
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
            <g data-part="small">{s.shape(s.x, s.y, p.look, p.uid)}</g>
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
  to,
  selected,
  onSelect,
  className,
  full = true,
}: {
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
  const kit = KITS[preset.source!];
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
  const W = all ? 1240 : 1000;
  const H = all ? 690 : 620;
  const scale = Math.min(w / W, h / H) || 1;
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
  return (
    <div ref={box} className={clsx('relative min-h-0 min-w-0 touch-none overflow-hidden select-none', className)} {...pointers}>
      <div className="absolute inset-0">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="group"
          aria-label={`ชุดกลอง ${preset.name}`}
          className="size-full [&_[data-part]]:[transform-box:fill-box] [&_[data-part]]:[transform-origin:center]"
        >
          <defs>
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
          </defs>
          <ellipse cx={W / 2} cy={H - 60} rx={W * 0.47} ry="54" fill="var(--color-well)" />
          {perc ? (
            <Percussion part={part} />
          ) : all ? (
            <>
              {(
                [
                  [140, 90, 40],
                  [320, 170, 44],
                  [470, 80, 30],
                  [790, 90, 40],
                  [975, 205, 46],
                  [1108, 80, 46],
                  [1128, 318, 34],
                  [150, 340, 38],
                ] as const
              ).map(([x, from, spread]) => (
                <Stand key={x} x={x} from={from} to={626} spread={spread} />
              ))}
              <Kick {...at('kick')} x={600} y={500} r={look.kick * 0.98} />
              <Cymbal {...at('crash20')} x={142} y={84} rx={134} ry={44} tilt={-7} />
              <Cymbal {...at('crash18')} x={800} y={82} rx={120} ry={38} tilt={5} />
              <Cymbal {...at('splash')} x={476} y={76} rx={74} ry={27} tilt={-4} />
              <Cymbal {...at('crash')} x={322} y={172} rx={108} ry={36} tilt={-8} />
              <Cymbal {...at('stack')} x={634} y={132} rx={72} ry={27} tilt={3} curl />
              <Cymbal {...at('china')} x={1108} y={78} rx={112} ry={38} tilt={9} curl />
              <Drum {...at('tomHigh')} x={450} y={286} rx={78} ry={34} depth={60} />
              <Drum {...at('tomMid')} x={618} y={272} rx={82} ry={35} depth={66} />
              <Drum {...at('tomLow')} x={792} y={300} rx={88} ry={38} depth={76} />
              <Drum {...at('tomFloor')} x={924} y={452} rx={112} ry={46} depth={126} legs />
              <Cymbal {...at('ride')} x={978} y={212} rx={144} ry={50} tilt={7} low />
              <Bell {...at('rideBell')} x={978} y={204} />
              <Cymbal {...at('sizzle')} x={1130} y={326} rx={102} ry={36} tilt={6} rivets />
              <Drum {...at('snare')} x={340} y={462} rx={106} ry={48} depth={52} />
              <SideStick {...at('sideStick')} x={340} y={522} />
              <HiHat x={150} y={336} rx={122} ry={70} at={at} look={look} fs={fs} uid={uid} />
              <Box {...at('hatPedal')} x={150} y={600} w={132} h={74} short="Pedal" foot />
              <Box {...at('snareE')} x={1138} y={476} w={150} h={88} short="E-Snare" />
              <Box {...at('kickE')} x={1138} y={590} w={150} h={88} short="E-Kick" />
            </>
          ) : (
            <>
              <Stand x={262} from={130} to={560} />
              <Stand x={772} from={150} to={560} />
              <Stand x={118} from={270} to={560} spread={38} />
              <Kick {...at('kick')} x={500} y={440} r={look.kick} />
              <Drum {...at('tomHigh')} x={404} y={218} rx={84} ry={36} depth={66} />
              <Drum {...at('tomMid')} x={596} y={218} rx={90} ry={38} depth={74} />
              <Drum {...at('tomFloor')} x={776} y={378} rx={114} ry={46} depth={128} legs />
              <Stand x={266} from={420} to={566} spread={40} />
              <Drum {...at('snare')} x={266} y={402} rx={104} ry={42} depth={50} />
              <Cymbal {...at('crash')} x={262} y={122} rx={132} ry={38} tilt={-9} />
              <Cymbal {...at('ride')} x={772} y={138} rx={148} ry={44} tilt={8} />
              <HiHat x={118} y={284} rx={110} ry={66} at={at} look={look} fs={fs} uid={uid} />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
const SMALL_SET: Piece[] = ['kick', 'snare', 'hatClosed', 'hatHalf', 'hatOpen', 'crash', 'ride', 'tomHigh', 'tomMid', 'tomFloor'];
/** notes that have a place in the drawing; the rest of the kit is shown as small pads */
export const drawnNotes = (preset: InstrumentPreset, full: boolean): Set<number> => {
  const kit = KITS[preset.source!];
  if (preset.id === 'kit-perc') return new Set(Object.keys(SMALL).map(Number).concat(64, 63, 61, 60, 36));
  const pieces = piecesOf(kit);
  return new Set(full ? Object.values(pieces) : SMALL_SET.map((p) => pieces[p]!));
};
