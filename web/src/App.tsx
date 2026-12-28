import { Match, Show, Switch, createEffect, onMount } from 'solid-js';
import type { Component as SolidComponent } from 'solid-js';
import type { Component as SvelteComponent } from 'svelte';
import { Dynamic } from 'solid-js/web';
import type { Component } from 'svelte';
import DashboardAppShellSolid from './components/layout/DashboardAppShell';
import LegacySvelteHost from './components/legacy/LegacySvelteHost';
import NotFoundPageSolid from './components/layout/NotFoundPage';
import LoginPageSolid from './features/auth/LoginPage';
import ProviderOAuthCallbackFlowSolid from './features/providers/ProviderOAuthCallbackFlow';
import DocsRouteSolid from './features/docs/DocsRoute';
import KeyPortalPageSolid from './features/key-portal/KeyPortalPage';
import type { DashboardQuotaPageSolidProps } from './features/quota/DashboardQuotaPage';
import type { DashboardHelpPageSolidProps } from './features/help/DashboardHelpPage';
import type { DashboardProxiesPageSolidProps } from './features/proxies/DashboardProxiesPage';
import type { DashboardOverviewPageSolidProps } from './features/overview/DashboardOverviewPage';
import type { DashboardCombosPageSolidProps } from './features/combos/DashboardCombosPage';
import type { DashboardProvidersPageSolidProps } from './features/providers/DashboardProvidersPage';
import type { ProviderDetailRoutePageSolidProps } from './features/providers/ProviderDetailRoutePage';
import type { DashboardRequestsPageProps } from './features/requests/DashboardRequestsPage';
import type { DashboardChatPageProps } from './features/chat/DashboardChatPage';
import type { DashboardApiKeysPageProps } from './features/api-keys/DashboardApiKeysPage';
import type { DashboardSettingsPageProps } from './features/settings/DashboardSettingsPage';
import { createAppStore } from './app.store';
import { detailSection, isApiKeyDetailRoute, isProviderDetailRoute } from './lib/app-router';
import { isDocsPage, type DashboardPage, type Page } from './lib/navigation';
import { themeScheme } from './lib/theme';

const asLegacyComponent = (component: unknown) => component as SvelteComponent<Record<string, unknown>>;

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
      <ProviderOAuthCallbackFlowSolid
        tr={store.tr}
        mustChangePassword={store.mustChangePassword}
        authVersion={store.authVersion}
        notice={store.providerOAuthNotice}
        noticeTone={store.providerOAuthNoticeTone}
        onNoticeChange={(notice) => { store.providerOAuthNotice = notice; }}
        onNoticeToneChange={(tone) => { store.providerOAuthNoticeTone = tone; }}
        onNavigate={store.navigateTo}
        onRefresh={store.refreshCurrentPage}
      />

      <Switch>
        <Match when={store.authBootstrap === 'checking'}>
          <main class="auth-bootstrap session-check-screen" role="status"><section class="session-check-card"><span class="auth-bootstrap-spinner"></span><p>{store.tr('Checking admin session…')}</p></section></main>
        </Match>
        <Match when={docsPage()}>
          <DocsRouteSolid {...docsProps()} />
        </Match>
        <Match when={store.keyPortalActive && store.keyPortalSession}>
          <KeyPortalPageSolid tr={store.tr} locale={store.locale} session={store.keyPortalSession!} onSignOut={store.signOutOfKeyPortal} />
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
          <NotFoundPageSolid tr={store.tr} onNavigate={(target: DashboardPage) => store.navigateTo(target)} onDocs={() => store.navigateToDocs('docs')} />
        </Match>
        <Match when={store.useDashboardShell}>
          <DashboardAppShellSolid
            shell={{ page: detailSection(store.currentPage), providerCount: store.providerCount, gatewayAddress: store.gateway.address, theme: themeScheme(store.theme), tr: store.tr, locale: store.locale }}
            actions={{ onLocaleChange: store.changeLocale, onNavigate: (target: string) => store.navigateTo(target as DashboardPage), onSignOut: store.signOut, onThemeToggle: store.toggleTheme }}
          >
            <Show when={store.currentPage === 'quota' && store.activeFeaturePage === 'quota' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardQuotaPageSolidProps>} tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange} />}
            </Show>
            <Show when={store.currentPage === 'help' && store.activeFeaturePage === 'help' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardHelpPageSolidProps>} tr={store.tr} locale={store.locale} onNavigate={(target) => store.navigateTo(target)} />}
            </Show>
            <Show when={store.currentPage === 'proxies' && store.activeFeaturePage === 'proxies' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardProxiesPageSolidProps>} tr={store.tr} />}
            </Show>
            <Show when={store.currentPage === 'overview' && store.activeFeaturePage === 'overview' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardOverviewPageSolidProps>} tr={store.tr} locale={store.locale} onNavigate={(target) => store.navigateTo(target)} onConnectionChange={store.handleConnectionChange} onProviderCountChange={store.handleProviderCountChange} onGatewayAddressChange={store.updateGatewayAddress} />}
            </Show>
            <Show when={store.currentPage === 'providers' && store.activeFeaturePage === 'providers' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardProvidersPageSolidProps>} tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange} onProviderCountChange={store.handleProviderCountChange} onNavigate={(target) => store.navigateTo(target)} />}
            </Show>
            <Show when={isProviderDetailRoute(store.currentPage) && store.activeFeaturePage === store.currentPage && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<ProviderDetailRoutePageSolidProps>} tr={store.tr} locale={store.locale} page={store.currentPage as ProviderDetailRoutePageSolidProps['page']} onNavigate={(target) => store.navigateTo(target)} />}
            </Show>
            <Show when={store.currentPage === 'combos' && store.activeFeaturePage === 'combos' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardCombosPageSolidProps>} tr={store.tr} locale={store.locale} actionRequest={store.actionRequest} onNavigate={(target) => store.navigateTo(target)} onConnectionChange={store.handleConnectionChange} />}
            </Show>
            <Show when={store.currentPage === 'requests' && store.activeFeaturePage === 'requests' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardRequestsPageProps>} tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange} />}
            </Show>
            <Show when={store.currentPage === 'chat' && store.activeFeaturePage === 'chat' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardChatPageProps>} tr={store.tr} locale={store.locale} onConnectionChange={store.handleConnectionChange} />}
            </Show>
            <Show when={(store.currentPage === 'api-keys' || isApiKeyDetailRoute(store.currentPage)) && store.activeFeaturePage === store.currentPage && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardApiKeysPageProps>} tr={store.tr} locale={store.locale} page={store.currentPage as DashboardApiKeysPageProps['page']} onNavigate={(target) => store.navigateTo(target)} />}
            </Show>
            <Show when={store.currentPage === 'settings' && store.activeFeaturePage === 'settings' && store.activeFeatureRefreshKey === store.refreshKey ? store.activeFeature : null}>
              {(component) => <Dynamic component={component() as unknown as SolidComponent<DashboardSettingsPageProps>} tr={store.tr} locale={store.locale} theme={store.theme} themePreference={store.themePreference} density={store.preferences.density} onThemeChange={store.changeTheme} onThemePreferenceChange={store.changeThemePreference} onLocaleChange={store.changeLocale} onDensityChange={store.changeDensity} onNavigate={store.navigateTo} onAuthenticationReset={store.handleAuthenticationReset} />}
            </Show>
            <Show when={store.providerOAuthNotice}>
              <div class={`provider-oauth-callback-banner ${store.providerOAuthNoticeTone === 'success' ? 'success' : ''} ${store.providerOAuthNoticeTone === 'error' ? 'error' : ''}`} role={store.providerOAuthNoticeTone === 'error' ? 'alert' : 'status'}>
                <span>{store.providerOAuthNotice}</span>
                <button class="icon-button" type="button" aria-label={store.tr('Dismiss notification')} onclick={store.dismissOAuthNotice}>×</button>
              </div>
            </Show>
            <Show when={store.currentPage !== 'quota' && store.currentPage !== 'help' && store.currentPage !== 'proxies' && store.currentPage !== 'overview' && store.currentPage !== 'providers' && !isProviderDetailRoute(store.currentPage) && store.currentPage !== 'combos' && store.currentPage !== 'requests' && store.currentPage !== 'chat' && store.currentPage !== 'api-keys' && !isApiKeyDetailRoute(store.currentPage) && store.currentPage !== 'settings' && store.activeFeature && store.activeFeaturePage === store.currentPage && store.activeFeatureRefreshKey === store.refreshKey}>
              <LegacySvelteHost component={asLegacyComponent(store.activeFeature)} componentProps={featureProps()} />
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
