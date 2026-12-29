import type { ReactNode } from 'react';

/** materials of each set, so that the one on screen looks like the one that is heard */
export interface Look {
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
export const PERCUSSION: Look = LOOKS['kit-perc'];
export const lookOf = (kit: string): Look => LOOKS[kit] ?? LOOKS['kit-studio'];

/** the metal of a cymbal, seen from where the drummer sits */
export function Plate({
  x,
  y,
  rx,
  ry,
  uid,
  rivets,
  curl,
}: {
  x: number;
  y: number;
  rx: number;
  ry: number;
  uid: string;
  rivets?: boolean;
  curl?: boolean;
}) {
  return (
    <>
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
    </>
  );
}

type Shape = (x: number, y: number, look: Look, uid: string) => ReactNode;
const drum =
  (rx: number, depth: number): Shape =>
  (x, y, l, uid) => {
    const ry = rx * 0.4;
    const t = y - depth / 2 + 4;
    return (
      <>
        <path d={`M${x - rx} ${t}v${depth}a${rx} ${ry} 0 0 0 ${2 * rx} 0v${-depth}`} fill={`url(#${uid}-shell)`} />
        <path
          d={`M${x - rx} ${t + depth - 6}a${rx} ${ry} 0 0 0 ${2 * rx} 0v6a${rx} ${ry} 0 0 1 ${-2 * rx} 0z`}
          fill={l.hoop}
          opacity="0.85"
        />
        <ellipse cx={x} cy={t} rx={rx + 3} ry={ry + 2.5} fill={l.hoop} />
        <ellipse cx={x} cy={t - 1} rx={rx - 3} ry={ry - 2.5} fill={`url(#${uid}-head)`} />
      </>
    );
  };
const pad =
  (text: string): Shape =>
  (x, y) => (
    <>
      <rect x={x - 62} y={y - 40} width="124" height="80" rx="12" fill="#26282b" stroke="#45494e" strokeWidth="3" />
      <rect
        x={x - 52}
        y={y - 30}
        width="104"
        height="60"
        rx="8"
        fill="#17191b"
        stroke="var(--color-accent)"
        strokeOpacity="0.7"
        strokeWidth="2"
      />
      <text x={x} y={y + 9} textAnchor="middle" fill="#e6e1d6" fontSize="26" fontWeight={600} className="pointer-events-none select-none">
        {text}
      </text>
    </>
  );
const mallet = (x: number, y: number, a: number): ReactNode => (
  <g transform={`rotate(${a} ${x} ${y})`}>
    <path d={`M${x} ${y}V${y + 62}`} stroke="#d6b27a" strokeWidth="7" strokeLinecap="round" />
    <circle cx={x} cy={y} r="13" fill="#e6ddca" stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
  </g>
);
const cone =
  (w: number): Shape =>
  (x, y, l, uid) => (
    <>
      <path
        d={`M${x - w * 0.3} ${y - 46}h${w * 0.6}l${w * 0.45} 84h${-w * 1.5}z`}
        fill={`url(#${uid}-metal)`}
        stroke="#000"
        strokeOpacity="0.3"
        strokeWidth="2"
      />
      <ellipse cx={x} cy={y + 38} rx={w * 0.75} ry="11" fill="#1c1a18" stroke={l.metal} strokeWidth="4" />
      <path d={`M${x} ${y - 46}v-14`} stroke={l.hoop} strokeWidth="7" strokeLinecap="round" />
    </>
  );
const guiro =
  (len: number): Shape =>
  (x, y, l) => (
    <>
      <rect x={x - len} y={y - 22} width={len * 2} height="48" rx="24" fill={l.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
      {Array.from({ length: Math.floor(len / 7) }, (_, i) => (
        <path key={i} d={`M${x - len + 26 + i * 11} ${y - 18}v38`} stroke="#000" strokeOpacity="0.38" strokeWidth="3" />
      ))}
      <path d={`M${x - len * 0.5} ${y - 34}L${x + len * 0.8} ${y - 48}`} stroke="#d6b27a" strokeWidth="7" strokeLinecap="round" />
    </>
  );
const block =
  (w: number, h: number): Shape =>
  (x, y, l) => (
    <>
      <rect x={x - w} y={y - h} width={w * 2} height={h * 2} rx="12" fill={l.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
      <rect x={x - w + 12} y={y + h * 0.4} width={w * 2 - 24} height="9" rx="4" fill="#1c1a18" />
    </>
  );

/** what percussion looks like, drawn within 170 × 110 around its middle */
export const SHAPES: Record<string, Shape> = {
  tambourine: (x, y, l) => (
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
  cowbell: (x, y, l, u) => (
    <>
      <path d={`M${x - 40} ${y - 44}h80l22 88h-124z`} fill={`url(#${u}-metal)`} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
      <ellipse cx={x} cy={y + 44} rx="62" ry="11" fill="#1c1a18" stroke={l.metal} strokeWidth="4" />
    </>
  ),
  woodblock: (x, y, l) => (
    <>
      <rect x={x - 68} y={y - 34} width="136" height="68" rx="12" fill={l.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
      <rect x={x - 56} y={y + 14} width="112" height="9" rx="4" fill="#1c1a18" />
    </>
  ),
  clave: (x, y, l) => (
    <g strokeLinecap="round" strokeWidth="19" stroke={l.shell}>
      <path d={`M${x - 52} ${y + 24}L${x + 50} ${y - 28}`} />
      <path d={`M${x - 50} ${y - 24}L${x + 52} ${y + 28}`} stroke="#b97a42" />
    </g>
  ),
  triangle: (x, y, l) => (
    <path
      d={`M${x + 18} ${y + 44}h-76l56 -94 58 94`}
      fill="none"
      stroke={l.hoop}
      strokeWidth="9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  cabasa: (x, y, l, u) => (
    <>
      <rect x={x - 7} y={y + 30} width="14" height="62" rx="7" fill={l.shell} />
      <rect x={x - 50} y={y - 40} width="100" height="74" rx="9" fill={`url(#${u}-metal)`} />
      {[-24, -8, 8, 24].map((d) => (
        <path key={d} d={`M${x - 50} ${y - 3 + d}h100`} stroke="#000" strokeOpacity="0.28" strokeWidth="2" strokeDasharray="5 4" />
      ))}
    </>
  ),
  maracas: (x, y, l) => (
    <>
      <path d={`M${x - 30} ${y - 2}l-22 84M${x + 30} ${y - 2}l22 84`} stroke="#c9b28c" strokeWidth="9" strokeLinecap="round" />
      <ellipse cx={x - 31} cy={y - 22} rx="28" ry="36" fill={l.shell} transform={`rotate(14 ${x - 31} ${y - 22})`} />
      <ellipse cx={x + 31} cy={y - 22} rx="28" ry="36" fill="#a8452f" transform={`rotate(-14 ${x + 31} ${y - 22})`} />
    </>
  ),
  clap: (x, y, l) => <rect x={x - 62} y={y - 42} width="124" height="84" rx="16" fill="#2b2826" stroke={l.metal} strokeWidth="3" />,
  sideStick: (x, y, l) => <rect x={x - 62} y={y - 42} width="124" height="84" rx="16" fill="#2b2826" stroke={l.hoop} strokeWidth="3" />,

  concert: (x, y, l, uid) => (
    <>
      <g transform={`rotate(-62 ${x - 26} ${y})`}>
        <Plate x={x - 26} y={y} rx={56} ry={30} uid={uid} />
      </g>
      <g transform={`rotate(62 ${x + 26} ${y})`}>
        <Plate x={x + 26} y={y} rx={56} ry={30} uid={uid} />
      </g>
    </>
  ),
  cowbellLow: cone(66),
  agogoHigh: cone(38),
  agogoLow: cone(50),
  triangleMute: (x, y, l) => (
    <>
      <path
        d={`M${x + 18} ${y + 44}h-76l56 -94 58 94`}
        fill="none"
        stroke={l.hoop}
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={x + 40} cy={y + 14} r="17" fill="#c98d6b" stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
    </>
  ),
  sleighBells: (x, y, l, uid) => (
    <>
      <rect x={x - 70} y={y - 9} width="140" height="18" rx="9" fill={l.shell} />
      {[-52, -26, 0, 26, 52].flatMap((dx) =>
        [-25, 25].map((dy) => (
          <circle
            key={`${dx}${dy}`}
            cx={x + dx}
            cy={y + dy}
            r="14"
            fill={`url(#${uid}-bell)`}
            stroke="#000"
            strokeOpacity="0.35"
            strokeWidth="2"
          />
        )),
      )}
    </>
  ),
  bellTree: (x, y, l, uid) => (
    <>
      <rect x={x - 78} y={y - 50} width="156" height="12" rx="6" fill={l.shell} />
      {Array.from({ length: 13 }, (_, i) => (
        <rect key={i} x={x - 73 + i * 11.6} y={y - 38} width="7" height={92 - i * 5.2} rx="3" fill={`url(#${uid}-metal)`} />
      ))}
    </>
  ),
  woodblockLow: block(78, 40),
  castanets: (x, y) => (
    <>
      <circle cx={x - 26} cy={y + 4} r="34" fill="#4a2c1e" stroke="#000" strokeOpacity="0.4" strokeWidth="2" />
      <circle cx={x + 26} cy={y + 4} r="34" fill="#6b3f28" stroke="#000" strokeOpacity="0.4" strokeWidth="2" />
      <path d={`M${x - 26} ${y - 26}q26 -36 52 0`} fill="none" stroke="#c0483a" strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  guiroShort: guiro(56),
  guiroLong: guiro(82),
  vibraslap: (x, y, l) => (
    <>
      <path d={`M${x - 50} ${y + 26}V${y - 34}q0 -12 14 -12H${x + 40}`} fill="none" stroke={l.hoop} strokeWidth="7" strokeLinecap="round" />
      <circle cx={x - 50} cy={y + 32} r="22" fill="#8f2a22" stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
      <path d={`M${x + 24} ${y - 58}h52v36h-52z`} fill={l.shell} stroke="#000" strokeOpacity="0.3" strokeWidth="2" />
    </>
  ),
  shaker: (x, y, l, uid) => (
    <g transform={`rotate(-14 ${x} ${y})`}>
      <rect
        x={x - 72}
        y={y - 24}
        width="144"
        height="48"
        rx="20"
        fill={`url(#${uid}-metal)`}
        stroke="#000"
        strokeOpacity="0.3"
        strokeWidth="2"
      />
      <path d={`M${x - 48} ${y - 23}v46M${x + 48} ${y - 23}v46`} stroke="#000" strokeOpacity="0.35" strokeWidth="4" />
    </g>
  ),
  whistle: (x, y, l, uid) => (
    <>
      <path
        d={`M${x - 62} ${y - 30}h104v26h-32a36 36 0 1 1 -72 6z`}
        fill={`url(#${uid}-metal)`}
        stroke="#000"
        strokeOpacity="0.35"
        strokeWidth="2"
      />
      <circle cx={x - 26} cy={y + 8} r="10" fill="#1c1a18" />
      <path d={`M${x + 2} ${y - 30}v12`} stroke="#1c1a18" strokeWidth="8" />
    </>
  ),
};
const smaller =
  (shape: Shape): Shape =>
  (x, y, l, uid) => <g transform={`translate(${x} ${y - 16}) scale(0.74)`}>{shape(0, 0, l, uid)}</g>;
/** the few that look different when they hang on a stand, with their name below them */
export const ALONE: Record<string, Shape> = {
  cabasa: smaller(SHAPES.cabasa),
  maracas: smaller(SHAPES.maracas),
  clap: pad('Clap'),
  sideStick: (x, y, l, uid) => (
    <>
      {drum(66, 34)(x, y + 6, l, uid)}
      <path d={`M${x - 78} ${y + 14}L${x + 78} ${y - 26}`} stroke="#d6b27a" strokeWidth="13" strokeLinecap="round" />
    </>
  ),
};

/** a cymbal that can be added: half its width, how it hangs, and what lies on it */
export interface PlateDef {
  r: number;
  tilt: number;
  rivets?: boolean;
  /** the upturned edge of a china */
  curl?: boolean;
  on?: (x: number, y: number) => ReactNode;
}
export const PLATES: Record<string, PlateDef> = {
  crash: { r: 100, tilt: -8 },
  crash18: { r: 102, tilt: 6 },
  crash20: { r: 106, tilt: -7 },
  ride: { r: 106, tilt: 5 },
  rideBell: { r: 72, tilt: 0 },
  splash: { r: 72, tilt: -5 },
  china: { r: 100, tilt: 8, curl: true },
  stack: { r: 74, tilt: 3, curl: true },
  sizzle: { r: 98, tilt: 6, rivets: true },
  crash14: { r: 96, tilt: -8 },
  trash: { r: 98, tilt: 7, curl: true, rivets: true },
  smash: { r: 104, tilt: 9 },
  splash8: { r: 62, tilt: -6 },
  splash12: { r: 80, tilt: 6 },
  china20: { r: 106, tilt: -8, curl: true },
  ride22: { r: 106, tilt: 4 },
  cupChime: { r: 44, tilt: 0 },
  zing: {
    r: 94,
    tilt: -4,
    on: (x, y) => <path d={`M${x + 4} ${y - 34}L${x + 98} ${y - 4}`} stroke="#d6b27a" strokeWidth="8" strokeLinecap="round" />,
  },
  roll: {
    r: 98,
    tilt: 0,
    on: (x, y) => (
      <>
        {mallet(x - 38, y - 16, 62)}
        {mallet(x + 38, y - 16, -62)}
      </>
    ),
  },
  reverse: {
    r: 96,
    tilt: -6,
    on: (x, y) => (
      <path
        d={`M${x + 44} ${y - 4}a46 20 0 1 0 -10 13m-6 -16l6 16l18 -3`}
        fill="none"
        stroke="#1c1a18"
        strokeOpacity="0.7"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    ),
  },
};
/** a drum that can be added: half the width of its skin and how deep it is; it stands on the floor, or on legs */
export const DRUMS: Record<string, { rx: number; depth: number; legs?: boolean }> = {
  timbaleHigh: { rx: 82, depth: 50, legs: true },
  timbaleLow: { rx: 92, depth: 56, legs: true },
  congaHigh: { rx: 72, depth: 142 },
  congaLow: { rx: 80, depth: 148 },
  bongoHigh: { rx: 68, depth: 48, legs: true },
  bongoLow: { rx: 78, depth: 52, legs: true },
  taiko: { rx: 102, depth: 92 },
  tomLow: { rx: 88, depth: 76, legs: true },
};
/** what stands on the floor, and is not hung on a stand like the rest */
export const onFloor = (id: string): boolean => id in DRUMS || ['granCassa', 'kickE', 'snareE', 'hatPedal'].includes(id);
