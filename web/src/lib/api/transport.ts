import type { Collection } from '../types';
import { getStoredLocale, t } from '../i18n';
import { streamRequestLiveEvents, streamUpstreamLiveEvents } from '../sseClient';
import { ApiError, announceMustChangePassword, parseRetryAfterSeconds, readErrorPayload } from './errors';
import { ACCESS_REFRESH_SKEW_MS, API_BASE, getAdminAccessExpiresAt, getAdminAccessToken, invalidateAdminAccess, refreshAdminAccessToken } from './session';

export const API_REQUEST_TIMEOUT_MS = 30_000;
export const LONG_API_REQUEST_TIMEOUT_MS = 120_000;
export const TRANSFER_API_REQUEST_TIMEOUT_MS = 300_000;

export interface ApiRequestOptions { timeoutMs?: number; force?: boolean; }
export type TimedRequestInit = RequestInit & ApiRequestOptions;

let rateLimitCooldownUntil = 0;

function isAuthPath(path: string): boolean { return path.startsWith('/auth/'); }

function rateLimitError(remainingSeconds: number): ApiError {
  return new ApiError(t(getStoredLocale(), 'Too many requests. Try again in {seconds} seconds.', { seconds: remainingSeconds }), 429, false, false, 'rate_limited', remainingSeconds);
}

function armRateLimitCooldown(response: Response): void {
  const seconds = parseRetryAfterSeconds(response.headers.get('Retry-After')) || 5;
  rateLimitCooldownUntil = Date.now() + seconds * 1000;
}

function throwIfRateLimited(path: string): void {
  if (isAuthPath(path)) return;
  const remainingMs = rateLimitCooldownUntil - Date.now();
  if (remainingMs > 0) throw rateLimitError(Math.max(1, Math.ceil(remainingMs / 1000)));
}

async function fetchApi(path: string, init: TimedRequestInit): Promise<Response> {
  const { timeoutMs: _timeoutMs, force: _force, ...requestInit } = init;
  const headers = new Headers(init.headers);
  if (!headers.has('Accept')) headers.set('Accept', 'application/json');
  if (requestInit.body && typeof requestInit.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const token = getAdminAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  else headers.delete('Authorization');
  const timeoutMs = init.timeoutMs ?? API_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  // Arm the timeout even when the caller supplies its own signal (chat turns
  // do, so Stop remains authoritative). The internal controller is linked to
  // the caller's signal instead of replacing it: an external abort cancels
  // the fetch, while our timer still bounds a hung refresh/fetch path.
  const timer = timeoutMs > 0 ? setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs) : undefined;
  const externalSignal = requestInit.signal ?? undefined;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const signal = controller.signal;
  try {
    return await fetch(`${API_BASE}${path}`, { ...requestInit, headers, credentials: 'same-origin', cache: 'no-store', signal });
  } catch (error) {
    if (timedOut) throw new ApiError(t(getStoredLocale(), 'Request timed out after {seconds} seconds. Check that the gateway is running and try again.', { seconds: Math.max(1, Math.round(timeoutMs / 1000)) }), 0, false, false, 'request_timeout', 0, true);
    if (error instanceof ApiError) throw error;
    throw new ApiError(t(getStoredLocale(), 'Could not reach the ExoRoute API. Check that the gateway is running and try again.'), 0);
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export async function authorizedRequest(path: string, init: TimedRequestInit = {}): Promise<Response> {
  throwIfRateLimited(path);
  if (!path.startsWith('/auth/') && getAdminAccessToken() && getAdminAccessExpiresAt() - Date.now() <= ACCESS_REFRESH_SKEW_MS) {
    const outcome = await refreshAdminAccessToken();
    if (outcome.kind === 'transient' && getAdminAccessExpiresAt() <= Date.now()) throw outcome.error;
  }
  let response = await fetchApi(path, init);
  if (response.status === 429 && !isAuthPath(path)) armRateLimitCooldown(response);
  if (path !== '/auth/login' && path !== '/auth/refresh' && path !== '/auth/logout'
    && response.status === 401
    && (await readErrorPayload(response.clone())).code === 'admin_session_expired') {
    const outcome = await refreshAdminAccessToken();
    if (outcome.kind === 'transient') throw outcome.error;
    if (outcome.kind === 'ok') response = await fetchApi(path, init);
  }
  return response;
}

export const adminSseDependencies = {
  authorizedRequest,
  readErrorPayload,
  announceMustChangePassword,
  invalidateAdminAccess,
};


