import { useEffect, useState } from 'react';
import type { InputDevice, MicPermission } from '@/audio/recording/inputs';
import type { MidiPort, MidiState } from '@/audio/recording/midiDevices';
import { getEngine } from './engine';
import { onLevel } from './meters';

export interface InputsView {
  permission: MicPermission;
  devices: InputDevice[];
  canRecord: boolean;
  ready: boolean;
}
/** microphones and interfaces, kept up to date while devices come and go */
export function useInputs(): InputsView {
  const [v, set] = useState<InputsView>({ permission: 'unknown', devices: [], canRecord: true, ready: false });
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    void getEngine()
      .then((e) => {
        if (gone) return;
        const f = (): void => set({ permission: e.inputs.permission, devices: e.inputs.devices, canRecord: e.canRecord, ready: true });
        f();
        off = e.inputs.on(f);
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  return v;
}
export interface MidiView {
  state: MidiState;
  inputs: MidiPort[];
  outputs: MidiPort[];
  active: boolean;
}
export function useMidi(): MidiView {
  const [v, set] = useState<MidiView>({ state: 'idle', inputs: [], outputs: [], active: false });
  useEffect(() => {
    let off: (() => void) | undefined;
    let gone = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    void getEngine()
      .then((e) => {
        if (gone) return;
        const f = (): void =>
          set((o) => {
            const active = performance.now() - e.midi.lastMessage < 600 && e.midi.lastMessage > 0;
            return o.state === e.midi.state && o.inputs === e.midi.inputs && o.outputs === e.midi.outputs && o.active === active
              ? o
              : { state: e.midi.state, inputs: e.midi.inputs, outputs: e.midi.outputs, active };
          });
        f();
        off = e.midi.on(f);
        timer = setInterval(f, 250);
      })
      .catch(() => {});
    return () => {
      gone = true;
      off?.();
      clearInterval(timer);
    };
  }, []);
  return v;
}

export type Advice = 'none' | 'low' | 'good' | 'hot' | 'clip';
/** is the microphone set right? judged from the loudest moment of the last two seconds */
export function useAdvice(source: string, on: boolean): Advice {
  const [a, set] = useState<Advice>('none');
  useEffect(() => {
    if (!on) {
      set('none');
      return;
    }
    let peak = -90;
    let at = 0;
    let clipped = 0;
    return onLevel(source, (l) => {
      const now = performance.now();
      const v = Math.max(l.l, l.r);
      if (v >= peak || now - at > 2000) {
        peak = v;
        at = now;
      }
      if (v > -0.3) clipped = now;
      const next: Advice = clipped && now - clipped < 2500 ? 'clip' : peak < -48 ? 'none' : peak < -26 ? 'low' : peak < -4 ? 'good' : 'hot';
      set((o) => (o === next ? o : next));
    });
  }, [source, on]);
  return a;
}
