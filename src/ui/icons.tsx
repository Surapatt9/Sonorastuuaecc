import type { SVGProps } from 'react';
import type { InstrumentCategory } from '@/audio/instruments/presets';
import { AudioLines, AudioWaveform, Cable, Drum, Gem, Guitar, Mic, Music4, Piano, type LucideProps } from 'lucide-react';

type Icon = (p: LucideProps) => React.ReactNode;
const svg = (p: LucideProps): SVGProps<SVGSVGElement> => {
  const { size = 24, strokeWidth = 2, absoluteStrokeWidth: _a, ...rest } = p;
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...rest,
  } as SVGProps<SVGSVGElement>;
};

/** one cycle of a wave, read as an S */
export const Logo: Icon = (p) => (
  <svg {...svg({ strokeWidth: 2.6, ...p })}>
    <path d="M17.700 7.600C16.500 5.100 8.200 4.200 6.900 7.900c-1.400 4 11.600 3.900 10.200 8.200-1.400 4.300-9.500 3-10.800.3" />
  </svg>
);
/** bass clef */
export const BassClef: Icon = (p) => (
  <svg {...svg(p)}>
    <path d="M5.500 9.200A5 5 0 0 1 10.500 5c3 0 4.700 2 4.700 4.900 0 4.300-3.700 7.300-9 9.600" />
    <circle cx="7.200" cy="9.600" r="1.300" fill="currentColor" stroke="none" />
    <path d="M19.500 7.500v.01M19.500 12v.01" strokeWidth={2.6} />
  </svg>
);
/** a line that falls or rises, as the filters are drawn on an equaliser */
export const LowPassIcon: Icon = (p) => (
  <svg {...svg(p)}>
    <path d="M3 9h9c4 0 4.500 3 6 9M3 20h18" />
  </svg>
);
export const HighPassIcon: Icon = (p) => (
  <svg {...svg(p)}>
    <path d="M21 9h-9c-4 0-4.500 3-6 9M3 20h18" />
  </svg>
);
/** three soft waves that lie over each other */
export const PadIcon: Icon = (p) => (
  <svg {...svg(p)}>
    <path d="M3 8c3-3.500 6-3.500 9 0s6 3.500 9 0M3 13c3-3.500 6-3.500 9 0s6 3.500 9 0M3 18c3-3.500 6-3.500 9 0s6 3.500 9 0" />
  </svg>
);
/** the f-hole of a violin */
export const FHole: Icon = (p) => (
  <svg {...svg(p)}>
    <path d="M16.300 6.200a1.900 1.900 0 1 0-3.500-1.100c-.3 3.600-1.300 10.200-1.700 13.800a1.900 1.900 0 1 1-3.500-1.100M9.600 12.300h5" />
  </svg>
);

export const CATEGORY_ICON: Record<InstrumentCategory, Icon> = {
  keys: Piano as Icon,
  glass: Gem as Icon,
  drums: Drum as Icon,
  bass: BassClef,
  guitar: Guitar as Icon,
  synth: AudioWaveform as Icon,
  pro: AudioLines as Icon,
  pad: PadIcon,
  strings: FHole,
  more: Music4 as Icon,
};
export const AudioIcon = Mic as Icon;
export const MidiIcon = Cable as Icon;
export type { Icon };
