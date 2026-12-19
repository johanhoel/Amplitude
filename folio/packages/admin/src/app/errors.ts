import { isApiError } from './api';
import type { Translate } from './i18n';

/**
 * The text to show for a failed call: the server's message (already in the admin language, 7.2), else a shell
 * text for the two codes the admin adds itself, else a general one.
 */
export function errorText(error: unknown, t: Translate): string {
  if (isApiError(error)) {
    if (error.message !== '') return error.message;
    if (error.code === 'network_error') return t('shell.errors.network_error');
    return t('shell.errors.bad_response', { status: error.status });
  }
  return t('shell.errors.unknown');
}
