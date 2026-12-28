import { AudioWaveform } from 'lucide-react';
import { getProject } from '@/store/project';
import { openPanel, setUi, useUi } from '@/store/ui';
import { toast } from '@/store/toasts';
import type { EffectType, Id } from '@/model/types';
import { addEffect } from '@/studio/actions/tracks';
import { openTool } from '@/studio/tools';
import type { MenuEntry } from '@/ui/Menu';
import { useDrumView } from '../../tools/DrumMixer';
import { EFFECT_ICON } from '../panels/EffectsPanel';

/** the effect of the selected track, put there if it has none yet; without a track that of the whole song */
function show(type?: EffectType): void {
  const p = getProject();
  if (!p) return;
  const track = p.tracks.find((t) => t.id === useUi.getState().track);
  const owner: Id | 'master' = track?.id ?? 'master';
  setUi({ effectsOf: owner });
  openPanel('effects');
  if (!type) return;
  const there = (track?.effects ?? p.master.effects).find((e) => e.type === type);
  if (there) setUi({ openEffect: there.id });
  else {
    addEffect(owner, type);
    toast('success', `ใส่ให้ ${track ? `“${track.name}”` : 'Master'} แล้ว`);
  }
}
export const soundItems = (): MenuEntry[] => {
  const Pitch = EFFECT_ICON.pitch;
  const Harmony = EFFECT_ICON.harmony;
  const Rack = EFFECT_ICON.eq;
  return [
    {
      label: 'Cymbal Library',
      note: 'ฟังและเลือกฉาบจากทุกชุดกลอง',
      icon: <AudioWaveform size={15} />,
      run: () => {
        useDrumView.setState({ view: 'cymbals', lower: 'cymbals' });
        openTool('drums');
      },
    },
    { label: 'Pitch Effects', note: 'Pitch Shifter ของแทร็กที่เลือก', icon: <Pitch size={15} />, run: () => show('pitch') },
    { label: 'Harmony Effects', note: 'เสียงประสานตามคีย์ของแทร็กที่เลือก', icon: <Harmony size={15} />, run: () => show('harmony') },
    { label: 'Effects Rack', note: 'เรียงเอฟเฟกต์ บันทึก Chain เทียบก่อนหลัง', icon: <Rack size={15} />, run: () => show() },
  ];
};
