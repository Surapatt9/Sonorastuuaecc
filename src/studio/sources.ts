import { current, isDraft, produce, type Draft } from 'immer';
import { useMemo } from 'react';
import { create } from 'zustand';
import type { Target } from '@/audio/engine/performer';
import { familyOf } from '@/audio/instruments/keyboardLibrary';
import { DRUM_SETS, getPreset, instrumentFromPreset, resolveFx, resolveParams, type InstrumentPreset } from '@/audio/instruments/presets';
import { DEFAULT_ARP } from '@/model/userPresets';
import { DEFAULT_PAD } from '@/model/chords';
import type { ArpState, EffectInstance, Id, InstrumentState, PadPlay, PadStack, PadState, Params, Project, Track } from '@/model/types';
import { edit, endGesture, useProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { exchanged, kept, paced, setInstrument } from './actions/tracks';
import { engineNow, getEngine, playSound } from './engine';

/** The virtual instruments, and the track of the song each one plays. */
export type SourceKind = 'keys' | 'glass' | 'synth' | 'drums' | 'bass' | 'guitar' | 'pad';

/** One instrument with everything a panel can do to it, no matter whether it belongs to a track or is only being tried. */
export interface Source {
  track: Track | null;
  state: InstrumentState;
  preset: InstrumentPreset;
  /** name of the sound: the user's own preset, or the factory one */
  name: string;
  params: Params;
  fx: readonly EffectInstance[];
  arp: ArpState;
  /** how a pad accompanies the song */
  play: PadPlay;
  stack: PadStack;
  to: Target;
  pick(presetId: string): void;
  /** replace the whole sound, e.g. with a preset of the user */
  load(s: InstrumentState, label?: string): void;
  set(patch: Params): void;
  setPad(note: number, patch: Partial<PadState>): void;
  /** put a cymbal or percussion on the set, or take it away */
  setGear(label: string, gear: Record<string, boolean>): void;
  setFx(label: string, recipe: (fx: EffectInstance[]) => void, merge?: string): void;
  setArp(patch: Partial<ArpState>): void;
  setPlay(label: string, patch: Partial<PadPlay>, merge?: string): void;
  setStack(label: string, stack: PadStack, merge?: string): void;
  /** a drag is over: the next change is a new step of undo */
  end(): void;
}
type Change = (label: string, recipe: (s: Draft<InstrumentState>) => void, merge?: string) => void;

export function makeSource(
  track: Track | null,
  state: InstrumentState,
  to: Target,
  change: Change,
  pick: (id: string) => void,
  load: (s: InstrumentState, label?: string) => void,
): Source {
  const preset = getPreset(state.presetId);
  return {
    track,
    state,
    preset,
    name: state.label ?? preset.name,
    params: resolveParams(state),
    fx: resolveFx(state),
    arp: { ...DEFAULT_ARP, ...state.arp },
    play: { ...DEFAULT_PAD, ...state.pad },
    stack: state.stack ?? { on: false, layers: [] },
    to,
    pick,
    load,
    set: (patch) => change('ปรับเครื่องดนตรี', (s) => void Object.assign(s.params, patch), `inst.${Object.keys(patch).join()}`),
    setPad: (note, patch) =>
      change(
        'ปรับแผ่นกลอง',
        (s) => {
          s.pads ??= {};
          s.pads[note] = { ...s.pads[note], ...patch };
        },
        `pad${note}.${Object.keys(patch)[0]}`,
      ),
    setGear: (label, gear) =>
      change(label, (s) => {
        if (Object.keys(gear).length) s.gear = gear;
        else delete s.gear;
      }),
    setFx: (label, recipe, merge) =>
      change(
        label,
        (s) => {
          s.fx ??= resolveFx(state).map((e) => ({ ...e, params: { ...e.params } }));
          recipe(s.fx);
        },
        merge,
      ),
    setArp: (patch) =>
      change(
        'ปรับ Arpeggiator',
        (s) => {
          s.arp = { ...DEFAULT_ARP, ...s.arp, ...patch };
        },
        `arp.${Object.keys(patch)[0]}`,
      ),
    setPlay: (label, patch, merge) =>
      change(
        label,
        (s) => {
          s.pad = { ...DEFAULT_PAD, ...s.pad, ...patch };
          if (patch.mode) Object.assign(s, paced(structuredClone(plain(s))));
        },
        merge,
      ),
    setStack: (label, stack, merge) => change(label, (s) => void (s.stack = stack), merge),
    end: endGesture,
  };
}

const plain = (s: InstrumentState | Draft<InstrumentState>): InstrumentState => (isDraft(s) ? current(s) : s) as InstrumentState;
/** a saved sound, played the way the pad plays now */
function loaded(s: InstrumentState, old?: InstrumentState): InstrumentState {
  const next = structuredClone(s);
  if (!old?.pad || getPreset(s.presetId).category !== 'pad') return next;
  // the sound in hand under another name or reset: its envelope is what it is
  return next.pad ? next : paced({ ...next, ...kept({ ...next, pad: structuredClone(old.pad) }, s.presetId) }, true);
}
export const trackSource = (t: Track): Source => {
  const change: Change = (label, recipe, merge) => {
    edit(
      label,
      (d) => {
        const x = d.tracks.find((k) => k.id === t.id);
        if (x?.instrument) recipe(x.instrument);
      },
      { merge: merge && `${t.id}.${merge}` },
    );
  };
  return makeSource(
    t,
    t.instrument!,
    { track: t.id },
    change,
    (id) => setInstrument(t.id, id),
    (s, label) =>
      edit(label ?? 'เปลี่ยนเสียง', (d) => {
        const x = d.tracks.find((k) => k.id === t.id);
        if (x) x.instrument = loaded(s, x.instrument && plain(x.instrument));
      }),
  );
};

/* ---- sounds that are played without a track; they are remembered between visits ---- */

type Free = Record<SourceKind, InstrumentState>;
const KEY = 'sonora.tools';
const START: Record<SourceKind, string> = {
  keys: 'grand-piano',
  glass: 'crystal-keys',
  synth: 'pro-supersaw',
  drums: DRUM_SETS[0],
  bass: 'finger-bass',
  guitar: 'steel-guitar',
  pad: 'pad-warm-cloud',
};
const first = (k: SourceKind): InstrumentState => instrumentFromPreset(START[k]);
function read(): Free {
  const out = Object.fromEntries((Object.keys(START) as SourceKind[]).map((k) => [k, first(k)])) as Free;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Free>;
    for (const k of Object.keys(out) as SourceKind[]) {
      const s = raw[k];
      if (s && typeof s.presetId === 'string' && s.params && typeof s.params === 'object' && plays(k, s.presetId)) out[k] = s;
    }
  } catch {
    /* nothing remembered */
  }
  return out;
}
/** the virtual instrument a sound belongs to */
export const kindOf = (presetId: string): SourceKind => {
  const { engine, category } = getPreset(presetId);
  if (engine === 'drum') return 'drums';
  if (category === 'pad') return 'pad';
  if (engine === 'pro' && category === 'pro') return 'synth';
  return category === 'glass' || category === 'bass' || category === 'guitar' ? category : 'keys';
};
/**
 * Can this virtual instrument play that sound? The keyboard plays its library and everything else that has pitches and
 * no panel of its own; the synth opens every sound that is made by it, also those of the keyboard.
 */
export function plays(kind: SourceKind, presetId: string): boolean {
  const k = kindOf(presetId);
  if (kind === 'synth') return getPreset(presetId).engine === 'pro';
  return k === kind || (kind === 'keys' && k !== 'drums' && k !== 'pad' && (k !== 'synth' || !!familyOf(presetId)));
}
export const useFree = create<Free>(() => (typeof window === 'undefined' ? ({} as Free) : read()));
let timer: ReturnType<typeof setTimeout> | undefined;
function keepFree(): void {
  if (!timer) return;
  clearTimeout(timer);
  timer = undefined;
  try {
    localStorage.setItem(KEY, JSON.stringify(useFree.getState()));
  } catch {
    /* private window */
  }
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', keepFree);
function setFree(kind: SourceKind, s: InstrumentState): void {
  useFree.setState({ [kind]: s });
  clearTimeout(timer);
  timer = setTimeout(keepFree, 400);
  // the instrument is told at once, so that a knob is heard while a note rings
  const e = engineNow();
  if (!e) return;
  if (focused === kind) playSound(s, true);
  else e.preview.instrument(s);
}
const freeSource = (kind: SourceKind, state: InstrumentState): Source =>
  makeSource(
    null,
    state,
    { sound: state },
    (_label, recipe) => setFree(kind, produce(useFree.getState()[kind], recipe)),
    // the arpeggiator belongs to the player: trying another sound keeps it running
    (id) => setFree(kind, exchanged(state, id)),
    (s) => setFree(kind, loaded(s, state)),
  );

/* ---- which one a tool shows ---- */

/** opens a sound of the keyboard library in the synth; false if a track of the song is in the way */
export function intoSynth(src: Source): boolean {
  if (src.track) {
    setUi({ track: src.track.id, effectsOf: src.track.id });
    return true;
  }
  if (trackFor('synth', useProject.getState().project, useUi.getState().track)) return false;
  setFree('synth', structuredClone(src.state));
  return true;
}

const own = (t: Track): boolean => !!t.instrument && (t.type !== 'midi' || !t.midiOut || t.midiOut.type === 'internal');
export const fitsKind = (kind: SourceKind, t: Track | undefined): t is Track => !!t && own(t) && plays(kind, t.instrument!.presetId);

const last: Partial<Record<SourceKind, Id>> = {};
/** the selected track if it fits, else the one that was used last, else the first obvious one */
export function trackFor(kind: SourceKind, p: Project | null, selected: Id | null): Track | null {
  if (!p) return null;
  const find = (id: Id | null | undefined): Track | undefined => p.tracks.find((t) => t.id === id);
  const now = find(selected);
  if (fitsKind(kind, now)) {
    last[kind] = now.id;
    return now;
  }
  const old = find(last[kind]);
  if (fitsKind(kind, old)) return old;
  const obvious = { keys: 'keys', synth: 'pro' }[kind as string];
  return p.tracks.find((t) => fitsKind(kind, t) && (!obvious || getPreset(t.instrument!.presetId).category === obvious)) ?? null;
}
export function useSource(kind: SourceKind): Source {
  const project = useProject((s) => s.project);
  const selected = useUi((s) => s.track);
  const free = useFree((s) => s[kind]);
  const track = trackFor(kind, project, selected);
  return useMemo(() => (track ? trackSource(track) : freeSource(kind, free)), [track, kind, free]);
}
export const tracksOf = (kind: SourceKind, p: Project | null): Track[] => p?.tracks.filter((t) => fitsKind(kind, t)) ?? [];

/** what an instrument is now, for everything that is not a component */
export const sourceOf = (kind: SourceKind): Source => {
  const t = trackFor(kind, useProject.getState().project, useUi.getState().track);
  return t ? trackSource(t) : freeSource(kind, useFree.getState()[kind]);
};

let focused: SourceKind | null = null;
/** the computer keyboard, MIDI devices and the record button follow the tool that was touched last */
export function focusSource(kind: SourceKind): void {
  const t = trackFor(kind, useProject.getState().project, useUi.getState().track);
  if (t) {
    focused = null;
    if (useUi.getState().track !== t.id) setUi({ track: t.id, effectsOf: t.id });
    const e = engineNow();
    if (e?.target && 'sound' in e.target) playSound(null);
    return;
  }
  focused = kind;
  void getEngine()
    .then(() => {
      if (focused === kind) playSound(useFree.getState()[kind]);
    })
    .catch(() => {});
}
/** the instrument that a MIDI device plays right now, with everything that can be done to it */
export function sourceInFocus(): Source | null {
  if (focused) return freeSource(focused, useFree.getState()[focused]);
  const { track } = useUi.getState();
  const t = useProject.getState().project?.tracks.find((x) => x.id === track);
  return t && own(t) ? trackSource(t) : null;
}
/** back to the selected track */
export function dropFocus(): void {
  if (!focused) return;
  focused = null;
  playSound(null);
}
