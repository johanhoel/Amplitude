// Sets Folio's one version (PLAN 15.1): folio/package.json, every workspace package and their @folio/*
// dependencies, then refreshes package-lock.json.
//
//   node scripts/bump.mjs patch|minor|major|<x.y.z>
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

const arg = process.argv[2];
const rootPkgFile = join(root, 'package.json');
const rootPkg = JSON.parse(readFileSync(rootPkgFile, 'utf8'));
const current = VERSION.exec(rootPkg.version);
if (!current) {
  console.error(`bump: folio/package.json has version "${rootPkg.version}", expected x.y.z`);
  process.exit(1);
}
const [major, minor, patch] = current.slice(1).map(Number);
const next =
  arg === 'major' ? `${major + 1}.0.0`
  : arg === 'minor' ? `${major}.${minor + 1}.0`
  : arg === 'patch' ? `${major}.${minor}.${patch + 1}`
  : arg && VERSION.test(arg) ? arg
  : null;
if (next === null) {
  console.error('Usage: node scripts/bump.mjs patch|minor|major|<x.y.z>');
  process.exit(2);
}

const packageFiles = [rootPkgFile];
for (const dir of ['packages', 'plugins']) {
  const base = join(root, dir);
  if (!existsSync(base)) continue;
  for (const name of readdirSync(base).sort()) {
    const file = join(base, name, 'package.json');
    if (existsSync(file)) packageFiles.push(file);
  }
}

for (const file of packageFiles) {
  const text = readFileSync(file, 'utf8');
  const pkg = JSON.parse(text);
  pkg.version = next;
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const dep of Object.keys(pkg[field] ?? {})) {
      if (dep.startsWith('@folio/')) pkg[field][dep] = next;
    }
  }
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}
console.log(`bump: ${rootPkg.version} -> ${next} in ${packageFiles.length} package.json file(s)`);

execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {
  cwd: root,
  stdio: 'inherit',
});
console.log('bump: package-lock.json updated. Add a CHANGELOG.md line for the release.');
