import { assetIdsOf } from '@/model/clips';
import { createProject } from '@/model/project';
import type { InstrumentState, Project } from '@/model/types';
import { AssetManager } from '../assets/assetManager';
import { isDrumPreset } from '../instruments/presets';
import type { Instrument } from '../instruments/types';
import { MasterPlayer } from '../master/player';
import { InputManager } from '../recording/inputs';
import { MidiDevices } from '../recording/midiDevices';
import { loadWorklet } from '../worklets/load';
import { MixGraph } from './graph';
import { FreeClick, Metronome } from './metronome';
import { Performer, type Target } from './performer';
import { Preview } from './preview';
import { Sequencer } from './sequencer';
import { Transport } from './transport';

export type LatencyMode = 'interactive' | 'balanced' | 'playback';

/** Everything that makes sound, wired together once per page. */
export class AudioEngine {
  readonly graph: MixGraph;
  readonly metronome: Metronome;
  /** the metronome without a song */
  readonly click: FreeClick;
  readonly transport: Transport;
  readonly performer: Performer;
  readonly preview: Preview;
  readonly inputs: InputManager;
  readonly midi: MidiDevices;
  readonly sequencer: Sequencer;
  /** plays the finished mix on the mastering page */
  readonly player: MasterPlayer;
  /** what live playing sounds through: a track, or a sound being tried out in the library */
  target: Target | null = null;
  project: Project;
  /** tempo of everything that follows a beat while no song is open; null takes it from the song */
  freeBpm: number | null = null;
  /** pads of a MIDI device that were assigned to other drums */
  mapMidi: ((pitch: number) => number) | null = null;
  /** a MIDI device that gets everything that is played by hand */
  thru: { deviceId: string; channel: number } | null = null;

  private constructor(
    readonly ctx: AudioContext,
    readonly assets: AssetManager,
    readonly canRecord: boolean,
  ) {
    assets.sampleRate = ctx.sampleRate;
    this.project = createProject();
    this.graph = new MixGraph(ctx, true);
    this.metronome = new Metronome(ctx, ctx.destination);
    this.sequencer = new Sequencer(
      this.graph,
      (id) => assets.buffer(id),
      (dev, ch, pitch, vel, start, end) => {
        const at = (t: number): number => performance.now() + (t - ctx.currentTime + this.transport.outputLatency) * 1000;
        this.midi.note(dev, ch, pitch, vel, at(start), at(end));
      },
    );
    this.transport = new Transport(ctx, this.graph, this.sequencer, this.metronome, this.project);
    this.click = new FreeClick(ctx, this.metronome, () => this.transport.outputLatency);
    this.performer = new Performer(ctx, {
      target: () => this.target,
      instrument: (t) => this.instrumentOf(t),
      state: (t) => this.stateOf(t),
      isDrum: (t) => {
        const s = this.stateOf(t);
        return !!s && isDrumPreset(s.presetId);
      },
      outputLatency: () => this.transport.outputLatency,
      express: (t, v, at, jump) => {
        if ('sound' in t) this.preview.unit(t.sound).express(v, at, 0, jump);
        else {
          const track = this.routed(t);
          if (track) this.graph.channel(track.id)?.express(v, at, jump);
        }
      },
      lead: (t) => ('track' in t ? (this.graph.channel(this.routed(t)?.id ?? '')?.lead ?? 0) : 0),
      clock: {
        now: () => ctx.currentTime,
        bpm: () => this.bpm,
        rolling: () => this.transport.rolling,
        beatAt: (t) => this.transport.beatAt(t),
        begins: () => this.transport.startTime,
      },
      out: (t, pitch, velocity, at, seconds) => {
        const own = 'track' in t ? this.project.tracks.find((x) => x.id === t.track)?.midiOut : undefined;
        const port = own?.type === 'device' ? own : this.thru;
        if (!port) return;
        if (seconds === null) this.midi.live(port.deviceId, port.channel, pitch, velocity);
        else {
          const from = performance.now() + Math.max(0, at - ctx.currentTime) * 1000;
          this.midi.note(port.deviceId, port.channel, pitch, velocity, from, from + seconds * 1000);
        }
      },
    });
    this.preview = new Preview(ctx, ctx.destination);
    this.player = new MasterPlayer(ctx, ctx.destination);
    this.inputs = new InputManager(ctx);
    this.midi = new MidiDevices({
      noteOn: (p, v, t) => {
        void this.resume();
        this.performer.noteOn(this.mapMidi?.(p) ?? p, v, 'midi', t);
      },
      noteOff: (p, t) => this.performer.noteOff(this.mapMidi?.(p) ?? p, 'midi', t),
      sustain: (on) => this.performer.sustain(on),
      wheel: (w, v, t) => this.performer.wheel(w, v, t),
      control: null,
    });
    this.graph.sync(this.project);
    this.transport.on(() => {
      if (this.transport.state === 'stopped') this.midi.silence();
    });
  }

  /** `buffer` asks for so many samples per block instead of leaving it to the browser */
  static async create(latency: LatencyMode, assets: AssetManager, buffer = 0): Promise<AudioEngine> {
    const ctx = new AudioContext({ latencyHint: buffer ? buffer / 48000 : latency });
    const [, rec] = await Promise.all([MixGraph.prepare(ctx), loadWorklet(ctx, 'recorder')]);
    return new AudioEngine(ctx, assets, rec);
  }

  get bpm(): number {
    return this.freeBpm ?? this.project.bpm;
  }
  /** the track that sounds when a target is played: MIDI tracks may be routed to another one */
  private routed(t: { track: string }): Project['tracks'][number] | undefined {
    const track = this.project.tracks.find((x) => x.id === t.track);
    const to = track?.midiOut?.type === 'track' ? track.midiOut.trackId : null;
    return to ? this.project.tracks.find((x) => x.id === to) : track;
  }
  private instrumentOf(t: Target): Instrument | null {
    if ('sound' in t) {
      this.preview.bpm = this.bpm;
      return this.preview.instrument(t.sound);
    }
    const track = this.routed(t);
    return (track && this.graph.channel(track.id)?.played) ?? null;
  }
  private stateOf(t: Target): InstrumentState | undefined {
    return 'sound' in t ? t.sound : this.routed(t)?.instrument;
  }

  /** browsers only start sound from a click or key press; call this from one */
  async resume(): Promise<boolean> {
    if (this.ctx.state === 'running') return true;
    try {
      await Promise.race([this.ctx.resume(), new Promise((r) => setTimeout(r, 1500))]);
    } catch {
      return false;
    }
    return (this.ctx.state as AudioContextState) === 'running';
  }

  setProject(p: Project): void {
    if (p === this.project) return;
    const swap = p.id !== this.project.id;
    if (swap) this.transport.stop(0);
    const sounds = new Map(this.project.tracks.map((t) => [t.id, this.stateOf({ track: t.id })?.presetId]));
    this.project = p;
    for (const id of assetIdsOf(p)) if (!this.assets.buffer(id) && !this.assets.missing(id)) void this.assets.load(id).catch(() => {});
    this.graph.sync(p);
    for (const t of p.tracks) {
      const was = sounds.get(t.id);
      if (was && was !== this.stateOf({ track: t.id })?.presetId) this.performer.exchanged({ track: t.id });
    }
    this.transport.setProject(p);
    if (swap) this.assets.keepOnly(assetIdsOf(p));
  }
}
