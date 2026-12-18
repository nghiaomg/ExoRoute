<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Menu, Moon, RefreshCw, Search, Sun } from '@lucide/svelte';
  import LanguageSelect from './LanguageSelect.svelte';
  import { DASHBOARD_VERSION } from '../../lib/version';
  import { type Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import { failureAlertMessage } from '../../lib/failure-rate';
  import { createShellStore } from './shell.store.svelte';

  export interface ShellState {
    page: string;
    activePage?: string;
    providerCount?: number;
    gatewayAddress?: string;
    locale: Locale;
    tr: Translate;
  }

  export interface ShellActions {
    onLocaleChange: (next: Locale) => void;
    onNavigate: (page: string) => void;
    onSignOut?: () => void;
    onRefresh?: () => void;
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
  const gatewayAddress = $derived(shell.gatewayAddress ?? '127.0.0.1:8686');
  const locale = $derived(shell.locale);
  const tr = $derived(shell.tr);
  const onLocaleChange = $derived(actions.onLocaleChange);
  const onNavigate = $derived(actions.onNavigate);
  const onSignOut = $derived(actions.onSignOut);
  const onRefresh = $derived(actions.onRefresh);
  const onTopSearch = $derived(actions.onTopSearch);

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
</script>

<svelte:window onclick={store.onShellClick} />

<div class="app dashboard-app dashboard-page-{page}">
  <a href="#main-content" class="sr-only">{tr('Skip to main content')}</a>
  <aside class="sidebar" class:open={store.mobileOpen} id="dashboard-sidebar" aria-label={tr('Main navigation')}>
    <div class="brand">ExoRoute <small>v{DASHBOARD_VERSION}</small></div>
    <div class="side-group">
      <span class="side-label">{tr('Menu')}</span>
      <nav class="nav">
        {#each store.menuItems as item (item.id)}
          <button
            type="button"
            aria-label={item.label}
            aria-current={store.navPage === item.id ? 'page' : undefined}
            onclick={() => store.handleNav(item.id)}
          >{item.label}{#if item.count}<span class="badge">{item.count}</span>{/if}</button>
        {/each}
      </nav>
    </div>
    <div class="side-group">
      <span class="side-label">{tr('General')}</span>
      <nav class="nav">
        {#each store.generalItems as item (item.id)}
          <button
            type="button"
            aria-label={item.label}
            aria-current={store.navPage === item.id ? 'page' : undefined}
            onclick={() => store.handleNav(item.id)}
          >{item.label}</button>
        {/each}
      </nav>
    </div>
    {#if onSignOut}
      <button type="button" class="side-foot" onclick={store.handleSignOut}>{tr('Log Out')}</button>
    {/if}
    <span class="side-note">Local-first gateway · {gatewayAddress}</span>
  </aside>
  <button class="side-overlay" class:open={store.mobileOpen} type="button" aria-label={tr('Close navigation')} hidden={!store.mobileOpen} onclick={() => store.closeMobileDrawer()}></button>

  <div class="main-col">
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
        <button type="button" class="icon-btn menu-toggle" aria-label={tr('Toggle navigation')} aria-expanded={store.mobileOpen} aria-controls="dashboard-sidebar" onclick={() => store.setMobileOpen(!store.mobileOpen)}><Menu size={16} /></button>
        {#if onRefresh}<button type="button" class="icon-btn" aria-label={tr('Refresh current page')} onclick={onRefresh}><RefreshCw size={15} /></button>{/if}
        <LanguageSelect {locale} {tr} onLocaleChange={onLocaleChange} />
        <div class="profile"><span class="avatar" aria-hidden="true">A</span><span class="profile-meta"><strong>{tr('ExoRoute Admin')}</strong><small>{gatewayAddress}</small></span></div>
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

    <main id="main-content" class="content" tabindex="-1">
      {@render children?.()}
    </main>
  </div>
</div>

{#if $toast}
  <div class="toast-stack">
    <div data-dashboard-toast={$toast.id} class="toast {$toast.tone === 'error' ? 'toast--fail' : 'toast--ok'}" role={$toast.tone === 'error' ? 'alert' : 'status'} onmouseenter={store.pauseDashboardToast} onmouseleave={store.resumeDashboardToast} onfocusin={store.pauseDashboardToast} onfocusout={store.resumeDashboardToast}>
      <div><strong>{$toast.tone === 'error' ? tr('Error') : tr('Success')}</strong><span>{$toast.message}</span></div>
      <button type="button" class="btn btn--sm" aria-label={tr('Dismiss')} onclick={store.dismissDashboardToast}>×</button>
    </div>
  </div>
{/if}
