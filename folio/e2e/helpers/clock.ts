// The time of the screenshots (PLAN 17.1), in a module of its own so playwright.config.ts can read it without
// loading sharp: the browser clock is fixed to it (prepareShot in screenshot.ts) and the screenshots project starts
// the demo server's clock at it (serverClock in server.ts).

/** The time every screenshot page and its server see. */
export const FIXED_TIME = '2026-12-01T10:00:00Z';
