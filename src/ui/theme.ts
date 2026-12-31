const cache = new Map<string, string>();
/**
 * A palette colour for drawing on a canvas; the stylesheet stays the only place where colours are defined.
 * `at` is the canvas itself, for colours that depend on the tone of the place where it stands.
 */
export function color(name: string, alpha = 1, at: HTMLElement = document.documentElement): string {
  const place = at.closest<HTMLElement>('[data-tone]');
  const night = document.documentElement.dataset.night === undefined ? '' : '/night';
  const key = `${name}/${alpha}/${place ? place.dataset.tone! + place.style.getPropertyValue('--track') : ''}${night}`;
  let v = cache.get(key);
  if (!v) {
    const raw = getComputedStyle(at).getPropertyValue(`--color-${name}`).trim() || '#888';
    v = alpha < 1 ? `color-mix(in oklab, ${raw} ${alpha * 100}%, transparent)` : raw;
    cache.set(key, v);
  }
  return v;
}
const mixes = new Map<string, string>();
/** blend two CSS colours, `a` weighted 0–1 */
export function mix(a: string, b: string, weight: number): string {
  const k = `${a}|${b}|${weight}`;
  let v = mixes.get(k);
  if (!v) {
    v = `color-mix(in oklab, ${a} ${weight * 100}%, ${b})`;
    mixes.set(k, v);
  }
  return v;
}
export const fade = (c: string, alpha: number): string => mix(c, 'transparent', alpha);
export const FONT = "'Anuphan Variable', 'Noto Sans Thai', sans-serif";
