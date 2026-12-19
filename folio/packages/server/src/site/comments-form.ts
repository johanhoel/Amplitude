// The public comment form's POST /comments (and /<prefix>/comments) handler (PLAN 13.7, 3.5): it parses the form,
// calls createComment (comments/create.ts) and answers with a 303 back to the post. W6 builds it in P2.
import type { NextFunction, Request, Response } from 'express';
import { notImplementedError } from '../runtime/errors.js';

export async function commentsFormHandler(_req: Request, _res: Response, _next: NextFunction): Promise<void> {
  throw notImplementedError('P2', 'the comment form');
}
