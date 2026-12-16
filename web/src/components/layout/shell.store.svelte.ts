import { checkFailureRate, dismissFailureAlert, FAILURE_RATE_POLL_MS, type FailureAlert } from '../../lib/failure-rate';
import { checkForReleaseUpdate, dismissRelease, type ReleaseUpdate } from '../../lib/release-check';
import { getStoredSidebarCollapsed, saveSidebarCollapsed } from '../../lib/sidebar';
import { focusElementById } from '../../lib/browser';
import { confirmRequest, dashboardToast, dismissDashboardToast, openDialogCountStore, pauseDashboardToast, resolveConfirm, resumeDashboardToast, submitTopSearch } from '../../lib/dashboard-ui';

export interface ShellStoreOptions {
  getPage: () => string;
  getActivePage: () => string | undefined;
  getProviderCount: () => number;
  getTr: () => (key: string, vars?: Record<string, string | number>) => string;
  onNavigate: (page: string) => void;
  onSignOut?: () => void;
  onTopSearch?: (query: string) => void;
}

/**
 * Dashboard shell store: owns the failure-rate poll, release notice,
 * sidebar/mobile drawer state, focus trap, dialog delegation, and toast
 * stacking so DashboardAppShell.svelte stays a pure composition.
 */
export function createShellStore(options: ShellStoreOptions) {
  let collapsed = $state(typeof window !== 'undefined' ? getStoredSidebarCollapsed() : false);
  let mobileOpen = $state(false);
  let mobileTriggerReturnFocus: HTMLElement | null = null;
  let isMobileViewport = $state(false);
  let searchQuery = $state('');
  let sidebarEl: HTMLElement | null = $state(null);
  let updateNotice = $state<ReleaseUpdate | null>(null);
  let failureAlert = $state<FailureAlert | null>(null);

  const tr = () => options.getTr();

  $effect(() => {
    let cancelled = false;
    void checkForReleaseUpdate().then((update) => { if (!cancelled) updateNotice = update; });
    const refresh = () => { if (typeof document === 'undefined' || !document.hidden) void checkFailureRate().then((alert) => { if (!cancelled) failureAlert = alert; }); };
    refresh();
    const poller = window.setInterval(refresh, FAILURE_RATE_POLL_MS);
    return () => { cancelled = true; window.clearInterval(poller); };
  });

  function dismissUpdateNotice(): void { if (updateNotice) dismissRelease(updateNotice.latest); updateNotice = null; }
  function dismissFailureNotice(): void { if (failureAlert) dismissFailureAlert(failureAlert.incidentId); failureAlert = null; }

  const navPage = $derived(options.getPage() === 'provider' ? 'providers' : (options.getActivePage() ?? options.getPage()));

  const menuItems = $derived([
    { id: 'overview', label: tr()('Overview'), icon: 'i-grid', count: '' },
    { id: 'providers', label: tr()('Providers'), icon: 'i-link', count: options.getProviderCount() ? String(options.getProviderCount()) : '' },
    { id: 'combos', label: tr()('Combos'), icon: 'i-code', count: '' },
    { id: 'proxies', label: tr()('Proxies'), icon: 'i-link', count: '' },
    { id: 'quota', label: tr()('Quota'), icon: 'i-chart', count: '' },
    { id: 'requests', label: tr()('Requests'), icon: 'i-clipboard', count: '' },
    { id: 'chat', label: tr()('Chat'), icon: 'i-video', count: '' },
  ]);

  const bottomItems = $derived([
    { id: 'overview', label: tr()('Overview'), icon: 'i-grid' },
    { id: 'providers', label: tr()('Providers'), shortLabel: tr()('Providers compact'), icon: 'i-link' },
    { id: 'requests', label: tr()('Requests'), icon: 'i-clipboard' },
    { id: 'chat', label: tr()('Chat'), shortLabel: tr()('Chat compact'), icon: 'i-video' },
    { id: 'more', label: tr()('More'), icon: 'i-menu' },
  ]);

  const generalItems = $derived([
    { id: 'api-keys', label: tr()('API keys'), icon: 'i-key' },
    { id: 'settings', label: tr()('Settings'), icon: 'i-settings' },
    { id: 'docs', label: tr()('Docs'), icon: 'i-book' },
    { id: 'help', label: tr()('Help Center'), icon: 'i-help' },
  ]);

  function toggleCollapse(): void {
    collapsed = !collapsed;
    saveSidebarCollapsed(collapsed);
  }

  function setMobileOpen(open: boolean): void {
    if (open) mobileTriggerReturnFocus = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    mobileOpen = open;
  }

  function closeMobileDrawer(returnFocus = true): void {
    mobileOpen = false;
    if (returnFocus) mobileTriggerReturnFocus?.focus();
  }

  function focusableIn(element: HTMLElement): HTMLElement[] {
    return Array.from(element.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter((el) => !el.hidden && el.offsetParent !== null);
  }

  function handleNav(id: string): void {
    mobileOpen = false;
    options.onNavigate(id);
    focusElementById('main-content');
  }

  function handleTopSearch(): void {
    const q = searchQuery.trim();
    if (options.onTopSearch) {
      if (q) options.onTopSearch(q);
      return;
    }
    submitTopSearch(q);
    options.onNavigate('requests');
  }

  function handleSignOut(): void {
    mobileOpen = false;
    options.onSignOut?.();
  }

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
    if (event.key === 'Escape') {
      mobileOpen = false;
      document.querySelectorAll('dialog[open]:not([data-prevent-close])').forEach((d) => (d as HTMLDialogElement).close());
    }
  }

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileOpen) closeMobileDrawer();
    };
    const onTrap = (e: KeyboardEvent) => {
      if (!mobileOpen || e.key !== 'Tab' || !sidebarEl) return;
      const items = focusableIn(sidebarEl);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    const mq = window.matchMedia('(min-width: 681px)');
    const mobileMq = window.matchMedia('(max-width: 680px)');
    isMobileViewport = mobileMq.matches;
    const onMq = (e: MediaQueryListEvent) => { if (e.matches) mobileOpen = false; };
    const onMobileMq = (e: MediaQueryListEvent) => { isMobileViewport = e.matches; };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onTrap, true);
    mq.addEventListener('change', onMq);
    mobileMq.addEventListener('change', onMobileMq);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onTrap, true);
      mq.removeEventListener('change', onMq);
      mobileMq.removeEventListener('change', onMobileMq);
    };
  });

  $effect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => {
      const items = sidebarEl ? focusableIn(sidebarEl) : [];
      items[0]?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = previousOverflow;
    };
  });

  const focusRing = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2';

  const layoutClass = $derived('grid min-w-0 max-nav:h-auto max-nav:min-h-[100svh] max-nav:grid-cols-[minmax(0,1fr)] max-nav:gap-2.5 nav:block nav:h-[100svh] nav:min-h-[max(700px,100svh)] @max-[920px]:gap-3 [--shell-header-row:60px] ' + (collapsed ? 'nav:[--shell-header-row:72px]' : ''));

  const sidebarClass = $derived('grid min-w-0 min-h-0 max-nav:fixed max-nav:top-3 max-nav:bottom-3 max-nav:start-3 max-nav:z-50 max-nav:w-[min(300px,84vw)] max-nav:h-auto max-nav:gap-[9px] max-nav:[grid-template-rows:54px_auto] max-nav:transition-transform max-nav:duration-200 ' + (mobileOpen ? 'max-nav:translate-x-0' : 'max-nav:-translate-x-[115%]') + ' nav:fixed nav:inset-y-0 nav:start-0 nav:z-40 nav:transition-[width] nav:duration-200 nav:gap-[clamp(10px,1.32vw,18px)] nav:[grid-template-rows:var(--shell-header-row)_minmax(0,1fr)] ' + (collapsed ? 'nav:w-[78px]' : 'nav:w-[232px]'));

  const brandCardClass = $derived('flex min-w-0 items-center justify-between rounded-[var(--radius-modal)] bg-surface max-nav:px-3.5 nav:px-[8%] ' + (collapsed ? 'nav:flex-col nav:justify-start nav:gap-2 nav:px-1 nav:py-2' : ''));

  const brandClass = $derived('flex min-w-0 items-center gap-[7px] text-ink text-section-title font-bold tracking-[-0.035em] ' + (collapsed ? 'nav:justify-center' : ''));

  const sidePanelClass = $derived('flex min-h-0 flex-col overflow-y-auto rounded-[var(--radius-modal)] bg-surface px-[6%] py-[4%] max-nav:p-2.5 [scrollbar-width:thin] [scrollbar-color:var(--text-dim)_transparent] @max-[920px]:p-[9px] ' + (collapsed ? 'nav:px-2 nav:py-2.5 nav:items-center' : ''));

  function navButtonClass(active: boolean): string {
    return 'relative flex w-full min-w-0 min-h-[var(--control-height)] items-center justify-start gap-2 rounded-full border-0 px-[7px] text-left cursor-pointer ' + focusRing + ' @max-[920px]:min-h-[var(--control-height-compact)] @max-[920px]:gap-1.5 @max-[920px]:px-1 max-nav:min-h-[var(--control-height-touch)] max-nav:gap-[7px] max-nav:px-1.5 ' + (collapsed ? 'nav:justify-center nav:min-h-[var(--control-height)] nav:px-0' : '') + ' ' + (active ? 'bg-db-accent-tint text-accent-strong!' : 'bg-transparent text-ink hover:bg-db-tint-strong') + " [aria-current='page']:cursor-default";
  }

  function navIconClass(active: boolean): string {
    return 'grid size-[clamp(24px,2.3vw,30px)] shrink-0 place-items-center rounded-full @max-[920px]:size-[24px] max-nav:size-[29px] ' + (collapsed ? 'nav:size-[30px]' : '') + ' ' + (active ? 'bg-accent text-accent-contrast' : 'bg-line text-muted');
  }

  function navCountClass(active: boolean): string {
    return 'grid ms-auto h-5 min-w-5 shrink-0 place-items-center rounded-full px-2 text-[12px] leading-none whitespace-nowrap font-semibold tabular-nums @max-[920px]:h-4 @max-[920px]:min-w-4 @max-[920px]:px-1 @max-[920px]:text-[12px] max-nav:h-[18px] max-nav:min-w-[18px] max-nav:px-1.5 max-nav:text-[12px] ' + (collapsed ? 'nav:hidden' : '') + ' ' + (active ? 'bg-accent text-accent-contrast' : 'bg-ink text-canvas');
  }

  let toastState: import('../../lib/dashboard-ui').DashboardToast | null = null;
  let dialogCount = 0;

  $effect(() => {
    const unsubToast = dashboardToast.subscribe((value) => { toastState = value; });
    const unsubCount = openDialogCountStore.subscribe((value) => { dialogCount = value; });
    return () => { unsubToast(); unsubCount(); };
  });

  $effect(() => {
    void toastState;
    if (!toastState || dialogCount === 0 || typeof document === 'undefined') return;
    const toastEl = document.querySelector('[data-dashboard-toast]');
    const openDialog = document.querySelector('dialog[open]');
    if (toastEl instanceof HTMLElement && openDialog instanceof HTMLDialogElement) {
      openDialog.appendChild(toastEl);
    }
  });

  return {
    confirmRequest,
    dashboardToast,
    dismissDashboardToast,
    openDialogCountStore,
    pauseDashboardToast,
    resolveConfirm,
    resumeDashboardToast,
    get bottomItems() { return bottomItems; },
    dismissFailureNotice,
    dismissUpdateNotice,
    focusRing,
    get generalItems() { return generalItems; },
    handleNav,
    handleSignOut,
    handleTopSearch,
    get layoutClass() { return layoutClass; },
    get menuItems() { return menuItems; },
    navButtonClass,
    navCountClass,
    navIconClass,
    get navPage() { return navPage; },
    onShellClick,
    onShellKeydown,
    setMobileOpen,
    closeMobileDrawer,
    toggleCollapse,
    get brandCardClass() { return brandCardClass; },
    get brandClass() { return brandClass; },
    get sidePanelClass() { return sidePanelClass; },
    get sidebarClass() { return sidebarClass; },
    get collapsed() { return collapsed; }, set collapsed(value: typeof collapsed) { collapsed = value; },
    get mobileOpen() { return mobileOpen; }, set mobileOpen(value: typeof mobileOpen) { mobileOpen = value; },
    get isMobileViewport() { return isMobileViewport; }, set isMobileViewport(value: typeof isMobileViewport) { isMobileViewport = value; },
    get searchQuery() { return searchQuery; }, set searchQuery(value: typeof searchQuery) { searchQuery = value; },
    get sidebarEl() { return sidebarEl; }, set sidebarEl(value: typeof sidebarEl) { sidebarEl = value; },
    get updateNotice() { return updateNotice; }, set updateNotice(value: typeof updateNotice) { updateNotice = value; },
    get failureAlert() { return failureAlert; }, set failureAlert(value: typeof failureAlert) { failureAlert = value; },
  };
}

export type ShellStore = ReturnType<typeof createShellStore>;
