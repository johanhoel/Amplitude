// The plain-text support report of GET /api/v1/site-health/report (PLAN 13.9): versions, check results and info,
// with no secrets, email addresses or IP addresses. P2.
import type { HealthCheck } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';
import type { SiteHealthInfo } from './checks.js';

export function healthReport(_checks: HealthCheck[], _info: SiteHealthInfo): string {
  throw notImplementedError('P2', 'site health report');
}
