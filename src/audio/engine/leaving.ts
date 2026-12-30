import type { InstrumentUnit } from './unit';

/** seconds a sound that was exchanged may ring on at the most, and how long its echoes are kept after the last note */
const LONGEST = 40;
const TAIL = 3;
const CROWD = 4;

/**
 * Sounds that another one took the place of while they were still ringing. Keys that are down keep the sound they were
 * struck with until they are let go, as on a stage keyboard; an instrument is taken apart once nothing of it is heard.
 */
export class Leaving {
  private readonly units = new Map<InstrumentUnit, ReturnType<typeof setInterval>>();
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly live: boolean,
  ) {}

  add(u: InstrumentUnit): void {
    const from = this.ctx.currentTime;
    if (!this.live) {
      u.dispose();
      return;
    }
    // what was planned ahead belongs to the new sound
    u.instrument.cancelFrom(from);
    if (!u.instrument.activeVoices) {
      this.end(u);
      return;
    }
    let heard = from;
    const look = setInterval(() => {
      const now = this.ctx.currentTime;
      if (u.instrument.activeVoices) heard = now;
      if (now - heard > TAIL || now - from > LONGEST) this.end(u);
    }, 200);
    this.units.set(u, look);
    if (this.units.size > CROWD) this.end(this.units.keys().next().value!);
  }
  private end(u: InstrumentUnit): void {
    clearInterval(this.units.get(u));
    this.units.delete(u);
    u.instrument.stopAll(this.ctx.currentTime);
    setTimeout(() => u.dispose(), 120);
  }
  /** the stop button silences them too */
  stopAll(t: number): void {
    for (const u of this.units.keys()) u.instrument.stopAll(t);
  }
  dispose(): void {
    for (const [u, look] of this.units) {
      clearInterval(look);
      u.dispose();
    }
    this.units.clear();
  }
}
