import { afterEach, vi } from 'vitest';
import { cleanupSolid } from './support/ui-test-utils';

// The Solid app probes the existing key-portal session during anonymous
// bootstrap. jsdom has no fetch implementation, and an unanswered probe
// would leave that screen pending forever. Answer only the portal-session
// probe here; other requests go through the mocked api client in tests.
const defaultFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (init?.signal?.aborted) throw init.signal.reason ?? new DOMException('This operation was aborted', 'AbortError');
  if (url.includes('/auth/key-portal/session') || url.includes('/key-portal/session')) {
    return new Response(JSON.stringify({ authenticated: false }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw new Error(`Unmocked fetch in UI test: ${url}`);
});
vi.stubGlobal('fetch', defaultFetch);

afterEach(() => {
  cleanupSolid();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

class TestResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

class TestIntersectionObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

Object.defineProperty(window, 'ResizeObserver', { value: TestResizeObserver });
Object.defineProperty(window, 'IntersectionObserver', { value: TestIntersectionObserver });
Element.prototype.scrollIntoView = () => {};
// Dropdown panels keep the highlighted option in view with scrollIntoView and
// may scroll their content element, neither of which jsdom implements.
Element.prototype.scrollTo = () => {};
// Page-level scroll resets (route changes, list reloads) call window.scrollTo,
// which jsdom reports as an unimplemented navigation-like error.
window.scrollTo = () => {};
// jsdom implements dialog.close()/cancel-less semantics but not showModal(),
// which the native-dialog system (shell delegation + Dialog replacement)
// relies on; polyfill it as "mark open" — tests assert dialog[open].
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
}
