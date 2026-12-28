import { create } from 'zustand';
import { targetKey, type Target } from '@/audio/engine/performer';
import { patternsFor, Strummer, STRUM_PATTERNS, type Shape } from '@/audio/engine/strummer';
import { fretPitches, guitarFrets, type Frets } from '@/model/fretting';
import { chordName, pitchClassName } from '@/model/theory';
import { barLength } from '@/model/time';
import { useProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { engineNow, getEngine } from './engine';

/** What the two hands on the guitar are doing: the chord that is held, and the strings that ring. */
interface Hands {
  root: number;
  quality: string;
  frets: Frets;
  /** fingers were moved away from the chord that was chosen */
  own: boolean;
  pattern: string;
  strumming: boolean;
}
export const useHands = create<Hands>(() => ({
  root: 0,
  quality: '',
  frets: guitarFrets(0, ''),
  own: false,
  pattern: 'pop',
  strumming: false,
}));
let shape: Shape = fretPitches(useHands.getState().frets);
useHands.subscribe((s, prev) => {
  if (s.frets !== prev.frets) shape = fretPitches(s.frets);
  push();
});

export function chooseChord(root: number, quality: string): void {
  useHands.setState({ root, quality, frets: guitarFrets(root, quality), own: false });
}
/** put a finger down, lift it (0), or damp the string (null) */
export function setFinger(string: number, fret: number | null): void {
  useHands.setState((s) => ({ frets: s.frets.map((f, i) => (i === string ? fret : f)), own: true }));
}
/** name of what is held; a shape that is no chord goes by nothing */
export function heldName(s: Pick<Hands, 'root' | 'quality' | 'frets' | 'own'>, flats: boolean): string {
  if (!s.own) return `${pitchClassName(s.root, flats)}${s.quality}`;
  const on = fretPitches(s.frets).filter((p): p is number => p !== null);
  return (on.length > 1 && chordName(on, flats)) || '';
}

/* ---- strings ---- */

const ringing = new Map<number, { pitch: number; to: Target }>();
let timers: ReturnType<typeof setTimeout>[] = [];
const source = (string: number): string => `string${string}`;

function hit(string: number, pitch: number, velocity: number, to: Target, at?: number): void {
  const e = engineNow();
  if (!e) return;
  quiet(string);
  ringing.set(string, { pitch, to });
  e.performer.noteOn(pitch, velocity, source(string), at, to);
}
function quiet(string: number): void {
  const r = ringing.get(string);
  if (!r) return;
  ringing.delete(string);
  engineNow()?.performer.noteOff(r.pitch, source(string));
}
/** pluck one string of the chord, or any note on it; it rings until it is plucked again or damped */
export function pluck(string: number, velocity: number, to: Target, pitch = shape[string], at?: number): void {
  if (pitch === null || pitch === undefined) return;
  void getEngine()
    .then(async (e) => {
      await e.resume();
      hit(string, pitch, velocity, to, at);
      settle();
    })
    .catch(() => {});
}
/** the hand is laid on the strings */
export function damp(): void {
  timers.forEach(clearTimeout);
  timers = [];
  for (const s of [...ringing.keys()]) quiet(s);
}
export function dampString(string: number): void {
  quiet(string);
}
let last: ReturnType<typeof setTimeout> | undefined;
/** nothing rings for ever, even if nobody comes back to damp it */
function settle(): void {
  clearTimeout(last);
  last = setTimeout(damp, 8000);
}
/** across the strings of the chord that is held, one after the other; `spread` in ms */
export function strum(up: boolean, velocity: number, to: Target, spread = useSettings.getState().strumSpread): void {
  const on = shape.flatMap((pitch, string) => (pitch === null ? [] : [{ pitch, string }]));
  if (up) on.reverse();
  damp();
  if (!on.length) return;
  void getEngine()
    .then(async (e) => {
      await e.resume();
      // an upstroke catches the thin strings first and hits the thick ones less
      on.forEach((x, i) => {
        const go = (): void => hit(x.string, x.pitch, Math.max(1, Math.round(velocity * (up ? 0.92 - i * 0.06 : 1 - i * 0.02))), to);
        if (i && spread > 0) timers.push(setTimeout(go, (i * spread) / (on.length - 1)));
        else go();
      });
      settle();
    })
    .catch(() => {});
}

/* ---- the right hand by itself ---- */

let player: Strummer | null = null;
let stage: Target | null = null;
const bar = (): number => {
  const s = useSettings.getState();
  return barLength(useProject.getState().project?.timeSignature ?? { beats: s.freeBeats, unit: s.freeUnit });
};
/** the chosen pattern, or the first that fits the time signature */
export const patternNow = (id = useHands.getState().pattern): (typeof STRUM_PATTERNS)[number] => {
  const fit = patternsFor(bar());
  return fit.find((p) => p.id === id) ?? fit.find((p) => p.id !== 'quarters') ?? STRUM_PATTERNS[0];
};
function push(): void {
  player?.set({
    pattern: patternNow(),
    shape,
    velocity: useSettings.getState().typingVelocity,
    spread: useSettings.getState().strumSpread,
  });
}
/** the instrument that sounds; it changes with every knob while it belongs to no track */
export function setStage(to: Target | null): void {
  if (stage && to && targetKey(stage) !== targetKey(to)) {
    stopStrumming();
    damp();
  }
  stage = to;
}
export async function startStrumming(to: Target): Promise<void> {
  setStage(to);
  if (player) return;
  const e = await getEngine().catch(() => null);
  if (!e || player) return;
  await e.resume();
  damp();
  const s = useSettings.getState();
  player = new Strummer(
    { pattern: patternNow(), shape, velocity: s.typingVelocity, spread: s.strumSpread },
    e.performer.clock,
    (pitch, velocity, at, seconds) =>
      stage && e.performer.place(stage, Math.max(0, Math.min(127, pitch + e.performer.transpose)), velocity, at, seconds, true),
  );
  player.start();
  useHands.setState({ strumming: true });
  // the stop button stops everything
  let moved = e.transport.rolling;
  const off = e.transport.on(() => {
    if (e.transport.rolling) moved = true;
    else if (moved) stopStrumming();
  });
  const settings = useSettings.subscribe(push);
  unwatch = () => {
    off();
    settings();
  };
}
let unwatch: () => void = () => {};
export function stopStrumming(): void {
  if (!player) return;
  player.stop();
  player = null;
  unwatch();
  useHands.setState({ strumming: false });
}
