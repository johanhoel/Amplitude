// Timeouts of the HTTP server (PLAN 15.3, 15.5). Node closes a keep-alive connection after 5 s without a request.
// A client or reverse proxy that sends its next request on that connection as the server closes it gets
// ECONNRESET, and a proxy may not send a POST or PATCH again. Folio keeps the connection for 65 s, and waits a
// second longer than that for the headers of a request, as Node asks (headersTimeout above keepAliveTimeout).
import type { Server } from 'node:http';

/** How long an idle keep-alive connection stays open. */
export const KEEP_ALIVE_TIMEOUT_MS = 65_000;

/** How long the server waits for the complete headers of a request; above KEEP_ALIVE_TIMEOUT_MS. */
export const HEADERS_TIMEOUT_MS = 66_000;

/** Sets the keep-alive and header timeouts on the server index.ts starts. */
export function applyServerTimeouts(server: Server): Server {
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  return server;
}
