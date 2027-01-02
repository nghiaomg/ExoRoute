

export function currentPathname(): string {
  return typeof window === 'undefined' ? '/' : window.location.pathname;
}

export function currentSearch(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

export function replacePath(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', path);
}

export function pushPath(path: string): void {
  if (typeof window === 'undefined') return;
  window.history.pushState(null, '', path);
}

/** The current page's address with `query` as its query string. */
export function currentPageUrl(query: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}${query ? `?${query}` : ''}`;
}
