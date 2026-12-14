import { storageGet, storageSet } from './storage';

const SIDEBAR_STORAGE_KEY = 'exoroute.sidebar-collapsed';

/** Reads the stored sidebar preference; the sidebar defaults to expanded. */
export function getStoredSidebarCollapsed(): boolean {
  try {
    return storageGet(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    // Storage can be unavailable in private browsing or restricted contexts.
  }
  return false;
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    storageSet(SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
  } catch {
    // The collapsed layout still applies for this page even if it cannot be persisted.
  }
}
