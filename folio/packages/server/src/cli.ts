// The `folio` command (PLAN 13.9), installed in the image as /usr/local/bin/folio. It parses argv and dispatches
// to src/cli/<command>.ts. Output is English; exit codes are 0 ok, 1 error, 2 usage.
import { runCli } from './cli/run.js';
import { restrictUmask } from './paths.js';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  return Buffer.concat(chunks).toString('utf8');
}

// Before anything is written to /data: `docker exec` may hand the command umask 0000.
restrictUmask();

const code = await runCli(process.argv.slice(2), {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  readStdin,
});
process.exitCode = code;
