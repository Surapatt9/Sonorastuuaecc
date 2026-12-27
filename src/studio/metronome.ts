import { useSyncExternalStore } from 'react';
import { isClickSound } from '@/audio/engine/metronome';
import { countAt } from '@/model/click';
import type { MetronomeSetup } from '@/model/songs';
import { clamp } from '@/model/time';
import { MAX_BPM, MIN_BPM, type TimeSignature } from '@/model/types';
import { getProject, useProject } from '@/store/project';
import { setSettings, useSettings } from '@/store/settings';
import { setBpm, setTimeSignature } from './actions/project';
import { engineNow, getEngine, useEngine } from './engine';

/** tempo and time signature: those of the open song, or the metronome's own while there is none */
export function useTempo(): { bpm: number; ts: TimeSignature; song: boolean } {
  const p = useProject((s) => s.project);
  const s = useSettings();
  return p
    ? { bpm: p.bpm, ts: p.timeSignature, song: true }
    : { bpm: s.freeBpm, ts: { beats: s.freeBeats, unit: s.freeUnit }, song: false };
}
export const tempoNow = (): { bpm: number; ts: TimeSignature } => {
  const p = getProject();
  const s = useSettings.getState();
  return p ? { bpm: p.bpm, ts: p.timeSignature } : { bpm: s.freeBpm, ts: { beats: s.freeBeats, unit: s.freeUnit } };
};
export function changeBpm(bpm: number): void {
  if (!Number.isFinite(bpm)) return;
  if (getProject()) setBpm(bpm);
  else setSettings({ freeBpm: Math.round(clamp(bpm, MIN_BPM, MAX_BPM) * 100) / 100 });
}
export function changeTimeSignature(ts: TimeSignature): void {
  if (getProject()) setTimeSignature(ts);
  else setSettings({ freeBeats: ts.beats, freeUnit: ts.unit });
}

/** the click on its own; while the song runs, the same button switches the click inside the song */
export async function toggleClick(): Promise<void> {
  const e = await getEngine();
  await e.resume();
  if (e.transport.rolling) {
    setSettings({ metronome: !useSettings.getState().metronome });
    return;
  }
  // the same switch counts for the song: whoever plays to a click wants to hear it in the recording too
  const on = !e.click.running;
  if (on) {
    const { bpm, ts } = tempoNow();
    e.click.start(bpm, ts);
  } else e.click.stop();
  setSettings({ metronome: on });
}
const subscribe = (l: () => void): (() => void) => {
  let off: (() => void)[] = [];
  const bind = (): void => {
    off.forEach((f) => f());
    const e = engineNow();
    off = e ? [e.click.on(l), e.transport.on(l)] : [];
  };
  bind();
  const un = useEngine.subscribe(() => {
    bind();
    l();
  });
  return () => {
    off.forEach((f) => f());
    un();
  };
};
/** is a click to be heard right now? */
export function useClicking(): boolean {
  const on = useSettings((s) => s.metronome);
  const mode = useSyncExternalStore(
    subscribe,
    () => {
      const e = engineNow();
      return !e ? '' : e.click.running ? 'free' : e.transport.state;
    },
    () => '',
  );
  return mode === 'free' || mode === 'counting' || ((mode === 'playing' || mode === 'recording') && on);
}
/** what the display shows: which beat of which bar, and how far into it; null while nothing moves */
export function clickPosition(): { bar: number; index: number; phase: number; counting: boolean } | null {
  const e = engineNow();
  if (!e) return null;
  const { ts, bpm } = tempoNow();
  if (e.click.running) return { ...countAt(e.click.position(), ts), counting: false };
  const t = e.transport;
  if (t.state === 'counting') {
    // bars before the song: count up to its start
    const lead = ((t.startTime - t.audibleNow()) * bpm) / 60;
    const bars = Math.max(1, useSettings.getState().countInBars);
    const len = (bars * ts.beats * 4) / ts.unit;
    return { ...countAt((t.startBeat % ((ts.beats * 4) / ts.unit)) + Math.max(0, len - lead), ts), counting: true };
  }
  return t.rolling ? { ...countAt(t.position(), ts), counting: false } : null;
}

/* ---- the whole set-up, for songs and presets ---- */

export function metronomeSetup(): MetronomeSetup {
  const s = useSettings.getState();
  return {
    sound: s.clickSound,
    accentSound: s.clickAccent,
    volume: s.clickVolume,
    subdivision: s.clickDivision,
    swing: s.clickSwing,
    accents: [...s.clickAccents],
    countInBars: s.countInBars,
  };
}
export function applyMetronome(m: MetronomeSetup): void {
  setSettings({
    clickSound: isClickSound(m.sound) ? m.sound : 'wood',
    clickAccent: isClickSound(m.accentSound) ? m.accentSound : 'same',
    clickVolume: clamp(m.volume, 0, 1),
    clickDivision: clamp(Math.round(m.subdivision), 1, 4),
    clickSwing: clamp(m.swing, 0, 100),
    clickAccents: [...m.accents],
    countInBars: clamp(Math.round(m.countInBars), 0, 4),
  });
}
