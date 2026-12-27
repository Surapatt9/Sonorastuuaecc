import { songEnd } from '@/model/clips';
import { barLength, beatLength, beatsToSeconds, clamp } from '@/model/time';
import type { Project } from '@/model/types';
import type { MixGraph } from './graph';
import type { Metronome } from './metronome';
import type { Sequencer } from './sequencer';
import { Ticker } from './ticker';

export type TransportState = 'stopped' | 'counting' | 'playing' | 'recording';
/** from context time `time` on, the song runs from `beat` at `bpm` */
export interface Segment {
  time: number;
  beat: number;
  bpm: number;
}
export interface PlayOptions {
  record?: boolean;
  countInBars?: number;
}

const BASE_LOOKAHEAD = 0.12;
const MIN_LOOP = 0.25;

/** The clock of the studio: knows where the song is and hands upcoming beats to the sequencer just in time. */
export class Transport {
  state: TransportState = 'stopped';
  metronomeOn = false;
  autoStop = true;
  private segs: Segment[] = [];
  /** everything before this beat has been scheduled */
  private cursor = 0;
  private chase = true;
  private parked = 0;
  private origin = 0;
  private songStart = 0;
  private lookAhead = BASE_LOOKAHEAD;
  private lastTick = 0;
  private wrapped = false;
  private readonly ticker = new Ticker(() => this.tick());
  private readonly listeners = new Set<() => void>();
  /** a loop came round: (time of the wrap, beat it jumped to) */
  onWrap: ((time: number, beat: number) => void) | null = null;
  onEnded: (() => void) | null = null;

  constructor(
    private readonly ctx: AudioContext,
    private readonly graph: MixGraph,
    private readonly seq: Sequencer,
    private readonly metronome: Metronome,
    private project: Project,
  ) {}

  on(l: () => void): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }
  private emit(): void {
    this.listeners.forEach((l) => l());
  }
  private setState(s: TransportState): void {
    if (s !== this.state) {
      this.state = s;
      this.emit();
    }
  }
  get rolling(): boolean {
    return this.state !== 'stopped';
  }

  /** how long a scheduled sound takes to leave the speakers */
  get outputLatency(): number {
    const l = this.ctx.outputLatency;
    return Number.isFinite(l) && l > 0 ? l : this.ctx.baseLatency || 0;
  }
  /** context time of the sound that is audible right now */
  audibleNow(): number {
    return this.ctx.currentTime - this.outputLatency;
  }

  beatAt(time: number): number {
    let s = this.segs[0];
    if (!s) return this.parked;
    for (const x of this.segs) if (x.time <= time) s = x;
    return s.beat + (Math.max(0, time - s.time) * s.bpm) / 60;
  }
  timeAt(beat: number): number {
    const s = this.segs[this.segs.length - 1];
    return s.time + beatsToSeconds(beat - s.beat, s.bpm);
  }

  /** what the listener hears now, in beats */
  position(): number {
    if (this.state === 'stopped' || this.state === 'counting') return this.parked;
    return Math.max(0, this.beatAt(this.audibleNow() - this.graph.latency));
  }
  /** counted beats left before a recording starts, null when not counting */
  countdown(): { left: number; total: number } | null {
    if (this.state !== 'counting') return null;
    const bl = beatsToSeconds(beatLength(this.project.timeSignature), this.project.bpm);
    const left = Math.ceil((this.songStart - this.audibleNow()) / bl - 1e-3);
    return { left: Math.max(1, left), total: this.project.timeSignature.beats };
  }
  /** passes of the song since playback began, for placing recordings */
  get startTime(): number {
    return this.songStart;
  }
  get startBeat(): number {
    return this.origin;
  }

  play(opt: PlayOptions = {}): void {
    if (this.rolling) return;
    this.seq.held.clear();
    const { ctx, project: p } = this;
    const t0 = ctx.currentTime + 0.06;
    this.origin = this.parked;
    const bars = opt.countInBars ?? 0;
    const lead = bars * barLength(p.timeSignature);
    this.songStart = t0 + beatsToSeconds(lead, p.bpm);
    this.segs = [{ time: this.songStart, beat: this.parked, bpm: p.bpm }];
    this.cursor = this.parked;
    this.chase = true;
    this.wrapped = false;
    this.lastTick = ctx.currentTime;
    this.lookAhead = BASE_LOOKAHEAD;
    this.wantRecord = !!opt.record;
    if (bars > 0) {
      // counted as the bars right before the song, so a start in the middle of a bar counts into that beat
      const bar = barLength(p.timeSignature);
      const from = this.parked % bar;
      this.metronome.schedule(from, from + lead, p.timeSignature, (b) => t0 + beatsToSeconds(b - from, p.bpm));
      this.setState('counting');
    } else this.setState(opt.record ? 'recording' : 'playing');
    this.tick();
    this.ticker.start();
  }
  private wantRecord = false;

  /** `park` is where the playhead rests afterwards; default: where it is now */
  stop(park?: number): void {
    if (!this.rolling) {
      if (park !== undefined) {
        this.parked = Math.max(0, park);
        this.seq.rest(this.project, this.parked);
        this.emit();
      }
      return;
    }
    const at = this.position();
    this.ticker.stop();
    this.metronome.cancel();
    this.seq.stop(this.ctx.currentTime + 0.004);
    this.parked = Math.max(0, park ?? at);
    this.segs = [];
    this.seq.rest(this.project, this.parked);
    this.setState('stopped');
  }

  seek(beat: number): void {
    const b = Math.max(0, beat);
    if (this.state === 'stopped') {
      this.parked = b;
      this.seq.rest(this.project, b);
      this.emit();
      return;
    }
    if (this.state !== 'playing') return;
    const now = this.ctx.currentTime;
    this.metronome.cancel();
    this.seq.stop(now + 0.004);
    const t = now + 0.03;
    this.segs = [{ time: t, beat: b, bpm: this.project.bpm }];
    this.cursor = b;
    this.chase = true;
    this.parked = b;
    this.wrapped = false;
    this.tick();
    this.emit();
  }

  setProject(p: Project): void {
    const prev = this.project;
    this.project = p;
    if (!this.rolling) {
      if (
        prev.id !== p.id ||
        p.tracks.some((t, i) => t.automation !== prev.tracks[i]?.automation || t.instrument !== prev.tracks[i]?.instrument)
      )
        this.seq.rest(p, this.parked);
      return;
    }
    const tempo = prev.bpm !== p.bpm;
    const loop = prev.loop !== p.loop;
    if (!tempo && !loop && prev.tracks === p.tracks) return;
    const at = this.timeAt(this.cursor);
    if (tempo) this.segs.push({ time: at, beat: this.cursor, bpm: p.bpm });
    this.seq.reconcile(p, at, tempo || loop);
    // restarted clips must be scheduled before the old ones fade out
    this.tick();
  }

  private loop(): { start: number; end: number } | null {
    const l = this.project.loop;
    return l.enabled && l.end - l.start >= MIN_LOOP && this.cursor < l.end - 1e-6 ? l : null;
  }

  private tick(): void {
    if (!this.rolling) return;
    const { ctx } = this;
    const now = ctx.currentTime;
    // a busy page delivers ticks late: look further ahead for a while, then relax
    const gap = now - this.lastTick;
    this.lastTick = now;
    this.lookAhead = clamp(Math.max(gap * 2 + 0.04, this.lookAhead * 0.995), BASE_LOOKAHEAD, 1.2);
    if (this.state === 'counting' && now >= this.songStart - 0.01) this.setState(this.wantRecord ? 'recording' : 'playing');
    const horizon = now + this.lookAhead;
    for (let guard = 0; guard < 64; guard++) {
      const s = this.segs[this.segs.length - 1];
      const timeAt = (b: number): number => s.time + beatsToSeconds(b - s.beat, s.bpm);
      if (timeAt(this.cursor) >= horizon) break;
      // after a stall, skip what can no longer be played on time instead of playing it all at once
      const late = now - timeAt(this.cursor);
      if (late > 0.25) {
        this.skip(this.cursor + (late * s.bpm) / 60, now);
        continue;
      }
      const loop = this.loop();
      let to = s.beat + ((horizon - s.time) * s.bpm) / 60;
      const wall = loop && to >= loop.end;
      if (wall) to = loop.end;
      this.seq.automate(this.project, this.cursor, to, timeAt, this.chase);
      this.seq.schedule(this.project, this.cursor, to, timeAt, this.chase, loop ? loop.end : Infinity);
      if (this.metronomeOn) this.metronome.schedule(this.cursor, to, this.project.timeSignature, timeAt);
      this.cursor = to;
      this.chase = false;
      if (wall) {
        const t = timeAt(loop.end);
        this.segs.push({ time: t, beat: loop.start, bpm: this.project.bpm });
        this.cursor = loop.start;
        this.chase = true;
        this.wrapped = true;
        this.seq.wrap();
        this.onWrap?.(t, loop.start);
      }
    }
    while (this.segs.length > 2 && this.segs[1].time < now - 4) this.segs.shift();
    if (this.state === 'playing' && this.autoStop && !this.loop()) {
      const end = songEnd(this.project);
      const bar = barLength(this.project.timeSignature);
      if (end > 0 && this.origin < end && this.position() > Math.ceil(end / bar - 1e-6) * bar + bar) {
        this.onEnded?.();
      }
    }
  }

  private skip(beat: number, now: number): void {
    const loop = this.loop();
    if (loop && beat >= loop.end) beat = loop.start + ((beat - loop.end) % (loop.end - loop.start));
    this.segs.push({ time: now, beat, bpm: this.project.bpm });
    this.cursor = beat;
    this.chase = true;
    this.seq.reconcile(this.project, now, true);
  }

  get didWrap(): boolean {
    return this.wrapped;
  }
  /** song passes with their context times, oldest first */
  segments(): readonly Segment[] {
    return this.segs;
  }
  dispose(): void {
    this.ticker.stop();
    this.listeners.clear();
  }
}
