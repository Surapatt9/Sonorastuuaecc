import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { restValue, targetOf } from '@/audio/automation/targets';
import { addMove, valueAt } from '@/model/automation';
import type { NumberParam } from '@/model/params';
import type { AutoLane, AutoPoint, Id, Track } from '@/model/types';
import { findTrack } from '@/store/project';
import { onFrame } from '@/ui/frame';
import { spliceLane } from './actions/automation';
import { engineNow, useEngine } from './engine';

/** Hands on the controls while the song runs. */
export const useAutomation = create<{ write: boolean }>(() => ({ write: false }));
export const toggleWrite = (): void => useAutomation.setState((s) => ({ write: !s.write }));

/** is a movement of a control being written into a curve at this moment? */
export function isWriting(): boolean {
  const s = engineNow()?.transport.state;
  return useAutomation.getState().write && (s === 'playing' || s === 'recording');
}

interface Hand {
  track: Id;
  target: string;
  def: NumberParam;
  points: AutoPoint[];
  value: number;
}
const hands = new Map<string, Hand>();
const keyOf = (track: Id, target: string): string => `${track}|${target}`;
export const activeLane = (t: Track | undefined, target: string): AutoLane | undefined =>
  t?.automation?.find((l) => l.target === target && l.enabled && l.points.length > 0);

/**
 * A control was moved. Returns true when the movement goes into a curve instead of the song's settings, which is the
 * case while writing. Otherwise the control takes precedence over its curve until playback starts again.
 */
export function moveControl(track: Id, target: string, value: number): boolean {
  const e = engineNow();
  const t = findTrack(track);
  const def = t && targetOf(t, target)?.def;
  if (!e || !t || !def) return false;
  const key = keyOf(track, target);
  const { transport: tr, sequencer } = e;
  const running = tr.state === 'playing' || tr.state === 'recording';
  if (!useAutomation.getState().write || !running) {
    if (activeLane(t, target)) sequencer.held.add(key);
    return false;
  }
  const v = Math.min(def.max, Math.max(def.min, value));
  const beat = tr.position();
  let h = hands.get(key);
  if (h && h.points.length && beat < h.points[h.points.length - 1].beat - 0.05) {
    // the loop came round
    spliceLane(track, target, h.points, def);
    h.points = [];
  }
  if (!h) {
    h = { track, target, def, points: [], value: valueNow(t, target) };
    hands.set(key, h);
    sequencer.held.add(key);
  }
  addMove(h.points, beat, v, h.value);
  h.value = v;
  e.graph.channel(track)?.automate(target, v, e.ctx.currentTime, true);
  return true;
}
/** the hand let go: keep what it did */
export function releaseControl(): void {
  for (const [key, h] of hands) {
    hands.delete(key);
    spliceLane(h.track, h.target, h.points, h.def);
    engineNow()?.sequencer.release(h.track, h.target, findTrack(h.track)?.automation?.find((l) => l.target === h.target)?.id);
  }
}
useEngine.subscribe((s, prev) => {
  if (s.engine && s.engine !== prev.engine) {
    const { transport } = s.engine;
    transport.on(() => {
      if (!transport.rolling && hands.size) releaseControl();
    });
  }
});

/** where a control stands at this moment of the song */
export function valueNow(t: Track, target: string): number {
  const key = keyOf(t.id, target);
  const h = hands.get(key);
  if (h) return h.value;
  const e = engineNow();
  const lane = activeLane(t, target);
  const def = lane && targetOf(t, target)?.def;
  if (!lane || !def || e?.sequencer.held.has(key)) return restValue(t, target);
  return valueAt(lane.points, e?.transport.position() ?? 0, def);
}
/** the same for a component: null while no curve is involved, so that the caller shows its own value */
export function useCurveValue(t: Track | undefined, target: string | null): number | null {
  const lane = target ? activeLane(t, target) : undefined;
  const write = useAutomation((s) => s.write);
  const [v, set] = useState<number | null>(null);
  const on = !!t && !!target && (!!lane || write);
  useEffect(() => {
    if (!on) return;
    return onFrame(() => {
      const own = !!lane || hands.has(keyOf(t.id, target));
      set(own ? Number(valueNow(t, target).toPrecision(4)) : null);
    });
  }, [on, t, target, lane]);
  return on ? v : null;
}
