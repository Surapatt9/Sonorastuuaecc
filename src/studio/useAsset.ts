import { useSyncExternalStore } from 'react';
import type { Id } from '@/model/types';
import { assetManager } from './assets';

const versions = new Map<Id, number>();
assetManager.on((id) => versions.set(id, (versions.get(id) ?? 0) + 1));
/** re-renders when the audio file or its overview has been loaded; the number changes with every step */
export const useAssetVersion = (id: Id | null | undefined): number =>
  useSyncExternalStore(
    (l) =>
      assetManager.on((x) => {
        if (x === id) l();
      }),
    () => (id ? (versions.get(id) ?? 0) : 0),
    () => 0,
  );
