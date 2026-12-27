// Makes the static export work from any folder (GitHub Pages sub-paths, a USB stick server, an embedded frame):
// absolute /_next/ URLs become relative, and Turbopack is told where its chunks live at run time.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'out';
// must equal the prefix used in the src attributes below: the runtime strips it to recognise chunks that are already on the page
const boot = `<script>self.TURBOPACK_CHUNK_BASE_PATH="_next/"</script>`;
let n = 0;
for (const f of readdirSync(out)) {
  const p = join(out, f);
  if (!f.endsWith('.html') || !statSync(p).isFile()) continue;
  let html = readFileSync(p, 'utf8');
  html = html
    .replaceAll('/_next/', '_next/')
    .replaceAll('._next/', '_next/')
    .replace('<head>', '<head>' + boot);
  writeFileSync(p, html);
  n++;
}
// url(/_next/...) inside css is already relative in Turbopack output; fail loudly if that ever changes.
const css = join(out, '_next/static/chunks');
for (const f of readdirSync(css))
  if (f.endsWith('.css') && readFileSync(join(css, f), 'utf8').includes('url(/_next')) throw new Error(`absolute url in ${f}`);
console.log(`relocatable: ${n} html files rewritten`);
