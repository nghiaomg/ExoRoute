import { For, Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { Search } from 'lucide-solid';
import { DASHBOARD_VERSION } from '../../lib/version';
import { type Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import { failureAlertMessage } from '../../lib/failure-rate';
import { pagePaths } from '../../lib/navigation';
import LanguageSelectSolid from './LanguageSelect';
import DashboardIconSpriteSolid from './DashboardIconSprite';
import { createShellStore } from './shell.store';
import './mobile/mobile-navigation.css';

export interface ShellState {
  page: string;
  activePage?: string;
  providerCount?: number;
  gatewayAddress?: string;
  theme?: 'light' | 'dark';
  locale: Locale;
  tr: Translate;
}

export interface ShellActions {
  onLocaleChange: (next: Locale) => void;
  onNavigate: (page: string) => void;
  onSignOut?: () => void;
  onThemeToggle?: () => void;
  onTopSearch?: (query: string) => void;
}

export interface DashboardAppShellSolidProps {
  shell: ShellState;
  actions: ShellActions;
  children?: JSX.Element;
}

export default function DashboardAppShellSolid(props: DashboardAppShellSolidProps) {
  const tr = () => props.shell.tr;
  const locale = () => props.shell.locale;
  const theme = () => props.shell.theme ?? 'light';
  const store = createShellStore({
    getPage: () => props.shell.page,
    getActivePage: () => props.shell.activePage,
    getProviderCount: () => props.shell.providerCount ?? 0,
    getTr: () => tr(),
    onNavigate: (page) => props.actions.onNavigate(page),
    onSignOut: () => props.actions.onSignOut?.(),
    onTopSearch: (query) => props.actions.onTopSearch?.(query),
  });
  const [moreOpen, setMoreOpen] = createSignal(false);
  const [tabHeight, setTabHeight] = createSignal(0);
  const [moreDialog, setMoreDialog] = createSignal<HTMLDialogElement>();
  const [tabBar, setTabBar] = createSignal<HTMLElement>();
  const primaryTabIds = () => new Set(store.bottomItems.filter((item) => item.id !== 'more').map((item) => item.id));
  const activeTab = () => primaryTabIds().has(store.navPage) ? store.navPage : 'more';
  const moreItems = () => [...store.menuItems, ...store.generalItems].filter((item) => !primaryTabIds().has(item.id));
  const themeToggleLabel = () => theme() === 'dark' ? tr()('Switch to light mode') : tr()('Switch to dark mode');
  const tabOffset = () => tabHeight() > 0 ? `${tabHeight()}px` : undefined;

  createEffect(() => {
    const handleClick = (event: MouseEvent) => store.onShellClick(event);
    window.addEventListener('click', handleClick);
    onCleanup(() => window.removeEventListener('click', handleClick));
  });
  createEffect(() => {
    const query = window.matchMedia('(max-width: 900px)');
    const update = (event: MediaQueryList | MediaQueryListEvent) => { if (!event.matches) setMoreOpen(false); };
    update(query);
    query.addEventListener('change', update);
    onCleanup(() => query.removeEventListener('change', update));
  });
  createEffect(() => {
    const dialog = moreDialog();
    if (!dialog) return;
    if (moreOpen() && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!moreOpen() && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  });
  createEffect(() => {
    if (!moreOpen()) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    onCleanup(() => { document.body.style.overflow = previousOverflow; });
  });
  createEffect(() => {
    const element = tabBar();
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setTabHeight(element.offsetHeight));
    observer.observe(element);
    setTabHeight(element.offsetHeight);
    onCleanup(() => observer.disconnect());
  });

  function handleTab(id: string): void {
    if (id === 'more') setMoreOpen(true);
    else store.handleNav(id);
  }
  function handleMoreBackdrop(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    event.stopPropagation();
    setMoreOpen(false);
  }
  function handleMoreCancel(event: Event): void { event.preventDefault(); setMoreOpen(false); }
  function chooseMorePage(id: string): void {
    setMoreOpen(false);
    queueMicrotask(() => store.handleNav(id));
  }
  function handleFailureRequests(event: MouseEvent): void {
    const modified = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (modified) return;
    event.preventDefault();
    store.dismissFailureNotice();
    props.actions.onNavigate('requests');
  }

  const themeIcon = () => theme() === 'dark'
    ? <svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
    : <svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;

  return (
    <div class={`app dashboard-app dashboard-page-${props.shell.page}`} style={{ '--mobile-tab-height': tabOffset() }}>
      <DashboardIconSpriteSolid />
      <a href="#main-content" class="sr-only">{tr()('Skip to main content')}</a>
      <aside class="sidebar max-[900px]:hidden!" id="dashboard-sidebar" aria-label={tr()('Main navigation')}>
        <div class="brand">ExoRoute <small>v{DASHBOARD_VERSION}</small></div>
        <div class="side-group">
          <span class="side-label">{tr()('Menu')}</span>
          <nav class="nav"><ul>
            <For each={store.menuItems}>{(item) => <li><button type="button" aria-label={item.label} aria-current={store.navPage === item.id ? 'page' : undefined} onclick={() => store.handleNav(item.id)}>{item.label}</button></li>}</For>
          </ul></nav>
        </div>
        <div class="side-group">
          <span class="side-label">{tr()('General')}</span>
          <nav class="nav"><ul>
            <For each={store.generalItems}>{(item) => <li><button type="button" aria-label={item.label} aria-current={store.navPage === item.id ? 'page' : undefined} onclick={() => store.handleNav(item.id)}>{item.label}</button></li>}</For>
          </ul></nav>
        </div>
        <Show when={props.actions.onSignOut}><button type="button" class="side-foot" onclick={store.handleSignOut}>{tr()('Log Out')}</button></Show>
      </aside>

      <div class="main-col min-w-0">
        <header class="topbar">
          <label class="search">
            <Search size={15} aria-hidden="true" />
            <input type="search" placeholder={tr()('Search requests...')} aria-label={tr()('Search requests')} value={store.searchQuery} onInput={(event) => { store.searchQuery = event.currentTarget.value; }} onKeyDown={(event) => { if (event.key === 'Enter') store.handleTopSearch(); }} />
          </label>
          <div class="top-actions">
            <LanguageSelectSolid locale={locale()} tr={tr()} onLocaleChange={props.actions.onLocaleChange} />
            <button type="button" class="icon-btn" data-theme-toggle aria-label={themeToggleLabel()} title={themeToggleLabel()} onclick={() => props.actions.onThemeToggle?.()}>{themeIcon()}</button>
            <div class="profile"><span class="avatar" aria-hidden="true">A</span><strong>{tr()('ExoRoute Admin')}</strong></div>
          </div>
        </header>

        <Show when={store.updateNotice}>{(notice) => <div class="banner banner--info" role="status"><div class="banner-body"><strong>{tr()('Update available')}</strong><p>{tr()('ExoRoute {latest} is available. You are running {current}.', { latest: notice().latest, current: DASHBOARD_VERSION })}</p></div><a class="text-link" href={notice().url} target="_blank" rel="noopener noreferrer">{tr()('View release')}</a><button type="button" class="btn btn--sm" aria-label={tr()('Dismiss notification')} onclick={store.dismissUpdateNotice}>×</button></div>}</Show>
        <Show when={store.failureAlert}>{(alert) => <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{tr()('High failure rate')}</strong><p>{failureAlertMessage(alert(), locale())}</p></div><a class="text-link" href={pagePaths.requests} onclick={handleFailureRequests}>{tr()('Requests')}</a><button type="button" class="btn btn--sm" aria-label={tr()('Dismiss notification')} onclick={store.dismissFailureNotice}>×</button></div>}</Show>

        <main id="main-content" class="content dashboard-main grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-[40px] p-[32px] [&>*]:min-w-0 [&>*]:max-w-full max-[900px]:gap-[26px] max-[900px]:p-[20px_16px]" tabindex="-1">{props.children}</main>
      </div>

      <nav ref={setTabBar} class="mobile-tab-bar" aria-label={tr()('Main navigation')}>
        <ul class="mobile-tab-list"><For each={store.bottomItems}>{(item) => {
          const isMore = item.id === 'more';
          return <li><button type="button" class="mobile-tab" data-active={activeTab() === item.id || undefined} aria-current={!isMore && activeTab() === item.id ? 'page' : undefined} aria-label={item.label} aria-haspopup={isMore ? 'dialog' : undefined} aria-expanded={isMore ? moreOpen() : undefined} aria-controls={isMore ? 'dashboard-mobile-menu' : undefined} onclick={() => handleTab(item.id)}><span class="mobile-tab-icon" aria-hidden="true"><svg class="icon"><use href={`#${item.icon}`} /></svg></span><span class="mobile-tab-label">{item.shortLabel ?? item.label}</span></button></li>;
        }}</For></ul>
      </nav>

      <dialog ref={setMoreDialog} id="dashboard-mobile-menu" class="mobile-more-sheet" onClick={handleMoreBackdrop} onClose={() => setMoreOpen(false)} onCancel={handleMoreCancel} aria-labelledby="dashboard-mobile-menu-title">
        <div class="mobile-more-content">
          <header class="mobile-more-header"><h2 id="dashboard-mobile-menu-title">{tr()('Menu')}</h2><button type="button" class="mobile-more-close" aria-label={tr()('Close menu')} onclick={() => setMoreOpen(false)}><svg class="icon" aria-hidden="true"><use href="#i-close" /></svg></button></header>
          <div class="mobile-more-body"><nav aria-label={tr()('Main navigation')}><ul class="mobile-more-list"><For each={moreItems()}>{(item) => <li><button type="button" class="mobile-more-item" aria-current={store.navPage === item.id ? 'page' : undefined} onclick={() => chooseMorePage(item.id)}><svg class="icon" aria-hidden="true"><use href={`#${item.icon}`} /></svg><span>{item.label}</span></button></li>}</For></ul></nav>
            <Show when={props.actions.onSignOut}><button type="button" class="mobile-more-item mobile-more-signout" onclick={() => { setMoreOpen(false); props.actions.onSignOut?.(); }}><svg class="icon" aria-hidden="true"><use href="#i-logout" /></svg><span>{tr()('Log Out')}</span></button></Show>
          </div>
        </div>
      </dialog>

      <Show when={store.toastState}>{(toast) => <div class="toast-stack dashboard-toast-stack" style={{ '--mobile-tab-height': tabOffset() }}><div data-dashboard-toast={toast().id} class={`toast ${toast().tone === 'error' ? 'toast--fail' : 'toast--ok'}`} role={toast().tone === 'error' ? 'alert' : 'status'} onMouseEnter={store.pauseDashboardToast} onMouseLeave={store.resumeDashboardToast} onFocusIn={store.pauseDashboardToast} onFocusOut={store.resumeDashboardToast}><div><strong>{toast().tone === 'error' ? tr()('Error') : tr()('Success')}</strong><span>{toast().message}</span></div><button type="button" class="btn btn--sm" aria-label={tr()('Dismiss')} onclick={store.dismissDashboardToast}>×</button></div></div>}</Show>
    </div>
  );
}
