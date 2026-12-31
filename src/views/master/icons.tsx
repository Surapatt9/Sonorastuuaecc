import type { SVGProps } from 'react';
import type { MasterPresetId } from '@/model/mastering';
import type { Tone } from '@/ui/tone';

type P = { size?: number; className?: string };
const svg = ({ size = 46, className }: P): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 48 48',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  className,
});

/** a note in a hurry: goes with everything */
const Universal = (p: P) => (
  <svg {...svg(p)}>
    <path d="M20 35V14.500L38 10v21M20 21l18-4.500" />
    <circle cx="15.500" cy="35.500" r="4.500" />
    <circle cx="33.500" cy="31.500" r="4.500" />
    <path d="M7 18.500l7-1.700M10 11.500l5-1.200" />
  </svg>
);
const Fire = (p: P) => (
  <svg {...svg(p)}>
    <path d="M24 43c-8.200 0-14-5.600-14-13 0-4.700 2-8.300 4.300-11.500.7 3 2 5 4.200 6.300C18.300 16.500 21.500 9.500 28 5.500c-.2 5.600 1.300 9.200 4.400 12.700 1-1.300 1.600-2.700 1.800-4.300C37 18 38 23.500 38 30c0 7.400-5.800 13-14 13z" />
    <path d="M13 8.500c1.800 1 2.800 2.200 2.800 3.700a2.400 2.400 0 0 1-4.800 0c0-1.300.8-2.300 2-3.700z" />
  </svg>
);
const Clarity = (p: P) => (
  <svg {...svg(p)}>
    <path d="M15 15h18l8 9-17 18L7 24zM7 24h34M15 15l3 9 6 18 6-18 3-9M18 24l6-9 6 9" />
    <path d="M24 5v4M13 6l2 3.500M35 6l-2 3.500" />
  </svg>
);
const Tape = (p: P) => (
  <svg {...svg(p)}>
    <g transform="rotate(-13 24 24)">
      <rect x="6" y="11.500" width="36" height="25" rx="2.500" />
      <path d="M12 11.500l1.500 6.500h21l1.500-6.500" />
      <rect x="13" y="22" width="22" height="8" rx="4" />
      <circle cx="17.500" cy="26" r="1.700" />
      <circle cx="30.500" cy="26" r="1.700" />
      <path d="M10.500 32.800v.01M37.500 32.800v.01" strokeWidth="2.600" />
    </g>
  </svg>
);
const Natural = (p: P) => (
  <svg {...svg(p)}>
    <path d="M24 7c4.700 5.300 7 10.500 7 16.300 0 6.200-2.300 12-7 17.200-4.700-5.200-7-11-7-17.200C17 17.500 19.300 12.300 24 7z" />
    <path d="M17 24.500c-3.500-2.400-7.800-3.300-13-2.700C5.200 33.500 12.500 40.500 24 40.500S42.800 33.500 44 21.800c-5.200-.6-9.500.3-13 2.700" />
    <path d="M11.500 21c-.8-3.200-.8-6.300 0-9.500 2.600 1 4.800 2.400 6.500 4.300M36.500 21c.8-3.200.8-6.300 0-9.500-2.600 1-4.800 2.400-6.500 4.300" />
  </svg>
);
const Spatial = (p: P) => (
  <svg {...svg(p)}>
    <path d="M6.500 31.500A19 19 0 0 1 35 8.500M41.500 16.500A19 19 0 0 1 13 39.500" />
    <circle cx="37.500" cy="10.500" r="2.800" />
    <circle cx="10.500" cy="37.500" r="2.800" />
    <path d="M24 25.200a1.200 1.200 0 1 1 1.200-1.200c0 3-4.700 3.400-5.500 0-.9-4 3.200-6.500 6.500-5.300 4.500 1.600 5.200 7.300 2.100 10.200-4 3.800-10.300 2.400-12.600-2-2.600-5 .3-11.300 5.300-13.100 6-2.100 11.500 1.300 13 6.200" />
  </svg>
);
const Cinematic = (p: P) => (
  <svg {...svg(p)}>
    <path d="M33 38.500A17 17 0 1 1 40 24.500c0 5-2.400 8.700-6.200 11.300-2.300 1.700.2 3.700 2.700 2.400 2.800-1.400 5-.9 7.500 1.300" />
    <circle cx="23" cy="24.500" r="1.200" />
    <circle cx="23" cy="15.500" r="3.200" />
    <circle cx="31.600" cy="21.700" r="3.200" />
    <circle cx="28.300" cy="31.800" r="3.200" />
    <circle cx="17.700" cy="31.800" r="3.200" />
    <circle cx="14.400" cy="21.700" r="3.200" />
  </svg>
);
const Punch = (p: P) => (
  <svg {...svg(p)}>
    <path d="M22 6l4.500 9.500L37 9.500l-3 10.500 9.500 2-9 5.500 7 9-11-2.500L27 43l-4.500-9.500L11 37l3.500-9.500-9-6L16 20.500l-4.500-9L20.500 15z" />
  </svg>
);

export const PRESET_LOOK: Record<MasterPresetId, { icon: (p: P) => React.ReactNode; tone: Tone }> = {
  universal: { icon: Universal, tone: 'synth' },
  fire: { icon: Fire, tone: 'fire' },
  clarity: { icon: Clarity, tone: 'keys' },
  tape: { icon: Tape, tone: 'drums' },
  natural: { icon: Natural, tone: 'bass' },
  spatial: { icon: Spatial, tone: 'glass' },
  cinematic: { icon: Cinematic, tone: 'guitar' },
  punch: { icon: Punch, tone: 'pro' },
};

/** a knob with the dots around it */
export const KnobIcon = ({ size = 18, className }: P) => (
  <svg {...svg({ size, className })} viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="6" />
    <path d="M12.500 11.500l2.600-2.600" />
    <path
      d="M4.300 16.600v.01M2.800 12v.01M4.300 7.400v.01M7.400 4v.01M12 2.700v.01M16.600 4v.01M19.700 7.400v.01M21.200 12v.01M19.700 16.600v.01"
      strokeWidth="2.200"
    />
  </svg>
);
