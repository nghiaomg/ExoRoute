

export function storageGet(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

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

  }
}

export function storageRemove(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch {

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
