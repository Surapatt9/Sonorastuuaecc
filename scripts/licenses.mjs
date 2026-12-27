// Collects the licences of everything that is delivered with the app into one text file, which the app can show.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(path, 'utf8').trim();
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const line = '='.repeat(40);
const FONT = '@fontsource-variable/anuphan';

/** the packages the app is built from, with everything they need themselves */
function packages() {
  const seen = new Map();
  const visit = (name, from) => {
    if (seen.has(name) || name.startsWith('@types/')) return;
    let dir = from;
    while (!existsSync(join(dir, 'node_modules', name, 'package.json'))) {
      if (dir === root) return;
      dir = dirname(dir);
    }
    dir = join(dir, 'node_modules', name);
    const info = json(join(dir, 'package.json'));
    seen.set(name, { info, dir });
    for (const next of Object.keys(info.dependencies ?? {})) visit(next, dir);
  };
  for (const name of Object.keys(json(join(root, 'package.json')).dependencies ?? {})) visit(name, root);
  return [...seen.values()].sort((a, b) => a.info.name.localeCompare(b.info.name));
}

/** packages that only run while the app is being built */
const BUILD_ONLY = /^(sharp|@img\/|caniuse-lite|postcss|baseline-browser-mapping|source-map-js|nanoid|picocolors|detect-libc|semver)/;

const lame = (info) => `Writes the MP3 files (LAME, https://lame.sourceforge.io, ported to JavaScript).
It is used unchanged and stands in a file of its own, workers/encode.js, so it can be replaced by another version:
install that version with npm and build the app again. Source: ${info.repository.url.replace(/^git\+/, '')}
Licence: GNU Lesser General Public License 3.0, https://www.gnu.org/licenses/lgpl-3.0.html

`;
const parts = [
  'SONORA STUDIO: licences of the sounds, the typeface and the libraries it is made with',
  `${line}\nInstrument recordings\n${line}\n\n${read(join(root, 'scripts/licenses/samples.txt'))}`,
];
/** packages under the same words are listed together */
const texts = new Map();
for (const { info, dir } of [
  ...packages(),
  { info: json(join(root, 'node_modules', FONT, 'package.json')), dir: join(root, 'node_modules', FONT) },
]) {
  if (BUILD_ONLY.test(info.name)) continue;
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f));
  const text =
    (info.name === '@breezystack/lamejs' ? lame(info) : '') +
    (file ? read(join(dir, file)) : `Licence: ${info.license ?? 'see the package'}`);
  const key = text.replace(/\s+/g, ' ');
  if (!texts.has(key)) texts.set(key, { names: [], text });
  texts.get(key).names.push(`${info.name} ${info.version} (${info.license ?? 'see below'})`);
}
for (const { names, text } of texts.values()) parts.push(`${line}\n${names.join('\n')}\n${line}\n\n${text}`);
writeFileSync(join(root, 'public/licenses.txt'), `${parts.join('\n\n\n')}\n`);
console.log(`licences: ${parts.length - 1} texts`);
