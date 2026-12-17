<script lang="ts">
  import type { Snippet } from 'svelte';
  import DashboardIconSprite from './DashboardIconSprite.svelte';
  import { DASHBOARD_VERSION } from '../../lib/version';
  import { type Locale } from '../../lib/i18n';
  import LanguageSelect from './LanguageSelect.svelte';
  import Input from '../ui/Input.svelte';
  import type { Translate } from '../../lib/format';
  import '../../styles/dashboard/base.css';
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
  const dashboardToast = store.dashboardToast;
  const openDialogCountStore = store.openDialogCountStore;
</script>

<svelte:window onclick={store.onShellClick} />

<div class="dashboard-app dashboard-page-{page}" class:sidebar-collapsed={store.collapsed}>
  <a href="#main-content" class="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:m-3 focus:rounded-[var(--radius-card)] focus:bg-surface focus:px-4 focus:py-2 focus:text-ink focus:shadow-lg">{tr('Skip to main content')}</a>
  <DashboardIconSprite />
  <div class="poster relative min-h-[100svh] bg-db-tint-strong max-nav:block max-nav:h-[100svh] max-nav:overflow-y-auto max-nav:overflow-x-hidden max-nav:[-webkit-overflow-scrolling:touch]">
    <section class="dashboard-card relative w-full min-h-[100svh] bg-db-tint-strong @container max-nav:p-3" aria-label={tr('ExoRoute dashboard')}>
      <div class={store.layoutClass}>
        <aside class="{store.sidebarClass} sidebar" class:collapsed={store.collapsed} class:open={store.mobileOpen} bind:this={store.sidebarEl} inert={store.isMobileViewport && !store.mobileOpen || undefined} aria-hidden={store.isMobileViewport && !store.mobileOpen || undefined} id="dashboard-sidebar">
          <div class={store.brandCardClass}>
            <div class={store.brandClass}>
              
              <span class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap {store.collapsed ? 'nav:hidden' : ''}">ExoRoute</span>
              <span class="shrink-0 self-center ms-0.5 rounded border px-[4px] py-[3px] text-[12px] font-bold leading-none tracking-[0.3px] whitespace-nowrap border-[color-mix(in_srgb,var(--accent)_15%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] text-accent-strong @max-[920px]:hidden {store.collapsed ? 'nav:hidden' : ''}">{DASHBOARD_VERSION}</span>
            </div>
            <button type="button" aria-label={tr(store.collapsed ? 'Expand sidebar' : 'Collapse sidebar')} aria-expanded={!store.collapsed} onclick={store.toggleCollapse} class="group/collapse inline-grid size-[25px] shrink-0 place-items-center rounded-full border-0 bg-db-tint-strong p-0 text-text-dim cursor-pointer transition-colors {store.focusRing} max-nav:hidden">
              <svg class="icon size-[13px]! transition-colors duration-200 group-hover/collapse:text-accent-text {store.collapsed ? 'nav:rotate-180' : ''}"><use href="#i-chevron" /></svg>
            </button>
          </div>

          <nav class={store.sidePanelClass} aria-label={tr('Main navigation')}>
            <div>
              <p class="m-0 mb-1.5 ms-[6px] text-[12px] font-medium tracking-[0.03em] text-muted uppercase {store.collapsed ? 'nav:hidden' : ''}">{tr('Menu')}</p>
              <div class="grid gap-0.5 {store.collapsed ? 'nav:justify-items-center' : ''}">
                {#each store.menuItems as item (item.id)}
                  {@const active = store.navPage === item.id}
                  <button
                    type="button"
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onclick={() => store.handleNav(item.id)}
                    class={store.navButtonClass(active)}
                  >
                    {#if store.collapsed}<span class={store.navIconClass(active)}><svg class="icon size-[53%]!"><use href="#{item.icon}" /></svg></span>{/if}
                    <span class="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-normal {store.collapsed ? 'nav:hidden' : ''}">{item.label}</span>
                    {#if item.count}<span class="ms-auto text-[11px] font-medium tabular-nums text-muted {store.collapsed ? 'nav:hidden' : ''}">{item.count}</span>{/if}
                  </button>
                {/each}
              </div>
            </div>

            <div class="mt-4 max-nav:mt-2.5">
              <p class="m-0 mb-1.5 ms-[6px] text-[12px] font-medium tracking-[0.03em] text-muted uppercase {store.collapsed ? 'nav:hidden' : ''}">{tr('General')}</p>
              <div class="grid gap-0.5 {store.collapsed ? 'nav:justify-items-center' : ''}">
                {#each store.generalItems as item (item.id)}
                  {@const active = store.navPage === item.id}
                  <button
                    type="button"
                    aria-label={item.label}
                    onclick={() => store.handleNav(item.id)}
                    class={store.navButtonClass(active)}
                  >
                    {#if store.collapsed}<span class={store.navIconClass(active)}><svg class="icon size-[53%]!"><use href="#{item.icon}" /></svg></span>{/if}
                    <span class="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-normal {store.collapsed ? 'nav:hidden' : ''}">{item.label}</span>
                  </button>
                {/each}
              </div>
            </div>

            {#if onSignOut}
              <button type="button" aria-label={tr('Log Out')} onclick={store.handleSignOut} class="mt-3 text-accent-text! {store.navButtonClass(false)}">
                {#if store.collapsed}<span class={store.navIconClass(true)}><svg class="icon size-[53%]!"><use href="#i-logout" /></svg></span>{/if}
                <span class="overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-normal {store.collapsed ? 'nav:hidden' : ''}">{tr('Log Out')}</span>
              </button>
            {/if}
          </nav>
        </aside>
        <button type="button" aria-label={tr('Close navigation')} class="max-nav:fixed max-nav:inset-0 max-nav:z-[45] max-nav:bg-surface-backdrop max-nav:backdrop-blur-[2px] max-nav:border-0 max-nav:p-0 max-nav:cursor-pointer" hidden={!store.mobileOpen} onclick={() => store.closeMobileDrawer()}></button>

        <section class="grid min-w-0 min-h-0 max-nav:min-h-[100svh] max-nav:[grid-template-rows:56px_auto] max-nav:gap-2.5 nav:h-full nav:ms-[252px] nav:gap-3 nav:pe-4 nav:[grid-template-rows:var(--shell-header-row)_minmax(0,1fr)] {store.collapsed ? 'nav:ms-[92px]' : ''}">
          <header class="flex h-full min-w-0 items-center justify-between gap-[12px] rounded-[16px] bg-surface px-4 max-nav:gap-2 max-nav:rounded-[var(--radius-card)] max-nav:px-[8px]">
            <label class="group/search top-search relative hidden h-[var(--control-height)] w-[min(43%,370px)] max-nav:flex max-nav:w-auto max-nav:flex-1 min-w-[120px] items-center gap-2.5 rounded-[var(--radius-control)] border border-line bg-surface px-3 ps-9 text-text-dim transition-[border-color,outline-color] duration-150 focus-within:border-accent-text focus-within:outline-2 focus-within:outline-solid focus-within:outline-[var(--focus-ring)] focus-within:outline-offset-2 nav:flex" style="border-radius:var(--radius-control);font-size:var(--text-sm);line-height:1.3;">
              <svg class="top-search-icon pointer-events-none absolute start-[11px] top-1/2 size-[14px] -translate-y-1/2 transition-colors duration-200 group-focus-within/search:text-accent-text" aria-hidden="true"><use href="#i-search" /></svg>
              <Input
                type="search"
                placeholder={tr('Search requests...')}
                aria-label={tr('Search requests')}
                bind:value={store.searchQuery}
                onkeydown={(e) => { if (e.key === 'Enter') store.handleTopSearch(); }}
                bare
class="top-search-input m-0 h-full w-full appearance-none border-0 bg-transparent p-0 text-[13px] leading-[1.3] placeholder:text-muted"
              />
            </label>
            <div class="flex min-w-0 items-center gap-[clamp(8px,1.2vw,17px)] max-nav:gap-1.5">
              <button type="button" aria-label={tr('Toggle navigation')} aria-expanded={store.mobileOpen} aria-controls="dashboard-sidebar" onclick={() => store.setMobileOpen(!store.mobileOpen)} class="group/menu inline-grid size-[var(--control-height)] max-nav:size-[var(--control-height-touch)] shrink-0 place-items-center rounded-full border-0 bg-db-tint-strong p-0 text-muted transition-colors cursor-pointer hover:bg-line hover:text-ink {store.focusRing} nav:hidden">
                <svg class="icon transition-colors duration-200 group-hover/menu:text-accent-text"><use href="#i-menu" /></svg>
              </button>
              {#if onRefresh}<button type="button" aria-label={tr('Refresh current page')} title={tr('Refresh current page')} onclick={onRefresh} class="group/refresh inline-grid size-[var(--control-height)] max-nav:size-[var(--control-height-touch)] shrink-0 place-items-center rounded-full border-0 bg-db-tint-strong p-0 text-muted transition-colors cursor-pointer hover:bg-line hover:text-ink {store.focusRing}"><svg class="icon size-4"><use href="#i-refresh" /></svg></button>{/if}
              <LanguageSelect {locale} {tr} onLocaleChange={onLocaleChange} />
              <span class="hidden w-px h-6 bg-line nav:block" aria-hidden="true"></span>
              <div class="group/profile flex min-w-0 items-center gap-2.5 max-nav:gap-1.5">
                <span class="avatar-initial" aria-hidden="true">A</span>
                <div class="hidden grid gap-[2px] whitespace-nowrap leading-[1.15] nav:grid">
                  <strong class="overflow-hidden text-ellipsis text-[13px] font-medium transition-colors duration-150 group-hover/profile:text-accent-text max-nav:max-w-[78px]">{tr('ExoRoute Admin')}</strong>
                  <span class="text-muted text-[12px] font-normal">{gatewayAddress}</span>
                </div>
              </div>
            </div>
          </header>

          {#if store.updateNotice}
            <div class="update-notice" role="status"><span class="update-notice-icon" aria-hidden="true"><svg class="icon" style="width:15px;height:15px"><use href="#i-refresh" /></svg></span>
              <p class="update-notice-text"><strong>{tr('Update available')}</strong><span>{tr('ExoRoute {latest} is available. You are running {current}.', { latest: store.updateNotice.latest, current: DASHBOARD_VERSION })}</span></p>
              <a class="update-notice-link" href={store.updateNotice.url} target="_blank" rel="noopener noreferrer">{tr('View release')}</a>
              <button type="button" class="update-notice-dismiss" aria-label={tr('Dismiss notification')} onclick={store.dismissUpdateNotice}>×</button>
            </div>
          {/if}
          {#if store.failureAlert}
            <div class="failure-notice" role="alert"><span class="failure-notice-icon" aria-hidden="true"><svg class="icon" style="width:15px;height:15px"><use href="#i-alert" /></svg></span>
              <p class="failure-notice-text"><strong>{tr('High failure rate')}</strong><span>{failureAlertMessage(store.failureAlert, locale)}</span></p>
              <a class="failure-notice-link" href="/requests" onclick={(event: MouseEvent) => { const modifier = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey; if (modifier) return; event.preventDefault(); store.dismissFailureNotice(); onNavigate('requests'); }}>{tr('Requests')}</a>
              <button type="button" class="update-notice-dismiss" aria-label={tr('Dismiss notification')} onclick={store.dismissFailureNotice}>×</button>
            </div>
          {/if}
          <main id="main-content" tabindex="-1" class="grid min-w-0 min-h-0 max-w-full gap-3 overflow-x-hidden max-nav:gap-3 max-nav:[grid-template-rows:auto_auto] max-nav:pb-[calc(80px+env(safe-area-inset-bottom,0px))] nav:flex nav:w-full nav:flex-col nav:h-full nav:min-h-0 nav:overflow-y-auto nav:[&>*]:shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {@render children?.()}
          </main>
        </section>
      </div>
    </section>
  </div>

  <!-- Mobile app tab bar: fixed bottom, five primary destinations; "More"
       opens the full sidebar drawer. Hidden at >=681px where the rail owns
       navigation. -->
  <nav
    class="max-nav:fixed max-nav:inset-x-0 max-nav:bottom-0 max-nav:z-40 max-nav:grid max-nav:grid-cols-5 max-nav:border-t max-nav:border-line max-nav:bg-surface max-nav:pt-1 max-nav:pb-[env(safe-area-inset-bottom,0px)] nav:hidden"
    aria-label={tr('Mobile navigation')}
  >
    {#each store.bottomItems as item (item.id)}
      <button
        type="button"
        aria-label={item.label}
        aria-expanded={item.id === 'more' ? store.mobileOpen : undefined}
        aria-controls={item.id === 'more' ? 'dashboard-sidebar' : undefined}
        aria-current={item.id !== 'more' && store.navPage === item.id ? 'page' : undefined}
        onclick={() => (item.id === 'more' ? store.setMobileOpen(true) : store.handleNav(item.id))}
        class="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 border-0 bg-transparent px-0.5 py-1 text-[12px] font-medium leading-tight tracking-tight cursor-pointer transition-colors {store.navPage === item.id && item.id !== 'more' ? 'text-accent-strong border-b-2! border-accent!' : 'text-muted'} {store.focusRing}"
      >
        <svg class="icon size-[18px]!"><use href="#{item.icon}" /></svg>
        <span class="max-w-full truncate">{item.shortLabel ?? item.label}</span>
      </button>
    {/each}
  </nav>

  {#if $dashboardToast}
    <!-- Rendered into the top layer (outside this component's stacking context) so native <dialog> elements cannot cover it. -->
    <div data-dashboard-toast={$dashboardToast.id} class="fixed end-5 bottom-5 z-[100] flex max-w-[min(380px,calc(100vw-40px))] items-start gap-2 rounded-[var(--radius-card)] border border-line bg-surface-popover px-4 py-3 text-ink text-dash-body leading-[1.4] shadow-lg {$dashboardToast.tone === 'error' ? 'border-chart-critical text-chart-critical' : 'border-good-text text-good-text'} max-nav:bottom-[calc(84px+env(safe-area-inset-bottom,0px))]" role={$dashboardToast.tone === 'error' ? 'alert' : 'status'} aria-live={$dashboardToast.tone === 'error' ? 'assertive' : 'polite'} onmouseenter={store.pauseDashboardToast} onmouseleave={store.resumeDashboardToast} onfocusin={store.pauseDashboardToast} onfocusout={store.resumeDashboardToast}>
      <span class="min-w-0 flex-1">{$dashboardToast.message}</span>
      <button type="button" class="shrink-0 rounded-[var(--radius-control)] px-1.5 py-0.5 text-sm leading-none opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-white focus-visible:outline-offset-2" aria-label={tr('Dismiss')} onclick={store.dismissDashboardToast}>×</button>
    </div>
  {/if}
</div>
