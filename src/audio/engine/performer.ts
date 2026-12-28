import type { Id, InstrumentState } from '@/model/types';
import type { Instrument, Voice } from '../instruments/types';
import { Arpeggiator, type ArpClock } from './arpeggiator';

/** what a key sounds through: a track, or a sound that is played outside the song */
export type Target = { track: Id } | { sound: InstrumentState };
export const targetKey = (t: Target | null): string => (!t ? '' : 'track' in t ? t.track : `sound:${t.sound.presetId}`);

export interface PerformedNote {
  pitch: number;
  velocity: number;
  /** beats */ start: number;
  end: number;
  /** played on this track in particular, not simply on whatever is being recorded */
  track?: Id;
}
export type Wheel = 'pitch' | 'mod';
export type PerformerEvent =
  | { type: 'key'; pitch: number; on: boolean; velocity: number; target: string }
  | { type: 'wheel'; wheel: Wheel; value: number; target: string }
  | { type: 'pedal'; on: boolean };

export interface PerformerHost {
  target(): Target | null;
  instrument(t: Target): Instrument | null;
  /** settings of the sound behind a target: its arpeggiator, its bend range */
  state(t: Target): InstrumentState | undefined;
  isDrum(t: Target): boolean;
  outputLatency(): number;
  /** seconds the notes of this target have to wait for slower tracks when they follow the song's grid */
  lead(t: Target): number;
  clock: ArpClock;
}
/** where a performance goes while it is being recorded */
export interface Take {
  /** the song at a moment that was heard; null means "not part of the take" */
  beat(time: number): number | null;
  /** the song at a moment something is scheduled for */
  exact(time: number): number | null;
  begin(n: PerformedNote): void;
  drop(n: PerformedNote): void;
  /** semitones or %, with the value the wheel came from */
  wheel(w: Wheel, value: number, before: number, beat: number, track?: Id): void;
}
interface Held {
  /** the key as pressed */
  pitch: number;
  /** what it sounds, after transposing */
  sounds: number;
  target: string;
  arp: Arpeggiator | null;
  voice: Voice | null;
  note: PerformedNote | null;
}
const NONE: ReadonlyMap<number, number> = new Map();
const BEND = 2;

/** Live playing: keys on screen, the computer keyboard and MIDI devices all end up here. */
export class Performer {
  private held = new Map<string, Held>();
  private sustained: Held[] = [];
  private sustainOn = false;
  private readonly listeners = new Set<(e: PerformerEvent) => void>();
  private readonly arps = new Map<string, Arpeggiator>();
  private readonly wheels = new Map<string, Record<Wheel, number>>();
  private readonly downs = new Map<string, Map<number, number>>();
  /** set while a recording runs */
  sink: Take | null = null;
  /** semitones added to everything that is played, except drums */
  transpose = 0;

  constructor(
    private readonly ctx: AudioContext,
    private readonly host: PerformerHost,
  ) {}
  on(l: (e: PerformerEvent) => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private emit(e: PerformerEvent): void {
    this.listeners.forEach((l) => l(e));
  }

  /** which moment of the music was leaving the speakers when something happened */
  audibleAt(eventTime = performance.now()): number {
    const t = this.ctx.getOutputTimestamp?.();
    const now = performance.now();
    if (t?.performanceTime && t.contextTime && now - t.performanceTime < 500 && now - t.performanceTime > -50)
      return t.contextTime + (eventTime - t.performanceTime) / 1000;
    return this.ctx.currentTime - this.host.outputLatency() - (now - eventTime) / 1000;
  }

  /** keys that are down on an instrument */
  downOn(target: string): ReadonlyMap<number, number> {
    return this.downs.get(target) ?? NONE;
  }
  /** keys that are down on whatever has the focus, for highlighting */
  get down(): ReadonlyMap<number, number> {
    return this.downOn(targetKey(this.host.target()));
  }
  private mark(target: string, pitch: number, on: boolean, velocity: number): void {
    let m = this.downs.get(target);
    if (!m) this.downs.set(target, (m = new Map()));
    const n = (m.get(pitch) ?? 0) + (on ? 1 : -1);
    if (n > 0) m.set(pitch, n);
    else m.delete(pitch);
    this.emit({ type: 'key', pitch, on, velocity, target });
  }

  /** `to` plays a particular instrument instead of the one that has the focus */
  noteOn(pitch: number, velocity: number, source = 'ui', at?: number, to?: Target): void {
    const id = `${source}|${pitch}`;
    if (this.held.has(id)) this.noteOff(pitch, source, at);
    const t = to ?? this.host.target();
    const inst = t ? this.host.instrument(t) : null;
    const target = targetKey(t);
    const drum = !!t && this.host.isDrum(t);
    const sounds = Math.max(0, Math.min(127, drum ? pitch : pitch + this.transpose));
    const h: Held = { pitch, sounds, target, arp: t && inst && !drum ? this.arp(t, target) : null, voice: null, note: null };
    this.held.set(id, h);
    if (h.arp) h.arp.press(sounds, velocity);
    else {
      h.voice = inst?.play(sounds, velocity, this.ctx.currentTime, null) ?? null;
      const beat = this.sink?.beat(this.audibleAt(at)) ?? null;
      if (beat !== null) {
        h.note = { pitch: sounds, velocity, start: beat, end: Infinity, track: to && 'track' in to ? to.track : undefined };
        this.sink!.begin(h.note);
      }
    }
    this.mark(target, pitch, true, velocity);
  }
  noteOff(pitch: number, source = 'ui', at?: number): void {
    const id = `${source}|${pitch}`;
    const h = this.held.get(id);
    if (!h) return;
    this.held.delete(id);
    if (h.arp) h.arp.lift(h.sounds);
    else if (this.sustainOn && h.voice) this.sustained.push(h);
    else this.end(h, at);
    this.mark(h.target, pitch, false, 0);
  }
  private end(h: Held, at?: number): void {
    h.voice?.release(this.ctx.currentTime);
    this.finish(h, at);
  }
  private finish(h: Held, at?: number): void {
    if (!h.note || !this.sink) return;
    h.note.end = this.sink.beat(this.audibleAt(at)) ?? h.note.start;
    h.note = null;
  }

  /* ---- arpeggiator ---- */

  private arp(t: Target, key: string): Arpeggiator | null {
    const s = this.host.state(t)?.arp;
    if (!s?.enabled) return null;
    let a = this.arps.get(key);
    if (!a) {
      const { clock } = this.host;
      a = new Arpeggiator(s, clock, (pitch, velocity, at, seconds) => {
        const voice = this.host.instrument(t)?.play(pitch, velocity, clock.rolling() ? at + this.host.lead(t) : at, seconds);
        if (!voice) return null;
        const start = this.sink?.exact(at) ?? null;
        if (start === null) return { voice };
        // what is recorded are the notes that sound, not the chord that is held
        const track = 'track' in t ? t.track : undefined;
        const note: PerformedNote = { pitch, velocity, start, end: start + (seconds * clock.bpm()) / 60, track };
        const sink = this.sink!;
        sink.begin(note);
        return { voice, undo: () => sink.drop(note) };
      });
      this.arps.set(key, a);
    }
    a.set(s);
    return a;
  }
  /** the settings of an arpeggiator changed while it may be running */
  syncArp(t: Target | null): void {
    const key = targetKey(t);
    const a = this.arps.get(key);
    const s = t ? this.host.state(t)?.arp : undefined;
    if (!a) return;
    if (s?.enabled) a.set(s);
    else {
      a.stop();
      this.arps.delete(key);
    }
  }
  arpRunning(t: Target | null = this.host.target()): boolean {
    return !!this.arps.get(targetKey(t))?.running;
  }

  /* ---- wheels and pedal ---- */

  /** `v` runs from −1 to 1 on the pitch wheel and from 0 to 1 on the modulation wheel */
  wheel(w: Wheel, v: number, at?: number, to?: Target): void {
    const t = to ?? this.host.target();
    if (!t || this.host.isDrum(t)) return;
    const key = targetKey(t);
    const s = this.wheels.get(key) ?? { pitch: 0, mod: 0 };
    this.wheels.set(key, s);
    const old = s[w];
    if (old === v) return;
    s[w] = v;
    const inst = this.host.instrument(t);
    const range = this.host.state(t)?.params.bendRange;
    const scale = w === 'mod' ? 100 : typeof range === 'number' ? range : BEND;
    if (w === 'pitch') inst?.bend?.(v * scale, this.ctx.currentTime);
    else inst?.wheel?.(v, this.ctx.currentTime);
    const beat = this.sink?.beat(this.audibleAt(at)) ?? null;
    if (beat !== null) this.sink!.wheel(w, v * scale, old * scale, beat, 'track' in t ? t.track : undefined);
    this.emit({ type: 'wheel', wheel: w, value: v, target: key });
  }
  wheelOf(w: Wheel, t: Target | null = this.host.target()): number {
    return this.wheels.get(targetKey(t))?.[w] ?? 0;
  }
  get pedal(): boolean {
    return this.sustainOn;
  }
  sustain(on: boolean): void {
    if (on === this.sustainOn) return;
    this.sustainOn = on;
    if (!on) {
      for (const h of this.sustained) this.end(h);
      this.sustained = [];
    }
    this.emit({ type: 'pedal', on });
  }

  /** let go of every key, e.g. when the window loses focus; an arpeggio on hold plays on */
  releaseKeys(): void {
    for (const [id, h] of [...this.held]) this.noteOff(h.pitch, id.split('|')[0]);
    this.sustain(false);
  }
  /** silence: also ends arpeggios and puts the pitch wheel back in the middle */
  releaseAll(): void {
    this.releaseKeys();
    for (const a of this.arps.values()) a.stop();
    this.arps.clear();
    const t = this.host.target();
    if (t && this.wheelOf('pitch', t)) this.wheel('pitch', 0, undefined, t);
  }
  /** notes still held when a recording stops belong to it too */
  flush(): void {
    for (const h of [...this.held.values(), ...this.sustained]) this.finish(h);
  }
}
