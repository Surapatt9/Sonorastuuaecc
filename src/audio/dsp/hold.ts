/**
 * “Sustain” of the sound panel: how long a held note rings. At 1 it is left alone; below that it fades by itself, and this
 * is the time in seconds after which 37 % of it are left: a second and a half at one half, a tenth at nothing.
 */
export const holdTime = (hold: number): number => (hold >= 0 && hold < 1 ? 0.1 + (1.5 * hold) / (1 - hold) : Infinity);
