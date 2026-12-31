import { closeWindow, place, useWindows, type ToolId } from '@/store/windows';
import { go, pageNow, type Route } from './route';

const PAGE: Record<ToolId, Route> = {
  keys: { page: 'keys' },
  glass: { page: 'glass' },
  pad: { page: 'pad' },
  synth: { page: 'synth' },
  drums: { page: 'drums' },
  bass: { page: 'bass' },
  guitar: { page: 'guitar' },
  metronome: { page: 'metronome' },
  tuner: { page: 'tuner' },
  setlist: { page: 'setlists' },
};
export const openToolPage = (id: ToolId): void => go(PAGE[id]);
/** beside the song where there is room, as a page of its own on a phone */
export function openTool(id: ToolId): void {
  if (window.innerWidth < 768 || pageNow() === 'projects') openToolPage(id);
  else place(id, useWindows.getState().open[id] ?? 'float');
}
export function toggleTool(id: ToolId): void {
  if (useWindows.getState().open[id]) closeWindow(id);
  else openTool(id);
}
