/**
 * Take one connection apart. When an instrument is replaced its shared nodes go first, while the last voices are still
 * fading: those connections are gone already, and the browser throws for them.
 */
export function unplug(from: AudioNode, to: AudioNode | AudioParam): void {
  try {
    if (to instanceof AudioParam) from.disconnect(to);
    else from.disconnect(to);
  } catch {
    // nothing left to disconnect
  }
}
