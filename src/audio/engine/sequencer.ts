import { steps, valueAt } from '@/model/automation';
import { clipEnd, playedNotes, type PlayedNote } from '@/model/clips';
import { beatsToSeconds, dbToGain } from '@/model/time';
import type { AudioClip, Id, MidiClip, Project, Track } from '@/model/types';
import { targetOf } from '../automation/targets';
import { getPreset, isDrumPreset } from '../instruments/presets';
import type { Voice } from '../instruments/types';
import { clipSignature, playClip, type PlayingClip } from './clipPlayer';
import type { MixGraph } from './graph';

export type BufferSource = (assetId: Id) => AudioBuffer | null;
export type MidiSink = (deviceId: string, channel: number, pitch: number, velocity: number, start: number, end: number) => void;

interface Sounding {
  voice: Voice;
  trackId: Id;
  clipId: Id;
  noteId: Id;
}

/**
 * Turns a stretch of the song into sound. The live transport calls it for the next tenth of a second, an export for
 * the next few bars; the result is identical.
 */
export class Sequencer {
  private clips = new Map<Id, { playing: PlayingClip; trackId: Id }>();
  private notes: Sounding[] = [];
  private readonly buf: PlayedNote[] = [];
  /** where every curve was left, by lane */
  private curves = new Map<Id, { value: number; idle: number | null }>();
  /** controls that a hand has taken over, as `track|target`; their curves rest until playback starts again */
  readonly held = new Set<string>();

  constructor(
    private readonly graph: MixGraph,
    private readonly buffers: BufferSource,
    private readonly midi?: MidiSink,
  ) {}

  /** where a track's notes go: its own instrument, or that of the track it is routed to */
  target(p: Project, t: Track): Track | null {
    if (t.midiOut?.type === 'track') {
      const id = t.midiOut.trackId;
      const x = p.tracks.find((k) => k.id === id);
      return x?.instrument ? x : null;
    }
    return t.instrument ? t : null;
  }

  /**
   * Schedule everything that begins in [from, to). `timeAt` maps beats to context time. `chase` also starts notes that
   * were already sounding at `from`, and `wall` is the beat at which this pass ends (the loop's right edge).
   */
  schedule(p: Project, from: number, to: number, timeAt: (beat: number) => number, chase: boolean, wall = Infinity, only?: Set<Id>): void {
    const { graph } = this;
    const now = graph.ctx.currentTime;
    for (const t of p.tracks) {
      if (only && !only.has(t.id)) continue;
      if (t.type === 'audio') {
        for (const c of t.clips) if (c.kind === 'audio') this.audio(p, t, c, from, to, timeAt, wall);
        continue;
      }
      if (!t.clips.length) continue;
      const device = t.midiOut?.type === 'device' ? t.midiOut : null;
      const target = device ? null : this.target(p, t);
      const ch = target ? graph.channel(target.id) : null;
      const inst = ch?.instrument;
      const late = device ? graph.trackLatency : (ch?.lead ?? 0);
      if (!device && !inst) continue;
      const routed = target?.id !== t.id;
      if (routed && !graph.audible.has(t.id)) continue;
      const drum = !!target?.instrument && isDrumPreset(target.instrument.presetId);
      const scale = routed ? dbToGain(t.volume) : 1;
      for (const c of t.clips) {
        if (c.kind !== 'midi') continue;
        const buf = this.buf;
        buf.length = 0;
        playedNotes(c, from, to, 'start', buf);
        const begun = buf.length;
        if (chase && !drum) playedNotes(c, from, to, 'overlap', buf);
        for (let i = 0; i < buf.length; i++) {
          const n = buf[i];
          const start = timeAt(i < begun ? Math.max(from, n.start) : from) + late;
          const end = timeAt(Math.min(n.end, wall)) + late;
          const vel = Math.max(1, Math.min(127, Math.round(n.velocity * scale)));
          if (device) {
            this.midi?.(device.deviceId, device.channel, n.pitch, vel, start, end);
            continue;
          }
          const voice = inst!.play(n.pitch, vel, start, Math.max(0.01, end - start));
          if (voice && graph.live && voice.endAt - start > 0.25) this.notes.push({ voice, trackId: t.id, clipId: c.id, noteId: n.note.id });
        }
      }
    }
    if (this.notes.length > 64) this.notes = this.notes.filter((x) => x.voice.endAt > now);
  }

  /** instruments that have to know a whole song before an export begins */
  needsAll(p: Project, t: Track): boolean {
    const x = t.type === 'audio' || t.midiOut?.type === 'device' ? null : this.target(p, t);
    return !!x?.instrument && getPreset(x.instrument.presetId).engine === 'pro';
  }

  /**
   * Move everything that follows a curve through [from, to). With `chase` the controls first jump to where they belong.
   * An export asks for the curves an instrument has to know in advance and for the others separately.
   */
  automate(p: Project, from: number, to: number, timeAt: (beat: number) => number, chase: boolean, part?: 'instrument' | 'mixer'): void {
    for (const t of p.tracks) {
      if (!t.automation?.length) continue;
      const own = this.graph.channel(t.id);
      if (!own) continue;
      const early = part ? this.needsAll(p, t) : false;
      for (const lane of t.automation) {
        const kind = lane.target.split(':')[0];
        const plays = kind === 'pitch' || kind === 'mod' || kind === 'inst';
        if (!lane.enabled || !lane.points.length || this.held.has(`${t.id}|${lane.target}`)) continue;
        if (part && (part === 'instrument') !== (early && plays)) continue;
        const def = targetOf(t, lane.target)?.def;
        if (!def) continue;
        // the wheels of a MIDI track belong to whatever instrument it plays
        const x = kind === 'pitch' || kind === 'mod' || kind === 'expression' ? this.target(p, t) : t;
        const ch = x && x !== t ? this.graph.channel(x.id) : own;
        if (!ch) continue;
        let last = this.curves.get(lane.id);
        if (chase || !last) {
          last = { value: valueAt(lane.points, from, def), idle: null };
          this.curves.set(lane.id, last);
          ch.automate(lane.target, last.value, timeAt(from), true);
        }
        const same = (def.max - def.min) * 1e-6;
        for (const s of steps(lane.points, from, to, def)) {
          const at = timeAt(s.beat);
          if (!s.jump && Math.abs(s.value - last.value) <= same) {
            last.idle = at;
            continue;
          }
          // a line may only start where the flat stretch ends
          if (last.idle !== null) ch.automate(lane.target, last.value, last.idle, false);
          ch.automate(lane.target, s.value, at, s.jump);
          last.value = s.value;
          last.idle = null;
        }
      }
    }
  }
  /** a hand let go: the curve takes over again from where the song is */
  release(trackId: Id, target: string, laneId?: Id): void {
    this.held.delete(`${trackId}|${target}`);
    if (laneId) this.curves.delete(laneId);
  }
  /** with the song standing still, put every curve where the playhead is */
  rest(p: Project, beat: number): void {
    this.curves.clear();
    if (!p.tracks.some((t) => t.automation?.length)) return;
    const now = this.graph.ctx.currentTime;
    this.graph.cancelCurves(now);
    this.automate(p, beat, beat, () => now, true);
    this.curves.clear();
  }

  private audio(p: Project, t: Track, c: AudioClip, from: number, to: number, timeAt: (b: number) => number, wall: number): void {
    if (c.muted || c.start >= to || this.clips.has(c.id)) return;
    const end = clipEnd(c, p.bpm);
    if (end <= from) return;
    const buffer = this.buffers(c.assetId);
    const ch = this.graph.channel(t.id);
    if (!buffer || !ch) return;
    const at = Math.max(c.start, from);
    const playing = playClip(
      this.graph.ctx,
      c,
      buffer,
      ch.clips,
      timeAt(at),
      beatsToSeconds(at - c.start, p.bpm),
      wall < end ? timeAt(wall) : Infinity,
    );
    if (playing) this.clips.set(c.id, { playing, trackId: t.id });
  }

  /** at the right edge of a loop the next pass begins with a clean slate */
  wrap(): void {
    this.clips.clear();
    this.curves.clear();
  }

  /** apply edits made while playing; clips that moved are restarted at `at`, the end of what is already scheduled */
  reconcile(p: Project, at: number, restart: boolean): void {
    const audio = new Map<Id, AudioClip>();
    const midi = new Map<Id, MidiClip>();
    for (const t of p.tracks)
      for (const c of t.clips)
        if (c.kind === 'audio') audio.set(c.id, c);
        else midi.set(c.id, c);
    for (const [id, x] of this.clips) {
      const c = audio.get(id);
      if (!c || restart || clipSignature(c) !== x.playing.signature || !p.tracks.some((t) => t.id === x.trackId && t.clips.includes(c))) {
        x.playing.stop(at);
        this.clips.delete(id);
      } else x.playing.setGain(c.gain);
    }
    const now = this.graph.ctx.currentTime;
    this.notes = this.notes.filter((s) => {
      if (s.voice.endAt <= now) return false;
      const c = midi.get(s.clipId);
      if (c && !c.muted && c.notes.some((n) => n.id === s.noteId)) return true;
      s.voice.release(now);
      return false;
    });
  }

  stop(at: number): void {
    for (const x of this.clips.values()) x.playing.stop(at);
    this.clips.clear();
    this.notes = [];
    this.curves.clear();
    this.graph.stopNotes(at);
  }
}
