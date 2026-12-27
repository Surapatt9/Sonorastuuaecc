import type { AssetMeta, Project } from '@/model/types';
import { summarize } from './summary';
import type { Collection, JournalSession, ProjectSummary, StorageBackend } from './types';

const NAME = 'sonora-studio';
const VERSION = 2;

const done = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
const finished = (t: IDBTransaction): Promise<void> =>
  new Promise((ok, no) => {
    t.oncomplete = () => ok();
    t.onerror = () => no(t.error);
    t.onabort = () => no(t.error ?? new Error('aborted'));
  });

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(NAME, VERSION);
    // stores are only ever added, so everything written by an earlier version stays where it is
    r.onupgradeneeded = (e) => {
      const db = r.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('projects', { keyPath: 'id' });
        db.createObjectStore('summaries', { keyPath: 'id' });
        db.createObjectStore('assets', { keyPath: 'id' });
        db.createObjectStore('assetData');
        db.createObjectStore('sessions', { keyPath: 'id' });
        db.createObjectStore('chunks', { keyPath: ['session', 'seq'] });
      }
      if (e.oldVersion < 2) for (const s of ['songs', 'setlists', 'presets']) db.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    // another tab still runs the previous version: it lets go of the database as soon as it hears about the upgrade
    setTimeout(() => no(new Error('timeout')), 6000);
  });
}

/** Projects on this device, in IndexedDB. Rejects when the browser does not allow storage. */
export async function openDeviceStorage(): Promise<StorageBackend> {
  let db = await open();
  const reopen = (): void => {
    db.onversionchange = () => db.close();
    db.onclose = () => {
      void open().then(
        (d) => {
          db = d;
          reopen();
        },
        () => {},
      );
    };
  };
  reopen();
  const read = <T>(store: string, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => done(f(db.transaction(store).objectStore(store)));
  const write = (stores: string[], f: (t: IDBTransaction) => void): Promise<void> => {
    const t = db.transaction(stores, 'readwrite');
    f(t);
    return finished(t);
  };
  const collection = <T extends { id: string }>(name: string): Collection<T> => ({
    list: () => read<T[]>(name, (s) => s.getAll()),
    put: (x) =>
      write([name], (t) => {
        t.objectStore(name).put(x);
      }),
    remove: (id) =>
      write([name], (t) => {
        t.objectStore(name).delete(id);
      }),
  });
  const range = (id: string): IDBKeyRange => IDBKeyRange.bound([id, -1], [id, Infinity]);

  return {
    kind: 'device',
    projects: {
      list: async () => (await read<ProjectSummary[]>('summaries', (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt),
      get: async (id) => (await read<Project | undefined>('projects', (s) => s.get(id))) ?? null,
      put: (p) =>
        write(['projects', 'summaries'], (t) => {
          t.objectStore('projects').put(p);
          t.objectStore('summaries').put(summarize(p));
        }),
      remove: (id) =>
        write(['projects', 'summaries'], (t) => {
          t.objectStore('projects').delete(id);
          t.objectStore('summaries').delete(id);
        }),
    },
    assets: {
      list: () => read<AssetMeta[]>('assets', (s) => s.getAll()),
      meta: async (id) => (await read<AssetMeta | undefined>('assets', (s) => s.get(id))) ?? null,
      data: async (id) => (await read<Blob | undefined>('assetData', (s) => s.get(id))) ?? null,
      put: (meta, data) =>
        write(['assets', 'assetData'], (t) => {
          t.objectStore('assets').put(meta);
          t.objectStore('assetData').put(data, meta.id);
        }),
      update: (meta) =>
        write(['assets'], (t) => {
          t.objectStore('assets').put(meta);
        }),
      remove: (id) =>
        write(['assets', 'assetData'], (t) => {
          t.objectStore('assets').delete(id);
          t.objectStore('assetData').delete(id);
        }),
    },
    journal: {
      begin: (session) =>
        write(['sessions'], (t) => {
          t.objectStore('sessions').put(session);
        }),
      append: (session, seq, channels) =>
        write(['chunks'], (t) => {
          t.objectStore('chunks').put({ session, seq, channels });
        }),
      sessions: () => read<JournalSession[]>('sessions', (s) => s.getAll()),
      read: async (id) =>
        (await read<{ seq: number; channels: Float32Array[] }[]>('chunks', (s) => s.getAll(range(id))))
          .sort((a, b) => a.seq - b.seq)
          .map((c) => c.channels),
      remove: (id) =>
        write(['sessions', 'chunks'], (t) => {
          t.objectStore('sessions').delete(id);
          t.objectStore('chunks').delete(range(id));
        }),
    },
    songs: collection('songs'),
    setlists: collection('setlists'),
    presets: collection('presets'),
    usage: async () => {
      try {
        const e = await navigator.storage.estimate();
        return { used: e.usage ?? 0, quota: e.quota ?? 0 };
      } catch {
        return null;
      }
    },
  };
}
