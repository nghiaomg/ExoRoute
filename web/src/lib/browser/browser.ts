
export function openPopup(url: string, name: string, features: string): Window | null {
  if (typeof window === 'undefined') return null;
  try {
    const popup = window.open(url, name, features);
    if (popup) popup.opener = null;
    return popup;
  } catch {
    return null;
  }
}

export function scrollElementById(id: string, options?: ScrollIntoViewOptions): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView(options);
  return true;
}

export function scrollToTop(behavior: ScrollBehavior = 'instant'): void {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, behavior });
}

export function reloadPage(): void {
  if (typeof window === 'undefined') return;
  window.location.reload();
}

export function focusElementById(id: string): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.getElementById(id);
  if (!el) return false;
  el.focus();
  return true;
}

export function watchMediaQuery(query: string, onChange: (matches: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(query);
  onChange(media.matches);
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

export function viewportSize(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 0, height: 0 };
  return { width: window.innerWidth, height: window.innerHeight };
}

export function currentPathname(): string {
  if (typeof window === 'undefined') return '/404';
  return window.location.pathname;
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function focusSelector(selector: string): boolean {
  if (typeof document === 'undefined') return false;
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) return false;
  element.focus();
  return true;
}
