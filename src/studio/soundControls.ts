import { targetOf } from '@/audio/automation/targets';
import { createEffect, EFFECTS } from '@/audio/effects/defs';
import { controlTarget, KEY_CONTROLS, type KeyControlId } from '@/audio/instruments/keyControls';
import { paramDefs } from '@/audio/instruments/presets';
import { fromUnit, n, num, type NumberParam } from '@/model/params';
import type { EffectType } from '@/model/types';
import { endGesture } from '@/store/project';
import { moveControl, releaseControl } from './automation';
import { useEngine } from './engine';
import { sourceInFocus, type Source } from './sources';

/** One knob of the sound panel, whether it turns a setting of the instrument or the amount of an effect. */
export interface SoundControl {
  def: NumberParam;
  value: number;
  set(v: number): void;
  /** the curve that can move it, on a track */
  target?: string;
  /** turning it changes nothing at the moment; its hint says why */
  idle?: boolean;
}

const MIX = Object.fromEntries(
  (Object.keys(EFFECTS) as EffectType[]).map((t) => [t, num(`${t}Mix`, EFFECTS[t].name, 0, 100, 0, { unit: '%', step: 1 })]),
) as Record<EffectType, NumberParam>;

/** how much of one effect is in the sound; the first turn brings the effect along */
export function mixControl(src: Source, type: EffectType): SoundControl {
  const e = src.fx.find((x) => x.type === type);
  const base = EFFECTS[type].params.find((d) => d.key === 'mix');
  return {
    def: MIX[type],
    value: e?.enabled ? n(e.params, 'mix', base?.kind === 'number' ? base.default : 0) : 0,
    target: e?.enabled ? `ifx:${e.id}:mix` : undefined,
    set: (v) =>
      src.setFx(
        `ปรับ ${EFFECTS[type].name}`,
        (fx) => {
          let x = fx.find((k) => k.type === type);
          if (!x) {
            x = { ...createEffect(type), id: `own-${type}` };
            fx.push(x);
          }
          x.enabled = v > 0;
          if (v > 0) x.params.mix = v;
        },
        `mix.${type}`,
      ),
  };
}
export function paramControl(src: Source, key: string, label?: string, hint?: string): SoundControl | null {
  const d = paramDefs(src.preset).find((x): x is NumberParam => x.kind === 'number' && x.key === key);
  return (
    (d && {
      def: { ...d, label: label ?? d.label, hint: hint ?? d.hint },
      value: n(src.params, key, d.default),
      target: `inst:${key}`,
      set: (v) => src.set({ [key]: v }),
    }) ??
    null
  );
}

/** does a key that is held sound on by itself, without fading? */
const holds = ({ preset }: Source): boolean => preset.engine !== 'sampler' || preset.group === 'Organ';

const control = new Map(KEY_CONTROLS.map((c) => [c.id, c]));
/** one of the thirteen controls of the keyboard library, for any instrument that is played with keys */
export function keyControl(src: Source, id: KeyControlId): SoundControl | null {
  if (src.preset.engine === 'drum') return null;
  const { label, hint } = control.get(id)!;
  const t = controlTarget(src.preset, id);
  if ('fx' in t) {
    const c = mixControl(src, t.fx);
    return { ...c, def: { ...c.def, label, hint } };
  }
  const idle = id === 'decay' && holds(src) && n(src.params, 'sustain', 100) >= 100;
  const c = paramControl(src, t.param, label, idle ? 'เสียงนี้ดังเต็มตลอดที่กดค้าง ลด Sustain Level ก่อน Decay จึงจะมีผล' : hint);
  return c && { ...c, idle };
}

/* ---- knobs and faders of a MIDI device, by the numbers the MIDI standard gave them ---- */

const CC: Record<number, KeyControlId | 'level'> = {
  7: 'level',
  71: 'resonance',
  72: 'release',
  73: 'attack',
  74: 'brightness',
  75: 'decay',
  79: 'sustainLevel',
  91: 'reverb',
  93: 'chorus',
  94: 'delay',
};
let settle: ReturnType<typeof setTimeout> | undefined;
/** `v` runs from 0 to 1; returns whether anything follows this knob */
export function turnFromMidi(cc: number, v: number): boolean {
  const id = CC[cc];
  const src = id ? sourceInFocus() : null;
  const c = !src ? null : id === 'level' ? paramControl(src, 'level') : keyControl(src, id);
  if (!src || !c) return false;
  const x = fromUnit(c.def, v);
  if (!(src.track && c.target && targetOf(src.track, c.target) && moveControl(src.track.id, c.target, x))) c.set(x);
  clearTimeout(settle);
  settle = setTimeout(() => {
    releaseControl();
    endGesture();
  }, 500);
  return true;
}
const follow = (): void => {
  const e = useEngine.getState().engine;
  if (e) e.midi.handlers.control = turnFromMidi;
};
follow();
useEngine.subscribe(follow);
