

export interface StatisticsLiveRefresherOptions {
  
  minIntervalMs: number;
  
  refresh: () => void;
  setTimeoutFn?: (callback: () => void, ms: number) => unknown;
  clearTimeoutFn?: (handle: unknown) => void;
  
  isHidden?: () => boolean;
  
  onVisibilityChange?: (handler: () => void) => () => void;
}

export interface StatisticsLiveRefresher {
  
  schedule: () => void;
  
  dispose: () => void;
}

export function createStatisticsLiveRefresher(options: StatisticsLiveRefresherOptions): StatisticsLiveRefresher {
  const setTimeoutFn = options.setTimeoutFn ?? ((callback, ms) => window.setTimeout(callback, ms));
  const clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => window.clearTimeout(handle as number));
  const isHidden = options.isHidden ?? (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
  const subscribeVisibility = options.onVisibilityChange ?? subscribeDocumentVisibility;

  let timer: unknown = null;
  let unsubscribe: (() => void) | null = null;

  function fire(): void {
    timer = null;
    if (isHidden()) return;
    options.refresh();
  }

  function schedule(): void {
    if (timer !== null) return;
    timer = setTimeoutFn(fire, options.minIntervalMs);
  }

  unsubscribe = subscribeVisibility(() => {
    if (!isHidden()) schedule();
  });

  return {
    schedule,
    dispose: () => {
      if (timer !== null) {
        clearTimeoutFn(timer);
        timer = null;
      }
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}

function subscribeDocumentVisibility(handler: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}
