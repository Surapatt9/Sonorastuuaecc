/** The measures of a piano on the screen: how wide its keys are, and which of them are in view. */

const WHITE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
/** white keys below a pitch, counted from the lowest C there is; a black key belongs to the white one at its left */
export const whiteIndex = (pitch: number): number => Math.floor(pitch / 12) * 7 + WHITE[((pitch % 12) + 12) % 12];
/** the white key at a place in that count */
export const whiteAt = (index: number): number => {
  const i = Math.floor(index);
  return Math.floor(i / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][((i % 7) + 7) % 7];
};

/** px of a white key that a size can be chosen from; a finger needs about 40, and 18 shows seven octaves on a laptop */
export const KEY_SIZES = [18, 22, 26, 30, 34, 40, 48, 56, 66, 80];
const COMFORT = 64;
/** px of a white key: the chosen size, or one that suits the screen; keys never leave a part of the width empty that they could fill */
export function keyWidth(width: number, whites: number, size = 0): number {
  const fill = whites ? Math.min(COMFORT, width / whites) : COMFORT;
  return Math.max(size || (width < 640 ? 34 : 26), fill);
}
/** the next size up or down from what is seen now; null when there is none */
export function nextKeySize(now: number, step: 1 | -1, width: number, whites: number): number | null {
  const next = step > 0 ? KEY_SIZES.find((s) => s > now + 1) : KEY_SIZES.findLast((s) => s < now - 1);
  if (next === undefined) return null;
  // smaller than what fills the width cannot be had
  return step < 0 && keyWidth(width, whites, next) >= now - 0.5 ? null : next;
}
