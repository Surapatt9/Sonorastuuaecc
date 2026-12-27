/**
 * One value of an automation curve for an AudioParam. The first value of a run (after a jump of the playhead) is set at
 * once, the following ones are joined by straight lines a few milliseconds long.
 */
export function write(a: AudioParam, value: number, at: number, jump: boolean): void {
  if (jump) {
    a.cancelScheduledValues(at);
    a.setValueAtTime(value, at);
  } else a.linearRampToValueAtTime(value, at);
}
