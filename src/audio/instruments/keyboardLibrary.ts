/** The Keyboard Sound Library: every keyboard of the studio by family, in the order it is offered. */
export type KeyboardFamily = 'piano' | 'electric' | 'organ' | 'crystal' | 'synth' | 'cinematic';
export interface KeyboardCategory {
  id: KeyboardFamily;
  label: string;
  /** for a chip on a phone */
  short: string;
  about: string;
  sounds: string[];
  /** relatives that were there before the library was sorted */
  more: string[];
}
export const KEYBOARD_LIBRARY: KeyboardCategory[] = [
  {
    id: 'piano',
    label: 'Acoustic Piano',
    short: 'Piano',
    about: 'เปียโนอะคูสติกอัดจริง ตั้งแต่แกรนด์คอนเสิร์ตถึงเปียโนเก่า',
    sounds: ['grand-piano', 'concert-grand', 'studio-grand', 'upright-piano', 'soft-piano', 'felt-grand', 'bright-grand', 'vintage-piano'],
    more: ['felt-piano', 'bright-piano'],
  },
  {
    id: 'electric',
    label: 'Electric Piano',
    short: 'Electric',
    about: 'เปียโนไฟฟ้าแบบซี่โลหะ แบบลิ้น และแบบ FM',
    sounds: ['rhodes-piano', 'suitcase-rhodes', 'wurlitzer-piano', 'dx-electric-piano', 'fm-piano', 'vintage-electric-piano'],
    more: ['electric-piano', 'stage-piano', 'digital-piano', 'dirty-ep', 'clavinet'],
  },
  {
    id: 'organ',
    label: 'Organ',
    short: 'Organ',
    about: 'ออร์แกนไฟฟ้าลำโพงหมุน และออร์แกนท่อในโบสถ์',
    sounds: ['hammond-organ', 'jazz-organ', 'church-organ', 'pipe-organ', 'rock-organ', 'drawbar-organ', 'cathedral-organ'],
    more: [],
  },
  {
    id: 'crystal',
    label: 'Crystal & Glass',
    short: 'Crystal',
    about: 'คีย์แก้ว คริสตัล และโลหะ ใสกังวาน',
    sounds: [
      'celesta',
      'glass-marimba',
      'glass-bell',
      'crystal-keys',
      'glockenspiel',
      'vibraphone',
      'music-box',
      'tubular-bells',
      'soft-bell-piano',
      'mallet-keys',
    ],
    more: ['crystal-dream', 'magic-glass', 'soft-celesta', 'dreamy-marimba', 'cinematic-crystal'],
  },
  {
    id: 'synth',
    label: 'Synth Keyboard',
    short: 'Synth',
    about: 'คีย์บอร์ดซินธิไซเซอร์ ปรับคลื่นและฟิลเตอร์ต่อได้ใน Synthesizer',
    sounds: ['synth-piano', 'synth-pluck', 'synth-lead', 'synth-pad', 'warm-keys', 'pro-digital-keys', 'analog-keys', 'ambient-keys'],
    more: [],
  },
  {
    id: 'cinematic',
    label: 'Cinematic & Ambient',
    short: 'Cinematic',
    about: 'เสียงกว้าง หางยาว สำหรับดนตรีประกอบภาพและเพลงบรรยากาศ',
    sounds: [
      'dream-piano',
      'ethereal-keys',
      'frozen-bell',
      'fairy-keys',
      'shimmer-piano',
      'cinematic-piano',
      'soft-music-box',
      'ambient-bell',
      'emotional-piano',
      'space-keys',
    ],
    more: [],
  },
];
const family = new Map(KEYBOARD_LIBRARY.flatMap((c) => [...c.sounds, ...c.more].map((id) => [id, c] as const)));
/** the family a sound belongs to, if it is part of the library */
export const familyOf = (id: string): KeyboardCategory | undefined => family.get(id);
