import { unzipSync, zip, type AsyncZippable } from 'fflate';
import { filesOf, mixKey, renameMasterFiles } from '@/model/mastering';
import { uid } from '@/model/id';
import { migrate, uniqueName } from '@/model/project';
import type { AssetMeta, Id, Project } from '@/model/types';
import { storage } from '@/storage';
import { getProject } from '@/store/project';
import { refreshProjects, useProjects } from './session';
import { safeName, saveFile, type SaveResult } from './files';

/** A .sonora file is a zip: project.json, assets.json and the audio files, so a song can move to another computer. */
export async function exportProjectFile(id: Id): Promise<SaveResult | null> {
  const s = await storage();
  const p = getProject()?.id === id ? getProject() : await s.projects.get(id);
  if (!p) return null;
  const files: AsyncZippable = {};
  const metas: AssetMeta[] = [];
  for (const a of filesOf(p)) {
    const [m, d] = await Promise.all([s.assets.meta(a), s.assets.data(a)]);
    if (m && d) {
      metas.push(m);
      files[`assets/${a}`] = [new Uint8Array(await d.arrayBuffer()), { level: 0 }];
    }
  }
  const text = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
  files['project.json'] = text(p);
  files['assets.json'] = text(metas);
  const data = await new Promise<Uint8Array>((ok, no) => zip(files, { level: 6 }, (e, d) => (e ? no(e) : ok(d))));
  return saveFile(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), `${safeName(p.name)}.sonora`);
}

/** Opens a .sonora file as a new project; ids are renewed so that nothing existing is overwritten. */
export async function importProjectFile(file: Blob): Promise<Id> {
  let entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  // some hosts wrap the project file in another zip
  const inner = Object.keys(entries).find((k) => k.endsWith('.sonora'));
  if (inner && !entries['project.json']) entries = unzipSync(entries[inner]);
  const json = (n: string): unknown => {
    const e = entries[n];
    if (!e) throw new Error('missing');
    return JSON.parse(new TextDecoder().decode(e));
  };
  const p = migrate(json('project.json'));
  const metas = (entries['assets.json'] ? json('assets.json') : []) as AssetMeta[];
  const s = await storage();
  const map = new Map<Id, Id>();
  const now = Date.now();
  const id = uid();
  for (const m of metas) {
    const d = entries[`assets/${m.id}`];
    if (!d) continue;
    const keep = m.id.startsWith('lib-');
    const next = keep ? m.id : uid();
    map.set(m.id, next);
    if (keep && (await s.assets.meta(m.id))) continue;
    await s.assets.put({ ...m, id: next, projectId: id, bytes: d.length }, new Blob([d as Uint8Array<ArrayBuffer>], { type: m.mime }));
  }
  const swap = (a: Id): Id => map.get(a) ?? a;
  const copy: Project = {
    ...p,
    id,
    songId: undefined,
    songFiles: undefined,
    name: uniqueName(
      p.name,
      (useProjects.getState().list ?? []).map((x) => x.name),
    ),
    createdAt: now,
    updatedAt: now,
    mastering: p.mastering && renameMasterFiles(p.mastering, swap),
    tracks: p.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) =>
        c.kind === 'audio' ? { ...c, assetId: swap(c.assetId), takes: c.takes?.map((k) => ({ ...k, assetId: swap(k.assetId) })) } : c,
      ),
    })),
  };
  // its files have new names, but the mix that was mastered is still the same
  const applied = copy.mastering?.applied;
  if (applied && applied.mix === mixKey(p)) copy.mastering = { ...copy.mastering!, applied: { ...applied, mix: mixKey(copy) } };
  await s.projects.put(copy);
  await refreshProjects();
  return id;
}
