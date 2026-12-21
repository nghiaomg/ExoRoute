

export const MODEL_LIST_TIMEOUT_MS = 20_000;

export type DeadlineResult<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'error'; error: unknown }
  | { kind: 'timeout' }
  | { kind: 'cancelled' };

export interface DeadlineRace<T> {
  outcome: Promise<DeadlineResult<T>>;
  cancel: () => void;
}

export function raceWithDeadline<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): DeadlineRace<T> {
  const controller = new AbortController();
  let settle: (result: DeadlineResult<T>) => void = () => {};
  const outcome = new Promise<DeadlineResult<T>>((resolve) => {
    settle = resolve;
  });
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timer = null;
    controller.abort();
    settle({ kind: 'timeout' });
  }, timeoutMs);
  const clear = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  void (async () => {
    try {
      const value = await request(controller.signal);
      clear();
      settle({ kind: 'ok', value });
    } catch (error) {
      clear();
      settle({ kind: 'error', error });
    }
  })();
  return {
    outcome,
    cancel: () => {
      clear();
      controller.abort();
      settle({ kind: 'cancelled' });
    },
  };
}
