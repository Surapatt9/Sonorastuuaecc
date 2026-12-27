import type { AssetMeta, Project } from '@/model/types';
import { summarize } from './summary';
import type { Collection, JournalSession, StorageBackend } from './types';

function collection<T extends { id: string }>(): Collection<T> {
  const m = new Map<string, T>();
  return {
    list: async () => [...m.values()],
    put: async (x) => {
      m.set(x.id, x);
    },
    remove: async (id) => {
      m.delete(id);
    },
  };
}

/** Used when the browser refuses storage (some private windows): everything works until the page is closed. */
export function memoryStorage(): StorageBackend {
  const projects = new Map<string, Project>();
  const metas = new Map<string, AssetMeta>();
  const data = new Map<string, Blob>();
  const sessions = new Map<string, JournalSession>();
  const chunks = new Map<string, Float32Array[][]>();
  return {
    kind: 'memory',
    projects: {
      list: async () => [...projects.values()].map(summarize).sort((a, b) => b.updatedAt - a.updatedAt),
      get: async (id) => projects.get(id) ?? null,
      put: async (p) => {
        projects.set(p.id, p);
      },
      remove: async (id) => {
        projects.delete(id);
      },
    },
    assets: {
      list: async () => [...metas.values()],
      meta: async (id) => metas.get(id) ?? null,
      data: async (id) => data.get(id) ?? null,
      put: async (m, d) => {
        metas.set(m.id, m);
        data.set(m.id, d);
      },
      update: async (m) => {
        metas.set(m.id, m);
      },
      remove: async (id) => {
        metas.delete(id);
        data.delete(id);
      },
    },
    journal: {
      begin: async (s) => {
        sessions.set(s.id, s);
        chunks.set(s.id, []);
      },
      append: async (id, seq, c) => {
        const l = chunks.get(id);
        if (l) l[seq] = c;
      },
      sessions: async () => [...sessions.values()],
      read: async (id) => chunks.get(id) ?? [],
      remove: async (id) => {
        sessions.delete(id);
        chunks.delete(id);
      },
    },
    songs: collection(),
    setlists: collection(),
    presets: collection(),
    usage: async () => null,
  };
}
