import type { MeterReading } from '@/audio/engine/meter';
import { onFrame } from '@/ui/frame';
import { engineNow } from './engine';
import { stripOf } from './recording';

/** dB values, already smoothed for display */
export interface Level {
  l: number;
  r: number;
  holdL: number;
  holdR: number;
  /** highest peak since the last reset */ max: number;
  clip: boolean;
}
const FLOOR = -90;
const FALL = 26;
const HOLD_MS = 1300;
interface State extends Level {
  atL: number;
  atR: number;
}
const fresh = (): State => ({ l: FLOOR, r: FLOOR, holdL: FLOOR, holdR: FLOOR, max: FLOOR, clip: false, atL: 0, atR: 0 });

const states = new Map<string, State>();
const subs = new Map<string, Set<(l: Level) => void>>();
let stop: (() => void) | null = null;
let last = 0;

/** a track id, 'master', or 'input:<track id>' for what comes in from the microphone */
function read(key: string): MeterReading | null {
  if (key.startsWith('input:')) return stripOf.get(key.slice(6))?.level() ?? null;
  const e = engineNow();
  if (!e || e.ctx.state !== 'running') return null;
  return (key === 'master' ? e.graph.masterMeter : e.graph.channel(key)?.meter)?.read() ?? null;
}
const db = (g: number): number => (g > 0.00003 ? 20 * Math.log10(g) : FLOOR);

function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const [key, set] of subs) {
    const s = states.get(key)!;
    const m = read(key);
    const pl = m ? db(m.peakL) : FLOOR;
    const pr = m ? db(m.peakR) : FLOOR;
    if (pl <= FLOOR && pr <= FLOOR && s.l <= FLOOR && s.r <= FLOOR && s.holdL <= FLOOR && s.holdR <= FLOOR) continue;
    s.l = Math.max(pl, s.l - FALL * dt, FLOOR);
    s.r = Math.max(pr, s.r - FALL * dt, FLOOR);
    if (pl >= s.holdL) {
      s.holdL = pl;
      s.atL = now;
    } else if (now - s.atL > HOLD_MS) s.holdL = Math.max(FLOOR, s.holdL - FALL * dt);
    if (pr >= s.holdR) {
      s.holdR = pr;
      s.atR = now;
    } else if (now - s.atR > HOLD_MS) s.holdR = Math.max(FLOOR, s.holdR - FALL * dt);
    s.max = Math.max(s.max, pl, pr);
    if (Math.max(pl, pr) >= -0.02) s.clip = true;
    for (const f of set) f(s);
  }
}
export function onLevel(key: string, f: (l: Level) => void): () => void {
  let set = subs.get(key);
  if (!set) {
    subs.set(key, (set = new Set()));
    if (!states.has(key)) states.set(key, fresh());
  }
  set.add(f);
  f(states.get(key)!);
  if (!stop) {
    last = performance.now();
    stop = onFrame(tick);
  }
  return () => {
    set.delete(f);
    if (!set.size) subs.delete(key);
    if (!subs.size) {
      stop?.();
      stop = null;
    }
  };
}
/** clear the peak reading and the clip light */
export function resetPeak(key?: string): void {
  for (const [k, s] of states)
    if (!key || k === key) {
      s.max = FLOOR;
      s.clip = false;
      subs.get(k)?.forEach((f) => f(s));
    }
}
