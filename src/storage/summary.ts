import { clipLength, songEnd } from '@/model/clips';
import { filesOf } from '@/model/mastering';
import { beatsToSeconds } from '@/model/time';
import type { Project } from '@/model/types';
import type { ProjectSummary } from './types';

export function summarize(p: Project): ProjectSummary {
  const beats = songEnd(p);
  return {
    id: p.id,
    name: p.name,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    bpm: p.bpm,
    key: p.key,
    timeSignature: p.timeSignature,
    beats,
    seconds: beatsToSeconds(beats, p.bpm),
    tracks: p.tracks.map((t) => ({
      name: t.name,
      type: t.type,
      color: t.color,
      clips: t.clips.map((c): [number, number] => [c.start, clipLength(c, p.bpm)]),
    })),
    assets: [...filesOf(p)],
  };
}
