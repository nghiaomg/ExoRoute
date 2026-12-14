/** GET response cache policy lives in transport; this module reserves the cache boundary so request() and mutations share one invalidation point. */
export function invalidateGetCache(): void { /* HEAD transport performs no GET caching. */ }
