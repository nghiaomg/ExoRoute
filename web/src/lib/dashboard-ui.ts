import { writable } from 'svelte/store';

/**
 * Shared helpers for dashboard features.
 * Toast mirrors the static prototype toast; the pending request search
 * carries the topbar query into the Requests page.
 *
 * Toasts are a small queue: a new message never silently overwrites one the
 * user has not seen yet. Errors stay longer and are announced assertively;
 * every toast can be dismissed manually and pauses while hovered/focused.
 */

export type DashboardToastTone = 'info' | 'success' | 'error';

export interface DashboardToast {
  id: number;
  message: string;
  tone: DashboardToastTone;
}

export const dashboardToast = writable<DashboardToast | null>(null);
let toastSeq = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let toastPaused = false;
const toastQueue: Array<{ message: string; tone: DashboardToastTone; ms?: number }> = [];

const DEFAULT_TOAST_MS = 4000;
const ERROR_TOAST_MS = 8000;

function presentNextToast(): void {
  toastPaused = false;
  const next = toastQueue.shift();
  if (!next) {
    dashboardToast.set(null);
    return;
  }
  toastSeq += 1;
  dashboardToast.set({ id: toastSeq, message: next.message, tone: next.tone });
  const duration = next.ms ?? (next.tone === 'error' ? ERROR_TOAST_MS : DEFAULT_TOAST_MS);
  if (toastTimer) clearTimeout(toastTimer);
  // A zero duration means stay until dismissed (sticky).
  toastTimer = duration > 0 ? setTimeout(dismissDashboardToast, duration) : undefined;
}

export function showDashboardToast(message: string, ms = DEFAULT_TOAST_MS, tone: DashboardToastTone = 'info'): void {
  const wasIdle = toastQueue.length === 0 && toastTimer === undefined;
  toastQueue.push({ message, tone, ms });
  if (wasIdle) presentNextToast();
}

/** Error variant: assertive announcement and a longer, dismissible lifetime. */
export function showDashboardErrorToast(message: string): void {
  showDashboardToast(message, ERROR_TOAST_MS, 'error');
}

export function dismissDashboardToast(): void {
  toastPaused = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = undefined;
  presentNextToast();
}

/** Pause auto-dismiss while the pointer or focus is on the toast. */
export function pauseDashboardToast(): void {
  toastPaused = true;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = undefined;
  }
}

/** Resume auto-dismiss after the toast was hovered or focused. */
export function resumeDashboardToast(): void {
  if (!toastPaused) return;
  toastPaused = false;
  let current: DashboardToast | null = null;
  dashboardToast.subscribe((toast) => { current = toast; })();
  if (current === null) return;
  const currentToast: DashboardToast = current;
  const duration = currentToast.tone === 'error' ? ERROR_TOAST_MS : DEFAULT_TOAST_MS;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(dismissDashboardToast, duration);
}

let openDialogCount = 0;

/** Reactive dialog-open count so effects re-run when a dialog opens after a
 *  toast was already shown. Plain counters never trigger re-renders. */
export const openDialogCountStore = writable(0);

/** Track modal dialogs so the toast can move above the top layer while one is open. */
export function noteDialogOpened(): void {
  openDialogCount += 1;
  openDialogCountStore.set(openDialogCount);
}

export function noteDialogClosed(): void {
  openDialogCount = Math.max(0, openDialogCount - 1);
  openDialogCountStore.set(openDialogCount);
}

export function hasOpenDialog(): boolean {
  return openDialogCount > 0;
}

/** Promise-based native-dialog confirm. Replaces `window.confirm`, which is
 *  blocked/ugly in some embeds and cannot be styled or made top-layer.
 *  The caller renders `<ConfirmDialog>` once at the app root. */
let confirmResolver: ((value: boolean) => void) | null = null;
export const confirmRequest = writable<{ message: string; confirmLabel: string; cancelLabel: string } | null>(null);

export function confirmAction(message: string, confirmLabel = 'Confirm', cancelLabel = 'Cancel'): Promise<boolean> {
  confirmResolver?.(false);
  return new Promise((resolve) => {
    confirmResolver = resolve;
    confirmRequest.set({ message, confirmLabel, cancelLabel });
  });
}

export function resolveConfirm(value: boolean): void {
  const resolve = confirmResolver;
  confirmResolver = null;
  confirmRequest.set(null);
  resolve?.(value);
}

/** Query submitted in the topbar search; consumed by the Requests page. */
export const pendingRequestSearch = writable<string | null>(null);

/** API-key id submitted from a key page; consumed by the Requests page. */
export const pendingRequestApiKeyId = writable<string | null>(null);

/** Exact model/provider/status filter submitted from the Overview page;
 *  consumed by the Requests page on mount. Carries the serving provider id,
 *  not a display name, because the requests API filters by id. */
export const pendingRequestFilter = writable<{
  model?: string;
  providerId?: string;
  status?: 'all' | 'success' | 'failure';
} | null>(null);

export function submitTopSearch(query: string): void {
  const q = query.trim();
  if (q) pendingRequestSearch.set(q);
}

/** Filter requests by the exact API-key id (never by its display name, which
 *  need not be unique). */
export function submitTopSearchByApiKeyId(apiKeyId: string): void {
  const id = apiKeyId.trim();
  if (id) pendingRequestApiKeyId.set(id);
}

/** Guards consulted before in-app navigation leaves the current page.
 *  They may be async: a guard returns a promise to ask first, and navigation
 *  awaits every guard before committing. */
type NavigationGuard = () => boolean | Promise<boolean>;
const navigationGuards = new Set<NavigationGuard>();

export function registerNavigationGuard(guard: NavigationGuard): () => void {
  navigationGuards.add(guard);
  return () => { navigationGuards.delete(guard); };
}

export async function confirmNavigation(): Promise<boolean> {
  for (const guard of navigationGuards) {
    if (!await guard()) return false;
  }
  return true;
}
