import type { PadState, Params } from '@/model/types';
import { n } from '@/model/params';
import { dbToGain } from '@/model/time';
import { lofi, renderDrum, tape } from '../dsp/drums';
import type { EffectNode } from '../effects/nodes';
import { gearDef, kitOf, type Gear } from './gear';
import { KITS, type DrumKit, type PadDef } from './kits';
import { presetTrim } from './presets';
import { createRoom, needsStrip, PadStrip } from './padStrip';
import { loadSamples, setState } from './sampleBank';
import { ToneStage } from './toneStage';
import { velocityGain, VoicePool, type Instrument, type Voice } from './types';

interface PadSound {
  buffer: AudioBuffer;
  start: number;
  duration: number;
}
const SPRITE = 'drums-acoustic';
/** more cymbals and two electronic drums, fetched only for kits that use them */
const EXTRA = 'drums-extra';
/** cymbals and percussion that can be put on any kit, fetched when somebody does */
const GEAR = 'drums-gear';
const IN_EXTRA = new Set(['crash-18', 'crash-20', 'crash-half', 'crash-choke', 'kick-electronic', 'snare-electronic']);
const IN_GEAR = /^(cym-|agogo|timbale|guiro|vibraslap|shaker|sleigh|bell-tree|castanets|woodblock-low|taiko|gran-cassa|whistle)/;
const spritesOf = (x: PadDef): string[] =>
  [x.source, x.layer?.source].flatMap((s) =>
    s && 'sprite' in s ? [IN_EXTRA.has(s.sprite) ? EXTRA : IN_GEAR.test(s.sprite) ? GEAR : SPRITE] : [],
  );
/** the sample files a kit plays from */
const filesOf = (kit: DrumKit): string[] => [...new Set(kit.pads.flatMap(spritesOf))];
/** `gear:id` is a kit with one pad */
const kitToLoad = (id: string): DrumKit | undefined => {
  const def = id.startsWith('gear:') ? gearDef(id.slice(5)) : undefined;
  return def ? { id, pads: [def.pad] } : KITS[id];
};
const sounds = new Map<string, Promise<Map<number, PadSound>>>();

const breathe = (): Promise<void> => new Promise((r) => setTimeout(r));

/** under this name the bank says whether a kit can be played */
export const kitKey = (id: string): string => `kit:${id}`;
/** pad sounds are prepared once per kit and shared by every track and render */
export function loadKit(id: string): Promise<Map<number, PadSound>> {
  let p = sounds.get(id);
  if (!p) {
    setState(kitKey(id), 'loading');
    p = (async () => {
      const kit = kitToLoad(id);
      if (!kit) throw new Error(`unknown kit ${id}`);
      const out = new Map<number, PadSound>();
      const sets = await Promise.all(filesOf(kit).map((f) => loadSamples(f, true)));
      const zone = (name: string) => {
        for (const { zones, buffer } of sets) {
          const z = zones.find((q) => q.name === name);
          if (z) return { ...z, buffer };
        }
        throw new Error(`missing sound ${name}`);
      };
      const cut = (name: string): Float32Array => {
        const { buffer, start, duration } = zone(name);
        const sr = buffer.sampleRate;
        const a = Math.round(start * sr);
        return buffer.getChannelData(0).slice(a, a + Math.round(duration * sr));
      };
      for (const pad of kit.pads) {
        if ('sprite' in pad.source) {
          const name = pad.source.sprite;
          const punch = kit.punch && SKINS.test(name) ? kit.punch : 0;
          if (!pad.lofi && !pad.tape && !pad.layer && !punch) {
            const z = zone(name);
            out.set(pad.note, { buffer: z.buffer, start: z.start, duration: z.duration });
            continue;
          }
          const sr = zone(name).buffer.sampleRate;
          let data = cut(name);
          if (pad.layer) data = stack(data, layerOf(pad.layer.source, sr, cut), pad.layer.gain);
          if (pad.lofi) data = lofi(data, sr, pad.lofi);
          if (pad.tape) data = tape(data, sr, pad.tape);
          if (punch) saturate(data, punch);
          out.set(pad.note, toBuffer(data, sr));
        } else {
          const base = renderDrum(pad.source.synth, 48000);
          out.set(pad.note, toBuffer(pad.layer ? stack(base, layerOf(pad.layer.source, 48000, cut), pad.layer.gain) : base, 48000));
        }
        await breathe();
      }
      return out;
    })();
    p.then(
      () => setState(kitKey(id), 'ready'),
      () => {
        sounds.delete(id);
        setState(kitKey(id), 'error');
      },
    );
    sounds.set(id, p);
  }
  return p;
}
type Source = PadDef['source'];
const layerOf = (s: Source, sr: number, cut: (name: string) => Float32Array): Float32Array =>
  'sprite' in s ? cut(s.sprite) : renderDrum(s.synth, sr);
/** two hits as one, no louder at its peak than the first alone */
function stack(a: Float32Array, b: Float32Array, db: number): Float32Array {
  const g = dbToGain(db);
  const peakOf = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const pa = peakOf(a);
  const k = (g * pa) / (peakOf(b) || 1);
  const out = new Float32Array(Math.max(a.length, b.length));
  out.set(a);
  for (let i = 0; i < b.length; i++) out[i] += b[i] * k;
  const trim = pa / (peakOf(out) || 1);
  for (let i = 0; i < out.length; i++) out[i] *= trim;
  return out;
}
const SKINS = /^(kick|snare|tom|ptom|clap|rim|conga|bongo|brush-(tap|slap))/;
function saturate(d: Float32Array, k: number): void {
  let peak = 0;
  for (const v of d) peak = Math.max(peak, Math.abs(v));
  if (!peak) return;
  const norm = peak / Math.tanh(k);
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh((d[i] / peak) * k) * norm;
}
function toBuffer(data: Float32Array, sr: number): PadSound {
  const buffer = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: sr });
  buffer.getChannelData(0).set(data);
  return { buffer, start: 0, duration: data.length / sr };
}

const NONE: Record<string, PadState> = {};
/** One-shot pads with a mixer channel for each of them, and hi-hats that choke each other. */
export class DrumInstrument implements Instrument {
  private readonly loading: Promise<void>[] = [];
  private readonly stage: ToneStage;
  private readonly pool: VoicePool;
  private defs: Map<number, PadDef>;
  private gear: Gear | undefined;
  private map: Map<number, PadSound> | null = null;
  private p: Params = {};
  private pads: Record<string, PadState> = NONE;
  private choke = new Map<number, Voice[]>();
  private readonly strips = new Map<number, PadStrip>();
  private room: EffectNode | null = null;
  private solo = false;
  /** sounds taken from other kits */
  private readonly guests = new Map<string, { def: PadDef; snd: PadSound; trim: number }>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly kitId: string,
    trimDb: number,
  ) {
    this.stage = new ToneStage(ctx, trimDb, false);
    this.pool = new VoicePool(ctx, 48);
    this.defs = new Map((KITS[kitId]?.pads ?? []).map((d) => [d.note, d]));
    this.wait(
      loadKit(kitId).then((m) => {
        this.map = m;
      }),
    );
  }
  private wait(p: Promise<void>): void {
    p.catch(() => {});
    this.loading.push(p);
  }
  get ready(): Promise<void> {
    return Promise.all(this.loading).then(() => {});
  }
  private invite(from: string): void {
    if (this.guests.has(from)) return;
    const [home, note] = from.split(':');
    const own = home === 'gear';
    const kit = own ? from : home;
    const def = own ? gearDef(note)?.pad : KITS[kit]?.pads.find((d) => d.note === Number(note));
    if (!def) return;
    this.wait(
      loadKit(kit).then((m) => {
        const snd = m.get(def.note);
        if (snd) this.guests.set(from, { def, snd, trim: presetTrim(own ? 'kit-studio' : kit) - presetTrim(this.kitId) });
      }),
    );
  }
  get output(): AudioNode {
    return this.stage.output;
  }
  get activeVoices(): number {
    return this.pool.size;
  }
  setParams(p: Params, pads: Record<string, PadState> = NONE, gear?: Gear): void {
    this.p = p;
    this.stage.set(p);
    if (pads === this.pads && gear === this.gear) return;
    const before = this.silenced();
    this.pads = pads;
    if (gear !== this.gear) {
      this.gear = gear;
      this.defs = new Map(kitOf(this.kitId, gear).pads.map((d) => [d.note, d]));
      for (const def of this.defs.values()) if (def.home) this.invite(def.home);
    }
    this.solo = Object.values(pads).some((s) => s.solo);
    for (const [note, def] of this.defs) {
      const st = pads[note];
      if (st?.from) this.invite(st.from);
      let strip = this.strips.get(note);
      if (!strip && needsStrip(st)) {
        strip = new PadStrip(this.ctx, this.stage.input, () => (this.room ??= createRoom(this.ctx, this.stage.input)).input, def.pan);
        this.strips.set(note, strip);
      }
      strip?.set(st ?? {});
    }
    // muting stops what is ringing, not only the next hit
    const now = this.silenced();
    for (const note of now) if (!before.has(note)) this.pool.stopPitch(note, this.ctx.currentTime);
  }
  private audible(note: number): boolean {
    const st = this.pads[note];
    return !st?.mute && (!this.solo || !!st?.solo);
  }
  private silenced(): Set<number> {
    return new Set([...this.defs.keys()].filter((x) => !this.audible(x)));
  }

  play(pitch: number, velocity: number, when: number): Voice | null {
    const st = this.pads[pitch] ?? {};
    const own = this.defs.get(pitch);
    const guest = (st.from ? this.guests.get(st.from) : undefined) ?? (own?.home ? this.guests.get(own.home) : undefined);
    // a guest sounds as it does at home, in the place and with the chokes of the piece it stands for
    const def = own && guest ? { ...own, tune: guest.def.tune, decay: guest.def.decay, gain: guest.def.gain + guest.trim } : own;
    const snd = guest?.snd ?? this.map?.get(pitch);
    if (!def || !snd || !this.audible(pitch)) return null;
    const { ctx } = this;
    const at = Math.max(when, ctx.currentTime);
    const src = ctx.createBufferSource();
    src.buffer = snd.buffer;
    const rate = Math.pow(2, ((def.tune ?? 0) + (st.tune ?? 0) + n(this.p, 'tune')) / 12);
    src.playbackRate.value = rate;
    const amp = ctx.createGain();
    // a pad with a mixer channel leaves volume and pan to it
    const strip = this.strips.get(pitch);
    const pan = strip ? null : ctx.createStereoPanner();
    if (pan) pan.pan.value = Math.max(-1, Math.min(1, def.pan + (st.pan ?? 0)));
    const g =
      dbToGain(def.gain + (strip ? 0 : (st.gain ?? 0) <= -60 ? -200 : (st.gain ?? 0)), -90) *
      velocityGain(velocity, n(this.p, 'dynamics', 100) / 100);
    amp.gain.setValueAtTime(g, at);
    src.connect(amp);
    if (pan) amp.connect(pan).connect(this.stage.input);
    else amp.connect(strip!.input);
    let len = snd.duration / rate;
    const decay = Math.min(1, (def.decay ?? 1) * (st.decay ?? 1) * (n(this.p, 'decay', 100) / 100));
    if (decay < 0.99) {
      const tau = Math.max(0.006, len * decay * 0.28);
      amp.gain.setTargetAtTime(0, at + 0.004, tau);
      len = Math.min(len, tau * 7);
    }
    src.start(at, snd.start, snd.duration);
    src.stop(at + len);
    src.onended = () => {
      src.disconnect();
      amp.disconnect();
      pan?.disconnect();
    };
    const voice: Voice = {
      pitch,
      startAt: at,
      endAt: at + len,
      release: () => {},
      kill: (t) => {
        if (voice.endAt <= t) return;
        const k = Math.max(t, ctx.currentTime);
        amp.gain.cancelScheduledValues(k);
        amp.gain.setTargetAtTime(0, k, 0.006);
        voice.endAt = k + 0.04;
        src.stop(voice.endAt);
      },
    };
    if (def.choke !== undefined) {
      const group = (this.choke.get(def.choke) ?? []).filter((v) => v.endAt > ctx.currentTime);
      for (const v of group) if (v.startAt < at && v.endAt > at) v.kill(at);
      group.push(voice);
      this.choke.set(def.choke, group);
    }
    this.pool.add(voice);
    return voice;
  }
  param(key: string, value: number, at: number, jump: boolean): void {
    this.stage.param(key, value, at, jump);
  }
  cancelControl(at: number): void {
    this.stage.cancel(at);
  }
  stopAll(t: number): void {
    this.pool.stopAll(t);
    this.choke.clear();
  }
  cancelFrom(t: number): void {
    this.pool.cancelFrom(t);
  }
  dispose(): void {
    this.pool.stopAll(this.ctx.currentTime);
    for (const s of this.strips.values()) s.dispose();
    this.room?.dispose();
    this.stage.dispose();
  }
}
