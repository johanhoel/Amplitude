// Writes folio/version.json (PLAN 15.1): the version from package.json, the commit and the build time.
// The commit comes from FOLIO_COMMIT (the Docker build argument), else from git, else "unknown".
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));

function gitCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
}

const commit = process.env.FOLIO_COMMIT && process.env.FOLIO_COMMIT !== 'unknown' ? process.env.FOLIO_COMMIT : gitCommit();
const info = { version, commit, builtAt: Date.now() };
writeFileSync(`${root}version.json`, `${JSON.stringify(info, null, 2)}\n`);
console.log(`version.json: ${version} ${commit}`);
