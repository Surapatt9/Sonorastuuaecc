// Bundles tests/audio/harness.ts and serves it with the app's own samples and worklets; used by the audio checks.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const TYPES = { '.js': 'text/javascript', '.mp3': 'audio/mpeg', '.html': 'text/html', '.json': 'application/json' };

export async function startHarness(port = 0) {
  const out = await build({
    entryPoints: [join(root, 'tests/audio/harness.ts')],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    tsconfig: join(root, 'tsconfig.json'),
    logLevel: 'warning',
  });
  const js = out.outputFiles[0].text;
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (path === '/') {
      res.writeHead(200, { 'content-type': 'text/html' }).end('<!DOCTYPE html><title>harness</title><script src="/harness.js"></script>');
      return;
    }
    if (path === '/harness.js') {
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(js);
      return;
    }
    try {
      const f = join(root, 'public', normalize(path));
      res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(await readFile(f));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}
