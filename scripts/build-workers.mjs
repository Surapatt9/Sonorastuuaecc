// Bundles the code that runs outside the page: audio-thread worklets and background workers.
import { build } from 'esbuild';

const shared = {
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2022',
  legalComments: 'none',
  logLevel: 'warning',
  tsconfig: 'tsconfig.json',
};
await Promise.all([
  build({
    ...shared,
    entryPoints: {
      recorder: 'src/audio/worklets/recorder.worklet.ts',
      effects: 'src/audio/worklets/effects.worklet.ts',
      synth: 'src/audio/worklets/synth.worklet.ts',
      master: 'src/audio/worklets/master.worklet.ts',
    },
    outdir: 'public/worklets',
  }),
  build({
    ...shared,
    entryPoints: {
      ticker: 'src/workers/ticker.worker.ts',
      encode: 'src/workers/encode.worker.ts',
      master: 'src/workers/master.worker.ts',
    },
    outdir: 'public/workers',
  }),
]);
console.log('workers built');
