import { chordOfStep, stepAt, voiceChord, type PadChord } from '@/model/chords';
import type { PadPlay } from '@/model/types';
import { divisionBeats } from '../instruments/proParams';
import type { ArpClock } from './arpeggiator';
import type { PlacedNote } from './performer';
import { Ticker } from './ticker';

export interface PadPattern {
  id: string;
  name: string;
  /** beats of one round */
  beats: number;
  /** X a chord, x the same softly, - it goes on, · silence */
  steps: string;
}
export const PAD_PATTERNS: PadPattern[] = [
  { id: 'pulse', name: 'ทุกจังหวะ', beats: 1, steps: 'X--·' },
  { id: 'half', name: 'ทุกสองจังหวะ', beats: 2, steps: 'X------·' },
  { id: 'offbeat', name: 'จังหวะยก', beats: 1, steps: '··X-' },
  { id: 'gate', name: 'Gate เขบ็ต', beats: 1, steps: 'X·x·' },
  { id: 'push', name: 'Push', beats: 4, steps: 'X-----X---X---x·' },
  { id: 'ballad', name: 'Ballad', beats: 4, steps: 'X-------x---x---' },
  { id: 'waltz', name: 'Waltz', beats: 3, steps: 'X---x--·x--·' },
  { id: 'six-eight', name: '6/8', beats: 3, steps: 'X-----x----·' },
];
export const padPatternsFor = (bar: number): PadPattern[] => PAD_PATTERNS.filter((p) => Math.abs((bar / p.beats) % 1) < 1e-6);

/** everything happens on this grid: sixteenths and triplets both fit in it */
export const SLOT = 1 / 12;
const slots = (beats: number): number => Math.round(beats / SLOT);

export interface Move {
  /** pitches that are let go, `late` beats after this moment */
  off: { pitch: number; late: number }[];
  /** notes that begin; without a length they last until they are let go */
  on: { pitch: number; velocity: number; late: number; beats: number | null }[];
}
export type PadScore = Pick<PadPlay, 'mode' | 'pattern' | 'division' | 'order' | 'octaves' | 'voicing' | 'bass' | 'octave'> & {
  velocity: number;
  transpose: number;
  /** beats of a bar */
  bar: number;
};
const still: Move = { off: [], on: [] };

/** Decides what the two hands do in every slot of time. It knows nothing of audio, so live playing and written clips agree. */
export class PadHands {
  /** notes that are down until something lets them go */
  readonly down = new Set<number>();
  private voicing: number[] = [];
  private was = '';

  /** `left`: beats until this chord ends, if that is known */
  at(slot: number, chord: PadChord | null, s: PadScore, left = Infinity): Move {
    const now = chord ? [chord.root, chord.quality, s.mode, s.voicing, s.bass, s.octave, s.transpose].join() : '';
    const changed = now !== this.was || (!chord && this.down.size > 0);
    this.was = now;
    const held = s.mode === 'sustain' || s.mode === 'slow' || s.mode === 'layer';
    const move: Move = changed ? { off: [], on: [] } : still;
    if (changed) {
      if (chord) this.voicing = voiceChord(chord, s, this.voicing);
      const want = !chord ? [] : held ? this.voicing : s.mode === 'arp' && s.bass ? this.voicing.slice(0, 1) : [];
      const keys = want.map((p) => key(p + s.transpose));
      const slow = s.mode === 'slow' && !!chord;
      // what both chords have in common sounds on, so nothing is heard but the voices that move
      for (const pitch of this.down) if (!keys.includes(pitch)) move.off.push({ pitch, late: slow ? 0.75 : 0 });
      const fresh = keys.filter((p) => !this.down.has(p));
      fresh.forEach((pitch, i) =>
        move.on.push({ pitch, velocity: soft(s.velocity, 0.94), late: slow ? (i / fresh.length) * 0.6 : 0, beats: null }),
      );
      this.down.clear();
      for (const p of keys) this.down.add(p);
    }
    if (!chord || held) return move;
    const inBar = ((slot % slots(s.bar)) + slots(s.bar)) % slots(s.bar);
    if (s.mode === 'rhythm') {
      const fit = padPatternsFor(s.bar);
      const p = fit.find((x) => x.id === s.pattern) ?? fit[0] ?? PAD_PATTERNS[0];
      const each = slots(p.beats / p.steps.length);
      const i = (inBar / each) % p.steps.length;
      const hit = Number.isInteger(i) ? p.steps[i] : '';
      if (hit !== 'X' && hit !== 'x') return move;
      let n = 1;
      while (p.steps[i + n] === '-') n++;
      const beats = Math.min(left, n * each * SLOT);
      return {
        off: move.off,
        on: this.voicing.map((v) => ({ pitch: key(v + s.transpose), velocity: soft(s.velocity, hit === 'X' ? 1 : 0.72), late: 0, beats })),
      };
    }
    const each = slots(divisionBeats(s.division, 0.5)) || 1;
    if (inBar % each) return move;
    const top = s.bass && this.voicing.length > 3 ? this.voicing.slice(1) : this.voicing;
    const list = Array.from({ length: s.octaves }, (_, o) => top.map((p) => p + 12 * o)).flat();
    const way = s.order === 'down' ? [...list].reverse() : s.order === 'updown' ? [...list, ...list.slice(1, -1).reverse()] : list;
    const i = inBar / each;
    const pick = s.order === 'random' ? scatter(slot, way.length) : i % way.length;
    return {
      off: move.off,
      on: [
        ...move.on,
        {
          pitch: key(way[pick] + s.transpose),
          velocity: soft(s.velocity, i % way.length ? 0.8 : 0.95),
          late: 0,
          // each note rings into the next ones
          beats: Math.min(left, each * SLOT * 2.4),
        },
      ],
    };
  }
  /** look at the chord afresh, for example after a jump; what is down stays down as far as it belongs to it */
  again(): void {
    this.was = '';
  }
  /** nothing is held any more */
  forget(): void {
    this.down.clear();
    this.was = '';
  }
}
const key = (p: number): number => Math.max(0, Math.min(127, p));
const soft = (v: number, k: number): number => Math.max(1, Math.min(127, Math.round(v * k)));
/** the same place of the song always gets the same note */
const scatter = (n: number, of: number): number => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return Math.floor((x - Math.floor(x)) * of);
};

export interface WrittenNote {
  pitch: number;
  velocity: number;
  /** beats */ start: number;
  duration: number;
}
/** the accompaniment of a whole progression as notes, for a clip of `bars` bars */
export function writeAccompaniment(play: PadPlay, tonic: number, s: PadScore, bars: number): WrittenNote[] {
  const hands = new PadHands();
  const out: WrittenNote[] = [];
  const open = new Map<number, WrittenNote>();
  const length = bars * s.bar;
  const run = (m: Move, beat: number): void => {
    for (const x of m.off) {
      const n = open.get(x.pitch);
      if (n) n.duration = Math.min(length, beat + x.late) - n.start;
      open.delete(x.pitch);
    }
    for (const x of m.on) {
      const start = beat + x.late;
      const n = { pitch: x.pitch, velocity: x.velocity, start, duration: Math.min(length - start, x.beats ?? length - start) };
      if (n.duration <= 0) continue;
      out.push(n);
      if (x.beats === null) open.set(x.pitch, n);
    }
  };
  for (let slot = 0; slot < slots(length); slot++) {
    const here = stepAt(play.steps, (slot * SLOT) / s.bar);
    if (!here) continue;
    run(hands.at(slot, chordOfStep(play.steps[here.index], tonic), s, here.end * s.bar - slot * SLOT), slot * SLOT);
  }
  return out;
}

/** where the chords come from: the one that was tapped, or the progression */
export interface PadOrder {
  score: PadScore;
  chord: PadChord | null;
  /** the progression instead of a single chord */
  song: Pick<PadPlay, 'steps' | 'from'> | null;
  tonic: number;
  /** a tapped chord waits for the next beat or bar */
  wait: 'beat' | 'bar' | null;
}
const AHEAD = 0.1;
interface Sounding {
  pitch: number;
  /** a held note, not one of a pattern */
  held: boolean;
  note: PlacedNote;
}

/** Plays chords under a song, for as long as it is let: in the bar and tempo of the song, or by itself. */
export class Accompanist {
  private readonly hands = new PadHands();
  private running = false;
  private rolling = false;
  private next = 0;
  private slot = 0;
  private chord: PadChord | null = null;
  private sounding: Sounding[] = [];
  private shown = '';
  private readonly ticker = new Ticker(() => this.tick(), 20);

  constructor(
    private order: PadOrder,
    private readonly clock: ArpClock,
    private readonly play: (pitch: number, velocity: number, at: number, seconds: number | null) => PlacedNote | null,
    /** the chord that sounds from `at` on; `index` is its place in the progression */
    private readonly show: (chord: PadChord | null, index: number, at: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.align();
    this.ticker.start();
    this.tick();
  }
  /** what is held fades by the release of the sound */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.ticker.stop();
    this.quiet(this.clock.now());
    this.show(null, -1, this.clock.now());
  }
  set(o: PadOrder): void {
    const was = this.order;
    this.order = o;
    if (!this.running) return;
    // a chord that was tapped is heard at once, unless it is meant to wait
    if (o.song || (o.wait && this.chord && was.chord !== o.chord)) return;
    const { score: a } = was;
    const b = o.score;
    if (was.chord === o.chord && a.voicing === b.voicing && a.bass === b.bass && a.octave === b.octave && a.transpose === b.transpose)
      return;
    if (b.mode === 'rhythm' || b.mode === 'arp') return;
    this.chord = o.chord;
    const now = this.clock.now() + 0.004;
    this.act(this.hands.at(this.slot, this.chord, b), now);
    this.tell(-1, now);
  }
  /** everything that sounds goes on with another sound */
  each(f: (n: PlacedNote) => void): void {
    this.sounding.forEach((s) => f(s.note));
  }

  private get slotSec(): number {
    return (SLOT * 60) / this.clock.bpm();
  }
  private align(): void {
    this.rolling = this.clock.rolling();
    const begins = this.rolling ? (this.clock.begins?.() ?? 0) : 0;
    const now = Math.max(this.clock.now() + 0.006, begins);
    // while the count-in runs, a progression waits for its first bar
    if (this.order.song && begins > this.clock.now() + 0.05) this.act(this.hands.at(0, null, this.order.score), this.clock.now());
    this.next = now;
    this.slot = 0;
    if (!this.rolling) return;
    const beat = this.clock.beatAt(now);
    this.slot = Math.ceil(beat / SLOT - 1e-6);
    this.next = now + ((this.slot * SLOT - beat) * 60) / this.clock.bpm();
  }
  private tick(): void {
    if (!this.running) return;
    const now = this.clock.now();
    if (this.clock.rolling() !== this.rolling) {
      this.recall(now);
      this.align();
    } else if (this.next < now - 0.2) this.align();
    this.revive(now);
    while (this.next < now + AHEAD) {
      const { score, song, tonic, wait } = this.order;
      let left = Infinity;
      let index = -1;
      if (song) {
        const bars = (this.slot * SLOT) / score.bar - (this.rolling ? song.from - 1 : 0);
        const here = stepAt(song.steps, bars);
        this.chord = here ? chordOfStep(song.steps[here.index], tonic) : null;
        if (here) {
          index = here.index;
          left = (here.end - bars) * score.bar;
        }
      } else if (this.chord !== this.order.chord) {
        const grid = wait && this.chord ? slots(wait === 'bar' ? score.bar : 1) : 1;
        if (this.slot % grid === 0) this.chord = this.order.chord;
      }
      this.act(this.hands.at(this.slot, this.chord, score, left), this.next);
      this.tell(index, this.next);
      this.slot++;
      this.next += this.slotSec;
      if (!this.rolling) continue;
      // the grid is the song's: tempo changes and jumps of the loop are followed
      const place = this.clock.beatAt(this.next) / SLOT;
      const near = Math.round(place);
      if (Math.abs(place - near) < 0.45) this.next -= (place - near) * this.slotSec;
      this.slot = near;
    }
    this.sounding = this.sounding.filter((s) => s.held || s.note.voice.endAt > now);
  }
  private act(m: Move, at: number): void {
    if (!m.off.length && !m.on.length) return;
    const beat = 60 / this.clock.bpm();
    for (const x of m.off) {
      const s = this.sounding.find((k) => k.held && k.pitch === x.pitch);
      if (!s) continue;
      s.held = false;
      s.note.release(at + x.late * beat);
    }
    for (const x of m.on) {
      const note = this.play(x.pitch, x.velocity, at + x.late * beat, x.beats === null ? null : Math.max(0.05, x.beats * beat));
      if (note) this.sounding.push({ pitch: x.pitch, held: x.beats === null, note });
    }
  }
  private tell(index: number, at: number): void {
    const now = `${index}|${this.chord?.root}|${this.chord?.quality}`;
    if (now === this.shown) return;
    this.shown = now;
    this.show(this.chord, index, at);
  }
  /** a jump in the song silences its tracks: what the hands still hold is struck again */
  private revive(now: number): void {
    const gone = this.sounding.filter((s) => s.held && s.note.voice.endAt <= now);
    if (!gone.length) return;
    this.sounding = this.sounding.filter((s) => !gone.includes(s));
    for (const s of gone) {
      s.note.release(now);
      this.hands.down.delete(s.pitch);
    }
    this.hands.again();
  }
  /** takes back what has not sounded yet */
  private recall(now: number): void {
    this.sounding = this.sounding.filter((s) => {
      if (s.note.voice.startAt <= now) return true;
      s.note.voice.kill(now);
      s.note.undo?.();
      if (s.held) this.hands.down.delete(s.pitch);
      return false;
    });
    // the chord is looked at afresh; what is held of it already stays
    this.hands.again();
  }
  private quiet(now: number): void {
    this.recall(now);
    for (const s of this.sounding) s.note.release(now);
    this.sounding = [];
    this.hands.forget();
    this.chord = null;
    this.shown = '';
  }
}
