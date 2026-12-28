import { Match, Show, Switch, createEffect, onMount } from 'solid-js';
import type { Component } from 'svelte';
import DashboardAppShellSolid from './components/layout/DashboardAppShellSolid';
import LegacySvelteHost from './components/legacy/LegacySvelteHost';
import LoginPageSolid from './features/auth/LoginPageSolid';
import ProviderOAuthCallbackFlow from './features/providers/ProviderOAuthCallbackFlow.svelte';
import DocsRoute from './features/docs/DocsRoute.svelte';
import KeyPortalPage from './features/key-portal/KeyPortalPage.svelte';
import NotFoundPage from './components/layout/NotFoundPage.svelte';
import { createAppStore } from './app.store';
import { detailSection, isApiKeyDetailRoute, isProviderDetailRoute } from './lib/app-router';
import { isDocsPage, type DashboardPage, type Page } from './lib/navigation';
import { themeScheme } from './lib/theme';

const asLegacyComponent = (component: unknown) => component as Component<Record<string, unknown>>;

export default function AppSolid() {
  const store = createAppStore();

  onMount(() => {
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]') ?? document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'description' }));
    description.content = store.tr('ExoRoute gateway administration');
    let referrer = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!referrer) {
      referrer = document.createElement('meta');
      referrer.name = 'referrer';
      document.head.appendChild(referrer);
    }
    referrer.content = 'no-referrer';
    return store.mount();
  });
  createEffect(() => { document.title = `${store.pageTitle} · ExoRoute`; });

  const docsPage = () => isDocsPage(store.currentPage as Page);
  const featureProps = () => {
    const common = { tr: store.tr, locale: store.locale };
    if (store.currentPage === 'overview') return { ...common, onNavigate: store.navigateTo, onConnectionChange: store.handleConnectionChange, onProviderCountChange: store.handleProviderCountChange, onGatewayAddressChange: store.updateGatewayAddress };
    if (store.currentPage === 'providers') return { ...common, onConnectionChange: store.handleConnectionChange, onProviderCountChange: store.handleProviderCountChange, onNavigate: store.navigateTo };
    if (isProviderDetailRoute(store.currentPage)) return { ...common, page: store.currentPage, onNavigate: store.navigateTo };
    if (store.currentPage === 'combos') return { ...common, actionRequest: store.actionRequest, onNavigate: store.navigateTo, onConnectionChange: store.handleConnectionChange };
    if (store.currentPage === 'proxies') return common;
    if (store.currentPage === 'quota' || store.currentPage === 'requests') return { ...common, onConnectionChange: store.handleConnectionChange };
    if (store.currentPage === 'settings') return { ...common, theme: store.theme, themePreference: store.themePreference, density: store.preferences.density, onThemeChange: store.changeTheme, onThemePreferenceChange: store.changeThemePreference, onLocaleChange: store.changeLocale, onDensityChange: store.changeDensity, onNavigate: store.navigateTo, onAuthenticationReset: store.handleAuthenticationReset };
    if (store.currentPage === 'api-keys' || isApiKeyDetailRoute(store.currentPage)) return { ...common, page: store.currentPage, onNavigate: store.navigateTo };
    if (store.currentPage === 'help') return { ...common, onNavigate: store.navigateTo };
    if (store.currentPage === 'chat') return { tr: store.tr, onConnectionChange: store.handleConnectionChange };
    return common;
  };

  const docsProps = () => ({
    page: store.currentPage as Extract<Page, `docs${string}`>,
    locale: store.locale,
    preferences: store.preferences,
    providerCount: store.providerCount,
    gatewayAddress: store.gateway.address,
    onNavigate: (target: Page) => {
      if (isDocsPage(target)) store.navigateToDocs(target);
      else if (store.dashboardPage(target)) store.navigateTo(target);
    },
    onExitDocs: store.leaveDocs,
  });

  return (
    <>
      <LegacySvelteHost
        component={asLegacyComponent(ProviderOAuthCallbackFlow)}
        componentProps={{
          tr: store.tr,
          mustChangePassword: store.mustChangePassword,
          authVersion: store.authVersion,
          notice: store.providerOAuthNotice,
          noticeTone: store.providerOAuthNoticeTone,
          onNoticeChange: (notice: string) => { store.providerOAuthNotice = notice; },
          onNoticeToneChange: (tone: 'info' | 'success' | 'error') => { store.providerOAuthNoticeTone = tone; },
          onNavigate: store.navigateTo,
          onRefresh: store.refreshCurrentPage,
        }}
      />

      <Switch>
        <Match when={store.authBootstrap === 'checking'}>
          <main class="auth-bootstrap session-check-screen" role="status"><section class="session-check-card"><span class="auth-bootstrap-spinner"></span><p>{store.tr('Checking admin session…')}</p></section></main>
        </Match>
        <Match when={docsPage()}>
          <LegacySvelteHost component={asLegacyComponent(DocsRoute)} componentProps={docsProps()} />
        </Match>
        <Match when={store.keyPortalActive && store.keyPortalSession}>
          <LegacySvelteHost component={asLegacyComponent(KeyPortalPage)} componentProps={{ tr: store.tr, locale: store.locale, session: store.keyPortalSession, onSignOut: store.signOutOfKeyPortal }} />
        </Match>
        <Match when={store.currentPage === 'login'}>
          <LoginPageSolid
            tr={store.tr}
            preferences={store.preferences}
            session={{ mustChangePassword: store.mustChangePassword, currentPassword: store.currentPassword, sessionCheckStatus: store.authBootstrap === 'unavailable' ? store.sessionCheckStatus : null, sessionRetryAfterSeconds: store.sessionRetryAfterSeconds }}
            actions={{ onLogin: store.onLogin, onPasswordChanged: store.onPasswordChanged, onKeyPortalLogin: store.onKeyPortalLogin, onRetrySessionCheck: store.retryAuthBootstrap }}
          />
        </Match>
        <Match when={store.currentPage === 'not-found'}>
          <LegacySvelteHost component={asLegacyComponent(NotFoundPage)} componentProps={{ tr: store.tr, onNavigate: (target: DashboardPage) => store.navigateTo(target), onDocs: () => store.navigateToDocs('docs') }} />
        </Match>
        <Match when={store.useDashboardShell}>
          <DashboardAppShellSolid
            shell={{ page: detailSection(store.currentPage), providerCount: store.providerCount, gatewayAddress: store.gateway.address, theme: themeScheme(store.theme), tr: store.tr, locale: store.locale }}
            actions={{ onLocaleChange: store.changeLocale, onNavigate: (target: string) => store.navigateTo(target as DashboardPage), onSignOut: store.signOut, onThemeToggle: store.toggleTheme }}
          >
            <Show when={store.providerOAuthNotice}>
              <div class={`provider-oauth-callback-banner ${store.providerOAuthNoticeTone === 'success' ? 'success' : ''} ${store.providerOAuthNoticeTone === 'error' ? 'error' : ''}`} role={store.providerOAuthNoticeTone === 'error' ? 'alert' : 'status'}>
                <span>{store.providerOAuthNotice}</span>
                <button class="icon-button" type="button" aria-label={store.tr('Dismiss notification')} onclick={store.dismissOAuthNotice}>×</button>
              </div>
            </Show>
            <Show when={store.activeFeature && store.activeFeaturePage === store.currentPage && store.activeFeatureRefreshKey === store.refreshKey}>
              <LegacySvelteHost component={store.activeFeature} componentProps={featureProps()} />
            </Show>
            <Show when={store.featureLoadError === store.currentPage}>
              <section class="panel surface" role="alert">
                <div class="card-head"><h2>{store.tr('Could not load this page.')}</h2></div>
                <p class="card-sub">{store.tr('Check the server, then try again.')}</p>
                <div class="modal-actions" style={{ 'padding-top': '10px' }}>
                  <button class="page-action primary" type="button" onclick={store.refreshCurrentPage}>{store.tr('Retry')}</button>
                  <button class="page-action" type="button" onclick={store.reloadDashboard}>{store.tr('Reload page')}</button>
                </div>
              </section>
            </Show>
            <Show when={store.useDashboardShell && !store.activeFeature && store.featureLoadError !== store.currentPage}>
              <section class="grid-4 min-w-0" role="status" aria-label={store.tr('Loading {page}…', { page: store.pageTitle })}>
                {[0, 1, 2, 3].map((index) => <div class="card stats-card skeleton min-w-0" style={{ 'min-height': '112px' }} aria-hidden="true" data-skeleton={index} />)}
              </section>
            </Show>
          </DashboardAppShellSolid>
        </Match>
      </Switch>
    </>
  );
}
