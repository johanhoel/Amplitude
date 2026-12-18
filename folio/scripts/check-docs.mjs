// Fails on AI slop in Folio's prose (PLAN 15.1): the banned words and filler of the repository's AGENTS.md
// ("Writing: no AI slop") and em dashes, in README.md, CHANGELOG.md and docs/*.md.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

// From AGENTS.md, with their inflections.
const BANNED = [
  [/\bdelv(e|es|ed|ing)\b/i, 'delve'],
  [/\bleverag(e|es|ed|ing)\b/i, 'leverage'],
  [/\butili[sz](e|es|ed|ing|ation)\b/i, 'utilize'],
  [/\brobust(ly|ness)?\b/i, 'robust'],
  [/\bseamless(ly)?\b/i, 'seamless'],
  [/\bstreamlin(e|es|ed|ing)\b/i, 'streamline'],
  [/\bempower(s|ed|ing|ment)?\b/i, 'empower'],
  [/\bcutting[- ]edge\b/i, 'cutting-edge'],
  [/\bgame[- ]?changers?\b/i, 'game changer'],
  [/\btransformative\b/i, 'transformative'],
  [/\bit(?:'|’|\si)s worth noting\b/i, "it's worth noting"],
  [/\bat its core\b/i, 'at its core'],
  [/\bin order to\b/i, 'in order to'],
];

const files = ['README.md', 'CHANGELOG.md'].map((f) => join(root, f)).filter((f) => existsSync(f));
const docs = join(root, 'docs');
if (existsSync(docs)) {
  for (const name of readdirSync(docs).sort()) if (name.endsWith('.md')) files.push(join(docs, name));
}

const problems = [];
for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const where = `${relative(root, file)}:${i + 1}`;
    if (line.includes('\u2014')) problems.push(`${where}: em dash`);
    for (const [pattern, word] of BANNED) {
      if (pattern.test(line)) problems.push(`${where}: banned word "${word}"`);
    }
  });
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`check-docs: ${problems.length} problem(s). The rules are in AGENTS.md, "Writing: no AI slop".`);
  process.exit(1);
}
console.log(`check-docs: ${files.length} file(s) clean`);
