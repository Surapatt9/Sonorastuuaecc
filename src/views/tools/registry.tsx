import { AudioLines, Drum, ListOrdered, Metronome, Piano } from 'lucide-react';
import type { Page } from '@/studio/route';
import type { SourceKind } from '@/studio/sources';
import type { ToolId } from '@/store/windows';

export interface ToolInfo {
  id: ToolId;
  label: string;
  about: string;
  page: Page;
  icon: (p: { size?: number; className?: string }) => React.ReactNode;
  /** the instrument it plays */
  source?: SourceKind;
}
export const TOOLS: ToolInfo[] = [
  { id: 'keys', label: 'Virtual Keyboard', about: 'เปียโน ออร์แกน และคีย์บอร์ด 12 เสียง', page: 'keys', icon: Piano, source: 'keys' },
  { id: 'synth', label: 'Pro Synth', about: 'สร้างเสียงเองจาก 3 Oscillator', page: 'synth', icon: AudioLines, source: 'synth' },
  { id: 'drums', label: 'Virtual Drum', about: 'ชุดกลอง 8 ชุดและ Step Sequencer', page: 'drums', icon: Drum, source: 'drums' },
  { id: 'metronome', label: 'Metronome', about: 'จังหวะเคาะ Tap Tempo และนับเข้าเพลง', page: 'metronome', icon: Metronome },
  { id: 'setlist', label: 'Setlist', about: 'ลำดับเพลงของวง', page: 'setlists', icon: ListOrdered },
];
export const toolInfo = (id: ToolId): ToolInfo => TOOLS.find((t) => t.id === id)!;
