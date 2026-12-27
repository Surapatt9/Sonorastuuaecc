import { produce, type Draft } from 'immer';
import { create } from 'zustand';
import type { Clip, Id, Project, Track } from '@/model/types';

export interface HistoryItem {
  project: Project;
  label: string;
}
export type SaveState = 'saved' | 'dirty' | 'saving' | 'error';

interface ProjectState {
  project: Project | null;
  past: HistoryItem[];
  future: HistoryItem[];
  save: SaveState;
}

/** The open song. Every change goes through `edit`, which is what makes undo and autosave complete. */
export const useProject = create<ProjectState>(() => ({ project: null, past: [], future: [], save: 'saved' }));

const LIMIT = 200;
const MERGE_MS = 900;
let mergeKey = '';
let mergeAt = 0;

export interface EditOptions {
  /** edits with the same key that follow each other quickly count as one step, e.g. a fader being dragged */
  merge?: string;
  /** merge however much time has passed, as long as nothing else happened in between */
  sticky?: boolean;
  /** false: not worth an undo step of its own */
  history?: boolean;
}

export function edit(label: string, recipe: (p: Draft<Project>) => void, o: EditOptions = {}): boolean {
  const { project, past, future } = useProject.getState();
  if (!project) return false;
  const next = produce(project, (d) => {
    recipe(d);
  });
  if (next === project) return false;
  const now = performance.now();
  const same = !!o.merge && o.merge === mergeKey && (o.sticky || now - mergeAt < MERGE_MS) && past.length > 0;
  mergeKey = o.merge ?? '';
  mergeAt = now;
  const stamped = { ...next, updatedAt: Date.now() };
  if (o.history === false) useProject.setState({ project: stamped, past, future, save: 'dirty' });
  else
    useProject.setState({
      project: stamped,
      past: same ? past : [...past.slice(1 - LIMIT), { project, label }],
      future: [],
      save: 'dirty',
    });
  return true;
}
/** close the current undo step, e.g. when a drag ends */
export const endGesture = (): void => {
  mergeKey = '';
};

export function undo(): string | null {
  const { project, past, future } = useProject.getState();
  const last = past[past.length - 1];
  if (!project || !last) return null;
  endGesture();
  useProject.setState({
    project: { ...last.project, updatedAt: Date.now() },
    past: past.slice(0, -1),
    future: [{ project, label: last.label }, ...future],
    save: 'dirty',
  });
  return last.label;
}
export function redo(): string | null {
  const { project, past, future } = useProject.getState();
  const next = future[0];
  if (!project || !next) return null;
  endGesture();
  useProject.setState({
    project: { ...next.project, updatedAt: Date.now() },
    past: [...past, { project, label: next.label }],
    future: future.slice(1),
    save: 'dirty',
  });
  return next.label;
}
export function loadProject(p: Project | null): void {
  endGesture();
  useProject.setState({ project: p, past: [], future: [], save: 'saved' });
}

export const getProject = (): Project | null => useProject.getState().project;
export const findTrack = (id: Id | null | undefined): Track | undefined => (id ? getProject()?.tracks.find((t) => t.id === id) : undefined);
export function findClip(id: Id | null | undefined): { track: Track; clip: Clip } | undefined {
  if (!id) return undefined;
  for (const track of getProject()?.tracks ?? []) {
    const clip = track.clips.find((c) => c.id === id);
    if (clip) return { track, clip };
  }
  return undefined;
}
