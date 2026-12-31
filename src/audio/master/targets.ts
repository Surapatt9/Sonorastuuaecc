import type { LoudnessTargetId } from '@/model/mastering';

/**
 * Loudness that streaming services and broadcasters play music at. They change now and then and differ between apps and
 * settings, so they are goals to aim at, not a promise.
 */
export interface LoudnessTarget {
  id: LoudnessTargetId;
  name: string;
  /** LUFS */
  lufs: number;
  /** dBTP */
  peak: number;
  note: string;
}
export const LOUDNESS_TARGETS: LoudnessTarget[] = [
  { id: 'spotify', name: 'Spotify', lufs: -14, peak: -1, note: 'ตามคำแนะนำของ Spotify' },
  { id: 'apple', name: 'Apple Music', lufs: -16, peak: -1, note: 'ค่าของ Sound Check' },
  { id: 'youtube', name: 'YouTube', lufs: -14, peak: -1, note: 'ค่าที่วัดได้จากการใช้งานจริง' },
  { id: 'tidal', name: 'TIDAL', lufs: -14, peak: -1, note: 'ค่าที่วัดได้จากการใช้งานจริง' },
  { id: 'amazon', name: 'Amazon Music', lufs: -14, peak: -1, note: 'ค่าที่วัดได้จากการใช้งานจริง' },
  { id: 'deezer', name: 'Deezer', lufs: -15, peak: -1, note: 'ค่าที่วัดได้จากการใช้งานจริง' },
  { id: 'soundcloud', name: 'SoundCloud', lufs: -14, peak: -1, note: 'บางแหล่งระบุว่าไม่ปรับความดังให้' },
  { id: 'podcast', name: 'Podcast', lufs: -16, peak: -1, note: 'ค่าที่ใช้กันทั่วไปสำหรับ Stereo' },
  { id: 'broadcast', name: 'โทรทัศน์และวิทยุ', lufs: -23, peak: -1, note: 'มาตรฐาน EBU R 128' },
  { id: 'club', name: 'CD และคลับ', lufs: -9, peak: -1, note: 'ดังแบบเพลงเปิดในงาน' },
];
export const targetById = (id: LoudnessTargetId | null | undefined): LoudnessTarget | null =>
  LOUDNESS_TARGETS.find((t) => t.id === id) ?? null;
