// Prepares out/ for publishing as a claude.ai artifact, in artifact/: only the files the page loads, and a description for search there.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const SEARCH = [
  'Online music studio (digital audio workstation, DAW) in Thai that runs in the browser.',
  'Virtual keyboard with a library of 61 pianos, organs, bells and synths, drum kit with step sequencer, bass, guitar, three-oscillator synthesizer, metronome, piano roll, audio and MIDI recording, multitrack timeline, automation, mixer, effects, mastering with 8 presets and reference matching, and export to WAV, MP3, FLAC or MIDI.',
  'Song database and setlist manager for rehearsals and live shows.',
  'Dark graphite interface with turquoise accents.',
  'โปรแกรมทำเพลงออนไลน์ อัดเสียงร้อง ทำบีต ซินธิไซเซอร์ จัดเซตลิสต์วง',
].join(' ');
if (SEARCH.length >= 600) throw new Error(`description too long: ${SEARCH.length}`);

const from = 'out';
const to = 'artifact';
// names that begin with _ belong to the host, so Next.js's own folder gets another name
const APP = 'app/';
// data for navigation between pages of Next.js; this app has one page
const unused = (f) => /^(404\.html|index\.txt|_not-found.*|__next.*)$/.test(f.split('/')[0]) || /\/_[^/]+\.js$/.test(f);
const renamed = (f) => f.replace(/^_next\//, APP);

rmSync(to, { recursive: true, force: true });
for (const f of readdirSync(from, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const path = relative(from, join(f.parentPath, f.name)).replaceAll('\\', '/');
  if (unused(path)) continue;
  const target = join(to, renamed(path));
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(from, path), target);
}

const page = join(to, 'index.html');
const html = readFileSync(page, 'utf8');
if (!/<title>/.test(html)) throw new Error('no <title> in the page');
writeFileSync(
  page,
  html.replaceAll('_next/', APP).replace(/<title>[^<]*<\/title>/, (t) => `${t}<meta name="claude:search" content="${SEARCH}"/>`),
);

const files = readdirSync(to, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
const size = files.reduce((n, f) => n + statSync(join(f.parentPath, f.name)).size, 0);
const reserved = files.find((f) => /(^|\/)_/.test(relative(to, join(f.parentPath, f.name))));
if (reserved) throw new Error(`the host refuses ${reserved.name}`);
console.log(`artifact/: ${files.length} files, ${(size / 1e6).toFixed(1)} MB`);
