import { create } from 'zustand';
import type { TransportState } from '@/audio/engine/transport';
import { songEnd } from '@/model/clips';
import { barLength } from '@/model/time';
import { getProject } from '@/store/project';
import { useSettings } from '@/store/settings';
import { toast } from '@/store/toasts';
import { engineNow, getEngine, useEngine } from './engine';
import { startRecording, stopRecording, useRecording } from './recording';

interface State {
  state: TransportState;
  loading: boolean;
  /** changes whenever the playhead is moved by hand */ moved: number;
}
export const useTransport = create<State>(() => ({ state: 'stopped', loading: false, moved: 0 }));

let origin = 0;
useEngine.subscribe((s, prev) => {
  if (!s.engine || s.engine === prev.engine) return;
  const t = s.engine.transport;
  t.on(() => useTransport.setState((x) => ({ state: t.state, moved: x.moved + 1 })));
  // the song is over: rest where playing began
  t.onEnded = () => t.stop(origin);
});

export async function play(): Promise<void> {
  if (useTransport.getState().loading || useRecording.getState().status !== 'idle') return;
  let e;
  try {
    useTransport.setState({ loading: true });
    e = await getEngine();
  } catch {
    useTransport.setState({ loading: false });
    return;
  }
  try {
    if (!(await e.resume())) {
      toast('warning', 'เบราว์เซอร์ยังไม่ยอมเปิดเสียง คลิกในหน้านี้หนึ่งครั้งแล้วกดเล่นใหม่');
      return;
    }
    e.preview.stop();
    await e.graph.ready().catch(() => {
      toast('error', 'โหลดเสียงเครื่องดนตรีบางชิ้นไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
    });
    if (e.transport.rolling) return;
    const p = getProject();
    const end = p ? songEnd(p) : 0;
    // pressing play at the very end starts the song over
    if (
      p &&
      end > 0 &&
      !p.loop.enabled &&
      e.transport.position() >= Math.ceil(end / barLength(p.timeSignature)) * barLength(p.timeSignature) - 1e-3
    )
      e.transport.stop(0);
    origin = e.transport.position();
    e.transport.play();
  } finally {
    useTransport.setState({ loading: false });
  }
}
/** `rewind`: go back to where playback started instead of staying */
export function stop(rewind = false): void {
  if (useRecording.getState().status === 'recording') {
    void stopRecording();
    return;
  }
  const t = engineNow()?.transport;
  if (!t) return;
  if (t.rolling) t.stop(rewind || useSettings.getState().returnOnStop ? origin : undefined);
  else t.stop(0);
}
export function togglePlay(): void {
  const t = engineNow()?.transport;
  if (t?.rolling) stop();
  else void play();
}
export function toggleRecord(): void {
  if (useRecording.getState().status === 'recording') void stopRecording();
  else void startRecording();
}
export async function seek(beat: number): Promise<void> {
  const e = await getEngine().catch(() => null);
  if (!e || useRecording.getState().status === 'recording') return;
  e.transport.seek(Math.max(0, beat));
  origin = Math.max(0, beat);
}
export const position = (): number => engineNow()?.transport.position() ?? 0;
export function nudgeBar(dir: -1 | 1): void {
  const p = getProject();
  if (!p) return;
  const bar = barLength(p.timeSignature);
  const at = position();
  void seek(dir > 0 ? (Math.floor(at / bar + 1e-6) + 1) * bar : Math.max(0, (Math.ceil(at / bar - 1e-3) - 1) * bar));
}
