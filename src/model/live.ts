import type { LiveKind } from './types';

/** What stands in front of the microphone: an instrument or a voice that is recorded from outside. */
export interface LiveInfo {
  id: LiveKind;
  label: string;
  /** range of the tuner, for instruments with strings that go out of tune */
  tuner?: string;
}
export const LIVE: LiveInfo[] = [
  { id: 'voice', label: 'เสียงร้อง' },
  { id: 'guitar', label: 'กีตาร์', tuner: 'guitar' },
  { id: 'bass', label: 'เบส', tuner: 'bass' },
  { id: 'ukulele', label: 'อูคูเลเล่', tuner: 'ukulele' },
  { id: 'violin', label: 'ไวโอลิน', tuner: 'violin' },
  // no set of open strings, so it names whatever note it hears
  { id: 'strings', label: 'เครื่องสายอื่น', tuner: 'all' },
  { id: 'drums', label: 'กลอง' },
  { id: 'keys', label: 'คีย์บอร์ด' },
  { id: 'synth', label: 'ซินธ์' },
];
export const liveInfo = (id: LiveKind | undefined): LiveInfo | undefined => LIVE.find((x) => x.id === id);
