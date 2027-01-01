import { create } from 'zustand';
import type { ClickSound } from '@/audio/engine/metronome';
import type { LatencyMode } from '@/audio/engine/engine';
import type { ClickAccent } from '@/model/click';
import type { SnapId } from '@/model/time';
import type { MusicalKey } from '@/model/types';

/** how a virtual instrument is shown and played */
export interface Faces {
  drums: 'kit' | 'pads';
  bass: 'neck' | 'keys';
  guitar: 'neck' | 'keys';
}

/** Small personal preferences, kept in Local Storage. */
export interface Settings {
  metronome: boolean;
  clickVolume: number;
  clickSound: ClickSound;
  /** sound of the first beat; 'same' only makes it higher and louder */
  clickAccent: ClickSound | 'same';
  /** clicks per beat */
  clickDivision: number;
  clickSwing: number;
  /** per beat of the bar; empty means the usual accents */
  clickAccents: ClickAccent[];
  countInBars: number;
  /** tempo while no song is open */
  freeBpm: number;
  freeBeats: number;
  freeUnit: number;
  /** key of the chord buttons while no song is open */
  freeKey: MusicalKey;
  /** semitones added to everything that is played by hand */
  transpose: number;
  /** keys on screen sound equally loud wherever they are hit */
  evenTouch: boolean;
  /** factory sounds with a star */
  favorites: string[];
  /** computer keys chosen for single drums: drum → key code */
  padKeys: Record<string, string>;
  /** pads of a MIDI device: incoming note → drum */
  padNotes: Record<string, string>;
  /** computer keys chosen for notes: semitones above the C of the octave → key code */
  noteKeys: Record<string, string>;
  /** how the computer keyboard is laid over the notes */
  keyLayout: 'row' | 'piano' | 'scale' | 'chords';
  faces: Faces;
  /** instruments that are recorded from outside instead of being played on the screen */
  ownTake: string[];
  /** px of a white key; 0 leaves it to the width of the keyboard */
  keySize: number;
  /** what a touch on the neck of the guitar does */
  guitarMode: 'single' | 'chord' | 'strum';
  /** note names on the neck: those of the key, all, or none */
  neckNames: 'key' | 'all' | 'off';
  /** frets that are in view; 0 is as many as fit */
  neckFrets: number;
  /** a finger that moves along a string slides instead of plucking again */
  slide: boolean;
  /** ms from the first to the last string of a strum */
  strumSpread: number;
  /** beats that every played note lasts; 0 is as long as the key is down */
  noteLength: number;
  /** MIDI device that gets what is played by hand; empty is none */
  midiThru: string;
  midiThruChannel: number;
  /** ms, added to the measured latency when recordings are placed */
  latencyOffset: number;
  latencyMode: LatencyMode;
  /** samples per block; 0 follows `latencyMode` */
  bufferSize: number;
  /** playing an instrument records its notes, or its sound after the effects */
  instrumentRecord: 'midi' | 'audio';
  /** hear an instrument while its sound is recorded */
  monitorInstruments: boolean;
  /** dB, how loud one hears oneself through the microphone; the recording does not change with it */
  monitorLevel: number;
  /** what the tuner listens to: a range by its name, or `own` with the two ends below, in Hz */
  tunerRange: string;
  tunerLow: number;
  tunerHigh: number;
  /** Hz of A4 */
  tunerPitch: number;
  tunerDevice: string;
  inputProcessing: boolean;
  inputDevice: string;
  inputDeviceLabel: string;
  autoStop: boolean;
  returnOnStop: boolean;
  follow: boolean;
  snap: SnapId;
  previewNotes: boolean;
  typingVelocity: number;
  recordQuantize: SnapId;
  trackSize: 'compact' | 'normal' | 'large';
  /** height of the lower panel; 0 follows the window */
  panelHeight: number;
  artist: string;
  seenTour: boolean;
  /** parts of the page whose further controls stay in view */
  open: string[];
}
const DEFAULTS: Settings = {
  metronome: false,
  clickVolume: 0.7,
  clickSound: 'wood',
  clickAccent: 'same',
  clickDivision: 1,
  clickSwing: 0,
  clickAccents: [],
  countInBars: 1,
  freeBpm: 120,
  freeBeats: 4,
  freeUnit: 4,
  freeKey: { tonic: 0, mode: 'major' },
  transpose: 0,
  evenTouch: false,
  favorites: [],
  padKeys: {},
  padNotes: {},
  noteKeys: {},
  keyLayout: 'row',
  faces: { drums: 'kit', bass: 'neck', guitar: 'neck' },
  ownTake: [],
  keySize: 0,
  guitarMode: 'single',
  neckNames: 'key',
  neckFrets: 0,
  slide: true,
  strumSpread: 60,
  noteLength: 0,
  midiThru: '',
  midiThruChannel: 1,
  latencyOffset: 0,
  latencyMode: 'interactive',
  bufferSize: 0,
  instrumentRecord: 'midi',
  monitorInstruments: true,
  monitorLevel: 0,
  tunerRange: 'all',
  tunerLow: 80,
  tunerHigh: 640,
  tunerPitch: 440,
  tunerDevice: '',
  inputProcessing: false,
  inputDevice: '',
  inputDeviceLabel: '',
  autoStop: true,
  returnOnStop: false,
  follow: true,
  snap: '1/16',
  previewNotes: true,
  typingVelocity: 100,
  recordQuantize: 'off',
  trackSize: 'normal',
  panelHeight: 0,
  artist: '',
  seenTour: false,
  open: [],
};
const KEY = 'sonora.settings';

function read(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    const out = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS) as (keyof Settings)[])
      if (typeof raw[k] === typeof DEFAULTS[k]) (out as Record<string, unknown>)[k] = raw[k];
    return out;
  } catch {
    return DEFAULTS;
  }
}
export const useSettings = create<Settings>(() => (typeof window === 'undefined' ? DEFAULTS : read()));
export function setSettings(patch: Partial<Settings>): void {
  useSettings.setState(patch);
  try {
    localStorage.setItem(KEY, JSON.stringify(useSettings.getState()));
  } catch {
    /* private window: applies until the page closes */
  }
}
