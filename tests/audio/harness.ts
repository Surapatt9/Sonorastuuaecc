// Exposes the audio engine to headless-browser checks. Bundled by the test scripts, never shipped with the app.
import { PADS, PAD_LIBRARY, PAD_SOUNDS } from '@/audio/instruments/padPresets';
import { Performer } from '@/audio/engine/performer';
import { Envelope } from '@/audio/instruments/envelope';
import { createInstrument } from '@/audio/instruments/create';
import {
  DRUM_SETS,
  ENGINE_PARAMS,
  KEYBOARD_SOUNDS,
  PRESETS,
  instrumentFromPreset,
  getPreset,
  presetTrim,
  resolveFx,
} from '@/audio/instruments/presets';
import { GEAR, gearPad } from '@/audio/instruments/gear';
import { KEYBOARD_LIBRARY } from '@/audio/instruments/keyboardLibrary';
import { controlTarget, KEY_CONTROLS } from '@/audio/instruments/keyControls';
import { KITS } from '@/audio/instruments/kits';
import { sampleState } from '@/audio/instruments/sampleBank';
import { setRoom, sharedKeys } from '@/audio/instruments/shared';
import { EffectChain } from '@/audio/engine/chain';
import { MixGraph } from '@/audio/engine/graph';
import { InstrumentUnit } from '@/audio/engine/unit';
import { EFFECTS, createEffect } from '@/audio/effects/defs';
import { PAD_FX } from '@/audio/effects/slots';
import { Arpeggiator } from '@/audio/engine/arpeggiator';
import { CLICK_SOUNDS, FreeClick, Metronome } from '@/audio/engine/metronome';
import { openDeviceStorage } from '@/storage/idb';
import { createSetlist, createSong } from '@/model/songs';
import { createEffectNode } from '@/audio/effects/nodes';
import { loadWorklet } from '@/audio/worklets/load';
import { Fft } from '@/audio/dsp/fft';
import { measureLoudness } from '@/audio/dsp/loudness';
import { renderProject } from '@/audio/render/renderProject';
import { encode } from '@/audio/render/encodeClient';
import { encodeAudio } from '@/audio/render/encode';
import { createProject, createTrack } from '@/model/project';
import { uid } from '@/model/id';
import { demoSong, STARTERS } from '@/library/starters';
import { MASTER_PRESETS, PRESET_ORDER } from '@/audio/master/presets';
import { MasterBench, sides } from '@/audio/master/bench';
import { MasterChain, openChain } from '@/audio/master/chain';
import { MasterNode } from '@/audio/master/node';
import { MasterPlayer } from '@/audio/master/player';
import { resolve } from '@/audio/master/resolve';
import { analyze } from '@/audio/master/analyze';
import { defaultSettings, newMastering } from '@/model/mastering';
import { TunerEar } from '@/audio/tuner/ear';
import { hzToNote } from '@/audio/dsp/tuning';
import { rangeOf, TUNER_RANGES } from '@/model/tuning';

const api = {
  PAD_LIBRARY,
  PADS,
  PAD_FX,
  PAD_SOUNDS,
  Performer,
  Arpeggiator,
  CLICK_SOUNDS,
  FreeClick,
  Metronome,
  openDeviceStorage,
  createSetlist,
  createSong,
  createInstrument,
  Envelope,
  PRESETS,
  ENGINE_PARAMS,
  instrumentFromPreset,
  getPreset,
  presetTrim,
  resolveFx,
  KEYBOARD_SOUNDS,
  KEYBOARD_LIBRARY,
  KEY_CONTROLS,
  controlTarget,
  DRUM_SETS,
  sampleState,
  setRoom,
  sharedKeys,
  EffectChain,
  InstrumentUnit,
  KITS,
  GEAR,
  gearPad,
  EFFECTS,
  createEffect,
  createEffectNode,
  loadWorklet,
  measureLoudness,
  Fft,
  renderProject,
  encode,
  encodeAudio,
  createProject,
  createTrack,
  uid,
  demoSong,
  STARTERS,
  MASTER_PRESETS,
  PRESET_ORDER,
  MasterBench,
  sides,
  MasterChain,
  openChain,
  MasterNode,
  MasterPlayer,
  resolve,
  analyze,
  defaultSettings,
  newMastering,
  MixGraph,
  TunerEar,
  hzToNote,
  rangeOf,
  TUNER_RANGES,
};
export type Harness = typeof api;
(globalThis as unknown as { H: Harness }).H = api;
