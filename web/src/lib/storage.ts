/**
 * Single gateway for browser storage. Feature modules must not touch
 * `localStorage`/`sessionStorage` directly: this wrapper owns the
 * availability guards and JSON helpers so private-mode failures degrade
 * to in-memory defaults instead of throwing in leaf components.
 *
 * Security invariant: admin access tokens are memory-only and must never
 * be persisted here (see AGENTS.md). This module is for UI preferences
 * (filters, visibility, prices, prompts) only.
 */

export function storageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Bounded diagnostic log for best-effort persistence failures (no values logged). */
const storageFailureLog: string[] = [];

export function storageSetBestEffort(key: string, value: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    storageFailureLog.push(`${key}: ${error instanceof Error ? error.name : 'unknown'}`);
    if (storageFailureLog.length > 20) storageFailureLog.shift();
    return false;
  }
}

export function storageFailures(): readonly string[] { return storageFailureLog; }

export function storageSet(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // Storage full/unavailable: persistence is best-effort for UI prefs.
  }
}

export function storageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {
    // Ignore: nothing persisted to clean up.
  }
}

export function storageGetJson<T>(key: string): T | null {
  const raw = storageGet(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function storageSetJson(key: string, value: unknown): void {
  storageSet(key, JSON.stringify(value));
}
