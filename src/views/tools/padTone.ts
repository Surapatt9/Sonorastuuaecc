import type { PadDef } from '@/audio/instruments/kits';
import { gearDef } from '@/audio/instruments/gear';
import type { Tone } from '@/ui/tone';

/** General MIDI numbers of the drums, for kits that do not say which piece a pad is */
const BY_NOTE: [Tone, number[]][] = [
  ['drums', [24, 35, 36]],
  ['strings', [25, 37, 38, 39, 40]],
  ['glass', [26, 42, 44, 46]],
  ['bass', [41, 43, 45, 47, 48, 50]],
  ['guitar', [27, 28, 29, 49, 51, 52, 53, 55, 57, 59]],
];
/** Kick, snare, hi-hat, toms, cymbals and percussion each have a colour, the same on pads, steps and faders. */
export function padTone(p: PadDef): Tone {
  const { piece, home } = p;
  if (piece?.startsWith('kick')) return 'drums';
  if (piece?.startsWith('snare') || piece === 'sideStick') return 'strings';
  if (piece?.startsWith('hat')) return 'glass';
  if (piece?.startsWith('tom')) return 'bass';
  if (piece) return 'guitar';
  if (home) return gearDef(home.replace(/^gear:/, ''))?.group === 'cymbal' ? 'guitar' : 'synth';
  return BY_NOTE.find(([, notes]) => notes.includes(p.note))?.[0] ?? 'synth';
}
