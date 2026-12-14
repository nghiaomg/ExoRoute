import { getStoredLocale, t } from '../i18n';
import { ApiError, parseRetryAfterSeconds, readBoundedJson, readErrorPayload } from './errors';

export const API_BASE = '/api/v1/admin';
const ADMIN_SESSION_STORAGE = 'exoroute.admin-session';
const LEGACY_ADMIN_KEY_STORAGE = 'exoroute.admin-key';
const REFRESH_LOCK_NAME = 'exoroute-admin-refresh';
const REFRESH_LOCK_STORAGE = 'exoroute.admin-refresh-lock';
export const ACCESS_REFRESH_SKEW_MS = 30_000;
type RefreshOutcome =
  | { kind: 'ok'; mustChangePassword: boolean }
  | { kind: 'invalid' }
  | { kind: 'transient'; error: ApiError };

let adminAccessToken = '';
let adminAccessExpiresAt = 0;
let refreshFlight: Promise<RefreshOutcome> | null = null;
let clientAuthStateInitialized = false;

function removeLegacyAdminTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(ADMIN_SESSION_STORAGE);
    sessionStorage.removeItem(LEGACY_ADMIN_KEY_STORAGE);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

function broadcastAuthInvalidation(): void {
  if (typeof window === 'undefined') return;
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel('exoroute-admin-auth');
      channel.postMessage({ type: 'session-invalidated' });
      channel.close();
    }
  } catch {
    // Local authentication state is still cleared if cross-tab messaging is unavailable.
  }
}

export function invalidateAdminAccess(broadcast = false): void {
  adminAccessToken = '';
  adminAccessExpiresAt = 0;
  if (broadcast) broadcastAuthInvalidation();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('exoroute:auth-required'));
}

function initializeClientAuthState(): void {
  if (clientAuthStateInitialized || typeof window === 'undefined') return;
  clientAuthStateInitialized = true;
  removeLegacyAdminTokens();
  if (!('BroadcastChannel' in window)) return;
  try {
    const authChannel = new BroadcastChannel('exoroute-admin-auth');
    authChannel.onmessage = (event: MessageEvent<unknown>): void => {
      if (typeof event.data === 'object' && event.data !== null && 'type' in event.data && event.data.type === 'session-invalidated') {
        invalidateAdminAccess();
      }
    };
  } catch {
    // BroadcastChannel is an optional cross-tab enhancement.
  }
}
export interface AdminAccessResult {
  access_token: string;
  access_expires_in_seconds: number;
  must_change_password: boolean;
}

export interface AdminLoginResult extends AdminAccessResult {
  authenticated: boolean;
}

export function getAdminAccessToken(): string {
  initializeClientAuthState();
  return adminAccessToken;
}

export function setAdminAccessToken(value: string, expiresInSeconds = 600): void {
  initializeClientAuthState();
  adminAccessToken = value.trim();
  adminAccessExpiresAt = adminAccessToken
    ? Date.now() + Math.max(1, Math.min(600, expiresInSeconds)) * 1000
    : 0;
  removeLegacyAdminTokens();
}

export function notifyAdminLogout(): void {
  invalidateAdminAccess(true);
}

async function withCrossTabRefreshLock<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator === 'undefined') return operation();
  const lockManager = (navigator as Navigator & { locks?: { request: <R>(name: string, callback: () => Promise<R>) => Promise<R> } }).locks;
  if (lockManager) return lockManager.request(REFRESH_LOCK_NAME, operation);

  const owner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    try {
      const current = localStorage.getItem(REFRESH_LOCK_STORAGE);
      const expiresAt = current ? Number(current.slice(current.lastIndexOf(':') + 1)) : 0;
      if (!current || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
        const lease = `${owner}:${Date.now() + 20_000}`;
        localStorage.setItem(REFRESH_LOCK_STORAGE, lease);
        if (localStorage.getItem(REFRESH_LOCK_STORAGE) === lease) {
          try {
            return await operation();
          } finally {
            if (localStorage.getItem(REFRESH_LOCK_STORAGE) === lease) localStorage.removeItem(REFRESH_LOCK_STORAGE);
          }
        }
      }
    } catch {
      return operation();
    }
    await new Promise((resolve) => window.setTimeout(resolve, 60 + Math.floor(Math.random() * 80)));
  }
  throw new ApiError(t(getStoredLocale(), 'Could not reach the ExoRoute API. Check that the gateway is running and try again.'), 0);
}

async function refreshUnlocked(): Promise<RefreshOutcome> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      const payload = await readErrorPayload(response);
      if (response.status === 401 && payload.code === 'admin_refresh_invalid') {
        invalidateAdminAccess(true);
        return { kind: 'invalid' };
      }
      const retryAfterSeconds = response.status === 429
        ? parseRetryAfterSeconds(response.headers.get('Retry-After')) || 5
        : 0;
      const errorMessage = response.status === 429
        ? t(getStoredLocale(), 'Too many requests. Try again in {seconds} seconds.', { seconds: retryAfterSeconds })
        : payload.detail || t(getStoredLocale(), response.status === 503
          ? 'The ExoRoute API is busy. Try again shortly.'
          : 'Could not verify the existing admin session. Try again.');
      return {
        kind: 'transient',
        error: new ApiError(errorMessage, response.status, false, false, payload.code, retryAfterSeconds),
      };
    }

    const result = await readBoundedJson<AdminLoginResult>(response, 8 * 1024);
    if (typeof result.access_token !== 'string'
      || !result.access_token
      || !Number.isInteger(result.access_expires_in_seconds)
      || result.access_expires_in_seconds < 1
      || result.access_expires_in_seconds > 600
      || typeof result.must_change_password !== 'boolean') {
      return { kind: 'transient', error: new ApiError(t(getStoredLocale(), 'Could not verify the existing admin session. Try again.'), 502) };
    }
    setAdminAccessToken(result.access_token, result.access_expires_in_seconds);
    return { kind: 'ok', mustChangePassword: result.must_change_password };
  } catch {
    return { kind: 'transient', error: new ApiError(t(getStoredLocale(), 'Could not reach the ExoRoute API. Check that the gateway is running and try again.'), 0) };
  } finally {
    window.clearTimeout(timeout);
  }
}

export function refreshAdminAccessToken(): Promise<RefreshOutcome> {
  if (!refreshFlight) {
    refreshFlight = withCrossTabRefreshLock(refreshUnlocked).catch((error: unknown) => ({
      kind: 'transient' as const,
      error: error instanceof ApiError ? error : new ApiError(t(getStoredLocale(), 'Could not reach the ExoRoute API. Check that the gateway is running and try again.'), 0),
    })).finally(() => { refreshFlight = null; });
  }
  return refreshFlight;
}

export interface AdminSessionRestoreResult {
  authenticated: boolean;
  /** The refresh attempt failed transiently; the admin is not necessarily signed out. */
  unavailable: boolean;
  mustChangePassword: boolean;
  error?: ApiError;
}

export async function restoreAdminSession(): Promise<AdminSessionRestoreResult> {
  const result = await refreshAdminAccessToken();
  if (result.kind === 'ok') return { authenticated: true, unavailable: false, mustChangePassword: result.mustChangePassword };
  if (result.kind === 'invalid') return { authenticated: false, unavailable: false, mustChangePassword: false };
  return { authenticated: false, unavailable: true, mustChangePassword: false, error: result.error };
}
export function getAdminAccessExpiresAt(): number { return adminAccessExpiresAt; }
