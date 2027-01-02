import { For, Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { Search, X } from 'lucide-solid';
import { DASHBOARD_VERSION } from '../../lib/release/version';
import { type Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import { requestFailuresView } from '../../lib/requests/request-intent';
import { errorRateTone, failureAlertMessage } from '../../lib/format/failure-rate';
import { pagePaths } from '../../lib/navigation/navigation';
import LanguageSelectSolid from './LanguageSelect';
import DashboardIconSpriteSolid from './DashboardIconSprite';
import { createShellStore } from './shell.store';
import { buttonClass } from '../ui/button-classes';
import './mobile/mobile-navigation.css';

const navItemClass = 'flex w-full items-center gap-2.5 rounded-[8px] border border-transparent bg-transparent px-2.5 py-[7px] text-left text-[14px] text-muted no-underline hover:bg-hover hover:text-ink aria-[current=page]:border-rule aria-[current=page]:bg-surface aria-[current=page]:font-semibold aria-[current=page]:text-ink';
const sectionLabelClass = 'px-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted';
interface NavEntry { id: string; label: string; icon: string; count?: string }

interface ShellState {
  page: string;
  activePage?: string;
  providerCount?: number;
  gatewayAddress?: string;
  theme?: 'light' | 'dark';
  locale: Locale;
  tr: Translate;
}

interface ShellActions {
  onLocaleChange: (next: Locale) => void;
  onNavigate: (page: string) => void;
  onSignOut?: () => void;
  onThemeToggle?: () => void;
  onTopSearch?: (query: string) => void;
}

interface DashboardAppShellSolidProps {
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
    requestFailuresView();
    props.actions.onNavigate('requests');
  }

  const themeIcon = () => theme() === 'dark'
    ? <svg class="hidden h-4 w-4 [[data-theme=dark]_&]:block" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
    : <svg class="block h-4 w-4 [[data-theme=dark]_&]:hidden" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;

  const navItem = (item: NavEntry) => <li><button type="button" class={navItemClass} aria-label={item.label} aria-current={store.navPage === item.id ? 'page' : undefined} onclick={() => store.handleNav(item.id)}><svg class="icon" aria-hidden="true"><use href={`#${item.icon}`} /></svg><span class="min-w-0 flex-1 truncate">{item.label}</span><Show when={item.count}>{(count) => <span class="rounded-full bg-hover px-1.5 text-[11px] tabular-nums text-muted">{count()}</span>}</Show></button></li>;

  return (
    <div class={`app dashboard-app dashboard-page-${props.shell.page} grid min-h-screen min-w-0 max-w-full grid-cols-[220px_minmax(0,1fr)] max-[900px]:grid-cols-[minmax(0,1fr)]`} style={{ '--mobile-tab-height': tabOffset() }}>
      <DashboardIconSpriteSolid />
      <a href="#main-content" class="sr-only">{tr()('Skip to main content')}</a>
      <aside class="sidebar sticky top-0 z-40 flex h-screen max-w-full flex-col gap-6 self-start border-r border-rule bg-paper px-3.5 py-5 max-[900px]:hidden" id="dashboard-sidebar" aria-label={tr()('Main navigation')}>
        <div class="flex items-center gap-2.5 px-2.5">
          <span class="grid size-7 flex-none place-items-center rounded-[8px] bg-solid text-[13px] font-black text-[color:var(--solid-ink)]" aria-hidden="true">E</span>
          <div class="min-w-0">
            <div class="text-[15px] font-semibold leading-tight tracking-[-0.02em]">ExoRoute</div>
            <div class="text-[11px] leading-tight text-muted">v{DASHBOARD_VERSION}</div>
          </div>
        </div>
        <div class="grid gap-1.5">
          <span class={sectionLabelClass}>{tr()('Menu')}</span>
          <nav class="grid gap-0.5" aria-label={tr()('Menu')}><ul class="grid gap-0.5">
            <For each={store.menuItems}>{(item) => navItem(item)}</For>
          </ul></nav>
        </div>
        <div class="grid gap-1.5">
          <span class={sectionLabelClass}>{tr()('General')}</span>
          <nav class="grid gap-0.5" aria-label={tr()('General')}><ul class="grid gap-0.5">
            <For each={store.generalItems}>{(item) => navItem(item)}</For>
          </ul></nav>
        </div>
        <Show when={props.actions.onSignOut}><div class="mt-auto border-t border-rule pt-3"><button type="button" class={`${navItemClass} text-muted`} onclick={store.handleSignOut}><svg class="icon" aria-hidden="true"><use href="#i-logout" /></svg><span class="min-w-0 truncate">{tr()('Log Out')}</span></button></div></Show>
      </aside>

      <div class="min-w-0 max-w-full">
        <header class="topbar flex min-w-0 max-w-full flex-wrap items-center justify-between gap-3 border-b border-rule bg-surface px-8 py-3.5 max-[900px]:static max-[900px]:px-4 max-[900px]:py-3">
          <label class="relative flex h-[34px] min-w-[180px] flex-[0_1_340px] items-center gap-2 rounded-[8px] border border-rule bg-surface px-3 text-muted focus-within:border-ink max-[900px]:order-3 max-[900px]:basis-full [&_svg]:size-[15px] [&_svg]:flex-none">
            <Search size={15} aria-hidden="true" />
            <input type="search" class="min-w-0 flex-1 border-0 bg-transparent outline-0 placeholder:text-muted" placeholder={tr()('Search requests...')} aria-label={tr()('Search requests')} value={store.searchQuery} onInput={(event) => { store.searchQuery = event.currentTarget.value; }} onKeyDown={(event) => { if (event.key === 'Enter') store.handleTopSearch(); }} />
          </label>
          <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2.5">
            <LanguageSelectSolid locale={locale()} tr={tr()} onLocaleChange={props.actions.onLocaleChange} />
            <button type="button" class="grid h-[34px] w-[34px] place-items-center rounded-[8px] border border-rule bg-surface hover:bg-hover" data-theme-toggle aria-label={themeToggleLabel()} title={themeToggleLabel()} onclick={() => props.actions.onThemeToggle?.()}>{themeIcon()}</button>
            <div class="flex min-w-0 items-center gap-2 text-body font-semibold max-[900px]:hidden"><span class="grid size-[30px] place-items-center rounded-full bg-solid text-[color:var(--solid-ink)]" aria-hidden="true">A</span><strong class="min-w-0 truncate font-black">{tr()('ExoRoute Admin')}</strong></div>
          </div>
        </header>


        <main id="main-content" class="content dashboard-main grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-10 p-8 [&>*]:min-w-0 [&>*]:max-w-full max-[900px]:gap-6.5 max-[900px]:px-4 max-[900px]:py-5" tabindex="-1">
        <Show when={store.updateNotice}>{(notice) => <div class="app-alert app-alert--info" role="status"><div class="min-w-0 flex-1"><strong class="app-alert__title">{tr()('Update available')}</strong><p class="app-alert__body">{tr()('ExoRoute {latest} is available. You are running {current}.', { latest: notice().latest, current: DASHBOARD_VERSION })}</p></div><a class="app-alert__action" href={notice().url} target="_blank" rel="noopener noreferrer">{tr()('View release')}</a><button type="button" class="app-alert__dismiss" aria-label={tr()('Dismiss notification')} onclick={store.dismissUpdateNotice}><X size={15} aria-hidden="true" /></button></div>}</Show>
        <Show when={store.navPage !== 'overview' && store.failureAlert && errorRateTone(store.failureAlert.failures, store.failureAlert.total) === 'fail' ? store.failureAlert : null}>{(alert) => <div class={`app-alert app-alert--fail`} role="alert"><div class="min-w-0 flex-1"><strong class="app-alert__title">{tr()('High failure rate')}</strong><p class="app-alert__body">{failureAlertMessage(alert(), locale())}</p></div><Show when={store.navPage !== 'requests'}><a class="app-alert__action" href={pagePaths.requests} onclick={handleFailureRequests}>{tr()('Requests')}</a></Show><button type="button" class="app-alert__dismiss" aria-label={tr()('Dismiss notification')} onclick={store.dismissFailureNotice}><X size={15} aria-hidden="true" /></button></div>}</Show>
          {props.children}
        </main>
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

      <Show when={store.toastState}>{(toast) => <div class="toast-stack dashboard-toast-stack" style={{ '--mobile-tab-height': tabOffset() }}><div data-dashboard-toast={toast().id} class={`flex items-start gap-[9px] rounded-[9px] border-y border-r border-l-[3px] border-y-rule border-r-rule bg-surface px-[13px] py-[11px] text-body leading-[1.45] text-ink shadow-[var(--shadow)] animate-[toast-in_160ms_ease_both] ${toast().tone === 'error' ? 'border-l-fail' : 'border-l-ok'}`} role={toast().tone === 'error' ? 'alert' : 'status'} onMouseEnter={store.pauseDashboardToast} onMouseLeave={store.resumeDashboardToast} onFocusIn={store.pauseDashboardToast} onFocusOut={store.resumeDashboardToast}><div><strong class="block text-[12px] font-bold">{toast().tone === 'error' ? tr()('Error') : tr()('Success')}</strong><span class="text-[12px] text-muted">{toast().message}</span></div><button type="button" class={buttonClass('default', 'sm')} aria-label={tr()('Dismiss')} onclick={store.dismissDashboardToast}>×</button></div></div>}</Show>
    </div>
  );
}
