/** Short-lived GET response cache shared by request() and mutation invalidation. */
const GET_CACHE_TTL_MS = 1500;
interface CachedGet {
  expiresAt: number;
  promise: Promise<unknown>;
}
const getCache = new Map<string, CachedGet>();

export function getCachedGet<T>(key: string): Promise<T> | undefined {
  const entry = getCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    getCache.delete(key);
    return undefined;
  }
  return entry.promise as Promise<T>;
}

export function rememberGet<T>(key: string, promise: Promise<T>): void {
  const entry: CachedGet = { expiresAt: Date.now() + GET_CACHE_TTL_MS, promise };
  getCache.set(key, entry);
  promise.catch(() => {
    if (getCache.get(key) === entry) getCache.delete(key);
  });
}

export function invalidateGetCache(): void {
  getCache.clear();
}
