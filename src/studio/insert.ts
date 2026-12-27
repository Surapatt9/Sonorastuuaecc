import { getPreset, isDrumPreset } from '@/audio/instruments/presets';
import { GROOVES, grooveClip } from '@/library/grooves';
import { harmonyClip, HARMONY_STYLES, PROGRESSIONS, type HarmonyStyle } from '@/library/harmony';
import { clipEnd } from '@/model/clips';
import { barLength, snapCeil, snapFloor } from '@/model/time';
import type { AssetMeta, Id, MidiClip, Track } from '@/model/types';
import { findTrack, getProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';
import { addClips } from './actions/clips';
import { addTrack, setInstrument } from './actions/tracks';
import { addSampleById, placeAsset, type DropPlace } from './importer';
import { position } from './transport';

/** things that can be dragged out of the browser */
export type Payload =
  | { kind: 'preset'; id: string }
  | { kind: 'groove'; id: string }
  | { kind: 'harmony'; id: string; style: HarmonyStyle }
  | { kind: 'sample'; id: string }
  | { kind: 'asset'; meta: Pick<AssetMeta, 'id' | 'name' | 'duration'> };
export const DRAG_TYPE = 'application/x-sonora';
let dragging: Payload | null = null;
export const startDrag = (e: React.DragEvent, p: Payload, label: string): void => {
  dragging = p;
  e.dataTransfer.setData(DRAG_TYPE, '1');
  e.dataTransfer.setData('text/plain', label);
  e.dataTransfer.effectAllowed = 'copy';
};
export const endDrag = (): void => {
  dragging = null;
};
export const dragged = (): Payload | null => dragging;

const drumTrack = (t: Track | undefined): boolean => !!t?.instrument && isDrumPreset(t.instrument.presetId) && t.type !== 'midi';
const noteTrack = (t: Track | undefined): boolean => !!t && t.type !== 'audio' && !drumTrack(t);

export const addPresetTrack = (presetId: string): Track | null =>
  addTrack({ type: isDrumPreset(presetId) ? 'drum' : 'instrument', presetId });
/** change the sound of a track; a kit cannot replace a piano, because their notes mean different things */
export const fitsPreset = (t: Track | undefined, presetId: string): boolean =>
  isDrumPreset(presetId) ? drumTrack(t) : noteTrack(t) && !!t?.instrument;

/** first free place at or after `beat` */
function free(t: Track, beat: number, length: number, bpm: number, bar: number): number {
  let at = beat;
  for (const c of [...t.clips].sort((a, b) => a.start - b.start))
    if (c.start < at + length - 1e-6 && clipEnd(c, bpm) > at + 1e-6) at = snapCeil(clipEnd(c, bpm), bar);
  return at;
}

function putClip(clip: MidiClip, drum: boolean, presetId: string, at: DropPlace | undefined): void {
  const p = getProject();
  if (!p) return;
  const bar = barLength(p.timeSignature);
  const fits = drum ? drumTrack : noteTrack;
  const wanted = at ? findTrack(at.trackId) : findTrack(useUi.getState().track);
  let t = fits(wanted) ? wanted : null;
  // beats go to the drum track of the song; chords and basslines get a sound of their own
  if (!t && !at && drum) t = p.tracks.find(drumTrack) ?? null;
  const length = Math.max(clip.length, 4 * bar);
  t ??= addTrack({ type: drum ? 'drum' : 'instrument', presetId });
  if (!t) return;
  const start = at ? snapFloor(at.beat, bar) : free(t, snapFloor(position(), bar), length, p.bpm, bar);
  addClips(t.id, [{ ...clip, start, length }], 'เพิ่มแพตเทิร์น');
}
const presetFor = (s: HarmonyStyle): string =>
  HARMONY_STYLES.find((x) => x.id === s)?.bass ? 'finger-bass' : s === 'strum' ? 'steel-guitar' : 'grand-piano';

/** bring something from the browser into the song, at a place or wherever it fits best */
export async function insert(x: Payload, at?: DropPlace): Promise<void> {
  const p = getProject();
  if (!p) return;
  switch (x.kind) {
    case 'preset': {
      const t = at ? findTrack(at.trackId) : undefined;
      if (t && fitsPreset(t, x.id)) {
        setInstrument(t.id, x.id);
        setUi({ track: t.id });
      } else addPresetTrack(x.id);
      break;
    }
    case 'groove': {
      const g = GROOVES.find((q) => q.id === x.id);
      if (g) putClip(grooveClip(g), true, g.kit, at);
      break;
    }
    case 'harmony': {
      const q = PROGRESSIONS.find((k) => k.id === x.id);
      if (q) putClip(harmonyClip(q, x.style, p.key, p.timeSignature), false, presetFor(x.style), at);
      break;
    }
    case 'sample':
      await addSampleById(x.id, at);
      break;
    case 'asset':
      placeAsset(x.meta, at);
      break;
  }
}
export function payloadLabel(x: Payload): string {
  switch (x.kind) {
    case 'preset':
      return getPreset(x.id).name;
    case 'groove':
      return GROOVES.find((g) => g.id === x.id)?.name ?? '';
    case 'harmony':
      return PROGRESSIONS.find((g) => g.id === x.id)?.name ?? '';
    case 'sample':
      return 'เสียงตัวอย่าง';
    case 'asset':
      return x.meta.name;
  }
}
/** what will happen when it is dropped on this track */
export function dropHint(x: Payload | 'files', trackId: Id | null): string {
  const t = findTrack(trackId);
  if (x === 'files') return t?.type === 'audio' ? 'วางไฟล์ลงแทร็กนี้' : 'วางไฟล์เป็นแทร็กใหม่';
  if (x.kind === 'preset') return t && fitsPreset(t, x.id) ? `เปลี่ยน “${t.name}” เป็น ${payloadLabel(x)}` : `เพิ่มแทร็ก ${payloadLabel(x)}`;
  const own = x.kind === 'groove' ? drumTrack(t) : x.kind === 'harmony' ? noteTrack(t) : t?.type === 'audio';
  return own ? 'วางลงแทร็กนี้' : 'วางเป็นแทร็กใหม่';
}
