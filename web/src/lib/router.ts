/**
 * Browser navigation helpers shared by the app shell and feature pages.
 * Centralizes `window.location`/`history` access so leaf components do
 * not manipulate global navigation state directly.
 */

export function currentPathname(): string {
  return typeof window === 'undefined' ? '/' : window.location.pathname;
}

export function currentSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

export function currentHash(): string {
  return typeof window === 'undefined' ? '' : window.location.hash;
}

export function replaceHash(hash: string): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', hash ? `#${hash}` : window.location.pathname);
}

export function navigateTo(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function replacePath(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', path);
}

export function pushPath(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.pushState(null, '', path);
}
