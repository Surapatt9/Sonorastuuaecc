import { create } from 'zustand';
import { snapBeats } from '@/model/time';

export type StepGrid = '1/4' | '1/8' | '1/16' | '1/32' | '1/8T' | '1/16T';
export const STEP_GRIDS: { id: StepGrid; label: string }[] = [
  { id: '1/4', label: '1/4' },
  { id: '1/8', label: '1/8' },
  { id: '1/16', label: '1/16' },
  { id: '1/32', label: '1/32' },
  { id: '1/8T', label: '1/8 T' },
  { id: '1/16T', label: '1/16 T' },
];
export const useSteps = create<{ grid: StepGrid }>(() => ({ grid: '1/16' }));
export const stepBeats = (g: StepGrid): number => snapBeats(g, { beats: 4, unit: 4 });
