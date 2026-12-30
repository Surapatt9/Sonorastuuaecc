import { useSyncExternalStore } from 'react';
import { CRYSTAL_TONES } from '@/audio/instruments/crystalTones';
import { kitKey, loadKit } from '@/audio/instruments/drums';
import { getPreset } from '@/audio/instruments/presets';
import { loadSamples, onSampleState, sampleState, type LoadState } from '@/audio/instruments/sampleBank';

const NONE: string[] = [];
/** what a preset plays from: sample files, or a kit made of them */
function filesOf(presetId: string | undefined): string[] {
  if (!presetId) return NONE;
  const p = getPreset(presetId);
  if (p.engine === 'sampler') return [...new Set([p.source!, ...(p.layers ?? []).map((l) => l.source)])];
  if (p.engine === 'drum') return [kitKey(p.source!)];
  const s = p.engine === 'crystal' ? CRYSTAL_TONES.get(p.source!)?.sample : undefined;
  return s ? [s.set] : NONE;
}
/** is the sound of this preset loaded? synths are always ready */
export const useSoundState = (presetId: string | undefined): LoadState =>
  useSyncExternalStore(
    onSampleState,
    () => {
      const all = filesOf(presetId).map(sampleState);
      return (['error', 'loading', 'idle'] as const).find((s) => all.includes(s)) ?? 'ready';
    },
    () => 'idle',
  );
export const retrySound = (presetId: string): void => {
  const p = getPreset(presetId);
  if (p.engine === 'drum') void loadKit(p.source!).catch(() => {});
  else for (const f of filesOf(presetId)) void loadSamples(f).catch(() => {});
};
