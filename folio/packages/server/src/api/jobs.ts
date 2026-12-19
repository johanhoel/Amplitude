// Job status and cancel (PLAN 7.4, 9.11): for the job's creator or a user with manage_options.
import type { Response, Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { requireUser } from '../auth/guard.js';
import { can } from '../auth/users.js';
import { HttpError, parseWith } from '../runtime/errors.js';
import { cancelJob, getJob, type JobDetails } from '../runtime/jobs.js';

const params = z.object({ id: z.coerce.number().int().positive() });

/** The job when the signed-in user may see it; 404 otherwise, so job ids reveal nothing. */
async function visibleJob(res: Response, id: number): Promise<JobDetails> {
  const user = requireUser(res);
  const job = getJob(id);
  if (!job) throw new HttpError(404, 'not_found');
  if (job.createdBy !== user.id && !(await can(user, 'manage_options'))) throw new HttpError(404, 'not_found');
  return job;
}

export function register(router: Router, _deps: AppDeps): void {
  router.get('/jobs/:id', async (req, res, next) => {
    try {
      const { id } = parseWith(params, req.params);
      const job = await visibleJob(res, id);
      res.json({
        id: job.id,
        owner: job.owner,
        kind: job.kind,
        status: job.status,
        progress: job.progress,
        total: job.total,
        message: job.message,
        result: job.result,
        log: job.log,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/jobs/:id/cancel', async (req, res, next) => {
    try {
      const { id } = parseWith(params, req.params);
      await visibleJob(res, id);
      cancelJob(id);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });
}
