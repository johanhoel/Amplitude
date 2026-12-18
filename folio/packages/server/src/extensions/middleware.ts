// Plugin middleware (PLAN 9.10, 8.1 steps 5 and 10, 3.5). app.ts runs the `early` phase before the session is
// loaded and `after_session` after it. Until W10 builds it in P3 no plugin registers any, so both phases pass on.
import type { NextFunction, Request, Response } from 'express';
import type { MiddlewarePhase } from '@folio/plugin-api';

export function runMiddleware(_phase: MiddlewarePhase, _req: Request, _res: Response, next: NextFunction): void {
  next();
}
