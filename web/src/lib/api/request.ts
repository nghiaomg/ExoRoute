import { t, getStoredLocale } from '../i18n';
import type { Collection } from '../types';
import { ApiError, announceMustChangePassword, parseRetryAfterSeconds, readErrorPayload } from './errors';
import { authorizedRequest, type TimedRequestInit } from './transport';
import { getCachedGet, invalidateGetCache, rememberGet } from './cache';

async function executeRequest<T>(path: string, init: TimedRequestInit): Promise<T> {
  const response = await authorizedRequest(path, init);
  if (!response.ok) {
    const { detail, code, mustChangePassword } = await readErrorPayload(response);
    announceMustChangePassword(path, { detail, code, mustChangePassword });
    if (response.status === 401 || response.status === 403) {
      if (mustChangePassword) throw new ApiError(t(getStoredLocale(), 'Your current admin password is a default or weak value. Choose a new password now to unlock ExoRoute.'), response.status, true);
      if ((path === '/settings/admin-password' && detail.toLowerCase().includes('current password is incorrect')) || code === 'admin_password_invalid') throw new ApiError(t(getStoredLocale(), 'The current admin password is incorrect.'), response.status, false, true, code);
      const serverDetail = response.status === 403 && code !== 'admin_password_change_required' ? detail : '';
      const message = path === '/auth/login' ? 'Admin access was denied. Check the password and try again.' : 'Your admin session has expired. Please sign in again.';
      throw new ApiError(serverDetail || t(getStoredLocale(), message), response.status, false, false, code);
    }
    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After')) || 1;
      throw new ApiError(t(getStoredLocale(), 'Too many requests. Try again in {seconds} seconds.', { seconds: retryAfterSeconds }), response.status, false, false, code, retryAfterSeconds);
    }
    throw new ApiError(detail || t(getStoredLocale(), 'Request failed ({status}).', { status: response.status }), response.status, false, false, code);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** JSON request helper: 204 resolves to `undefined` typed as void via requestVoid; callers expecting a body must handle empty payloads explicitly. Short-lived GET caching shares in-flight requests and is invalidated on mutations. */
export function request<T>(path: string, init: TimedRequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  if (method === 'GET' && !init.force) {
    let headerKey = '';
    if (init.headers) {
      new Headers(init.headers).forEach((value, name) => {
        headerKey += `${name}:${value}\n`;
      });
    }
    const key = `${path} ${headerKey}`;
    const cached = getCachedGet<T>(key);
    if (cached) return cached;
    const promise = executeRequest<T>(path, init);
    rememberGet(key, promise);
    return promise;
  }
  if (method !== 'GET') invalidateGetCache();
  return executeRequest<T>(path, init);
}

/** Explicit empty-body helper for 204 endpoints (logout/delete). */
export async function requestVoid(path: string, init: TimedRequestInit = {}): Promise<void> {
  await request<unknown>(path, init);
}

/** Collection unwrapping: malformed payloads throw instead of silently returning []. */
export function collection<T>(value: Collection<T> | Record<string, unknown>, resource: string): T[] {
  if (Array.isArray(value)) return value;
  const payload = value as Record<string, unknown>;
  const items = payload.data ?? payload[resource];
  if (!Array.isArray(items)) throw new ApiError(t(getStoredLocale(), 'Unexpected response shape for {resource}.', { resource }), 502, false, false, 'malformed_collection');
  return items as T[];
}
