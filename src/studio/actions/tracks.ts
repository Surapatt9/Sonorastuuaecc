import { cloneClip } from '@/model/clips';
import { uid } from '@/model/id';
import { createTrack, uniqueName, type NewTrack } from '@/model/project';
import { clamp } from '@/model/time';
import { DEFAULT_ARP } from '@/model/userPresets';
import type { ArpState, EffectInstance, EffectType, Id, InstrumentState, PadState, Params, Track } from '@/model/types';
import { createEffect, EFFECTS } from '@/audio/effects/defs';
import { getPreset, instrumentFromPreset, isDrumPreset, resolveParams } from '@/audio/instruments/presets';
import { edit, getProject } from '@/store/project';
import { setUi, useUi } from '@/store/ui';

const at = (tracks: Track[], id: Id): Track | undefined => tracks.find((t) => t.id === id);

export function addTrack(o: NewTrack, index?: number): Track | null {
  const p = getProject();
  if (!p) return null;
  const t = createTrack(p.tracks, o);
  edit('เพิ่มแทร็ก', (d) => {
    d.tracks.splice(index ?? d.tracks.length, 0, t);
  });
  setUi({ track: t.id, effectsOf: t.id });
  return t;
}
export function removeTrack(id: Id): void {
  const p = getProject();
  const i = p?.tracks.findIndex((t) => t.id === id) ?? -1;
  if (!p || i < 0) return;
  edit('ลบแทร็ก', (d) => {
    d.tracks.splice(i, 1);
    for (const t of d.tracks) if (t.midiOut?.type === 'track' && t.midiOut.trackId === id) t.midiOut = { type: 'internal' };
  });
  const next = getProject()!.tracks[Math.min(i, p.tracks.length - 2)]?.id ?? null;
  const u = useUi.getState();
  setUi({
    track: u.track === id ? next : u.track,
    effectsOf: u.effectsOf === id ? next : u.effectsOf,
    armed: u.armed.filter((x) => x !== id),
    monitoring: u.monitoring.filter((x) => x !== id),
    clips: u.clips.filter((c) => getProject()!.tracks.some((t) => t.clips.some((k) => k.id === c))),
  });
}
export function duplicateTrack(id: Id): void {
  const p = getProject();
  const i = p?.tracks.findIndex((t) => t.id === id) ?? -1;
  if (!p || i < 0) return;
  const src = p.tracks[i];
  const ids = new Map(src.effects.map((e) => [e.id, uid()]));
  const copy: Track = {
    ...src,
    id: uid(),
    name: uniqueName(
      src.name.replace(/ \d+$/, ''),
      p.tracks.map((t) => t.name),
    ),
    solo: false,
    clips: src.clips.map((c) => cloneClip(c)),
    effects: src.effects.map((e) => ({ ...e, id: ids.get(e.id)! })),
    automation: src.automation?.map((l) => ({
      ...l,
      id: uid(),
      target: l.target.replace(/^fx:([^:]+)/, (m, id) => (ids.has(id) ? `fx:${ids.get(id)}` : m)),
    })),
  };
  edit('ทำสำเนาแทร็ก', (d) => {
    d.tracks.splice(i + 1, 0, copy);
  });
  setUi({ track: copy.id, effectsOf: copy.id });
}
export function moveTrack(id: Id, to: number): void {
  edit('ย้ายแทร็ก', (d) => {
    const i = d.tracks.findIndex((t) => t.id === id);
    if (i < 0) return;
    const j = clamp(to, 0, d.tracks.length - 1);
    if (i === j) return;
    const [t] = d.tracks.splice(i, 1);
    d.tracks.splice(j, 0, t);
  });
}
const LABELS: Partial<Record<keyof Track, string>> = {
  name: 'เปลี่ยนชื่อแทร็ก',
  color: 'เปลี่ยนสีแทร็ก',
  volume: 'ปรับระดับเสียงแทร็ก',
  pan: 'ปรับ Pan',
  mute: 'Mute',
  solo: 'Solo',
  input: 'เลือกอุปกรณ์เข้า',
  midiOut: 'เลือกปลายทาง MIDI',
};
export function setTrack(id: Id, patch: Partial<Track>): void {
  const key = Object.keys(patch)[0] as keyof Track;
  edit(
    LABELS[key] ?? 'แก้ไขแทร็ก',
    (d) => {
      const t = at(d.tracks as Track[], id);
      if (t) Object.assign(t, patch);
    },
    { merge: key === 'volume' || key === 'pan' ? `${id}.${key}` : undefined },
  );
}
/** Alt-click on Solo or Mute: only this one */
export const exclusive = (id: Id, key: 'solo' | 'mute'): void => {
  edit(key === 'solo' ? 'Solo เฉพาะแทร็กนี้' : 'Mute เฉพาะแทร็กนี้', (d) => {
    const on = !at(d.tracks as Track[], id)?.[key] || d.tracks.some((t) => t.id !== id && t[key]);
    for (const t of d.tracks) t[key] = t.id === id ? on : false;
  });
};
export const clearSolo = (): void => {
  edit('ยกเลิก Solo ทั้งหมด', (d) => {
    for (const t of d.tracks) t.solo = false;
  });
};
export const clearMute = (): void => {
  edit('ยกเลิก Mute ทั้งหมด', (d) => {
    for (const t of d.tracks) t.mute = false;
  });
};

/* instruments */
/** what stays when another sound is chosen: the arpeggiator of the player, and what stands on the drum set */
export function kept({ arp, gear, pad }: InstrumentState, presetId: string): Partial<InstrumentState> {
  if (isDrumPreset(presetId)) return gear ? { gear } : {};
  return { ...(arp && { arp }), ...(pad && getPreset(presetId).category === 'pad' && { pad }) };
}
/** another sound in the same hands */
export const exchanged = (old: InstrumentState, presetId: string): InstrumentState =>
  paced({ ...instrumentFromPreset(presetId), ...kept(old, presetId) }, true);

/** ms: a pad that swells for a second is never heard when its notes last half a beat */
const QUICK = { attack: 20, release: 450 };
/** a pad that plays patterns starts and ends quickly; one that plays long chords gets its own envelope back */
export function paced(s: InstrumentState, fresh = false): InstrumentState {
  if (!s.pad) return s;
  const { attack, release } = resolveParams(s) as { attack: number; release: number };
  const { calm: was, ...pad } = s.pad;
  const calm = fresh ? undefined : was;
  if (pad.mode === 'rhythm' || pad.mode === 'arp') {
    if (calm || attack <= QUICK.attack * 2) return { ...s, pad: { ...pad, ...(calm && { calm }) } };
    const quick = { attack: QUICK.attack, release: Math.min(release, QUICK.release) };
    return { ...s, params: { ...s.params, ...quick }, pad: { ...pad, calm: { attack, release } } };
  }
  // what was turned by hand since then stays
  if (!calm || attack !== QUICK.attack) return { ...s, pad };
  return { ...s, params: { ...s.params, ...calm }, pad };
}
export function setInstrument(id: Id, presetId: string): void {
  edit('เปลี่ยนเครื่องดนตรี', (d) => {
    const t = at(d.tracks as Track[], id);
    if (!t) return;
    const old = t.instrument ? getPreset(t.instrument.presetId).name : '';
    t.instrument = t.instrument ? exchanged(t.instrument, presetId) : instrumentFromPreset(presetId);
    // keep a name the user chose, follow the preset otherwise
    if (!old || t.name === old || t.name.startsWith(`${old} `))
      t.name = uniqueName(
        getPreset(presetId).name,
        (d.tracks as Track[]).filter((x) => x.id !== id).map((x) => x.name),
      );
  });
}
export function setInstrumentState(id: Id, state: InstrumentState): void {
  edit('คืนค่าเครื่องดนตรี', (d) => {
    const t = at(d.tracks as Track[], id);
    if (t) t.instrument = state;
  });
}
export function setArp(id: Id, patch: Partial<ArpState>): void {
  edit(
    'ปรับ Arpeggiator',
    (d) => {
      const t = at(d.tracks as Track[], id);
      if (t?.instrument) t.instrument.arp = { ...DEFAULT_ARP, ...t.instrument.arp, ...patch };
    },
    { merge: `${id}.arp.${Object.keys(patch)[0]}` },
  );
}
export function setPad(id: Id, note: number, patch: Partial<PadState>): void {
  edit(
    'ปรับแผ่นกลอง',
    (d) => {
      const t = at(d.tracks as Track[], id);
      if (!t?.instrument) return;
      t.instrument.pads ??= {};
      t.instrument.pads[note] = { ...t.instrument.pads[note], ...patch };
    },
    { merge: `${id}.pad${note}.${Object.keys(patch)[0]}` },
  );
}

/* effects, on a track or on the master */
type Owner = Id | 'master';
const chain = (d: { tracks: unknown[]; master: { effects: unknown[] } }, o: Owner): EffectInstance[] | undefined =>
  (o === 'master' ? d.master.effects : at(d.tracks as Track[], o)?.effects) as EffectInstance[] | undefined;

/** harmonies are only right in the key of the song */
const songKey = (type: EffectType): Params => {
  const key = type === 'harmony' ? getProject()?.key : undefined;
  return key ? { key: String(key.tonic), scale: key.mode } : {};
};
export function addEffect(o: Owner, type: EffectType, params?: Params): EffectInstance {
  const e = createEffect(type, { ...songKey(type), ...params });
  edit(`เพิ่ม ${EFFECTS[type].name}`, (d) => {
    chain(d, o)?.push(e);
  });
  setUi({ openEffect: e.id });
  return e;
}
export function removeEffect(o: Owner, id: Id): void {
  edit('ลบเอฟเฟกต์', (d) => {
    const c = chain(d, o);
    const i = c?.findIndex((e) => e.id === id) ?? -1;
    if (c && i >= 0) c.splice(i, 1);
    const t = o === 'master' ? undefined : at(d.tracks as Track[], o);
    if (t?.automation) t.automation = t.automation.filter((l) => !l.target.startsWith(`fx:${id}:`));
  });
}
/** put a whole rack in place of the present one */
export function setChain(o: Owner, name: string, effects: { type: EffectType; enabled: boolean; params: Params }[]): void {
  const next = effects.map((e) => ({ ...createEffect(e.type, { ...e.params, ...songKey(e.type) }), enabled: e.enabled }));
  edit(`ใช้ Effect Chain ${name}`, (d) => {
    const c = chain(d, o);
    if (!c) return;
    c.splice(0, c.length, ...next);
    const t = o === 'master' ? undefined : at(d.tracks as Track[], o);
    if (t?.automation) t.automation = t.automation.filter((l) => !l.target.startsWith('fx:'));
  });
}
export function toggleEffect(o: Owner, id: Id): void {
  edit('เปิดปิดเอฟเฟกต์', (d) => {
    const e = chain(d, o)?.find((x) => x.id === id);
    if (e) e.enabled = !e.enabled;
  });
}
export function moveEffect(o: Owner, id: Id, to: number): void {
  edit('เรียงเอฟเฟกต์', (d) => {
    const c = chain(d, o);
    if (!c) return;
    const i = c.findIndex((e) => e.id === id);
    const j = clamp(to, 0, c.length - 1);
    if (i < 0 || i === j) return;
    const [e] = c.splice(i, 1);
    c.splice(j, 0, e);
  });
}
export function setEffectParams(o: Owner, id: Id, patch: Params, merge = true): void {
  edit(
    'ปรับเอฟเฟกต์',
    (d) => {
      const e = chain(d, o)?.find((x) => x.id === id);
      if (e) Object.assign(e.params, patch);
    },
    { merge: merge ? `${id}.${Object.keys(patch).join()}` : undefined },
  );
}
export function setMasterVolume(db: number): void {
  edit(
    'ปรับระดับเสียงรวม',
    (d) => {
      d.master.volume = db;
    },
    { merge: 'master.volume' },
  );
}
