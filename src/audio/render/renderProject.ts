import { assetIdsOf } from '@/model/clips';
import { n, s } from '@/model/params';
import { beatsToSeconds, secondsToBeats } from '@/model/time';
import type { EffectInstance, Id, Project } from '@/model/types';
import { frameSize } from '../dsp/pitch';
import { delaySeconds } from '../effects/defs';
import { MixGraph } from '../engine/graph';
import { Sequencer } from '../engine/sequencer';
import { roomTail } from '../instruments/padStrip';
import { crystalTail } from '../instruments/crystal';
import { RACK_TAIL } from '../instruments/resonator';
import { getPreset, resolveFx, resolveParams } from '../instruments/presets';

export interface RenderOptions {
  project: Project;
  /** beats */
  from: number;
  to: number;
  /** keep what rings on after the end; otherwise the file is exactly as long as the range */
  tail: boolean;
  sampleRate: number;
  loadBuffer: (assetId: Id) => Promise<AudioBuffer>;
  /** render one track on its own, without the master effects */
  soloTrack?: Id;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}
export interface Rendered {
  channels: Float32Array<ArrayBuffer>[];
  sampleRate: number;
}

const CHUNK = 1;

function effectTail(fx: EffectInstance[], bpm: number): number {
  let t = 0;
  for (const e of fx) {
    if (!e.enabled) continue;
    if (e.type === 'reverb') t += n(e.params, 'decay', 1.8) * 1.15 + 0.3;
    // the voices of a shimmer go through two rooms, one after the other
    if (e.type === 'shimmer') t += n(e.params, 'decay', 4.5) * 1.8 + 0.4;
    if (e.type === 'delay') {
      const fb = Math.min(0.95, n(e.params, 'feedback', 35) / 100);
      t += delaySeconds(e.params, bpm) * (1 + (fb > 0.02 ? Math.log(0.0006) / Math.log(fb) : 1));
    }
    if (e.type === 'chorus' || e.type === 'phaser' || e.type === 'flanger' || e.type === 'ensemble') t += 0.3;
    if (e.type === 'pitch' || e.type === 'harmony') t += 0.1;
  }
  return t;
}
/** seconds by which look-ahead and pitch effects can make a song late; the finished file is moved back by them */
function lateness(p: Project, rate: number): number {
  const of = (fx: readonly EffectInstance[]): number =>
    fx.reduce((t, e) => {
      if (!e.enabled) return t;
      return t + (e.type === 'pitch' || e.type === 'harmony' ? frameSize(s(e.params, 'quality', 'balanced'), rate) / rate : 0.01);
    }, 0);
  return Math.max(0, ...p.tracks.map((t) => of(t.effects) + (t.instrument ? of(resolveFx(t.instrument)) : 0))) + of(p.master.effects);
}
/** the longest anything can still ring after the last beat, in seconds */
export function tailSeconds(p: Project): number {
  let t = 0.3;
  for (const x of p.tracks) {
    let rel = 0;
    if (x.instrument) {
      const q = resolveParams(x.instrument);
      rel = effectTail(resolveFx(x.instrument), p.bpm) + roomTail(x.instrument.pads);
      const { engine } = getPreset(x.instrument.presetId);
      if (engine === 'crystal') rel += crystalTail(q);
      else if (engine === 'sampler' && n(q, 'resonance')) rel += RACK_TAIL;
      rel += s(q, 'filterType') ? (n(q, 'release', 200) / 1000) * 1.4 : Math.max(2.5, (n(q, 'release', 250) / 1000) * 1.4);
    }
    t = Math.max(t, rel + effectTail(x.effects, p.bpm));
  }
  return Math.min(20, t + effectTail(p.master.effects, p.bpm));
}

/**
 * Mix the song faster than real time with exactly the nodes that play it live. Notes are handed over a second at a
 * time, so an hour of music needs no more nodes than a minute.
 */
export async function renderProject(o: RenderOptions): Promise<Rendered> {
  const { project, from, to, sampleRate: rate, signal } = o;
  signal?.throwIfAborted();
  const stem = o.soloTrack ? project.tracks.find((t) => t.id === o.soloTrack) : undefined;
  // a stem is the track by itself: other tracks, the master and the mute buttons do not matter
  const p: Project = stem ? { ...project, tracks: [{ ...stem, mute: false, solo: false }], master: { volume: 0, effects: [] } } : project;
  const seconds = beatsToSeconds(to - from, p.bpm);
  const tail = o.tail ? tailSeconds(p) : 0;

  const probe = Math.ceil((seconds + tail + 0.05 + lateness(p, rate)) * rate);
  const ctx = new OfflineAudioContext(2, probe, rate);
  await MixGraph.prepare(ctx);
  const graph = new MixGraph(ctx, false);
  graph.sync(p);
  const buffers = new Map<Id, AudioBuffer>();
  await Promise.all([
    graph.ready(),
    ...[...assetIdsOf(p)].map(async (id) => {
      buffers.set(id, await o.loadBuffer(id));
    }),
  ]);
  signal?.throwIfAborted();

  const seq = new Sequencer(graph, (id) => buffers.get(id) ?? null);
  // notes routed from MIDI tracks belong to the stem of the instrument that plays them
  const notes: Project = stem
    ? {
        ...project,
        tracks: project.tracks
          .filter((t) => t.id === stem.id || (t.midiOut?.type === 'track' && t.midiOut.trackId === stem.id && !t.mute))
          .map((t) => (t.id === stem.id ? p.tracks[0] : t)),
      }
    : p;
  if (stem) for (const t of notes.tracks) graph.audible.add(t.id);
  const timeAt = (b: number): number => beatsToSeconds(b - from, p.bpm);
  // the pro synth runs on the audio thread, which cannot be told anything once rendering has begun
  const early = new Set(notes.tracks.filter((t) => seq.needsAll(notes, t)).map((t) => t.id));
  const late = new Set(notes.tracks.filter((t) => !early.has(t.id)).map((t) => t.id));
  seq.automate(notes, from, to, timeAt, true, 'instrument');
  seq.schedule(notes, from, to, timeAt, true, o.tail ? Infinity : to, early);
  graph.commit();
  let cursor = from;
  const scheduleTo = (sec: number): void => {
    const b = Math.min(to, from + secondsToBeats(sec, p.bpm));
    if (b > cursor + 1e-9) {
      seq.automate(notes, cursor, b, timeAt, cursor === from, 'mixer');
      seq.schedule(notes, cursor, b, timeAt, cursor === from, o.tail ? Infinity : to, late);
      cursor = b;
    }
  };

  const total = probe / rate;
  const audio = await new Promise<AudioBuffer>((ok, no) => {
    signal?.addEventListener('abort', () => no(signal.reason as Error), { once: true });
    if (typeof ctx.suspend === 'function') {
      scheduleTo(CHUNK * 1.25);
      for (let t = CHUNK; t < total; t += CHUNK) {
        void ctx.suspend(t).then(() => {
          // an abandoned render is simply never resumed
          if (signal?.aborted) return;
          o.onProgress?.(t / total);
          scheduleTo(t + CHUNK * 1.25);
          void ctx.resume();
        });
      }
    } else scheduleTo(seconds + 1);
    ctx.startRendering().then(ok, no);
  });
  const skip = Math.round(graph.latency * rate);
  const exact = Math.round(seconds * rate);
  const out = [0, 1].map((c) => audio.getChannelData(Math.min(c, audio.numberOfChannels - 1)));
  graph.dispose();
  let end = exact;
  if (o.tail) {
    const floor = 0.00012;
    let last = out[0].length - 1;
    while (last > exact + skip && Math.abs(out[0][last]) < floor && Math.abs(out[1][last]) < floor) last--;
    end = Math.min(out[0].length - skip, Math.max(exact, last - skip + Math.round(rate * 0.05)));
  }
  const channels = out.map((c) => c.slice(skip, skip + end));
  // whatever is cut off mid-ring gets a short fade
  const fade = Math.min(end, Math.round(rate * (o.tail ? 0.03 : 0.002)));
  for (const c of channels) for (let i = 0; i < fade; i++) c[end - 1 - i] *= i / fade;
  o.onProgress?.(1);
  return { channels, sampleRate: rate };
}
