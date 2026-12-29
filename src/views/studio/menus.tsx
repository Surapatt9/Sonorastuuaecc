import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  ClipboardPaste,
  Combine,
  Copy,
  CopyPlus,
  Flag,
  FoldHorizontal,
  Keyboard,
  Palette,
  PencilLine,
  Repeat,
  Scissors,
  SlidersHorizontal,
  Trash2,
  UnfoldHorizontal,
  VolumeX,
  Waypoints,
} from 'lucide-react';
import { CATEGORIES, presetsIn } from '@/audio/instruments/presets';
import { barLength, snapFloor } from '@/model/time';
import { TRACK_COLORS, type Id, type Track } from '@/model/types';
import { clearMute, clearSolo, duplicateTrack, moveTrack, removeTrack, setInstrument, setTrack } from '@/studio/actions/tracks';
import {
  copyClips,
  deleteClips,
  deleteTime,
  duplicateClips,
  flattenLoop,
  insertTime,
  mergeClips,
  pasteClips,
  splitAt,
  toggleLoop,
  toggleMuteClips,
} from '@/studio/actions/clips';
import { addMarker, setLoop } from '@/studio/actions/project';
import { bounceTrack } from '@/studio/bounce';
import { cutClips, MOD, splitHere } from '@/studio/keys';
import { fitsPreset } from '@/studio/insert';
import { findClip, findTrack, getProject } from '@/store/project';
import { openPanel, setUi, useUi } from '@/store/ui';
import type { MenuEntry } from '@/ui/Menu';
import { CATEGORY_ICON } from '@/ui/icons';

const I = 15;
export function presetItems(t: Track): MenuEntry[] {
  return CATEGORIES.map((c): MenuEntry => {
    const list = presetsIn(c.id).filter((p) => fitsPreset(t, p.id));
    if (!list.length) return null;
    const Icon = CATEGORY_ICON[c.id];
    return {
      label: c.label,
      icon: <Icon size={I} data-tone={c.id} className="text-accent" />,
      items: list.map((p) => ({ label: p.name, checked: t.instrument?.presetId === p.id, run: () => setInstrument(t.id, p.id) })),
    };
  });
}

export function trackMenu(id: Id, rename: () => void): MenuEntry[] {
  const t = findTrack(id);
  const p = getProject();
  if (!t || !p) return [];
  const i = p.tracks.indexOf(t);
  return [
    { label: 'เปลี่ยนชื่อ', icon: <PencilLine size={I} />, run: rename },
    {
      label: 'สีแทร็ก',
      icon: <Palette size={I} />,
      items: [{ swatches: TRACK_COLORS, value: t.color, pick: (color) => setTrack(id, { color }) }],
    },
    t.instrument && {
      label: 'เปลี่ยนเสียง',
      icon: <Keyboard size={I} />,
      items:
        t.type === 'drum'
          ? presetsIn('drums').map((x) => ({ label: x.name, checked: t.instrument!.presetId === x.id, run: () => setInstrument(id, x.id) }))
          : presetItems(t),
    },
    {
      label: 'เอฟเฟกต์',
      icon: <SlidersHorizontal size={I} />,
      run: () => {
        setUi({ track: id, effectsOf: id });
        openPanel('effects');
      },
    },
    'sep',
    { label: 'ทำสำเนาแทร็ก', icon: <CopyPlus size={I} />, run: () => duplicateTrack(id) },
    { label: 'ย้ายขึ้น', icon: <ArrowUp size={I} />, disabled: i === 0, run: () => moveTrack(id, i - 1) },
    { label: 'ย้ายลง', icon: <ArrowDown size={I} />, disabled: i === p.tracks.length - 1, run: () => moveTrack(id, i + 1) },
    { label: 'แปลงเป็นแทร็กเสียง', icon: <AudioLines size={I} />, disabled: t.type === 'midi', run: () => void bounceTrack(id) },
    p.tracks.some((x) => x.solo) && { label: 'ยกเลิก Solo ทั้งหมด', run: clearSolo },
    p.tracks.some((x) => x.mute) && { label: 'ยกเลิก Mute ทั้งหมด', run: clearMute },
    'sep',
    { label: 'ลบแทร็ก', icon: <Trash2 size={I} />, danger: true, run: () => removeTrack(id) },
  ];
}

/** right-click on clips; works on the whole selection */
export function clipMenu(rename: (id: Id) => void): MenuEntry[] {
  const { clips } = useUi.getState();
  const found = clips.map(findClip).filter((x): x is NonNullable<typeof x> => !!x);
  if (!found.length) return [];
  const one = found.length === 1 ? found[0] : null;
  const midi = found.every((f) => f.clip.kind === 'midi');
  const sameTrack = new Set(found.map((f) => f.track.id)).size < found.length;
  return [
    {
      label: 'เปิดใน Editor',
      icon: <PencilLine size={I} />,
      keys: '1',
      disabled: !one,
      run: () => {
        setUi({ editing: clips[0] });
        openPanel('editor');
      },
    },
    { label: 'เปลี่ยนชื่อคลิป', disabled: !one, run: () => rename(clips[0]) },
    'sep',
    { label: 'ตัด', icon: <Scissors size={I} />, keys: `${MOD} X`, run: cutClips },
    { label: 'คัดลอก', icon: <Copy size={I} />, keys: `${MOD} C`, run: () => copyClips(clips) },
    { label: 'ทำซ้ำต่อท้าย', icon: <CopyPlus size={I} />, keys: `${MOD} D`, run: () => duplicateClips(clips) },
    { label: 'แบ่งคลิปที่ตำแหน่งเล่น', icon: <Waypoints size={I} />, keys: 'S', run: splitHere },
    midi && sameTrack && { label: 'รวมเป็นคลิปเดียว', icon: <Combine size={I} />, run: () => mergeClips(clips) },
    'sep',
    { label: found.every((f) => f.clip.loop) ? 'เลิกวนซ้ำ' : 'วนซ้ำคลิป', icon: <Repeat size={I} />, keys: 'G', run: () => toggleLoop(clips) },
    one?.clip.kind === 'midi' && one.clip.loop && { label: 'แยกลูปเป็นโน้ตจริง', run: () => flattenLoop(one.clip.id) },
    {
      label: found.every((f) => f.clip.muted) ? 'เปิดเสียงคลิป' : 'ปิดเสียงคลิป',
      icon: <VolumeX size={I} />,
      keys: 'N',
      run: () => toggleMuteClips(clips),
    },
    'sep',
    {
      label: found.length > 1 ? `ลบ ${found.length} คลิป` : 'ลบคลิป',
      icon: <Trash2 size={I} />,
      keys: 'Del',
      danger: true,
      run: () => deleteClips(clips),
    },
  ];
}

export function laneMenu(beat: number, trackId: Id | null): MenuEntry[] {
  const p = getProject();
  if (!p) return [];
  const bar = barLength(p.timeSignature);
  const at = snapFloor(beat, bar);
  return [
    {
      label: 'วาง',
      icon: <ClipboardPaste size={I} />,
      keys: `${MOD} V`,
      disabled: !useUi.getState().clipboard.length,
      run: () => {
        if (trackId) setUi({ track: trackId });
        pasteClips(at);
      },
    },
    {
      label: 'ตัดทุกแทร็กตรงนี้',
      icon: <Scissors size={I} />,
      run: () =>
        splitAt(
          p.tracks.flatMap((t) => t.clips.map((c) => c.id)),
          Math.round(beat * 4) / 4,
        ),
    },
    'sep',
    ...timeItems(at),
  ];
}
export function timeItems(at: number): MenuEntry[] {
  const p = getProject()!;
  const bar = barLength(p.timeSignature);
  const { loop } = p;
  return [
    { label: 'ปักหมุดตรงนี้', icon: <Flag size={I} />, run: () => addMarker(at, `ท่อน ${p.markers.length + 1}`) },
    { label: 'เริ่มวนซ้ำตรงนี้', icon: <Repeat size={I} />, run: () => setLoop(at, Math.max(loop.end > at ? loop.end : 0, at + bar)) },
    { label: 'จบวนซ้ำตรงนี้', disabled: at <= 0, run: () => setLoop(loop.start < at ? loop.start : Math.max(0, at - bar), at) },
    { label: 'แทรกห้องว่าง 1 ห้อง', icon: <UnfoldHorizontal size={I} />, run: () => insertTime(at) },
    {
      label: 'ลบช่วงวนซ้ำออกจากเพลง',
      icon: <FoldHorizontal size={I} />,
      danger: true,
      disabled: !loop.enabled,
      run: () => deleteTime(loop.start, loop.end),
    },
  ];
}
