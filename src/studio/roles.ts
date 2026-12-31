import { getPreset } from '@/audio/instruments/presets';
import type { InstrumentCategory } from '@/audio/instruments/presets';
import type { Track } from '@/model/types';

const NAMES: Record<InstrumentCategory, string> = {
  keys: 'Keyboard Track',
  glass: 'Glass Keys Track',
  drums: 'Drum Track',
  bass: 'Bass Track',
  guitar: 'Guitar Track',
  synth: 'Synth Track',
  pro: 'Synth Track',
  pad: 'Pad Track',
  strings: 'Strings Track',
  more: 'Instrument Track',
};
/** what kind of track this is; it follows the instrument that is on it */
export const roleOf = (t: Pick<Track, 'type' | 'instrument'>): string =>
  t.type === 'audio' ? 'Audio Track' : t.type === 'midi' ? 'MIDI Track' : NAMES[getPreset(t.instrument?.presetId ?? '').category];
