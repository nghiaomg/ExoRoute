export interface ValueStore<T> {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: (value: T) => void) => () => void;
}

function createValueStore<T>(initialValue: T): ValueStore<T> {
  let value = initialValue;
  const listeners = new Set<(value: T) => void>();
  return {
    get: () => value,
    set(next) {
      if (Object.is(value, next)) return;
      value = next;
      listeners.forEach((listener) => listener(value));
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(value);
      return () => { listeners.delete(listener); };
    },
  };
}

export type DashboardToastTone = 'info' | 'success' | 'error';

export interface DashboardToast {
  id: number;
  message: string;
  tone: DashboardToastTone;
}

export const dashboardToast = createValueStore<DashboardToast | null>(null);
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

  toastTimer = duration > 0 ? setTimeout(dismissDashboardToast, duration) : undefined;
}

export function showDashboardToast(message: string, ms = DEFAULT_TOAST_MS, tone: DashboardToastTone = 'info'): void {
  const wasIdle = toastQueue.length === 0 && toastTimer === undefined;
  toastQueue.push({ message, tone, ms });
  if (wasIdle) presentNextToast();
}

export function showDashboardErrorToast(message: string): void {
  showDashboardToast(message, ERROR_TOAST_MS, 'error');
}

export function dismissDashboardToast(): void {
  toastPaused = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = undefined;
  presentNextToast();
}

export function pauseDashboardToast(): void {
  toastPaused = true;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = undefined;
  }
}

export function resumeDashboardToast(): void {
  if (!toastPaused) return;
  toastPaused = false;
  const current = dashboardToast.get();
  if (current === null) return;
  const currentToast = current;
  const duration = currentToast.tone === 'error' ? ERROR_TOAST_MS : DEFAULT_TOAST_MS;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(dismissDashboardToast, duration);
}

let openDialogCount = 0;

export const openDialogCountStore = createValueStore(0);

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

let confirmResolver: ((value: boolean) => void) | null = null;
export const confirmRequest = createValueStore<{ message: string; confirmLabel: string; cancelLabel: string } | null>(null);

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

export const pendingRequestSearch = createValueStore<string | null>(null);

export const pendingRequestApiKeyId = createValueStore<string | null>(null);

export function submitTopSearch(query: string): void {
  const q = query.trim();
  if (q) pendingRequestSearch.set(q);
}

export function submitTopSearchByApiKeyId(apiKeyId: string): void {
  const id = apiKeyId.trim();
  if (id) pendingRequestApiKeyId.set(id);
}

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
