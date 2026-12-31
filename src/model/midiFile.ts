import { sortPoints, simplify, steps, valueAt } from './automation';
import { allPlayedNotes } from './clips';
import { uid } from './id';
import { fromUnit, num, toUnit, type NumberParam } from './params';
import { keySignature } from './theory';
import type { AutoPoint, MidiClip, MusicalKey, Note, Project, TimeSignature, Track } from './types';

/** Standard MIDI File reading and writing (format 1, 480 ticks per quarter note). */
export const PPQ = 480;

export interface MidiTrackInfo {
  channel: number;
  program: number;
  drum: boolean;
}

const vlq = (n: number): number[] => {
  const out = [n & 127];
  let v = n >>> 7;
  while (v) {
    out.unshift((v & 127) | 128);
    v >>>= 7;
  }
  return out;
};
const text = (s: string): number[] => [...new TextEncoder().encode(s)];
const meta = (type: number, data: number[]): number[] => [0xff, type, ...vlq(data.length), ...data];

interface Ev {
  tick: number;
  order: number;
  bytes: number[];
}
function chunk(events: Ev[]): number[] {
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const body: number[] = [];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  body.push(0, ...meta(0x2f, []));
  return [...text('MTrk'), (body.length >>> 24) & 255, (body.length >>> 16) & 255, (body.length >>> 8) & 255, body.length & 255, ...body];
}

/** curves that have a place in a MIDI file, with the controller they travel on */
export type MidiCurve = 'pitch' | 'mod' | 'expression' | 'volume' | 'pan' | 'cutoff' | 'resonance';
const CC: Record<Exclude<MidiCurve, 'pitch'>, number> = { mod: 1, volume: 7, pan: 10, expression: 11, cutoff: 74, resonance: 71 };
const curveOf = (target: string): MidiCurve | null =>
  target === 'inst:cutoff'
    ? 'cutoff'
    : target === 'inst:resonance'
      ? 'resonance'
      : target in CC || target === 'pitch'
        ? (target as MidiCurve)
        : null;
/** semitones the bend range is set to in files written here: as far as a pitch curve can go */
const BEND_RANGE = 12;
const clamp7 = (v: number): number => Math.max(0, Math.min(127, Math.round(v)));

export interface MidiExportOptions {
  /** the control behind a curve; without it only pitch and modulation are written */
  curve?: (t: Track, target: string) => NumberParam | undefined;
  from?: number;
  to?: number;
  describe: (t: Track, index: number) => MidiTrackInfo;
  trackIds?: string[];
}

/** All note tracks of a project: tempo, time and key signature, names, programs, volume and pan included. */
export function writeMidi(p: Project, o: MidiExportOptions): Uint8Array {
  const from = o.from ?? 0;
  const to = o.to ?? Infinity;
  const tick = (beat: number): number => Math.max(0, Math.round((beat - from) * PPQ));
  const us = Math.round(60_000_000 / p.bpm);
  const ks = keySignature(p.key);
  const conductor: Ev[] = [
    { tick: 0, order: 0, bytes: meta(0x03, text(p.name)) },
    { tick: 0, order: 1, bytes: meta(0x51, [(us >> 16) & 255, (us >> 8) & 255, us & 255]) },
    {
      tick: 0,
      order: 2,
      bytes: meta(0x58, [
        p.timeSignature.beats,
        Math.round(Math.log2(p.timeSignature.unit)),
        p.timeSignature.unit === 8 && p.timeSignature.beats % 3 === 0 ? 36 : 24,
        8,
      ]),
    },
    { tick: 0, order: 3, bytes: meta(0x59, [ks & 255, p.key.mode === 'minor' ? 1 : 0]) },
    ...p.markers
      .filter((m) => m.beat >= from && m.beat < to)
      .map((m) => ({ tick: tick(m.beat), order: 4, bytes: meta(0x06, text(m.name)) })),
  ];
  const chunks = [chunk(conductor)];
  const tracks = p.tracks.filter((t) => t.type !== 'audio' && (!o.trackIds || o.trackIds.includes(t.id)));
  tracks.forEach((t, i) => {
    const info = o.describe(t, i);
    const ch = info.channel & 15;
    const volume = (db: number): number => clamp7(100 * Math.pow(10, (t.volume + db) / 40));
    const pan = (offset: number): number => clamp7(64 + Math.max(-1, Math.min(1, t.pan + offset / 100)) * 63);
    const ev: Ev[] = [
      { tick: 0, order: 0, bytes: meta(0x03, text(t.name)) },
      { tick: 0, order: 1, bytes: [0xc0 | ch, info.program & 127] },
      { tick: 0, order: 2, bytes: [0xb0 | ch, 7, volume(0)] },
      { tick: 0, order: 3, bytes: [0xb0 | ch, 10, pan(0)] },
    ];
    for (const lane of t.automation ?? []) {
      const kind = curveOf(lane.target);
      const def =
        kind &&
        (o.curve?.(t, lane.target) ?? (kind === 'pitch' ? PITCH : kind === 'mod' ? MOD : kind === 'expression' ? EXPRESSION : undefined));
      if (!kind || !def || !lane.enabled || !lane.points.length) continue;
      if (kind === 'pitch')
        // registered parameter 0: bend range
        ev.push(
          { tick: 0, order: 4, bytes: [0xb0 | ch, 101, 0] },
          { tick: 0, order: 5, bytes: [0xb0 | ch, 100, 0] },
          { tick: 0, order: 6, bytes: [0xb0 | ch, 6, BEND_RANGE] },
          { tick: 0, order: 7, bytes: [0xb0 | ch, 38, 0] },
        );
      const bytes = (v: number): number[] => {
        if (kind === 'pitch') {
          const x = Math.max(0, Math.min(16383, Math.round(8192 + (v / BEND_RANGE) * 8191)));
          return [0xe0 | ch, x & 127, x >> 7];
        }
        return [0xb0 | ch, CC[kind], kind === 'volume' ? volume(v) : kind === 'pan' ? pan(v) : clamp7(toUnit(def, v) * 127)];
      };
      const end = Math.min(to, lane.points[lane.points.length - 1].beat + 0.02);
      let last = '';
      const put = (beat: number, v: number): void => {
        const b = bytes(v);
        if (b.join() === last) return;
        last = b.join();
        ev.push({ tick: tick(beat), order: 8, bytes: b });
      };
      put(from, valueAt(lane.points, from, def));
      for (const s of steps(lane.points, from, end, def)) put(s.beat, s.value);
    }
    for (const c of t.clips) {
      if (c.kind !== 'midi') continue;
      for (const n of allPlayedNotes(c)) {
        if (n.start < from - 1e-6 || n.start >= to - 1e-6) continue;
        const a = tick(n.start);
        const b = Math.max(a + 1, tick(Math.min(n.end, to)));
        // note-offs sort before note-ons on the same tick, so repeated notes are not swallowed
        ev.push({ tick: a, order: 11, bytes: [0x90 | ch, n.pitch, n.velocity] }, { tick: b, order: 10, bytes: [0x80 | ch, n.pitch, 64] });
      }
    }
    chunks.push(chunk(ev));
  });
  const head = [...text('MThd'), 0, 0, 0, 6, 0, 1, 0, chunks.length, PPQ >> 8, PPQ & 255];
  return Uint8Array.from([...head, ...chunks.flat()]);
}

const PITCH = num('pitch', 'Pitch', -12, 12, 0);
const MOD = num('mod', 'Mod', 0, 100, 0);
const EXPRESSION = num('expression', 'Expression', 0, 100, 100);
const UNIT = num('unit', '', 0, 1, 0);

export interface ImportedMidi {
  bpm: number | null;
  timeSignature: TimeSignature | null;
  key: MusicalKey | null;
  tracks: {
    name: string;
    drum: boolean;
    program: number;
    notes: Note[];
    /** semitones, or 0–1 for controllers; only what moves */
    curves: Partial<Record<MidiCurve, AutoPoint[]>>;
  }[];
}
/** a controller that was read from a file, in the unit of the control it is meant for */
export function curvePoints(kind: MidiCurve, points: AutoPoint[], def: NumberParam): AutoPoint[] {
  const first = points[0]?.value ?? 1;
  return points.map((p) => ({
    ...p,
    value:
      kind === 'pitch'
        ? Math.max(def.min, Math.min(def.max, p.value))
        : kind === 'volume'
          ? Math.max(def.min, Math.min(def.max, 40 * Math.log10(Math.max(0.01, p.value) / Math.max(0.01, first))))
          : fromUnit(def, p.value),
  }));
}
/** controllers arrive as single steps: keep each value until just before the next one, then thin the line out */
function smooth(raw: AutoPoint[], def: NumberParam): AutoPoint[] {
  const out: AutoPoint[] = [];
  for (const p of sortPoints(raw)) {
    const last = out[out.length - 1];
    if (last && p.beat - last.beat < 1e-6) last.value = p.value;
    else {
      if (last && p.beat - last.beat > 0.13) out.push({ beat: p.beat - 0.01, value: last.value, curve: 0 });
      out.push(p);
    }
  }
  return simplify(out, def, 0.004);
}

export function readMidi(data: ArrayBuffer): ImportedMidi {
  const v = new DataView(data);
  const u8 = new Uint8Array(data);
  const tag = (p: number): string => String.fromCharCode(...u8.subarray(p, p + 4));
  if (data.byteLength < 14 || tag(0) !== 'MThd') throw new Error('not a MIDI file');
  const count = v.getUint16(10);
  const division = v.getUint16(12);
  if (division & 0x8000) throw new Error('SMPTE time is not supported');
  const out: ImportedMidi = { bpm: null, timeSignature: null, key: null, tracks: [] };
  let p = 8 + v.getUint32(4);
  for (let t = 0; t < count && p + 8 <= u8.length; t++) {
    const len = v.getUint32(p + 4);
    const isTrack = tag(p) === 'MTrk';
    let q = p + 8;
    const end = Math.min(u8.length, q + len);
    p = q + len;
    if (!isTrack) continue;
    let tick = 0;
    let status = 0;
    let name = '';
    interface Channel {
      program: number;
      notes: Note[];
      open: Map<number, Note[]>;
      curves: Partial<Record<MidiCurve, AutoPoint[]>>;
      range: number;
      rpn: [number, number];
    }
    const channels = new Map<number, Channel>();
    const channel = (c: number): Channel => {
      let x = channels.get(c);
      if (!x) channels.set(c, (x = { program: 0, notes: [], open: new Map(), curves: {}, range: 2, rpn: [127, 127] }));
      return x;
    };
    const put = (x: Channel, kind: MidiCurve, beat: number, value: number): void => {
      (x.curves[kind] ??= []).push({ beat, value, curve: 0 });
    };
    const varlen = (): number => {
      let n = 0;
      for (let i = 0; i < 4; i++) {
        const b = u8[q++];
        n = (n << 7) | (b & 127);
        if (!(b & 128)) break;
      }
      return n;
    };
    while (q < end) {
      tick += varlen();
      let b = u8[q];
      if (b & 0x80) {
        q++;
        if (b < 0xf0) status = b;
      } else b = status;
      if (b === 0xff) {
        const type = u8[q++];
        const l = varlen();
        const d = u8.subarray(q, q + l);
        q += l;
        if (type === 0x03 && !name) name = new TextDecoder().decode(d).trim();
        else if (type === 0x51 && l === 3 && out.bpm === null) out.bpm = Math.round(600_000_000 / ((d[0] << 16) | (d[1] << 8) | d[2])) / 10;
        else if (type === 0x58 && l >= 2 && !out.timeSignature) out.timeSignature = { beats: d[0], unit: 2 ** d[1] };
        else if (type === 0x59 && l >= 2 && !out.key) {
          const sf = (d[0] << 24) >> 24;
          const major = (((sf * 7) % 12) + 12) % 12;
          out.key = d[1] ? { tonic: (major + 9) % 12, mode: 'minor' } : { tonic: major, mode: 'major' };
        }
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        q += varlen();
        continue;
      }
      const c = b & 15;
      const kind = b & 0xf0;
      const beat = tick / division;
      if (kind === 0x90 || kind === 0x80) {
        const pitch = u8[q++];
        const vel = u8[q++];
        const x = channel(c);
        const stack = x.open.get(pitch) ?? [];
        if (kind === 0x90 && vel > 0) {
          const n: Note = { id: uid(), pitch, start: beat, duration: 0, velocity: vel };
          x.notes.push(n);
          stack.push(n);
          x.open.set(pitch, stack);
        } else {
          const n = stack.shift();
          if (n) n.duration = Math.max(0.02, beat - n.start);
        }
      } else if (kind === 0xc0) channel(c).program = u8[q++];
      else if (kind === 0xd0) q++;
      else if (kind === 0xe0) {
        const v = (u8[q] | (u8[q + 1] << 7)) - 8192;
        q += 2;
        const x = channel(c);
        put(x, 'pitch', beat, (v / (v < 0 ? 8192 : 8191)) * x.range);
      } else if (kind === 0xb0) {
        const cc = u8[q++];
        const v = u8[q++];
        const x = channel(c);
        if (cc === 101) x.rpn[0] = v;
        else if (cc === 100) x.rpn[1] = v;
        else if (cc === 6 && !x.rpn[0] && !x.rpn[1]) x.range = Math.max(1, v);
        else {
          const target = (Object.keys(CC) as (keyof typeof CC)[]).find((k) => CC[k] === cc);
          if (target) put(x, target, beat, v / 127);
        }
      } else q += 2;
    }
    for (const [c, x] of channels) {
      if (!x.notes.length) continue;
      for (const n of x.notes) if (!n.duration) n.duration = 0.25;
      const curves: ImportedMidi['tracks'][number]['curves'] = {};
      for (const [k, raw] of Object.entries(x.curves) as [MidiCurve, AutoPoint[]][])
        // a single value at the start is a setting, not a movement
        if (raw.some((p) => p.value !== raw[0].value)) curves[k] = smooth(raw, k === 'pitch' ? PITCH : UNIT);
      out.tracks.push({ name: name || `Track ${out.tracks.length + 1}`, drum: c === 9, program: x.program, notes: x.notes, curves });
    }
  }
  return out;
}

export const clipFromNotes = (notes: Note[], bar: number, name: string): MidiClip => {
  const end = notes.reduce((m, n) => Math.max(m, n.start + n.duration), 0);
  return {
    kind: 'midi',
    id: uid(),
    name,
    start: 0,
    length: Math.max(bar, Math.ceil(end / bar - 1e-3) * bar),
    offset: 0,
    loop: null,
    notes,
  };
};
