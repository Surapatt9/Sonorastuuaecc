import { useSyncExternalStore } from 'react';
import { getPreset, instrumentFromPreset, type InstrumentPreset } from '@/audio/instruments/presets';
import { GROOVES, grooveClip } from '@/library/grooves';
import { sampleBuffer, type SampleContext, type SampleDef } from '@/library/samples';
import { allPlayedNotes } from '@/model/clips';
import { readMidi } from '@/model/midiFile';
import { degreeToPitch, diatonicChords } from '@/model/theory';
import type { InstrumentState, MidiClip, MusicalKey } from '@/model/types';
import { storage } from '@/storage';
import { getProject } from '@/store/project';
import { toast } from '@/store/toasts';
import { assetManager } from './assets';
import { engineNow, getEngine, useEngine } from './engine';

type Phrase = [sec: number, pitch: number, velocity: number, duration: number][];
export const songContext = (): SampleContext => {
  const p = getProject();
  return { bpm: p?.bpm ?? 110, key: p?.key ?? { tonic: 0, mode: 'major' }, timeSignature: p?.timeSignature ?? { beats: 4, unit: 4 } };
};

/** they take their time to come up, so a quick run would not show them */
const SLOW = new Set(['choir', 'synth-pad', 'ambient-keys']);
/** a few notes that show what an instrument is good at, in the key of the song */
function phraseFor(p: InstrumentPreset, key: MusicalKey): Phrase {
  if (p.engine === 'drum') {
    const g = GROOVES.find((x) => x.kit === p.id) ?? GROOVES[0];
    const c = grooveClip(g);
    return allPlayedNotes(c)
      .filter((n) => n.start < 4)
      .map((n) => [(n.start * 60) / g.bpm, n.pitch, n.velocity, 0.2]);
  }
  const d = (deg: number, base = p.home): number => degreeToPitch(deg, key, base);
  if (p.group === 'FX') return [[0, d(0), 110, 2.4]];
  if (p.category === 'bass' || p.group === 'Bass')
    return [
      [0, d(0), 108, 0.32],
      [0.38, d(0), 88, 0.16],
      [0.57, d(2), 96, 0.16],
      [0.76, d(4), 104, 0.34],
      [1.14, d(3), 92, 0.18],
      [1.33, d(2), 90, 0.18],
      [1.52, d(0), 110, 0.7],
    ];
  if (p.group === 'Pad' || p.group === 'Ambient' || SLOW.has(p.id)) {
    const c = diatonicChords(key);
    return [
      ...c[0].pitches.map((x): Phrase[number] => [0, x + 12, 92, 1.7]),
      ...c[3].pitches.map((x): Phrase[number] => [1.75, x + 12, 92, 1.9]),
    ];
  }
  if (p.category === 'guitar' && p.id !== 'overdrive-guitar') {
    const c = diatonicChords(key);
    return [0, 5].flatMap((deg, i) =>
      [c[deg].pitches[0] - (c[deg].pitches[0] > 51 ? 12 : 0), ...c[deg].pitches, c[deg].pitches[0] + 12].map((x, k): Phrase[number] => [
        i * 0.95 + k * 0.028,
        x,
        100 - k * 4,
        i ? 1.3 : 0.88,
      ]),
    );
  }
  if (p.group === 'Cinematic') {
    // one note after the other, so that the long tails lie over each other
    const c = diatonicChords(key)[0].pitches;
    return [
      [0, c[0] - 12, 82, 3],
      ...[c[0], c[2], c[1] + 12, c[2] + 12].map((x, i): Phrase[number] => [0.08 + i * 0.3, x, 78 + i * 7, 2.9 - i * 0.3]),
    ];
  }
  if (p.category === 'strings' || p.category === 'more' || p.group === 'Lead' || p.id === 'overdrive-guitar' || p.id === 'synth-lead') {
    const b = Math.max(p.home, p.low);
    const long = p.id === 'pizzicato' || p.id === 'marimba' || p.id === 'dulcimer' ? 0.2 : 0.42;
    return [
      [0, d(0, b), 90, long],
      [0.42, d(2, b), 94, long],
      [0.84, d(4, b), 100, long],
      [1.26, d(5, b), 104, long + 0.1],
      [1.68, d(4, b), 96, long + 0.75],
    ];
  }
  const c = diatonicChords(key)[0].pitches;
  const up = [c[0], c[1], c[2], c[0] + 12, c[1] + 12, c[2] + 12];
  return [
    ...up.map((x, i): Phrase[number] => [i * 0.13, x, 84 + i * 4, 0.3]),
    ...[c[0] - 12, c[0], c[1], c[2], c[0] + 12].map((x): Phrase[number] => [0.92, x, 102, 1.5]),
  ];
}

const failed = (): void => {
  toast('error', 'โหลดเสียงไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
};
async function start(key: string, run: (e: Awaited<ReturnType<typeof getEngine>>) => Promise<void> | void): Promise<void> {
  try {
    const e = await getEngine();
    if (e.preview.playing === key) {
      e.preview.stop();
      return;
    }
    await e.resume();
    await run(e);
  } catch {
    failed();
  }
}
export const auditionPreset = (id: string, state?: InstrumentState, key = `preset-${id}`): Promise<void> =>
  start(key, (e) => e.preview.phrase(state ?? instrumentFromPreset(id), phraseFor(getPreset(id), songContext().key), key));
export const auditionClip = (clip: MidiClip, presetId: string, key: string): Promise<void> =>
  start(key, (e) => {
    const { bpm } = songContext();
    return e.preview.phrase(
      instrumentFromPreset(presetId),
      allPlayedNotes({ ...clip, start: 0 }).map((n) => [(n.start * 60) / bpm, n.pitch, n.velocity, ((n.end - n.start) * 60) / bpm]),
      key,
    );
  });
export const auditionSample = (s: SampleDef): Promise<void> =>
  start(`sample-${s.id}`, async (e) => {
    e.preview.stop();
    const b = await sampleBuffer(s, songContext());
    e.preview.buffer(b, `sample-${s.id}`);
  });
export const auditionAsset = (id: string, from = 0): Promise<void> =>
  start(`asset-${id}`, async (e) => {
    e.preview.buffer(await assetManager.load(id), `asset-${id}`, from);
  });
/** the first half minute of a MIDI file on a piano, or on a drum kit if there is nothing else in it */
export const auditionMidi = (id: string): Promise<void> =>
  start(`midi-${id}`, async (e) => {
    const blob = await (await storage()).assets.data(id);
    if (!blob) throw new Error('missing');
    const m = readMidi(await blob.arrayBuffer());
    const sec = 60 / (m.bpm ?? songContext().bpm);
    const notes = (drum: boolean): Phrase =>
      m.tracks
        .filter((t) => t.drum === drum)
        .flatMap((t) => t.notes)
        .filter((n) => n.start * sec < 30)
        .map((n) => [n.start * sec, n.pitch, n.velocity, Math.min(6, n.duration * sec)]);
    const melodic = notes(false);
    await e.preview.phrase(
      instrumentFromPreset(melodic.length ? 'grand-piano' : 'kit-studio'),
      melodic.length ? melodic : notes(true),
      `midi-${id}`,
    );
  });
export const stopAudition = (): void => {
  engineNow()?.preview.stop();
};

const subscribe = (l: () => void): (() => void) => {
  let off = engineNow()?.preview.on(l);
  const un = useEngine.subscribe((s) => {
    off?.();
    off = s.engine?.preview.on(l);
  });
  return () => {
    off?.();
    un();
  };
};
/** key of the sound that is being auditioned */
export const useAudition = (): string | null =>
  useSyncExternalStore(
    subscribe,
    () => engineNow()?.preview.playing ?? null,
    () => null,
  );
