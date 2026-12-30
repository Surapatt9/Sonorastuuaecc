import manifest from './sample-manifest.json';
import { assetUrl } from '../assets/url';
import { bytesOf, shared, type Shared } from './shared';

export interface Zone {
  /** seconds inside the buffer */
  start: number;
  duration: number;
  gain: number;
  root: number;
  lo: number;
  hi: number;
  vlo: number;
  vhi: number;
  /** cents the recording is sharp (+) or flat (−) */
  tune: number;
  loop?: { start: number; end: number };
  /** how fast a plucked string keeps fading inside its loop, dB per second */
  decay?: number;
  name?: string;
}
export interface SampleSet {
  id: string;
  buffer: AudioBuffer;
  zones: Zone[];
}

interface RawZone {
  s: number;
  d: number;
  g: number;
  r?: number;
  lo?: number;
  hi?: number;
  t?: number;
  vl?: number;
  vh?: number;
  ls?: number;
  le?: number;
  ld?: number;
  n?: string;
}
interface RawSet {
  file: string;
  pulse: number;
  stereo?: boolean;
  zones: RawZone[];
}
const SETS = manifest as unknown as Record<string, RawSet>;
/** was this set recorded in stereo? */
export const isStereo = (id: string): boolean => !!SETS[id]?.stereo;

export type LoadState = 'idle' | 'loading' | 'ready' | 'error';
const RATE = 44100;

const states = new Map<string, LoadState>();
const listeners = new Set<() => void>();
/** also for sounds that are made from samples, under a name of their own */
export const setState = (id: string, s: LoadState): void => {
  states.set(id, s);
  listeners.forEach((l) => l());
};

export const sampleState = (id: string): LoadState => states.get(id) ?? 'idle';
export const onSampleState = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/**
 * MP3 decoders disagree about how much encoder delay they strip, so each file starts with a click at a known time.
 * Every zone offset is measured from where that click really is after decoding.
 */
function findPulse(d: Float32Array): number {
  let at = 0;
  let best = 0;
  const n = Math.min(d.length, Math.round(RATE * 0.16));
  for (let i = 0; i < n; i++) {
    const a = Math.abs(d[i]);
    if (a > best) {
      best = a;
      at = i;
    }
  }
  return best > 0.2 ? at / RATE : 0;
}

function sealLoop(buf: AudioBuffer, start: number, end: number): void {
  const a = Math.round(start * RATE);
  const b = Math.round(end * RATE);
  const n = Math.min(256, a, (b - a) >> 1);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) {
      const w = (i + 1) / n;
      d[b - n + i] = d[b - n + i] * (1 - w) + d[a - n + i] * w;
    }
  }
}

async function fetchSet(id: string): Promise<SampleSet> {
  const raw = SETS[id];
  if (!raw) throw new Error(`unknown sample set ${id}`);
  const res = await fetch(assetUrl(`samples/${raw.file}`));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer());
  const pulse = findPulse(buffer.getChannelData(0));
  const shift = pulse ? pulse - raw.pulse : 0;
  const zones = raw.zones.map((z): Zone => ({
    start: z.s + shift,
    duration: z.d,
    gain: z.g,
    root: z.r ?? 60,
    lo: z.lo ?? 0,
    hi: z.hi ?? 127,
    vlo: z.vl ?? 0,
    vhi: z.vh ?? 127,
    tune: z.t ?? 0,
    decay: z.ld,
    name: z.n,
    loop: z.ls !== undefined && z.le !== undefined ? { start: z.s + shift + z.ls, end: z.s + shift + z.le } : undefined,
  }));
  for (const z of zones) if (z.loop) sealLoop(buffer, z.loop.start, z.loop.end);
  return { id, buffer, zones };
}

const setOf = (id: string): Shared<SampleSet> =>
  shared(`samples:${id}`, {
    make: () => {
      setState(id, 'loading');
      return fetchSet(id).then(
        (x) => {
          setState(id, 'ready');
          return x;
        },
        (e: unknown) => {
          setState(id, 'error');
          throw e;
        },
      );
    },
    bytes: (x) => bytesOf(x.buffer),
    gone: () => setState(id, 'idle'),
  });
/** decoded once, shared by the live engine and every render; `keep` when the caller holds on to its buffer for good */
export function loadSamples(id: string, keep = false): Promise<SampleSet> {
  const x = setOf(id);
  if (keep) x.borrow();
  return x.value;
}
/** the same for an instrument, which gives the set back when it is taken apart */
export function borrowSamples(id: string, ctx: BaseAudioContext): { samples: Promise<SampleSet>; giveBack: () => void } {
  const x = setOf(id);
  return { samples: x.value, giveBack: x.borrow(ctx) };
}

const fades = new WeakMap<Zone, number>();
/** how fast a held note of this zone fades by itself, in dB per second at its own pitch; 0 when it does not */
export function fadeOf(set: SampleSet, z: Zone): number {
  if (z.loop) return z.decay ?? 0;
  let f = fades.get(z);
  if (f === undefined) {
    const d = set.buffer.getChannelData(0);
    const loud = (sec: number): number => {
      const from = Math.round((z.start + sec) * RATE);
      let sum = 1e-9;
      for (let i = from; i < Math.min(d.length, from + 4096); i++) sum += d[i] * d[i];
      return 10 * Math.log10(sum);
    };
    const a = Math.min(0.15, z.duration * 0.1);
    const b = Math.min(2.5, z.duration * 0.6);
    f = Math.max(1.5, Math.min(80, (loud(a) - loud(b)) / (b - a)));
    fades.set(z, f);
  }
  return f;
}
