import { DASHBOARD_VERSION } from './version';
import { storageGet, storageSet } from './storage';

export const RELEASE_API_URL = 'https://api.github.com/repos/nghiaomg/ExoRoute/releases/latest';
export const RELEASES_PAGE_URL = 'https://github.com/nghiaomg/ExoRoute/releases';

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8_000;

const CHECK_STORAGE_KEY = 'exoroute.release-check';
const DISMISSED_STORAGE_KEY = 'exoroute.dismissed-release';
const OPT_OUT_STORAGE_KEY = 'exoroute.release-check-disabled';

export interface ReleaseUpdate {
  
  latest: string;
  
  url: string;
}

interface StoredCheck {
  checkedAt: number;
  latest: string | null;
  url: string | null;
}

export function parseVersionTag(tag: string): readonly [number, number, number] | null {
  if (typeof tag !== 'string') return null;
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerRelease(currentVersion: string, latestTag: string): boolean {
  const current = parseVersionTag(currentVersion);
  const latest = parseVersionTag(latestTag);
  if (!current || !latest) return false;
  for (let i = 0; i < current.length; i += 1) {
    if (latest[i] !== current[i]) return latest[i] > current[i];
  }
  return false;
}

function readStoredJson(key: string): unknown {
  try {
    const raw = storageGet(key);
    if (raw === null) return null;
    return JSON.parse(raw) as unknown;
  } catch {

    return null;
  }
}

function writeStoredJson(key: string, value: unknown): void {
  try {
    storageSet(key, JSON.stringify(value));
  } catch {

  }
}

export function getDismissedRelease(): string | null {
  const value = readStoredJson(DISMISSED_STORAGE_KEY);
  return typeof value === 'string' && parseVersionTag(value) !== null ? value : null;
}

export function dismissRelease(version: string): void {
  if (parseVersionTag(version) === null) return;
  writeStoredJson(DISMISSED_STORAGE_KEY, version);
}

export function isReleaseCheckEnabled(): boolean {
  return readStoredJson(OPT_OUT_STORAGE_KEY) !== true;
}

export function setReleaseCheckEnabled(enabled: boolean): void {
  writeStoredJson(OPT_OUT_STORAGE_KEY, !enabled);
}

function readStoredCheck(): StoredCheck | null {
  const value = readStoredJson(CHECK_STORAGE_KEY);
  if (typeof value !== 'object' || value === null) return null;
  const stored = value as Partial<StoredCheck>;
  if (typeof stored.checkedAt !== 'number' || !Number.isFinite(stored.checkedAt)) return null;
  if (stored.latest !== null && typeof stored.latest !== 'string') return null;
  if (stored.url !== null && typeof stored.url !== 'string') return null;
  return { checkedAt: stored.checkedAt, latest: stored.latest ?? null, url: stored.url ?? null };
}

export interface ReleaseCheckOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  apiUrl?: string;
  timeoutMs?: number;
  currentVersion?: string;
  forceRefresh?: boolean;
  enabled?: boolean;
}

export async function fetchLatestRelease(options: ReleaseCheckOptions = {}): Promise<ReleaseUpdate | null> {
  if (!(options.enabled ?? isReleaseCheckEnabled())) return null;
  const fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(options.apiUrl ?? RELEASE_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
    if (typeof payload?.tag_name !== 'string' || typeof payload?.html_url !== 'string') return null;
    if (parseVersionTag(payload.tag_name) === null) return null;
    if (!payload.html_url.startsWith('https://github.com/')) return null;
    return { latest: payload.tag_name.replace(/^v/, ''), url: payload.html_url };
  } catch {

    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkForReleaseUpdate(options: ReleaseCheckOptions = {}): Promise<ReleaseUpdate | null> {
  if (!(options.enabled ?? isReleaseCheckEnabled())) return null;
  const now = options.now ?? Date.now;
  const currentVersion = options.currentVersion ?? DASHBOARD_VERSION;

  let stored = readStoredCheck();
  if (options.forceRefresh || stored === null || now() - stored.checkedAt >= CHECK_INTERVAL_MS) {
    const fetched = await fetchLatestRelease(options);
    stored = { checkedAt: now(), latest: fetched?.latest ?? null, url: fetched?.url ?? null };
    writeStoredJson(CHECK_STORAGE_KEY, stored);
  }

  if (stored.latest === null || stored.url === null) return null;
  if (!isNewerRelease(currentVersion, stored.latest)) return null;
  if (getDismissedRelease() === stored.latest) return null;
  return { latest: stored.latest, url: stored.url };
}
