import type { TimeSignature } from './types';

export const beatsToSeconds = (beats: number, bpm: number): number => (beats * 60) / bpm;
export const secondsToBeats = (sec: number, bpm: number): number => (sec * bpm) / 60;
/** bar length in beats (quarter notes): 4/4 → 4, 3/4 → 3, 6/8 → 3, 2/4 → 2 */
export const barLength = (ts: TimeSignature): number => (ts.beats * 4) / ts.unit;
/** length of one counted beat in quarter notes: 4/4 → 1, 6/8 → 0.5 */
export const beatLength = (ts: TimeSignature): number => 4 / ts.unit;

export const TIME_SIGNATURES: TimeSignature[] = [
  { beats: 4, unit: 4 },
  { beats: 3, unit: 4 },
  { beats: 6, unit: 8 },
  { beats: 2, unit: 4 },
  { beats: 5, unit: 4 },
  { beats: 7, unit: 8 },
  { beats: 9, unit: 8 },
  { beats: 12, unit: 8 },
];

/** is the counted beat `i` of a bar accented? 6/8, 9/8 and 12/8 also lean on every third eighth */
export const beatAccent = (i: number, ts: TimeSignature): 0 | 1 | 2 =>
  i === 0 ? 2 : ts.unit === 8 && ts.beats % 3 === 0 && i % 3 === 0 ? 1 : 0;

export interface BarPosition {
  bar: number;
  beat: number;
  sixteenth: number;
  tick: number;
}

/** 1-based musical position; 240 ticks per sixteenth */
export function barPosition(beat: number, ts: TimeSignature): BarPosition {
  const t = Math.max(0, beat) + 1e-6;
  const bl = barLength(ts);
  const cl = beatLength(ts);
  const bar = Math.floor(t / bl);
  const inBar = t - bar * bl;
  const b = Math.floor(inBar / cl);
  const inBeat = inBar - b * cl;
  const six = Math.floor(inBeat / 0.25);
  return { bar: bar + 1, beat: b + 1, sixteenth: six + 1, tick: Math.min(239, Math.floor(((inBeat - six * 0.25) / 0.25) * 240)) };
}

export function formatTime(sec: number, digits = 3): string {
  const t = Math.max(0, sec);
  const m = Math.floor(t / 60);
  const f = Math.floor((t - Math.floor(t)) * 10 ** digits + 1e-6);
  return `${String(m).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}${digits ? `.${String(f).padStart(digits, '0')}` : ''}`;
}

export type SnapId = 'bar' | '1/2' | '1/4' | '1/8' | '1/16' | '1/32' | '1/4T' | '1/8T' | '1/16T' | 'off';
export const SNAPS: { id: SnapId; label: string }[] = [
  { id: 'bar', label: '1 ห้อง' },
  { id: '1/2', label: '1/2' },
  { id: '1/4', label: '1/4' },
  { id: '1/8', label: '1/8' },
  { id: '1/16', label: '1/16' },
  { id: '1/32', label: '1/32' },
  { id: '1/4T', label: '1/4 T' },
  { id: '1/8T', label: '1/8 T' },
  { id: '1/16T', label: '1/16 T' },
  { id: 'off', label: 'ปิด Snap' },
];

/** grid size in beats, 0 when snapping is off */
export function snapBeats(id: SnapId, ts: TimeSignature): number {
  switch (id) {
    case 'bar':
      return barLength(ts);
    case '1/2':
      return 2;
    case '1/4':
      return 1;
    case '1/8':
      return 0.5;
    case '1/16':
      return 0.25;
    case '1/32':
      return 0.125;
    case '1/4T':
      return 2 / 3;
    case '1/8T':
      return 1 / 3;
    case '1/16T':
      return 1 / 6;
    default:
      return 0;
  }
}

export const snapRound = (beat: number, grid: number): number => (grid > 0 ? Math.round(beat / grid) * grid : beat);
export const snapFloor = (beat: number, grid: number): number => (grid > 0 ? Math.floor(beat / grid + 1e-6) * grid : beat);
export const snapCeil = (beat: number, grid: number): number => (grid > 0 ? Math.ceil(beat / grid - 1e-6) * grid : beat);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const dbToGain = (db: number, silence = -60): number => (db <= silence ? 0 : Math.pow(10, db / 20));
