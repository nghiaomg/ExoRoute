/**
 * Short-lived GET dedupe + cache for the admin JSON client.
 *
 * Concurrent identical GETs share one in-flight Promise. Successful GET
 * payloads are reused for 1.5s so back-to-back mounts do not refetch the
 * same endpoint. Any non-GET request invalidates the whole cache, and
 * callers may bypass it with `{ force: true }`.
 */
export const GET_CACHE_TTL_MS = 1500;

const inFlight = new Map<string, Promise<unknown>>();
const cached = new Map<string, { expiresAt: number; value: unknown }>();

export function invalidateGetCache(): void {
  cached.clear();
  inFlight.clear();
}

export function getCachedGet<T>(key: string): T | undefined {
  const entry = cached.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) { cached.delete(key); return undefined; }
  return entry.value as T;
}

export function peekInFlightGet<T>(key: string): Promise<T> | undefined {
  return inFlight.get(key) as Promise<T> | undefined;
}

export function storeInFlightGet<T>(key: string, promise: Promise<T>): void {
  inFlight.set(key, promise as Promise<unknown>);
}

export function finishInFlightGet<T>(key: string, promise: Promise<T>, value: T): void {
  if (inFlight.get(key) === (promise as Promise<unknown>)) inFlight.delete(key);
  cached.set(key, { expiresAt: Date.now() + GET_CACHE_TTL_MS, value });
}

export function dropInFlightGet<T>(key: string, promise: Promise<T>): void {
  if (inFlight.get(key) === (promise as Promise<unknown>)) inFlight.delete(key);
}
