import { PAD_SOUNDS } from '@/audio/instruments/padPresets';
import { DRUM_SETS, KEYBOARD_SOUNDS } from '@/audio/instruments/presets';
import { AudioLines, Drum, Gauge, Gem, Guitar, ListOrdered, Metronome, Piano } from 'lucide-react';
import { BassClef, PadIcon } from '@/ui/icons';
import type { Page } from '@/studio/route';
import type { SourceKind } from '@/studio/sources';
import type { ToolId } from '@/store/windows';
import type { Tone } from '@/ui/tone';

export interface ToolInfo {
  id: ToolId;
  label: string;
  about: string;
  page: Page;
  icon: (p: { size?: number; className?: string }) => React.ReactNode;
  tone: Tone;
  /** the instrument it plays */
  source?: SourceKind;
}
export const TOOLS: ToolInfo[] = [
  {
    id: 'keys',
    label: 'Virtual Keyboard',
    about: `Keyboard Sound Library ${KEYBOARD_SOUNDS.length} เสียง ตั้งแต่เปียโนถึงคีย์แก้วและซินธ์`,
    page: 'keys',
    icon: Piano,
    tone: 'keys',
    source: 'keys',
  },
  {
    id: 'glass',
    label: 'Glass & Crystal Keys',
    about: 'เซเลสตา ระฆังแก้ว ไวบราโฟน และพรีเซ็ตคริสตัล',
    page: 'glass',
    icon: Gem,
    tone: 'glass',
    source: 'glass',
  },
  {
    id: 'pad',
    label: 'Synth Pad',
    about: `เสียง Pad ${PAD_SOUNDS.length} แบบ เล่นคอร์ดลากยาวคลอเพลง พร้อมโหมด Live Band`,
    page: 'pad',
    icon: PadIcon,
    tone: 'pad',
    source: 'pad',
  },
  { id: 'synth', label: 'Pro Synth', about: 'สร้างเสียงเองจาก 3 Oscillator', page: 'synth', icon: AudioLines, tone: 'pro', source: 'synth' },
  {
    id: 'drums',
    label: 'Virtual Drum',
    about: `Drum Kit ${DRUM_SETS.length} ชุด 22 ชิ้น Drum Mixer และ Step Sequencer`,
    page: 'drums',
    icon: Drum,
    tone: 'drums',
    source: 'drums',
  },
  {
    id: 'bass',
    label: 'Virtual Bass',
    about: 'เบสไฟฟ้า อะคูสติก Fretless และซินธ์ บนคอ 4 สาย',
    page: 'bass',
    icon: BassClef,
    tone: 'bass',
    source: 'bass',
  },
  {
    id: 'guitar',
    label: 'Virtual Guitar',
    about: 'กีตาร์โปร่ง คลีน แตก ไนลอน พร้อมตีคอร์ด',
    page: 'guitar',
    icon: Guitar,
    tone: 'guitar',
    source: 'guitar',
  },
  { id: 'metronome', label: 'Metronome', about: 'จังหวะเคาะ Tap Tempo และนับเข้าเพลง', page: 'metronome', icon: Metronome, tone: 'brand' },
  { id: 'tuner', label: 'Tuner', about: 'จูนเสียงจากไมค์ บอกโน้ต และเลือกย่านความถี่', page: 'tuner', icon: Gauge, tone: 'brand' },
  { id: 'setlist', label: 'Setlist', about: 'ลำดับเพลงของวง', page: 'setlists', icon: ListOrdered, tone: 'voice' },
];
export const toolInfo = (id: ToolId): ToolInfo => TOOLS.find((t) => t.id === id)!;
