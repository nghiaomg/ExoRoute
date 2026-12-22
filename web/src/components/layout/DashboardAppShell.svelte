<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Search } from '@lucide/svelte';
  import DashboardIconSprite from './DashboardIconSprite.svelte';
  import LanguageSelect from './LanguageSelect.svelte';
  import MobileMoreSheet from './mobile/MobileMoreSheet.svelte';
  import MobileTabBar from './mobile/MobileTabBar.svelte';
  import { DASHBOARD_VERSION } from '../../lib/version';
  import { type Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { failureAlertMessage } from '../../lib/failure-rate';
  import { createShellStore } from './shell.store.svelte';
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

  interface Props {
    shell: ShellState;
    actions: ShellActions;
    children?: Snippet;
  }

  let { shell, actions, children }: Props = $props();

  const page = $derived(shell.page);
  const activePage = $derived(shell.activePage);
  const providerCount = $derived(shell.providerCount ?? 0);
  const theme = $derived(shell.theme ?? 'light');
  const locale = $derived(shell.locale);
  const tr = $derived(shell.tr);
  const onLocaleChange = $derived(actions.onLocaleChange);
  const onNavigate = $derived(actions.onNavigate);
  const onSignOut = $derived(actions.onSignOut);
  const onThemeToggle = $derived(actions.onThemeToggle ?? (() => {}));
  const themeToggleLabel = $derived(theme === 'dark' ? tr('Switch to light mode') : tr('Switch to dark mode'));
  const onTopSearch = $derived(actions.onTopSearch);
  const moreSheetId = 'dashboard-mobile-menu';
  let moreOpen = $state(false);
  let tabHeight = $state(0);
  const tabOffset = $derived(tabHeight > 0 ? `${tabHeight}px` : undefined);

  $effect(() => {
    const mobileViewport = window.matchMedia('(max-width: 900px)');
    function closeAboveBreakpoint(event: MediaQueryListEvent): void {
      if (!event.matches) moreOpen = false;
    }
    mobileViewport.addEventListener('change', closeAboveBreakpoint);
    return () => mobileViewport.removeEventListener('change', closeAboveBreakpoint);
  });

  const store = createShellStore({
    getPage: () => page,
    getActivePage: () => activePage,
    getProviderCount: () => providerCount,
    getTr: () => tr,
    onNavigate: (next) => onNavigate(next),
    onSignOut: () => onSignOut?.(),
    onTopSearch: (q) => onTopSearch?.(q),
  });
  const toast = store.dashboardToast;
  const primaryTabIds = $derived(new Set(store.bottomItems.filter((item) => item.id !== 'more').map((item) => item.id)));
  const activeTab = $derived(primaryTabIds.has(store.navPage) ? store.navPage : 'more');
  const moreItems = $derived([...store.menuItems, ...store.generalItems].filter((item) => !primaryTabIds.has(item.id)));

  function handleTab(id: string): void {
    if (id === 'more') {
      moreOpen = true;
      return;
    }
    store.handleNav(id);
  }
</script>

<svelte:window onclick={store.onShellClick} />

<div class="app dashboard-app dashboard-page-{page}" style:--mobile-tab-height={tabOffset}>
  <DashboardIconSprite />
  <a href="#main-content" class="sr-only">{tr('Skip to main content')}</a>
  <aside class="sidebar max-[900px]:hidden!" id="dashboard-sidebar" aria-label={tr('Main navigation')}>
    <div class="brand">ExoRoute <small>v{DASHBOARD_VERSION}</small></div>
    <div class="side-group">
      <span class="side-label">{tr('Menu')}</span>
      <nav class="nav">
        <ul>
          {#each store.menuItems as item (item.id)}
            <li>
              <button
                type="button"
                aria-label={item.label}
                aria-current={store.navPage === item.id ? 'page' : undefined}
                onclick={() => store.handleNav(item.id)}
              >{item.label}</button>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
    <div class="side-group">
      <span class="side-label">{tr('General')}</span>
      <nav class="nav">
        <ul>
          {#each store.generalItems as item (item.id)}
            <li>
              <button
                type="button"
                aria-label={item.label}
                aria-current={store.navPage === item.id ? 'page' : undefined}
                onclick={() => store.handleNav(item.id)}
              >{item.label}</button>
            </li>
          {/each}
        </ul>
      </nav>
    </div>
    {#if onSignOut}
      <button type="button" class="side-foot" onclick={store.handleSignOut}>{tr('Log Out')}</button>
    {/if}
  </aside>

  <div class="main-col min-w-0">
    <header class="topbar">
      <label class="search">
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          placeholder={tr('Search requests...')}
          aria-label={tr('Search requests')}
          bind:value={store.searchQuery}
          onkeydown={(event) => { if (event.key === 'Enter') store.handleTopSearch(); }}
        />
      </label>
      <div class="top-actions">
        <LanguageSelect {locale} {tr} onLocaleChange={onLocaleChange} />
        <button type="button" class="icon-btn" data-theme-toggle aria-label={themeToggleLabel} title={themeToggleLabel} onclick={onThemeToggle}>
          <svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
          <svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        </button>
        <div class="profile"><span class="avatar" aria-hidden="true">A</span><strong>{tr('ExoRoute Admin')}</strong></div>
      </div>
    </header>

    {#if store.updateNotice}
      <div class="banner banner--info" role="status">
        <div class="banner-body"><strong>{tr('Update available')}</strong><p>{tr('ExoRoute {latest} is available. You are running {current}.', { latest: store.updateNotice.latest, current: DASHBOARD_VERSION })}</p></div>
        <a class="text-link" href={store.updateNotice.url} target="_blank" rel="noopener noreferrer">{tr('View release')}</a>
        <button type="button" class="btn btn--sm" aria-label={tr('Dismiss notification')} onclick={store.dismissUpdateNotice}>×</button>
      </div>
    {/if}
    {#if store.failureAlert}
      <div class="banner banner--fail" role="alert">
        <div class="banner-body"><strong>{tr('High failure rate')}</strong><p>{failureAlertMessage(store.failureAlert, locale)}</p></div>
        <a class="text-link" href="/requests" onclick={(event: MouseEvent) => { const modifier = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey; if (modifier) return; event.preventDefault(); store.dismissFailureNotice(); onNavigate('requests'); }}>{tr('Requests')}</a>
        <button type="button" class="btn btn--sm" aria-label={tr('Dismiss notification')} onclick={store.dismissFailureNotice}>×</button>
      </div>
    {/if}

    <main id="main-content" class="content dashboard-main grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-[40px] p-[32px] [&>*]:min-w-0 [&>*]:max-w-full max-[900px]:gap-[26px] max-[900px]:p-[20px_16px]" tabindex="-1">
      {@render children?.()}
    </main>
  </div>
  <MobileTabBar items={store.bottomItems} activePage={activeTab} {moreOpen} {moreSheetId} bind:height={tabHeight} {tr} onSelect={handleTab} />
</div>

<MobileMoreSheet id={moreSheetId} bind:open={moreOpen} items={moreItems} activePage={store.navPage} {tr} onNavigate={store.handleNav} onSignOut={onSignOut} />

{#if $toast}
  <div class="toast-stack dashboard-toast-stack" style:--mobile-tab-height={tabOffset}>
    <div data-dashboard-toast={$toast.id} class="toast {$toast.tone === 'error' ? 'toast--fail' : 'toast--ok'}" role={$toast.tone === 'error' ? 'alert' : 'status'} onmouseenter={store.pauseDashboardToast} onmouseleave={store.resumeDashboardToast} onfocusin={store.pauseDashboardToast} onfocusout={store.resumeDashboardToast}>
      <div><strong>{$toast.tone === 'error' ? tr('Error') : tr('Success')}</strong><span>{$toast.message}</span></div>
      <button type="button" class="btn btn--sm" aria-label={tr('Dismiss')} onclick={store.dismissDashboardToast}>×</button>
    </div>
  </div>
{/if}
