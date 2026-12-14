import { ApiError } from './api';
import { en } from './locales/en';
import type { Translate } from './format';

const SERVER_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  'The database is busy. Retry this request shortly.': 'The database is busy. Retry this request shortly.',
  'The database has reached its configured storage capacity.': 'The database has reached its configured storage capacity.',
  'Database storage is temporarily unavailable. Retry this request shortly.': 'Database storage is temporarily unavailable. Retry this request shortly.',
  'The database record changed concurrently.': 'The database record changed concurrently.',
  'An internal database operation failed.': 'An internal database operation failed.',
};

const SERVER_ERROR_CODES: Readonly<Record<string, string>> = {
  database_busy: 'The database is busy. Retry this request shortly.',
  database_capacity_exceeded: 'The database has reached its configured storage capacity.',
  database_unavailable: 'Database storage is temporarily unavailable. Retry this request shortly.',
  database_conflict: 'The database record changed concurrently.',
  internal_error: 'An internal database operation failed.',
};

export function localizedError(error: unknown, fallback: string, tr: Translate): string {
  if (!(error instanceof ApiError)) return tr(fallback);
  const codeKey = error.code ? SERVER_ERROR_CODES[error.code] : undefined;
  if (codeKey) return tr(codeKey);
  const providerModelsHttpFailure = error.message.match(/^provider returned HTTP (\d+) while importing models$/);
  if (providerModelsHttpFailure) {
    return tr('provider returned HTTP {status} while importing models', { status: providerModelsHttpFailure[1] });
  }
  if (Object.hasOwn(SERVER_ERROR_MESSAGES, error.message)) return tr(error.message);
  if (!Object.hasOwn(en, error.message)) return error.message;
  return tr(error.message);
}
