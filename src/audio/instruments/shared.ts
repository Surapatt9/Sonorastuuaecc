/**
 * Decoded and calculated audio that instruments share. What a live instrument plays from stays for as long as it is there;
 * the rest is kept for the next time up to a limit, the least recently used going first. A long stereo piano takes some
 * sixty megabytes, so someone who tries a whole library sound by sound would otherwise fill up a phone.
 */
interface Entry {
  value: Promise<unknown>;
  /** live instruments that play from it */
  users: number;
  bytes: number;
  gone?: () => void;
}
/** the entry asked for last is at the end */
const entries = new Map<string, Entry>();
const phone = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
let room = (phone ? 160 : 480) * 1024 * 1024;

function tidy(): void {
  let idle = 0;
  for (const e of entries.values()) if (!e.users) idle += e.bytes;
  for (const [key, e] of entries) {
    if (idle <= room) return;
    if (e.users || !e.bytes) continue;
    entries.delete(key);
    idle -= e.bytes;
    e.gone?.();
  }
}
/** for tests: how many bytes may lie around unused */
export const setRoom = (bytes: number): void => {
  room = bytes;
  tidy();
};
export const sharedKeys = (): string[] => [...entries.keys()];

export interface Shared<T> {
  value: Promise<T>;
  /** keep it until `giveBack` is called; a render need not, it holds on to what it uses by itself */
  borrow(ctx?: BaseAudioContext): () => void;
}
export interface Recipe<T> {
  make(): Promise<T>;
  bytes(x: T): number;
  /** called when it has been thrown away */
  gone?(): void;
}
export function shared<T>(key: string, r: Recipe<T>): Shared<T> {
  let e = entries.get(key);
  // moves to the end
  entries.delete(key);
  if (!e) {
    const mine: Entry = { value: Promise.resolve(), users: 0, bytes: 0, gone: () => r.gone?.() };
    mine.value = r.make().then(
      (x) => {
        mine.bytes = r.bytes(x);
        // whoever asked gets it first, and may be about to borrow it
        setTimeout(tidy, 1000);
        return x;
      },
      (err: unknown) => {
        if (entries.get(key) === mine) entries.delete(key);
        throw err;
      },
    );
    e = mine;
  }
  entries.set(key, e);
  const mine = e;
  return {
    value: mine.value as Promise<T>,
    borrow: (ctx) => {
      if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return () => {};
      mine.users++;
      let back = false;
      return () => {
        if (back) return;
        back = true;
        mine.users--;
        tidy();
      };
    },
  };
}
export const bytesOf = (b: AudioBuffer | null): number => (b ? b.length * b.numberOfChannels * 4 : 0);
