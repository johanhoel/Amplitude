// Checks docs/screenshots against PLAN 17.1: every image that README.md or docs/*.md shows exists under
// docs/screenshots/, is a JPEG 1280 or 390 px wide with a kebab-case .jpg name, and every file in that folder is
// shown somewhere. Passes when there are no screenshots yet.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const shotsDir = join(root, 'docs', 'screenshots');
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*\.jpg$/;
const WIDTHS = [1280, 390];

/** Width of a JPEG from its first SOF marker, or null when the file is not a JPEG. */
function jpegWidth(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return buf.readUInt16BE(i + 7);
    i += 2 + length;
  }
  return null;
}

const docs = ['README.md'].map((f) => join(root, f)).filter((f) => existsSync(f));
if (existsSync(join(root, 'docs'))) {
  for (const name of readdirSync(join(root, 'docs')).sort()) if (name.endsWith('.md')) docs.push(join(root, 'docs', name));
}

const problems = [];
const referenced = new Set();
const IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<img\s[^>]*src="([^"]+)"/g;
for (const doc of docs) {
  const text = readFileSync(doc, 'utf8');
  for (const match of text.matchAll(IMAGE)) {
    const src = match[1] ?? match[2];
    if (!src || /^[a-z]+:/i.test(src)) continue;
    const line = text.slice(0, match.index).split('\n').length;
    const where = `${relative(root, doc)}:${line}`;
    const file = resolve(dirname(doc), decodeURI(src.split('#')[0]));
    if (!file.startsWith(shotsDir + sep)) {
      problems.push(`${where}: ${src} is not under docs/screenshots/`);
      continue;
    }
    referenced.add(file);
    if (!existsSync(file)) problems.push(`${where}: ${src} does not exist`);
  }
}

const files = existsSync(shotsDir) ? readdirSync(shotsDir).filter((name) => !name.startsWith('.')) : [];
for (const name of files.sort()) {
  const file = join(shotsDir, name);
  const where = `docs/screenshots/${name}`;
  if (!NAME.test(name)) problems.push(`${where}: name must be kebab-case .jpg`);
  const width = jpegWidth(readFileSync(file));
  if (width === null) problems.push(`${where}: not a JPEG`);
  else if (!WIDTHS.includes(width)) problems.push(`${where}: ${width} px wide, must be ${WIDTHS.join(' or ')}`);
  if (!referenced.has(file)) problems.push(`${where}: not shown in README.md or docs/*.md`);
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`check-screenshots: ${problems.length} problem(s), see PLAN.md section 17.1`);
  process.exit(1);
}
console.log(files.length === 0 ? 'check-screenshots: no screenshots yet' : `check-screenshots: ${files.length} screenshot(s) ok`);
