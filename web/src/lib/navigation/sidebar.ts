import { storageGet, storageSet } from '../browser/storage';

const SIDEBAR_STORAGE_KEY = 'exoroute.sidebar-collapsed';

export function getStoredSidebarCollapsed(): boolean {
  try {
    return storageGet(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {

  }
  return false;
}

export function saveSidebarCollapsed(collapsed: boolean): void {
  try {
    storageSet(SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
  } catch {

  }
}
