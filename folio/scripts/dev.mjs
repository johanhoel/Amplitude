// npm run dev (PLAN 15.1): tsc in watch mode, the server restarted on every build with ./.data and pretty logs,
// and the Vite dev server on 5173, which sends /api, /_folio, /uploads, /themes and /plugins to the server on 8070.
// Open http://localhost:5173/admin/. Ctrl+C stops all three.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const bin = (name) => `${root}node_modules/.bin/${name}`;

// One full build first, so the server has a dist/ to start from.
const first = spawnSync(bin('tsc'), ['-b'], { cwd: root, stdio: 'inherit' });
if (first.status !== 0) process.exit(first.status ?? 1);

const children = [
  spawn(bin('tsc'), ['-b', '-w', '--preserveWatchOutput'], { cwd: root, stdio: 'inherit' }),
  spawn(process.execPath, ['--watch', 'packages/server/dist/index.js'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, FOLIO_DATA_DIR: './.data', FOLIO_LOG_FORMAT: 'pretty' },
  }),
  spawn(bin('vite'), [], { cwd: `${root}packages/admin`, stdio: 'inherit' }),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  process.exitCode = code;
}
for (const child of children) child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
