import { wrapOffset } from '@/model/clips';
import { dbToGain } from '@/model/time';
import type { AudioClip } from '@/model/types';

const MIN_IN = 0.0015;
const MIN_OUT = 0.004;

/** everything about a clip that would move its running sound; gain is applied live instead */
export const clipSignature = (c: AudioClip): string =>
  [c.start, c.offset, c.duration, c.loop?.start, c.loop?.length, c.assetId, c.fadeIn, c.fadeOut, !!c.muted].join('|');

export interface PlayingClip {
  signature: string;
  endsAt: number;
  setGain(db: number): void;
  stop(at: number): void;
}

/**
 * Play an audio clip from `into` seconds after its beginning. Edges always get a fade of a few milliseconds so that a
 * cut in the middle of a waveform never clicks.
 */
export function playClip(
  ctx: BaseAudioContext,
  clip: AudioClip,
  buffer: AudioBuffer,
  dest: AudioNode,
  when: number,
  into: number,
  until = Infinity,
): PlayingClip | null {
  const rest = clip.duration - into;
  if (rest <= 0.001) return null;
  const offset = clip.loop ? wrapOffset(clip.offset + into, clip.loop) : clip.offset + into;
  if (!clip.loop && offset >= buffer.duration) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const env = ctx.createGain();
  const level = ctx.createGain();
  level.gain.value = dbToGain(clip.gain, -90);
  src.connect(env).connect(level).connect(dest);

  let fi = Math.max(clip.fadeIn, MIN_IN);
  let fo = Math.max(clip.fadeOut, MIN_OUT);
  if (fi + fo > clip.duration) {
    const k = clip.duration / (fi + fo);
    fi *= k;
    fo *= k;
  }
  const shape = (x: number): number => Math.max(0, Math.min(1, x / fi, (clip.duration - x) / fo));
  const end = when + rest;
  const g = env.gain;
  if (into <= 0) g.setValueAtTime(0, when);
  else {
    g.setValueAtTime(0, when);
    g.linearRampToValueAtTime(shape(into + 0.003), when + 0.003);
  }
  if (into < fi) g.linearRampToValueAtTime(shape(fi), when + Math.max(0.003, fi - into));
  const outAt = clip.duration - fo - into;
  if (outAt > 0.003) g.setValueAtTime(1, when + outAt);
  g.linearRampToValueAtTime(0, end);

  if (clip.loop) {
    src.loop = true;
    src.loopStart = clip.loop.start;
    src.loopEnd = clip.loop.start + clip.loop.length;
  }
  src.start(when, offset);
  let stopped = false;
  const stop = (at: number): void => {
    if (stopped) return;
    stopped = true;
    const t = Math.max(at, ctx.currentTime);
    if (t >= end - 0.001) {
      src.stop(end);
      return;
    }
    out.endsAt = t;
    // cancelled before it began
    if (t <= when) {
      g.cancelScheduledValues(0);
      g.value = 0;
      src.stop(when);
      return;
    }
    const x = into + (t - when);
    g.cancelScheduledValues(t);
    const v = shape(x);
    if (x < fi || x > clip.duration - fo) g.linearRampToValueAtTime(v, t);
    else g.setValueAtTime(v, t);
    g.linearRampToValueAtTime(0, t + 0.006);
    src.stop(t + 0.01);
  };
  src.onended = () => {
    src.disconnect();
    env.disconnect();
    level.disconnect();
  };
  const out: PlayingClip = {
    signature: clipSignature(clip),
    endsAt: end,
    setGain: (db) => level.gain.setTargetAtTime(dbToGain(db, -90), ctx.currentTime, 0.012),
    stop,
  };
  // a planned stop at the loop's edge may still be brought forward
  if (until < end) {
    stop(until);
    stopped = false;
  } else src.stop(end);
  return out;
}
