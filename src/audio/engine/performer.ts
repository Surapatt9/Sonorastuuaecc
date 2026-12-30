import type { Id, InstrumentState } from '@/model/types';
import type { Instrument, Voice } from '../instruments/types';
import { Arpeggiator, type ArpClock, type ArpNote } from './arpeggiator';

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
  /** the same notes for a MIDI device: `seconds` null starts a note that lasts until it is sent again with velocity 0 */
  out?(t: Target, pitch: number, velocity: number, at: number, seconds: number | null): void;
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
  to: Target | null;
  /** its length was fixed when it began, so letting go changes nothing */
  timed: boolean;
  /** what it sounds, after transposing */
  sounds: number;
  target: string;
  arp: Arpeggiator | null;
  voice: Voice | null;
  note: PerformedNote | null;
}
const NONE: ReadonlyMap<number, number> = new Map();
const BEND = 2;
/** how far a string can be slid without being plucked again; as far as the pitch curve of a track reaches */
export const SLIDE = 12;
/** the least a key that is only touched sounds, in seconds */
const TAP = 0.05;

/** Live playing: keys on screen, the computer keyboard and MIDI devices all end up here. */
export class Performer {
  private held = new Map<string, Held>();
  private sustained: Held[] = [];
  private sustainOn = false;
  private readonly listeners = new Set<(e: PerformerEvent) => void>();
  private readonly arps = new Map<string, Arpeggiator>();
  private readonly wheels = new Map<string, Record<Wheel, number>>();
  private readonly downs = new Map<string, Map<number, number>>();
  /** targets of running arpeggios as they are now: a sound that is not in a song changes with every knob */
  private readonly now = new Map<string, Target>();
  private readonly slid = new Map<string, Target>();
  /** set while a recording runs */
  sink: Take | null = null;
  /** semitones added to everything that is played, except drums */
  transpose = 0;
  /** beats that every note lasts; 0 is as long as the key is down */
  length = 0;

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
    if (t && this.slid.has(target)) this.slide(0, at, t);
    const h: Held = {
      pitch,
      to: t,
      timed: !drum && this.length > 0,
      sounds,
      target,
      arp: t && inst && !drum ? this.arp(t, target) : null,
      voice: null,
      note: null,
    };
    this.held.set(id, h);
    if (h.arp) h.arp.press(sounds, velocity);
    else {
      const now = this.ctx.currentTime;
      const seconds = h.timed ? (this.length * 60) / this.host.clock.bpm() : null;
      const voice = inst?.play(sounds, velocity, now, seconds) ?? null;
      if (!h.timed) h.voice = voice;
      if (t) this.host.out?.(t, sounds, velocity, now, seconds);
      const beat = this.sink?.beat(this.audibleAt(at)) ?? null;
      if (beat !== null) {
        const note: PerformedNote = {
          pitch: sounds,
          velocity,
          start: beat,
          end: h.timed ? beat + this.length : Infinity,
          track: to && 'track' in to ? to.track : undefined,
        };
        if (!h.timed) h.note = note;
        this.sink!.begin(note);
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
    else if (h.timed) {
      /* it ends by itself */
    } else if (this.sustainOn && h.voice) this.sustained.push(h);
    else this.end(h, at);
    this.mark(h.target, pitch, false, 0);
  }
  private end(h: Held, at?: number): void {
    // a tap may come and go in the same instant: the string still sounds
    h.voice?.release(Math.max(this.ctx.currentTime, h.voice.startAt + TAP));
    if (h.to) this.host.out?.(h.to, h.sounds, 0, this.ctx.currentTime, null);
    this.finish(h, at);
  }
  private finish(h: Held, at?: number): void {
    if (!h.note || !this.sink) return;
    h.note.end = this.sink.beat(this.audibleAt(at)) ?? h.note.start;
    h.note = null;
  }

  get clock(): ArpClock {
    return this.host.clock;
  }

  /* ---- notes that are placed ahead of time: arpeggios and strumming patterns ---- */

  /** `show` lights the note up while it sounds */
  place(t: Target, pitch: number, velocity: number, at: number, seconds: number, show = false): ArpNote | null {
    const { clock } = this.host;
    const voice = this.host.instrument(t)?.play(pitch, velocity, clock.rolling() ? at + this.host.lead(t) : at, seconds);
    if (!voice) return null;
    this.host.out?.(t, pitch, velocity, at, seconds);
    const undo: (() => void)[] = [];
    let dark: (() => void) | undefined;
    if (show) {
      const key = targetKey(t);
      const wait = Math.max(0, at - clock.now()) * 1000;
      const shown = pitch - this.transpose;
      let on = false;
      const start = setTimeout(() => {
        on = true;
        this.mark(key, shown, true, velocity);
      }, wait);
      // dark for a moment before the same string is hit again
      const end = setTimeout(
        () => {
          on = false;
          this.mark(key, shown, false, 0);
        },
        wait + Math.max(40, seconds * 1000 - 30),
      );
      dark = () => {
        clearTimeout(start);
        clearTimeout(end);
        if (on) this.mark(key, shown, false, 0);
        on = false;
      };
      undo.push(dark);
    }
    // what is recorded are the notes that sound, not the chord that is held
    const start = this.sink?.exact(at) ?? null;
    let note: PerformedNote | undefined;
    if (start !== null) {
      const sink = this.sink!;
      const track = 'track' in t ? t.track : undefined;
      const mine: PerformedNote = { pitch, velocity, start, end: start + (seconds * clock.bpm()) / 60, track };
      note = mine;
      sink.begin(mine);
      undo.push(() => sink.drop(mine));
    }
    return {
      voice,
      undo: undo.length ? () => undo.forEach((f) => f()) : undefined,
      cut: (time) => {
        if (voice.endAt <= time || voice.startAt > time) return;
        voice.kill(time);
        if (time <= clock.now() + 0.01) dark?.();
        this.host.out?.(t, pitch, 0, time, null);
        const end = this.sink?.exact(time) ?? null;
        if (note && end !== null && end > note.start) note.end = Math.min(note.end, end);
      },
    };
  }

  private arp(t: Target, key: string): Arpeggiator | null {
    this.now.set(key, t);
    const s = this.host.state(t)?.arp;
    if (!s?.enabled) return null;
    let a = this.arps.get(key);
    if (!a) {
      a = new Arpeggiator(s, this.host.clock, (pitch, velocity, at, seconds) =>
        this.place(this.now.get(key) ?? t, pitch, velocity, at, seconds),
      );
      this.arps.set(key, a);
    }
    a.set(s);
    return a;
  }
  /** the settings of an arpeggiator changed while it may be running */
  syncArp(t: Target | null): void {
    const key = targetKey(t);
    if (t) this.now.set(key, t);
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
  /**
   * A finger that slides along the string: what rings moves on without being plucked again. It is written down as the
   * pitch curve of the track, so the song plays it back the same way.
   */
  slide(semitones: number, at?: number, to?: Target): void {
    const t = to ?? this.host.target();
    if (!t || this.host.isDrum(t)) return;
    const key = targetKey(t);
    const s = this.wheels.get(key) ?? { pitch: 0, mod: 0 };
    this.wheels.set(key, s);
    const range = this.host.state(t)?.params.bendRange;
    const scale = typeof range === 'number' ? range : BEND;
    const st = Math.max(-SLIDE, Math.min(SLIDE, semitones));
    const old = s.pitch * scale;
    if (Math.abs(old - st) < 1e-6) return;
    s.pitch = st / scale;
    if (st) this.slid.set(key, t);
    else this.slid.delete(key);
    this.host.instrument(t)?.bend?.(st, this.ctx.currentTime);
    const beat = this.sink?.beat(this.audibleAt(at)) ?? null;
    if (beat !== null) this.sink!.wheel('pitch', st, old, beat, 'track' in t ? t.track : undefined);
    this.emit({ type: 'wheel', wheel: 'pitch', value: Math.max(-1, Math.min(1, s.pitch)), target: key });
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

  /**
   * Another sound has taken the place of the one behind `t`. Keys that are down keep the sound they were struck with until
   * they are let go; what only the pedal still held ends, and the new instrument learns where the wheels stand.
   */
  exchanged(t: Target): void {
    const key = targetKey(t);
    const over = this.sustained.filter((h) => h.target === key);
    this.sustained = this.sustained.filter((h) => h.target !== key);
    for (const h of over) this.end(h);
    const w = this.wheels.get(key);
    const inst = w && (w.pitch || w.mod) ? this.host.instrument(t) : null;
    if (!w || !inst) return;
    const range = this.host.state(t)?.params.bendRange;
    if (w.pitch) inst.bend?.(w.pitch * (typeof range === 'number' ? range : BEND), this.ctx.currentTime);
    if (w.mod) inst.wheel?.(w.mod, this.ctx.currentTime);
  }
  /** the same for a sound that belongs to no track, where the new one is a target of its own */
  leave(t: Target): void {
    const key = targetKey(t);
    this.arps.get(key)?.stop();
    this.arps.delete(key);
    if (this.wheelOf('pitch', t)) this.wheel('pitch', 0, undefined, t);
    this.exchanged(t);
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
    for (const t of [...this.slid.values()]) this.slide(0, undefined, t);
  }
}
