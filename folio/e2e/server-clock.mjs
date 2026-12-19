// Loaded into the server with `node --import` when e2e-server.mjs gets --clock <time> (the screenshots project,
// PLAN 17.1). The server's Date.now() starts at that time and runs at a tenth of real speed, so the times and dates
// the shots show (the editor's "Saved 10:00", revision times, the demo posts' dates) do not depend on when the run
// happens: a shot taken in the first ten minutes after the server starts shows the same minute. The browser side
// is fixed by prepareShot() in helpers/screenshot.ts. `new Date()` without an argument still reads the real clock;
// the server uses it only for the time on its log lines.
const start = Date.parse(process.env['E2E_SERVER_CLOCK'] ?? '');
if (Number.isNaN(start)) {
  throw new Error(`server-clock.mjs: E2E_SERVER_CLOCK is not a time: "${process.env['E2E_SERVER_CLOCK'] ?? ''}"`);
}
const realNow = Date.now;
const startedAt = realNow();
Date.now = () => start + Math.floor((realNow() - startedAt) / 10);
