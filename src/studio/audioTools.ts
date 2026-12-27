import { clipEnd, splitClip } from '@/model/clips';
import { uid } from '@/model/id';
import { createTrack } from '@/model/project';
import { beatsToSeconds, secondsToBeats } from '@/model/time';
import type { AudioClip, Clip, Id, Track } from '@/model/types';
import { edit, endGesture, findClip, getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { setUi } from '@/store/ui';
import { setClip, takeAsClip } from './actions/clips';
import { assetManager } from './assets';

const audioClip = (id: Id): AudioClip | null => {
  const c = findClip(id)?.clip;
  return c?.kind === 'audio' ? c : null;
};

/** loudest sample of the part of the file that a clip plays */
function peakOf(c: AudioClip, b: AudioBuffer): number {
  const from = c.loop ? Math.min(c.offset, c.loop.start) : c.offset;
  const to = c.loop ? c.loop.start + c.loop.length : c.offset + c.duration;
  let max = 0;
  for (let ch = 0; ch < b.numberOfChannels; ch++) {
    const d = b.getChannelData(ch);
    const z = Math.min(d.length, Math.ceil(to * b.sampleRate));
    for (let i = Math.max(0, Math.floor(from * b.sampleRate)); i < z; i++) {
      const v = Math.abs(d[i]);
      if (v > max) max = v;
    }
  }
  return max;
}
/** set the clip's gain so that its loudest moment reaches −1 dBFS; the file itself is not changed */
export async function normalizeClip(id: Id): Promise<void> {
  const c = audioClip(id);
  if (!c) return;
  const b = await assetManager.load(c.assetId).catch(() => null);
  if (!b) return;
  const peak = peakOf(c, b);
  if (peak < 0.0005) {
    toast('info', 'คลิปนี้เงียบ ไม่มีเสียงให้ขยาย');
    return;
  }
  const gain = Math.round(Math.min(30, -1 - 20 * Math.log10(peak)) * 10) / 10;
  setClip(id, { gain }, 'Normalize');
  endGesture();
  toast('success', `ปรับเสียงคลิป ${gain >= 0 ? '+' : ''}${gain} dB ให้ดังสุดที่ −1 dB`, { ms: 2600 });
}

/** play it backwards: a new file is made, the original stays in the library */
export async function reverseClip(id: Id): Promise<void> {
  const c = audioClip(id);
  const p = getProject();
  if (!c || !p) return;
  const b = await assetManager.load(c.assetId).catch(() => null);
  if (!b) {
    toast('error', 'เปิดไฟล์เสียงนี้ไม่ได้');
    return;
  }
  const out = new AudioBuffer({ length: b.length, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let ch = 0; ch < b.numberOfChannels; ch++) out.copyToChannel(Float32Array.from(b.getChannelData(ch)).reverse(), ch);
  try {
    const name = c.name.endsWith(' (กลับหลัง)') ? c.name.slice(0, -11) : `${c.name} (กลับหลัง)`;
    const meta = await assetManager.addBuffer(out, { name, kind: 'render', projectId: p.id });
    const now = audioClip(id);
    if (!now) return;
    const flip = (start: number, length: number): number => Math.max(0, b.duration - start - length);
    setClip(
      id,
      {
        assetId: meta.id,
        name,
        offset: now.loop ? flip(now.loop.start, now.loop.length) : flip(now.offset, now.duration),
        loop: now.loop ? { start: flip(now.loop.start, now.loop.length), length: now.loop.length } : null,
        fadeIn: now.fadeOut,
        fadeOut: now.fadeIn,
        takes: undefined,
        activeTake: undefined,
      },
      'เล่นกลับหลัง',
    );
  } catch {
    toast('error', 'สร้างเสียงกลับหลังไม่สำเร็จ');
  }
}

/** the pieces of a clip before, inside and after a range given in seconds from its beginning */
function pieces(c: AudioClip, from: number, to: number, bpm: number): { before: Clip | null; inside: Clip | null; after: Clip | null } {
  const a = c.start + secondsToBeats(from, bpm);
  const z = c.start + secondsToBeats(to, bpm);
  const first = splitClip(c, a, bpm);
  const before = first?.[0] ?? null;
  const rest = first?.[1] ?? c;
  const second = splitClip(rest, z, bpm);
  return { before, inside: second?.[0] ?? (clipEnd(rest, bpm) <= z + 0.01 ? rest : null), after: second?.[1] ?? null };
}
function replace(id: Id, label: string, f: (c: AudioClip, bpm: number) => (Clip | null)[]): void {
  let made: Id[] = [];
  edit(label, (d) => {
    for (const t of d.tracks) {
      const i = t.clips.findIndex((c) => c.id === id);
      const c = t.clips[i] as Clip | undefined;
      if (c?.kind !== 'audio') continue;
      const next = f(c, d.bpm).filter((x): x is Clip => !!x);
      made = next.map((x) => x.id);
      t.clips.splice(i, 1, ...next);
    }
  });
  if (made.length) setUi({ clips: [made[0]], editing: made[0] });
  else setUi({ clips: [], editing: null });
}
/** remove what is not wanted; `close` pulls the rest together */
export const cutRange = (id: Id, from: number, to: number, close: boolean): void =>
  replace(id, 'ตัดช่วงเสียงออก', (c, bpm) => {
    const { before, after } = pieces(c, from, to, bpm);
    return [
      before,
      after && { ...after, id: before ? uid() : after.id, start: close ? after.start - secondsToBeats(to - from, bpm) : after.start },
    ];
  });
export const cropRange = (id: Id, from: number, to: number): void =>
  replace(id, 'เก็บเฉพาะช่วงที่เลือก', (c, bpm) => {
    const { inside } = pieces(c, from, to, bpm);
    return [inside && { ...inside, id: c.id }];
  });

/** put another take on a track of its own, so both can be heard together */
export function takeToTrack(id: Id, takeId: Id): void {
  const f = findClip(id);
  if (!f || f.clip.kind !== 'audio') return;
  const clip = takeAsClip(f.clip, takeId);
  if (!clip) return;
  let made: Id | null = null;
  edit('แยกเทคเป็นแทร็ก', (d) => {
    const i = d.tracks.findIndex((t) => t.id === f.track.id);
    const t = createTrack(d.tracks as Track[], { type: 'audio', name: clip.name, color: f.track.color, clips: [clip] });
    t.volume = f.track.volume;
    t.pan = f.track.pan;
    made = t.id;
    d.tracks.splice(i + 1, 0, t);
  });
  if (made) setUi({ track: made, clips: [clip.id], editing: clip.id });
}
export const clipSeconds = (c: AudioClip, beat: number, bpm: number): number => beatsToSeconds(beat - c.start, bpm);
