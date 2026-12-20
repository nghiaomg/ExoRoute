<script lang="ts">
  import Button from "./components/ui/Button.svelte";
  import { onMount } from 'svelte';
  import DashboardAppShell from './components/layout/DashboardAppShell.svelte';
  import NotFoundPage from './components/layout/NotFoundPage.svelte';
  import LoginPage from './features/auth/LoginPage.svelte';
  import KeyPortalPage from './features/key-portal/KeyPortalPage.svelte';
  import ProviderOAuthCallbackFlow from './features/providers/ProviderOAuthCallbackFlow.svelte';
  import DocsLayout from './features/docs/DocsLayout.svelte';
  import DocsHomePage from './features/docs/DocsHomePage.svelte';
  import DocsQuickstartPage from './features/docs/DocsQuickstartPage.svelte';
  import DocsIntegrationsPage from './features/docs/DocsIntegrationsPage.svelte';
  import DocsReferencePage from './features/docs/DocsReferencePage.svelte';
  import { createAppStore } from './app.store.svelte';
  import { detailSection, isApiKeyDetailRoute, isProviderDetailRoute } from './lib/app-router';
  import { isDocsPage, type DashboardPage, type DocsPage, type Page } from './lib/navigation';
  import { themeScheme } from './lib/theme';

  const store = createAppStore();
  onMount(() => store.mount());
</script>

<svelte:head>
  <title>{store.pageTitle} · ExoRoute</title>
  <meta name="description" content={store.tr('ExoRoute gateway administration')} />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<ProviderOAuthCallbackFlow
  tr={store.tr}
  mustChangePassword={store.mustChangePassword}
  authVersion={store.authVersion}
  bind:notice={store.providerOAuthNotice}
  bind:noticeTone={store.providerOAuthNoticeTone}
  onNavigate={store.navigateTo}
  onRefresh={store.refreshCurrentPage}
/>

{#if store.authBootstrap === 'checking'}
  <main class="auth-bootstrap session-check-screen" role="status"><section class="session-check-card"><span class="auth-bootstrap-spinner"></span><p>{store.tr('Checking admin session…')}</p></section></main>
{:else if isDocsPage(store.currentPage as Page)}
  <DocsLayout
    page={store.currentPage as DocsPage}
    locale={store.locale}
    preferences={store.preferences}
    providerCount ={store.providerCount}
    gatewayAddress={store.gateway.address}
    onNavigate={(target) => {
      if (isDocsPage(target)) store.navigateToDocs(target);
      else if (store.dashboardPage(target)) store.navigateTo(target);
    }}
    onExitDocs={store.leaveDocs}
  >
    {#if store.currentPage === 'docs' || store.currentPage === 'docs-overview'}
      <DocsHomePage locale={store.locale} onNavigate={store.navigateToDocs} />
    {:else if store.currentPage === 'docs-quickstart'}
      <DocsQuickstartPage locale={store.locale} />
    {:else if store.currentPage === 'docs-integrations'}
      <DocsIntegrationsPage locale={store.locale} />
    {:else}
      <DocsReferencePage locale={store.locale} />
    {/if}
  </DocsLayout>
{:else if store.keyPortalActive && store.keyPortalSession}
  <KeyPortalPage tr={store.tr} locale={store.locale} session={store.keyPortalSession} onSignOut={store.signOutOfKeyPortal} />
{:else if store.currentPage === 'login'}
  <LoginPage tr={store.tr} preferences={store.preferences} session={{ mustChangePassword: store.mustChangePassword, currentPassword: store.currentPassword, sessionCheckStatus: store.authBootstrap === 'unavailable' ? store.sessionCheckStatus : null, sessionRetryAfterSeconds: store.sessionRetryAfterSeconds }} actions={{ onLogin: store.onLogin, onPasswordChanged: store.onPasswordChanged, onKeyPortalLogin: store.onKeyPortalLogin, onRetrySessionCheck: store.retryAuthBootstrap }} />
{:else if store.currentPage === 'not-found'}
  <NotFoundPage tr={store.tr} onNavigate={(target) => store.navigateTo(target as DashboardPage)} onDocs={() => store.navigateToDocs('docs')} />
{:else if store.useDashboardShell}
  <DashboardAppShell shell={{ page: detailSection(store.currentPage), providerCount: store.providerCount, gatewayAddress: store.gateway.address, theme: themeScheme(store.theme), tr: store.tr, locale: store.locale }} actions={{ onLocaleChange: store.changeLocale, onNavigate: (target: string) => store.navigateTo(target as DashboardPage), onSignOut: store.signOut, onThemeToggle: store.toggleTheme }}>
    {#if store.providerOAuthNotice}
      <div class="provider-oauth-callback-banner" class:success={store.providerOAuthNoticeTone === 'success'} class:error={store.providerOAuthNoticeTone === 'error'} role={store.providerOAuthNoticeTone === 'error' ? 'alert' : 'status'}>
        <span>{store.providerOAuthNotice}</span>
        <Button type="button" class="icon-button" aria-label={store.tr('Dismiss notification')} onclick={store.dismissOAuthNotice}>×</Button>
      </div>
    {/if}
    {#if store.activeFeature && store.activeFeaturePage === store.currentPage && store.activeFeatureRefreshKey === store.refreshKey}
      {#if store.currentPage === 'overview'}
        <store.activeFeature tr={store.tr} locale={store.locale} onNavigate={store.navigateTo} onConnectionChange={store.handleConnectionChange} onProviderCountChange={store.handleProviderCountChange} onGatewayAddressChange={store.updateGatewayAddress}></store.activeFeature>
      {:else if store.currentPage === 'providers'}
        <store.activeFeature tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange} onProviderCountChange={store.handleProviderCountChange} onNavigate={store.navigateTo}></store.activeFeature>
      {:else if isProviderDetailRoute(store.currentPage)}
        <store.activeFeature tr={store.tr} locale={store.locale} page={store.currentPage} onNavigate={store.navigateTo}></store.activeFeature>
      {:else if store.currentPage === 'combos'}
        <store.activeFeature tr={store.tr} locale={store.locale} actionRequest={store.actionRequest} onNavigate={store.navigateTo} onConnectionChange={store.handleConnectionChange}></store.activeFeature>
      {:else if store.currentPage === 'proxies'}
        <store.activeFeature tr={store.tr} locale={store.locale}></store.activeFeature>
      {:else if store.currentPage === 'quota'}
        <store.activeFeature tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange}></store.activeFeature>
      {:else if store.currentPage === 'requests'}
        <store.activeFeature tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange}></store.activeFeature>
      {:else if store.currentPage === 'settings'}
        <store.activeFeature tr={store.tr} locale={store.locale} theme={store.theme} themePreference={store.themePreference} density={store.preferences.density} onThemeChange={store.changeTheme} onThemePreferenceChange={store.changeThemePreference} onLocaleChange={store.changeLocale} onDensityChange={store.changeDensity} onNavigate={store.navigateTo} onAuthenticationReset={store.handleAuthenticationReset}></store.activeFeature>
      {:else if store.currentPage === 'api-keys' || isApiKeyDetailRoute(store.currentPage)}
        <store.activeFeature tr={store.tr} locale={store.locale} page={store.currentPage} onNavigate={store.navigateTo}></store.activeFeature>
      {:else if store.currentPage === 'help'}
        <store.activeFeature tr={store.tr} locale={store.locale} onNavigate={store.navigateTo}></store.activeFeature>
      {:else if store.currentPage === 'chat'}
        <store.activeFeature tr={store.tr} onConnectionChange={store.handleConnectionChange}></store.activeFeature>
      {/if}
    {:else if store.featureLoadError === store.currentPage}
      <section class="panel surface" role="alert">
        <div class="card-head"><h2>{store.tr('Could not load this page.')}</h2></div>
        <p class="card-sub">{store.tr('Check the server, then try again.')}</p>
        <div class="modal-actions" style="padding-top: 10px">
          <Button class="page-action primary" type="button" onclick={store.refreshCurrentPage}>{store.tr('Retry')}</Button>
          <Button class="page-action" type="button" onclick={store.reloadDashboard}>{store.tr('Reload page')}</Button>
        </div>
      </section>
    {:else}
      <section class="grid min-h-0 grid-cols-[repeat(4,minmax(0,1fr))] gap-[2%] max-nav:grid-cols-2 max-nav:gap-2" role="status" aria-label={store.tr('Loading {page}…', { page: store.pageTitle })}>
        {#each [0, 1, 2, 3] as i (i)}<div class="min-w-0 min-h-[112px] rounded-[17px] border border-[var(--rule)] bg-surface p-[12px]" style="min-height:112px"></div>{/each}
      </section>
    {/if}
  </DashboardAppShell>
{/if}
