import { getPreset } from '@/audio/instruments/presets';
import type { AudioEngine } from '@/audio/engine/engine';
import { findTrack } from '@/store/project';
import { engineNow } from './engine';

/** the drum kit that live playing goes to, if it is one */
export function liveKit(e: AudioEngine | null = engineNow()): string | null {
  const t = e?.target;
  const id = !t ? null : 'sound' in t ? t.sound.presetId : findTrack(t.track)?.instrument?.presetId;
  const p = id ? getPreset(id) : null;
  return p?.engine === 'drum' ? p.source! : null;
}
