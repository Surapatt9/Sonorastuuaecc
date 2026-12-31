import { create } from 'zustand';
import { Accompanist, writeAccompaniment, type PadOrder } from '@/audio/engine/accompanist';
import type { AudioEngine } from '@/audio/engine/engine';
import { targetKey, type PlacedNote, type Target } from '@/audio/engine/performer';
import { getPreset } from '@/audio/instruments/presets';
import { chordOfStep, MAX_STEPS, padChordName, qualityInKey, type PadChord } from '@/model/chords';
import { uid } from '@/model/id';
import { n } from '@/model/params';
import { usesFlats } from '@/model/theory';
import { barLength } from '@/model/time';
import type { MidiClip, MusicalKey, PadMode, PadStack, PadStep } from '@/model/types';
import { getProject, useProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi, useUi } from '@/store/ui';
import { addClips, newMidiClip } from './actions/clips';
import { busyWith, engineNow, getEngine, useEngine } from './engine';
import { tempoNow } from './metronome';
import { useRecording } from './recording';
import { sourceOf, useFree, type Source } from './sources';
import { ensureTrack } from './toolRecord';

/**
 * The player at the pad: the chord that was chosen, the progression that runs, what is on hold, and fades. The pad goes on
 * sounding while other instruments are played; there is one of these for the whole app.
 */
interface PadState {
  /** the chord that sounds because it was tapped, or the last one that did */
  chord: PadChord | null;
  playing: 'chord' | 'song' | null;
  /** what sounds right now, and which chord of the progression it is */
  now: PadChord | null;
  step: number;
  /** seconds of the audio clock at which it began */
  since: number;
  /** keys stay down until the next ones */
  hold: boolean;
  /** the kind of chord the buttons play; 'auto' takes the one that belongs to the key */
  quality: string;
  fade: 'in' | 'out' | null;
  /** seconds a fade takes */
  fadeTime: number;
  /** begin and end the progression together with the song */
  follow: boolean;
  /** seconds in which one preset passes into the next; 0 leaves it to the sound */
  blend: number;
  /** the page shows the few large controls that are needed on a stage */
  live: boolean;
}
export const usePad = create<PadState>(() => ({
  chord: null,
  playing: null,
  now: null,
  step: -1,
  since: 0,
  hold: false,
  quality: 'auto',
  fade: null,
  fadeTime: 4,
  follow: false,
  blend: 0,
  live: false,
}));

export const songKey = (): MusicalKey => getProject()?.key ?? useSettings.getState().freeKey;
export const padBar = (): number => barLength(tempoNow().ts);
export const flatsNow = (): boolean => usesFlats(songKey());
/** what the button of a root plays */
export const chordOn = (root: number, quality: string, key: MusicalKey): PadChord => ({
  root,
  quality: quality === 'auto' ? qualityInKey(root, key) : quality,
});
export const sameChord = (a: PadChord | null, b: PadChord | null): boolean => !!a && !!b && a.root === b.root && a.quality === b.quality;

/* ---- the instrument that sounds ---- */

let stage: { to: Target; preset: string } | null = null;
/** sounds that notes still ring with while the next one is being loaded */
let leaving: Target[] = [];
let turn = 0;
const isPad = (t: Target): boolean => {
  const preset = 'sound' in t ? t.sound.presetId : getProject()?.tracks.find((x) => x.id === t.track)?.instrument?.presetId;
  return !!preset && getPreset(preset).category === 'pad';
};
/** seconds both sounds are heard: long enough for the new one to have come up */
const overlap = (src: Source): number => {
  const { blend } = usePad.getState();
  return blend || Math.min(3, Math.max(0.25, (n(src.params, 'attack', 400) / 1000) * 0.7));
};
/** keeps up with the sound: a new preset takes over whatever is held, without a gap */
function setStage(): void {
  const src = sourceOf('pad');
  const e = engineNow();
  const old = stage;
  stage = { to: src.to, preset: src.preset.id };
  if (!e) return;
  e.preview.pinned = 'sound' in stage.to ? stage.preset : null;
  if (!old || (old.preset === stage.preset && targetKey(old.to) === targetKey(stage.to))) return;
  if (!leaving.some((t) => targetKey(t) === targetKey(old.to))) leaving.push(old.to);
  const now = ++turn;
  const { to } = stage;
  // the engine hears of the change in the same moment, perhaps after this
  void Promise.resolve()
    .then(() => ('sound' in to ? e.preview.instrument(to.sound).ready : e.graph.ready()))
    .catch(() => {})
    .then(() => {
      if (turn !== now) return;
      const time = overlap(sourceOf('pad'));
      for (const from of leaving) e.performer.carry(from, stage!.to, time);
      leaving = [];
      player?.each((x) => x.renew(stage!.to, time));
      // whatever was cut off meanwhile is not lit for ever
      if (!usePad.getState().hold) e.performer.letGo(targetKey(stage!.to));
    });
}

/* ---- chords ---- */

let player: Accompanist | null = null;
let unwatch: () => void = () => {};
const order = (): PadOrder => {
  const src = sourceOf('pad');
  const { chord, playing } = usePad.getState();
  const s = useSettings.getState();
  const { play } = src;
  return {
    score: { ...play, velocity: s.typingVelocity, transpose: s.transpose, bar: padBar() },
    chord: playing === 'song' ? null : chord,
    song: playing === 'song' ? play : null,
    tonic: songKey().tonic,
    wait: play.mode === 'slow' ? play.change : null,
  };
};
const push = (): void => {
  if (player) player.set(order());
};
let showing: ReturnType<typeof setTimeout>[] = [];
async function start(): Promise<void> {
  const e = await getEngine().catch(() => null);
  if (!e || player || !usePad.getState().playing) return;
  await e.resume();
  if (player || !usePad.getState().playing) return;
  setStage();
  const src = sourceOf('pad');
  await ('sound' in src.to ? e.preview.instrument(src.to.sound).ready : e.graph.ready()).catch(() => {});
  if (player || !usePad.getState().playing) return;
  // keys that were left on hold make room for the chord
  e.performer.letGo(targetKey(stage!.to));
  player = new Accompanist(
    order(),
    e.performer.clock,
    (pitch, velocity, at, seconds): PlacedNote | null => {
      wakeFade();
      return stage && e.performer.place(stage.to, pitch, velocity, at, seconds, true);
    },
    (now, step, at) => {
      showing.push(setTimeout(() => usePad.setState({ now, step, since: at }), Math.max(0, at - e.ctx.currentTime) * 1000));
      if (showing.length > 32) showing = showing.slice(-8);
    },
  );
  player.start();
  let moved = e.transport.rolling;
  unwatch = e.transport.on(() => {
    if (e.transport.rolling) moved = true;
    // the recorder stops the song for a moment before it begins
    else if (moved && useRecording.getState().status !== 'preparing') stopPad();
  });
}
/** a chord sounds until it is tapped again, or another one is */
export function tapChord(chord: PadChord): void {
  const s = usePad.getState();
  if (s.playing === 'chord' && sameChord(s.chord, chord)) {
    stopPad();
    return;
  }
  const from = s.playing;
  usePad.setState({ chord, playing: 'chord' });
  if (from && player) push();
  else void start();
}
export function toggleProgression(): void {
  const s = usePad.getState();
  if (s.playing === 'song') stopPad();
  else {
    usePad.setState({ playing: 'song' });
    if (player) push();
    else void start();
  }
}
/** the chords end and fade by the release of the sound */
export function stopPad(): void {
  player?.stop();
  player = null;
  unwatch();
  unwatch = () => {};
  showing.forEach(clearTimeout);
  showing = [];
  usePad.setState({ playing: null, now: null, step: -1 });
}
/** everything that sounds without a hand on it */
export function silencePad(): void {
  stopPad();
  if (stage) engineNow()?.performer.letGo(targetKey(stage.to));
}
export function setHold(hold: boolean): void {
  usePad.setState({ hold });
  if (!hold && stage) engineNow()?.performer.letGo(targetKey(stage.to));
}

/* ---- fades ---- */

let fading: ReturnType<typeof setInterval> | undefined;
/** a fade in that waits for the first note, or the silence after a fade out */
let waiting: 'in' | 'silent' | null = null;
const express = (v: number): void => {
  if (stage) engineNow()?.performer.wheel('expression', v, undefined, stage.to);
};
function ramp(from: number, to: number, seconds: number, done: () => void): void {
  clearInterval(fading);
  const t0 = performance.now();
  express(from);
  fading = setInterval(() => {
    const x = Math.min(1, (performance.now() - t0) / 1000 / Math.max(0.05, seconds));
    express(from + (to - from) * x);
    if (x < 1) return;
    clearInterval(fading);
    done();
  }, 40);
}
/** the first note after a fade: full again, or on its way up */
function wakeFade(): void {
  const was = waiting;
  waiting = null;
  if (was === 'in') ramp(0, 1, usePad.getState().fadeTime, () => usePad.setState({ fade: null }));
  else if (was === 'silent') express(1);
}
const sounds = (): boolean => {
  const e = engineNow();
  return !!player || (!!e && !!stage && e.performer.downOn(targetKey(stage.to)).size > 0);
};
export function fadeIn(): void {
  void getEngine()
    .then(async (e) => {
      await e.resume();
      if (!stage) setStage();
      if (usePad.getState().fade === 'in') {
        endFade();
        return;
      }
      usePad.setState({ fade: 'in' });
      const at = waiting === 'silent' ? 0 : e.performer.wheelOf('expression', stage!.to);
      if (sounds()) {
        waiting = null;
        // from where a fade out has got to, or from silence
        ramp(fading !== undefined && at < 1 ? at : 0, 1, usePad.getState().fadeTime, () => usePad.setState({ fade: null }));
        return;
      }
      clearInterval(fading);
      express(0);
      waiting = 'in';
    })
    .catch(() => {});
}
export function fadeOut(): void {
  const e = engineNow();
  if (!e || !stage) return;
  if (usePad.getState().fade === 'out') {
    endFade();
    return;
  }
  if (!sounds()) return;
  usePad.setState({ fade: 'out' });
  ramp(e.performer.wheelOf('expression', stage.to), 0, usePad.getState().fadeTime, () => {
    silencePad();
    // the room may ring out; the next note is heard in full
    waiting = 'silent';
    usePad.setState({ fade: null });
  });
}
/** back to full at once */
function endFade(): void {
  clearInterval(fading);
  waiting = null;
  ramp(engineNow()?.performer.wheelOf('expression', stage?.to) ?? 1, 1, 0.15, () => {});
  usePad.setState({ fade: null });
}

/* ---- what is set ---- */

export const setMode = (src: Source, mode: PadMode): void => {
  src.setPlay('เปลี่ยนโหมดคลอเพลง', { mode });
  const { stack } = src;
  if (mode === 'layer' && !stack.on)
    sourceOf('pad').setStack('ซ้อนเสียง Pad', { on: true, layers: stack.layers.length ? stack.layers : under(src) });
  if (mode !== 'layer' && src.play.mode === 'layer' && stack.on) sourceOf('pad').setStack('เลิกซ้อนเสียง Pad', { ...stack, on: false });
};
/** what lies well under almost everything */
const under = (src: Source): PadStack['layers'] => [
  { presetId: src.preset.id === 'pad-soft-strings' ? 'pad-choir' : 'pad-soft-strings', level: 60, octave: 0 },
];
export const newLayer = (src: Source): PadStack['layers'][number] =>
  src.stack.layers.length ? { presetId: 'pad-air', level: 50, octave: 1 } : under(src)[0];

export function setSteps(src: Source, steps: PadStep[], label = 'แก้ลำดับคอร์ด', merge?: string): void {
  src.setPlay(label, { steps: steps.slice(0, MAX_STEPS) }, merge);
}
export const stepOf = (c: PadChord, bars = 1): PadStep => ({
  root: (((c.root - songKey().tonic) % 12) + 12) % 12,
  quality: c.quality,
  bars,
});

/** the accompaniment as notes on the track, to be edited like any others */
export async function writePad(rounds: number): Promise<MidiClip | null> {
  const play = { ...sourceOf('pad').play };
  const t = await ensureTrack('pad');
  const p = getProject();
  if (!t || !p) return null;
  const bar = barLength(p.timeSignature);
  const bars = play.steps.reduce((sum, s) => sum + s.bars, 0) * rounds;
  const s = useSettings.getState();
  const score = { ...play, velocity: s.typingVelocity, transpose: s.transpose, bar };
  const flats = usesFlats(p.key);
  const name = play.steps
    .slice(0, 4)
    .map((x) => padChordName(chordOfStep(x, p.key.tonic), flats))
    .join(' ');
  const clip = newMidiClip(
    (play.from - 1) * bar,
    bars * bar,
    name,
    writeAccompaniment(play, p.key.tonic, score, bars).map((x) => ({ ...x, id: uid() })),
  );
  stopPad();
  usePad.setState({ follow: false });
  addClips(t.id, [clip], 'วางคอร์ด Pad ลงเพลง');
  setUi({ track: t.id, effectsOf: t.id });
  toast('success', `วาง ${name} ลงแทร็ก “${t.name}” แล้ว กดเล่นเพลงเพื่อฟัง`);
  return clip;
}

/* ---- in step with everything else ---- */

if (typeof window !== 'undefined') {
  const follow = (): void => {
    if (!engineNow()) return;
    setStage();
    push();
  };
  useFree.subscribe((s, prev) => {
    if (s.pad !== prev.pad) follow();
  });
  let song = getProject()?.id;
  useProject.subscribe((s, prev) => {
    if (s.project === prev.project) return;
    // another song: the pad of the old one is gone
    if (s.project?.id !== song && s.project && prev.project) silencePad();
    song = s.project?.id;
    follow();
  });
  useUi.subscribe((s, prev) => {
    if (s.track !== prev.track) follow();
  });
  useSettings.subscribe((s, prev) => {
    if (
      s.typingVelocity !== prev.typingVelocity ||
      s.transpose !== prev.transpose ||
      s.freeKey !== prev.freeKey ||
      s.freeBeats !== prev.freeBeats ||
      s.freeUnit !== prev.freeUnit
    )
      push();
  });
  busyWith.add(() => usePad.getState().playing !== null || (!!stage && !!engineNow()?.performer.holding(targetKey(stage.to))));
  if (engineNow()) connect(engineNow()!);
  useEngine.subscribe((s, prev) => {
    if (s.engine && s.engine !== prev.engine) connect(s.engine);
  });
}
function connect(e: AudioEngine): void {
  setStage();
  e.performer.latches = (t) => usePad.getState().hold && isPad(t);
  e.performer.carries = isPad;
  e.performer.on((x) => {
    if (x.type === 'key' && x.on && waiting && stage && x.target === targetKey(stage.to)) wakeFade();
  });
  e.transport.on(() => {
    const s = usePad.getState();
    if (!s.follow) return;
    if (e.transport.rolling && !s.playing) toggleProgression();
  });
}
