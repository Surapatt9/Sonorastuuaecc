import { useSyncExternalStore } from 'react';

const WITH_ID = ['studio', 'master', 'export', 'setlist', 'song', 'stage'] as const;
const PLAIN = [
  'projects',
  'library',
  'keys',
  'glass',
  'pad',
  'synth',
  'drums',
  'bass',
  'guitar',
  'metronome',
  'tuner',
  'setlists',
  'songs',
] as const;
export type Route =
  { [P in (typeof WITH_ID)[number]]: { page: P; id: string } }[(typeof WITH_ID)[number]] | { page: (typeof PLAIN)[number] };
export type Page = Route['page'];

/** Pages live in the part of the address after #, so the app is a single static file and still has real links. */
export function parseRoute(hash: string): Route {
  const h = hash.replace(/^#/, '');
  const m = /^([a-z]+)-([A-Za-z0-9-]+)$/.exec(h);
  const page = WITH_ID.find((p) => p === m?.[1]);
  if (m && page) return { page, id: m[2] };
  return { page: PLAIN.find((p) => p === h) ?? 'projects' };
}
export const routeHash = (r: Route): string => ('id' in r ? `#${r.page}-${r.id}` : `#${r.page}`);
export const go = (r: Route): void => {
  window.location.hash = routeHash(r);
};
export const pageNow = (): Page => parseRoute(window.location.hash).page;
/** pages that keep the song open and sounding */
export const isToolPage = (p: Page): boolean => !['projects', 'studio', 'master', 'export', 'library'].includes(p);
/** pages where instruments can be searched for; a song on stage, its master and its export are left alone */
export const canFind = (p: Page): boolean => !['master', 'export', 'stage'].includes(p);

const subscribe = (l: () => void): (() => void) => {
  window.addEventListener('hashchange', l);
  return () => window.removeEventListener('hashchange', l);
};
export const useRoute = (): Route =>
  parseRoute(
    useSyncExternalStore(
      subscribe,
      () => window.location.hash,
      () => '',
    ),
  );
