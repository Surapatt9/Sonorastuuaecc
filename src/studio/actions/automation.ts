import { restValue, targetOf, targetsOf } from '@/audio/automation/targets';
import { simplify, sortPoints, splice } from '@/model/automation';
import { uid } from '@/model/id';
import type { NumberParam } from '@/model/params';
import type { AutoLane, AutoPoint, EffectType, Id, Track } from '@/model/types';
import { edit, findTrack, type EditOptions } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { addEffect } from './tracks';

const laneIn = (t: Track | undefined, target: string): AutoLane | undefined => t?.automation?.find((l) => l.target === target);

function editLanes(track: Id, label: string, recipe: (lanes: AutoLane[], t: Track) => AutoLane[] | void, o?: EditOptions): void {
  edit(
    label,
    (d) => {
      const t = d.tracks.find((x) => x.id === track) as Track | undefined;
      if (!t) return;
      const lanes = (t.automation ??= []);
      const next = recipe(lanes, t);
      if (next) t.automation = next;
      if (!t.automation.length) delete t.automation;
    },
    o,
  );
}

/** a new curve begins as a level line where the control stands now */
export function addLane(track: Id, target: string): void {
  const t = findTrack(track);
  if (!t || !targetOf(t, target)) return;
  const old = laneIn(t, target);
  if (!old)
    editLanes(track, 'เพิ่มเส้น Automation', (l) => {
      l.push({ id: uid(), target, enabled: true, points: [{ beat: 0, value: restValue(t, target), curve: 0 }] });
    });
  setUi({ autoTarget: target });
}
export function removeLane(track: Id, id: Id): void {
  const gone = findTrack(track)?.automation?.find((l) => l.id === id);
  editLanes(track, 'ลบเส้น Automation', (l) => l.filter((x) => x.id !== id));
  if (gone && useUi.getState().autoTarget === gone.target) setUi({ autoTarget: findTrack(track)?.automation?.[0]?.target ?? null });
}
export const toggleLane = (track: Id, id: Id): void =>
  editLanes(track, 'เปิดปิดเส้น Automation', (l) => {
    const x = l.find((k) => k.id === id);
    if (x) x.enabled = !x.enabled;
  });
export const setPoints = (track: Id, id: Id, points: AutoPoint[], label: string, merge?: string): void =>
  editLanes(
    track,
    label,
    (l) => {
      const x = l.find((k) => k.id === id);
      if (x) x.points = sortPoints(points);
    },
    { merge },
  );
/** put a recorded movement into the lane of a control, which is created if there is none */
export function spliceLane(track: Id, target: string, take: AutoPoint[], def: NumberParam, o?: EditOptions): void {
  if (!take.length) return;
  const slim = simplify(take, def);
  editLanes(
    track,
    'บันทึก Automation',
    (lanes) => {
      const l = lanes.find((x) => x.target === target);
      if (l) {
        l.points = splice(l.points, slim, def);
        l.enabled = true;
      } else lanes.push({ id: uid(), target, enabled: true, points: slim });
    },
    o,
  );
}

/** the controls people reach for first; Reverb and Delay bring their effect along if the track has none */
export const QUICK_TARGETS: { label: string; find: (t: Track) => string | null; effect?: EffectType }[] = [
  { label: 'Filter Cutoff', find: (t) => (targetOf(t, 'inst:cutoff') ? 'inst:cutoff' : null) },
  { label: 'Filter Resonance', find: (t) => (targetOf(t, 'inst:resonance') ? 'inst:resonance' : null) },
  { label: 'Volume', find: () => 'volume' },
  { label: 'LFO Rate', find: (t) => ['inst:lfo1Rate', 'inst:lfoRate'].find((x) => targetOf(t, x)) ?? null },
  { label: 'Reverb', find: (t) => effectMix(t, 'reverb'), effect: 'reverb' },
  { label: 'Delay', find: (t) => effectMix(t, 'delay'), effect: 'delay' },
  { label: 'Pitch', find: (t) => (targetOf(t, 'pitch') ? 'pitch' : null) },
];
function effectMix(t: Track, type: EffectType): string | null {
  const own = t.effects.find((e) => e.type === type);
  if (own) return `fx:${own.id}:mix`;
  const inside = t.instrument?.fx?.find((e) => e.type === type);
  const id = inside
    ? `ifx:${inside.id}:mix`
    : targetsOf(t).find((x) => x.id.startsWith('ifx:') && x.id.endsWith(':mix') && x.label.toLowerCase().startsWith(type))?.id;
  return id && targetOf(t, id) ? id : null;
}
export function addQuickLane(track: Id, q: (typeof QUICK_TARGETS)[number]): void {
  const t = findTrack(track);
  if (!t) return;
  let target = q.find(t);
  if (!target && q.effect) target = `fx:${addEffect(track, q.effect).id}:mix`;
  if (target) addLane(track, target);
}
