import { kitOf } from '@/audio/instruments/gear';
import type { DrumKit } from '@/audio/instruments/kits';
import { getPreset } from '@/audio/instruments/presets';
import type { AudioEngine } from '@/audio/engine/engine';
import { findTrack } from '@/store/project';
import { engineNow } from './engine';

/** the drum kit that live playing goes to, with everything on it, if it is one */
export function liveKit(e: AudioEngine | null = engineNow()): DrumKit | null {
  const t = e?.target;
  const s = !t ? null : 'sound' in t ? t.sound : findTrack(t.track)?.instrument;
  const p = s ? getPreset(s.presetId) : null;
  return p?.engine === 'drum' ? kitOf(p.source!, s!.gear) : null;
}
