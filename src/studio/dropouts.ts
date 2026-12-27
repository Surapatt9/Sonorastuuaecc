import type { AudioEngine } from '@/audio/engine/engine';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { setUi } from '@/store/ui';

/** what Chrome and Edge count by themselves; it is not in TypeScript's list of web interfaces yet */
interface PlaybackStats {
  /** seconds of silence that were heard because the next piece of sound was not worked out in time */
  readonly underrunDuration: number;
}

const EVERY = 2500;
const QUIET_FOR = 5 * 60_000;

/**
 * Says so when the computer cannot work out the sound fast enough, and what helps.
 * Browsers without a counter give themselves away as well: the clock of the audio then falls behind the clock on the wall.
 */
export function watchDropouts(e: AudioEngine): void {
  const stats = (e.ctx as AudioContext & { playbackStats?: PlaybackStats }).playbackStats;
  const lost = (): number => (stats ? stats.underrunDuration : performance.now() / 1000 - e.ctx.currentTime);
  // one late piece is nothing to talk about; the wall clock is also less exact than a counter
  const limit = stats ? 0.04 : 0.15;
  let before: number | null = null;
  let bad = 0;
  let quietUntil = 0;
  setInterval(() => {
    if (!e.transport.rolling || document.hidden || e.ctx.state !== 'running') {
      before = null;
      bad = 0;
      return;
    }
    const now = lost();
    if (before !== null) bad = now - before > limit ? bad + 1 : 0;
    before = now;
    if (bad < 2 || performance.now() < quietUntil) return;
    bad = 0;
    quietUntil = performance.now() + QUIET_FOR;
    const steady = useSettings.getState().latencyMode === 'playback';
    toast(
      'warning',
      steady
        ? 'เครื่องประมวลผลเสียงไม่ทัน เสียงจึงกระตุก ลองปิดเอฟเฟกต์บางตัว หรือปิดโปรแกรมอื่นที่เปิดอยู่'
        : 'เครื่องประมวลผลเสียงไม่ทัน เสียงจึงกระตุก ลองเปลี่ยนความหน่วงของเสียงเป็น "เสถียร" หรือปิดเอฟเฟกต์บางตัว',
      { ms: 12_000, action: steady ? undefined : { label: 'เปิดการตั้งค่า', run: () => setUi({ dialog: 'settings' }) } },
    );
  }, EVERY);
}
