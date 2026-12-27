import { openDeviceStorage } from './idb';
import { memoryStorage } from './memory';
import type { StorageBackend } from './types';

let backend: Promise<StorageBackend> | null = null;

/** the storage in use; device storage unless the browser forbids it */
export function storage(): Promise<StorageBackend> {
  backend ??= (async () => {
    try {
      return await openDeviceStorage();
    } catch {
      return memoryStorage();
    }
  })();
  return backend;
}

let asked = false;
/** ask the browser not to clear projects when the disk runs low; called once there is something worth keeping */
export function keepStorage(): void {
  if (asked) return;
  asked = true;
  try {
    void navigator.storage?.persist?.().catch(() => false);
  } catch {
    /* not supported */
  }
}

export const isQuotaError = (e: unknown): boolean =>
  e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
export type * from './types';
