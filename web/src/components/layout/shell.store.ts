import { createEffect, createSignal, onCleanup } from 'solid-js';
import { checkFailureRate, dismissFailureAlert, FAILURE_RATE_POLL_MS, type FailureAlert } from '../../lib/failure-rate';
import { checkForReleaseUpdate, dismissRelease, type ReleaseUpdate } from '../../lib/release-check';
import { focusElementById } from '../../lib/browser';
import { confirmRequest, dashboardToast, dismissDashboardToast, openDialogCountStore, pauseDashboardToast, resolveConfirm, resumeDashboardToast, submitTopSearch, type DashboardToast } from '../../lib/dashboard-ui';

export interface ShellStoreOptions {
  getPage: () => string;
  getActivePage: () => string | undefined;
  getProviderCount: () => number;
  getTr: () => (key: string, vars?: Record<string, string | number>) => string;
  onNavigate: (page: string) => void;
  onSignOut?: () => void;
  onTopSearch?: (query: string) => void;
}

export function createShellStore(options: ShellStoreOptions) {
  const [searchQuery, setSearchQuery] = createSignal('');
  const [updateNotice, setUpdateNotice] = createSignal<ReleaseUpdate | null>(null);
  const [failureAlert, setFailureAlert] = createSignal<FailureAlert | null>(null);
  const [toastState, setToastState] = createSignal<DashboardToast | null>(null);
  const [dialogCount, setDialogCount] = createSignal(0);

  createEffect(() => {
    let cancelled = false;
    void checkForReleaseUpdate().then((update) => { if (!cancelled) setUpdateNotice(update); });
    const refresh = () => {
      if (typeof document === 'undefined' || !document.hidden) {
        void checkFailureRate().then((alert) => { if (!cancelled) setFailureAlert(alert); });
      }
    };
    refresh();
    const poller = window.setInterval(refresh, FAILURE_RATE_POLL_MS);
    onCleanup(() => { cancelled = true; window.clearInterval(poller); });
  });

  const dismissUpdateNotice = (): void => {
    const notice = updateNotice();
    if (notice) dismissRelease(notice.latest);
    setUpdateNotice(null);
  };
  const dismissFailureNotice = (): void => {
    const alert = failureAlert();
    if (alert) dismissFailureAlert(alert.incidentId);
    setFailureAlert(null);
  };

  const navPage = (): string => options.getPage() === 'provider' ? 'providers' : (options.getActivePage() ?? options.getPage());
  const tr = (): ReturnType<ShellStoreOptions['getTr']> => options.getTr();
  const menuItems = () => [
    { id: 'overview', label: tr()('Overview'), icon: 'i-grid', count: '' },
    { id: 'providers', label: tr()('Providers'), icon: 'i-link', count: options.getProviderCount() ? String(options.getProviderCount()) : '' },
    { id: 'combos', label: tr()('Combos'), icon: 'i-code', count: '' },
    { id: 'proxies', label: tr()('Proxies'), icon: 'i-server', count: '' },
    { id: 'quota', label: tr()('Quota'), icon: 'i-chart', count: '' },
    { id: 'requests', label: tr()('Requests'), icon: 'i-clipboard', count: failureAlert() ? String(failureAlert()!.failures) : '' },
    { id: 'chat', label: tr()('Chat'), icon: 'i-chat', count: '' },
  ];
  const bottomItems = () => [
    { id: 'overview', label: tr()('Overview'), icon: 'i-grid' },
    { id: 'providers', label: tr()('Providers'), shortLabel: tr()('Providers compact'), icon: 'i-link' },
    { id: 'requests', label: tr()('Requests'), icon: 'i-clipboard' },
    { id: 'chat', label: tr()('Chat'), shortLabel: tr()('Chat compact'), icon: 'i-chat' },
    { id: 'more', label: tr()('More'), icon: 'i-menu' },
  ];
  const generalItems = () => [
    { id: 'api-keys', label: tr()('API keys'), icon: 'i-key' },
    { id: 'settings', label: tr()('Settings'), icon: 'i-settings' },
    { id: 'docs', label: tr()('Docs'), icon: 'i-book' },
    { id: 'help', label: tr()('Help Center'), icon: 'i-help' },
  ];

  function handleNav(id: string): void {
    options.onNavigate(id);
    focusElementById('main-content');
  }
  function handleTopSearch(): void {
    const query = searchQuery().trim();
    if (options.onTopSearch) {
      if (query) options.onTopSearch(query);
      return;
    }
    submitTopSearch(query);
    options.onNavigate('requests');
  }
  function handleSignOut(): void { options.onSignOut?.(); }
  function onShellClick(event: MouseEvent): void {
    if (event.target instanceof HTMLDialogElement) { event.target.close(); return; }
    const target = event.target as HTMLElement;
    const opener = target.closest('[data-open-modal]') as HTMLElement | null;
    if (opener) {
      const modalId = opener.dataset.openModal;
      const dialog = modalId ? document.getElementById(modalId) : null;
      if (dialog instanceof HTMLDialogElement) dialog.showModal();
      return;
    }
    const closer = target.closest('[data-close-modal]');
    if (closer) {
      const dialog = closer.closest('dialog');
      if (dialog instanceof HTMLDialogElement) dialog.close();
    }
  }
  function onShellKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') document.querySelectorAll('dialog[open]:not([data-prevent-close])').forEach((dialog) => (dialog as HTMLDialogElement).close());
  }

  createEffect(() => {
    const unsubscribeToast = dashboardToast.subscribe((value) => setToastState(value));
    const unsubscribeDialogs = openDialogCountStore.subscribe((value) => setDialogCount(value));
    onCleanup(() => { unsubscribeToast(); unsubscribeDialogs(); });
  });
  createEffect(() => {
    if (!toastState() || dialogCount() === 0 || typeof document === 'undefined') return;
    const toast = document.querySelector('[data-dashboard-toast]');
    const dialog = document.querySelector('dialog[open]');
    if (toast instanceof HTMLElement && dialog instanceof HTMLDialogElement) dialog.appendChild(toast);
  });

  return {
    confirmRequest,
    dashboardToast,
    dismissDashboardToast,
    openDialogCountStore,
    pauseDashboardToast,
    resolveConfirm,
    resumeDashboardToast,
    get bottomItems() { return bottomItems(); },
    dismissFailureNotice,
    dismissUpdateNotice,
    get generalItems() { return generalItems(); },
    handleNav,
    handleSignOut,
    handleTopSearch,
    get menuItems() { return menuItems(); },
    get navPage() { return navPage(); },
    onShellClick,
    onShellKeydown,
    get searchQuery() { return searchQuery(); },
    set searchQuery(value: string) { setSearchQuery(value); },
    get updateNotice() { return updateNotice(); },
    get failureAlert() { return failureAlert(); },
    get toastState() { return toastState(); },
  };
}

export type ShellStore = ReturnType<typeof createShellStore>;
