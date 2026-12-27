import { useSyncExternalStore } from 'react';
import { KITS } from '@/audio/instruments/kits';
import { getPreset } from '@/audio/instruments/presets';
import { loadSamples, onSampleState, sampleState, type LoadState } from '@/audio/instruments/sampleBank';

/** the sample file a preset plays from, if it needs one */
function fileOf(presetId: string | undefined): string | null {
  if (!presetId) return null;
  const p = getPreset(presetId);
  if (p.engine === 'sampler') return p.source!;
  return p.engine === 'drum' && KITS[p.source!]?.pads.some((x) => 'sprite' in x.source) ? 'drums-acoustic' : null;
}
/** is the sound of this preset loaded? synths are always ready */
export const useSoundState = (presetId: string | undefined): LoadState => {
  const f = fileOf(presetId);
  return useSyncExternalStore(
    onSampleState,
    () => (f ? sampleState(f) : 'ready'),
    () => 'idle',
  );
};
export const retrySound = (presetId: string): void => {
  const f = fileOf(presetId);
  if (f) void loadSamples(f).catch(() => {});
};
