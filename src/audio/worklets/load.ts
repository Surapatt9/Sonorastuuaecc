import { assetUrl } from '../assets/url';

const loaded = new WeakMap<BaseAudioContext, Map<string, Promise<boolean>>>();

async function add(ctx: BaseAudioContext, file: string): Promise<boolean> {
  if (!ctx.audioWorklet) return false;
  const url = assetUrl(`worklets/${file}.js`);
  try {
    await ctx.audioWorklet.addModule(url);
    return true;
  } catch {
    /* some hosts only allow worklets from blobs */
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const blob = URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(blob);
    } finally {
      URL.revokeObjectURL(blob);
    }
    return true;
  } catch {
    return false;
  }
}

/** register an audio-thread module once per context; false when the browser cannot run it */
export type WorkletFile = 'effects' | 'recorder' | 'synth' | 'master';
export function loadWorklet(ctx: BaseAudioContext, file: WorkletFile): Promise<boolean> {
  let m = loaded.get(ctx);
  if (!m) loaded.set(ctx, (m = new Map()));
  let p = m.get(file);
  if (!p) {
    p = add(ctx, file).then((ok) => {
      if (ok) ready.set(ctx, (ready.get(ctx) ?? new Set()).add(file));
      return ok;
    });
    m.set(file, p);
  }
  return p;
}
const ready = new WeakMap<BaseAudioContext, Set<WorkletFile>>();
export const hasWorklets = (ctx: BaseAudioContext, file: WorkletFile = 'effects'): boolean => !!ready.get(ctx)?.has(file);
