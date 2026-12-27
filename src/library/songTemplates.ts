import { createSection, type SectionKind, type SongTemplate } from '@/model/songs';
import type { MusicalKey, TimeSignature } from '@/model/types';

export interface FactoryTemplate {
  id: string;
  name: string;
  about: string;
  data: SongTemplate;
}
type Part = [kind: SectionKind, bars: number, chords: string];
const make = (
  id: string,
  name: string,
  about: string,
  genre: string,
  bpm: number,
  key: MusicalKey,
  ts: TimeSignature,
  parts: Part[],
): FactoryTemplate => ({
  id,
  name,
  about,
  data: { genre, bpm, key, timeSignature: ts, sections: parts.map(([k, b, c]) => createSection(k, b, c)), playNotes: '' },
});
const four: TimeSignature = { beats: 4, unit: 4 };

/** song forms to begin with; every bar and chord can be changed */
export const SONG_TEMPLATES: FactoryTemplate[] = [
  make('pop', 'ป๊อป', 'ท่อนครบ มี Pre-Chorus และ Bridge', 'Pop', 104, { tonic: 0, mode: 'major' }, four, [
    ['intro', 4, 'C G Am F'],
    ['verse', 8, 'C G Am F'],
    ['prechorus', 4, 'Dm F G G'],
    ['chorus', 8, 'F G Em Am'],
    ['verse', 8, 'C G Am F'],
    ['prechorus', 4, 'Dm F G G'],
    ['chorus', 8, 'F G Em Am'],
    ['bridge', 8, 'Am F C G'],
    ['chorus', 16, 'F G Em Am'],
    ['outro', 4, 'F G C C'],
  ]),
  make('ballad', 'เพลงช้า', 'บัลลาด 6/8 มีโซโล่', 'Ballad', 66, { tonic: 7, mode: 'major' }, { beats: 6, unit: 8 }, [
    ['intro', 4, 'G D/F# Em C'],
    ['verse', 8, 'G D/F# Em C'],
    ['chorus', 8, 'C D Bm Em'],
    ['verse', 8, 'G D/F# Em C'],
    ['chorus', 8, 'C D Bm Em'],
    ['solo', 8, 'Em C G D'],
    ['chorus', 8, 'C D Bm Em'],
    ['outro', 4, 'C D G G'],
  ]),
  make('rock', 'ร็อก', 'ริฟฟ์นำ มีโซโล่กีตาร์', 'Rock', 138, { tonic: 4, mode: 'minor' }, four, [
    ['intro', 8, 'Em Em C D'],
    ['verse', 8, 'Em Em C D'],
    ['chorus', 8, 'G D Em C'],
    ['verse', 8, 'Em Em C D'],
    ['chorus', 8, 'G D Em C'],
    ['solo', 16, 'Em C G D'],
    ['bridge', 4, 'Am Am B7 B7'],
    ['chorus', 16, 'G D Em C'],
    ['outro', 4, 'Em Em Em Em'],
  ]),
  make('blues', 'บลูส์ 12 ห้อง', 'วนฟอร์มเดียว สลับร้องกับโซโล่', 'Blues', 92, { tonic: 9, mode: 'major' }, four, [
    ['intro', 4, 'E7 D7 A7 E7'],
    ['verse', 12, 'A7 A7 A7 A7 | D7 D7 A7 A7 | E7 D7 A7 E7'],
    ['verse', 12, 'A7 A7 A7 A7 | D7 D7 A7 A7 | E7 D7 A7 E7'],
    ['solo', 24, 'A7 A7 A7 A7 | D7 D7 A7 A7 | E7 D7 A7 E7'],
    ['verse', 12, 'A7 A7 A7 A7 | D7 D7 A7 A7 | E7 D7 A7 E7'],
    ['outro', 4, 'E7 D7 A7 A7'],
  ]),
];
