import { sympathetic } from '../dsp/modal';

const racks = new Map<number, AudioBuffer>();
/** the answer of a rack of tuned glasses or open strings, once per sample rate: they ring along with whatever is played */
export function rack(sr: number): AudioBuffer {
  let b = racks.get(sr);
  if (!b) {
    const data = sympathetic(sr, 2.8);
    b = new AudioBuffer({ length: data[0].length, numberOfChannels: 2, sampleRate: sr });
    for (const c of [0, 1]) b.copyToChannel(data[c], c);
    racks.set(sr, b);
  }
  return b;
}
const sendOf = (percent: number, most: number): number => (percent / 100) ** 1.5 * most;
/** how loud the rack is sent to at `percent` */
export const resonanceSend = (percent: number): number => sendOf(percent, 0.55);
/** seconds the rack rings on after the last note */
export const RACK_TAIL = 2;
