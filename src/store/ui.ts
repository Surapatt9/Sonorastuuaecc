import { create } from 'zustand';
import type { Clip, Id } from '@/model/types';

export type Panel = 'editor' | 'instrument' | 'effects' | 'mixer' | 'automation';
export type Tool = 'select' | 'split' | 'erase';
export type BrowserTab = 'instruments' | 'patterns' | 'samples' | 'files';
export type Dialog = null | 'settings' | 'shortcuts' | 'song' | 'find' | 'keys';

export interface ClipboardClip {
  clip: Clip;
  trackId: Id;
  trackType: string;
  row: number;
}

interface UiState {
  track: Id | null;
  clips: Id[];
  /** clip shown in the editor; follows the selection */
  editing: Id | null;
  panel: Panel | null;
  /** how drum clips are edited; everything else opens in the piano roll */
  midiView: 'piano' | 'steps';
  /** 'master' or a track id: whose effects are shown */
  effectsOf: Id | 'master' | null;
  openEffect: Id | null;
  /** curve that is shown on the timeline and in the automation editor */
  autoTarget: string | null;
  /** curves are drawn over the clips */
  showCurves: boolean;
  browser: BrowserTab | null;
  tool: Tool;
  pxPerBeat: number;
  clipboard: ClipboardClip[];
  notesClipboard: { pitch: number; start: number; duration: number; velocity: number }[];
  typing: boolean;
  octave: number;
  armed: Id[];
  monitoring: Id[];
  dialog: Dialog;
  /** time range chosen on the ruler, for export or deleting time */
  addMenu: boolean;
}

export const useUi = create<UiState>(() => ({
  track: null,
  clips: [],
  editing: null,
  panel: null,
  midiView: 'steps',
  effectsOf: null,
  openEffect: null,
  autoTarget: null,
  showCurves: true,
  browser: null,
  tool: 'select',
  pxPerBeat: 28,
  clipboard: [],
  notesClipboard: [],
  typing: false,
  octave: 4,
  armed: [],
  monitoring: [],
  dialog: null,
  addMenu: false,
}));
export const setUi = (patch: Partial<UiState>): void => useUi.setState(patch);

/** forget what belonged to the previous song */
export const resetUi = (): void =>
  setUi({
    track: null,
    clips: [],
    editing: null,
    panel: null,
    effectsOf: null,
    openEffect: null,
    autoTarget: null,
    armed: [],
    monitoring: [],
    dialog: null,
    tool: 'select',
    addMenu: false,
    pxPerBeat: 28,
  });
export function selectClips(ids: Id[], trackId?: Id): void {
  setUi({ clips: ids, ...(ids.length === 1 ? { editing: ids[0] } : {}), ...(trackId ? { track: trackId } : {}) });
}
export function openPanel(panel: Panel | null): void {
  setUi({ panel });
}
