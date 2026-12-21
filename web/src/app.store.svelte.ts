import type { ComponentType } from 'svelte';
import { authApi } from './lib/api/auth';
import { getAdminAccessToken, notifyAdminLogout, setAdminAccessToken, type AdminAccessResult, type AdminLoginResult } from './lib/api';
import { keyPortalApi, type KeyPortalSession } from './lib/api/keyPortal';
import { applyLocale, applyThemePreferenceAndStore, dashboardPathFor, defaultGatewayAddress, gatewayAddressFrom, isApiKeyDetailRoute, toggledTheme } from './lib/app-router';
import { syncWithLocation as syncLocationEffects, signedInDestinationFrom, startAuthBootstrap } from './features/auth/auth-bootstrap';
import { isDashboardPage, loginRedirectTarget, loginReturnPage, pageTitleFor, shouldPushPath } from './app.routing';
import { featureComponentLoader, pageTitle as registryPageTitle, pageUsesShell } from './app/feature-registry';
import { getStoredLocale, t, type Locale } from './lib/i18n';
import { storageGet, storageSet } from './lib/storage';
import { reloadPage } from './lib/browser';
import { currentPathname, currentSearch, pushPath, replacePath } from './lib/router';
import { isDocsPage, pageAfterLogin, pagePaths, type DashboardPage, type DashboardPageRoute, type DocsPage, type FeatureActionRequest, type Page } from './lib/navigation';
import type { Translate } from './lib/format';
import { applyThemePreference, getStoredThemePreference, isThemePreference, resolveTheme, themeScheme, type ThemeId, type ThemePreference } from './lib/theme';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createAppStore() {
  let locale = $state<Locale>('en');
  let density = $state<'comfortable' | 'compact'>(storageGet('exoroute-density') === 'compact' ? 'compact' : 'comfortable');
  if (typeof document !== 'undefined') document.documentElement.dataset.density = density;
  let themePreference = $state<ThemePreference>('system');
  let theme = $state<ThemeId>('light');
  const storedThemePreference = typeof window !== 'undefined' ? getStoredThemePreference() : 'system';
  themePreference = storedThemePreference;
  theme = resolveTheme(storedThemePreference);
  let currentPage = $state<Page | DashboardPageRoute>('login');
  let authBootstrap = $state<'checking' | 'ready' | 'unavailable'>(typeof window === 'undefined' ? 'ready' : 'checking');
  let sessionCheckStatus = $state<'checking' | 'rate_limited' | 'unavailable' | null>(null);
  let sessionRetryAfterSeconds = $state(0);
  let retryAuthBootstrap = $state<() => Promise<void>>(async () => {});
  let mustChangePassword = $state(false);
  let keyPortalActive = $state(false);
  let keyPortalSession = $state<KeyPortalSession | null>(null);
  let currentPassword = $state('');
  let connectionState = $state<ConnectionState>('idle');
  let gatewayAddress = $state(defaultGatewayAddress());
  let providerCount = $state(0);
  let refreshKey = $state(0);
  let nextActionId = $state(0);
  let actionRequest = $state<FeatureActionRequest | null>(null);
  let activeFeature = $state<import('svelte').Component<Record<string, unknown>> | null>(null);
  let activeFeaturePage = $state<DashboardPageRoute | null>(null);
  let activeFeatureRefreshKey = $state(-1);
  let featureLoadError = $state<DashboardPageRoute | null>(null);
  let authVersion = $state(0);
  let providerOAuthNotice = $state('');
  let providerOAuthNoticeTone = $state<'info' | 'success' | 'error'>('info');

  const tr: Translate = $derived((key: string, vars?: Record<string, string | number>) => t(locale, key, vars));
  const preferences = $derived({ locale, theme, themePreference, density, scheme: themeScheme(theme), setLocale: changeLocale, toggleTheme, setTheme: changeTheme, setThemePreference: changeThemePreference, setDensity: changeDensity });
  const gateway = $derived({ state: connectionState, address: gatewayAddress });
  const pageTitle = $derived(pageTitleFor(currentPage, mustChangePassword, (key) => tr(key)));
  const useDashboardShell = $derived(dashboardPage(currentPage) && pageUsesShell(currentPage as DashboardPageRoute));

  $effect(() => {
    if (authBootstrap !== 'checking' && dashboardPage(currentPage) && (activeFeaturePage !== currentPage || activeFeatureRefreshKey !== refreshKey)) {
      activeFeaturePage = null;
      activeFeature = null;
      featureLoadError = null;
      activeFeatureRefreshKey = refreshKey;
      void loadFeatureComponent(currentPage as DashboardPageRoute);
    }
  });

  async function loadFeatureComponent(page: DashboardPageRoute): Promise<void> {
    const requestedPage = page;
    const requestedRefreshKey = refreshKey;
    try {
      const module = await featureComponentLoader(requestedPage)();
      if (currentPage !== requestedPage || refreshKey !== requestedRefreshKey) return;
      activeFeature = module.default as unknown as import('svelte').Component<Record<string, unknown>>;
      activeFeaturePage = requestedPage;
      activeFeatureRefreshKey = requestedRefreshKey;
    } catch {
      if (currentPage !== requestedPage || refreshKey !== requestedRefreshKey) return;
      activeFeature = null;
      activeFeaturePage = null;
      featureLoadError = requestedPage;
    }
  }

  function handleConnectionChange(state: ConnectionState): void { connectionState = state; }
  function handleProviderCountChange(count: number): void { providerCount = count; }

  function toggleTheme(): void { changeTheme(toggledTheme(theme)); }

  function changeTheme(next: ThemeId): void { changeThemePreference(next); }

  function changeThemePreference(next: ThemePreference): void {
    themePreference = next;
    theme = applyThemePreferenceAndStore(next);
  }

  function changeDensity(next: 'comfortable' | 'compact'): void {
    density = next;
    storageSet('exoroute-density', next);
    if (typeof document !== 'undefined') document.documentElement.dataset.density = next;
  }

  function changeLocale(nextLocale: Locale): void {
    locale = nextLocale;
    applyLocale(nextLocale);
  }

  function updateGatewayAddress(hostValue: unknown, portValue: unknown): void {
    gatewayAddress = gatewayAddressFrom(hostValue, portValue);
  }

  function dashboardPage(page: Page | DashboardPageRoute): page is DashboardPageRoute { return isDashboardPage(page); }

  function signedInDestination(): DashboardPageRoute | null {
    return signedInDestinationFrom(currentSearch(), Boolean(getAdminAccessToken()), mustChangePassword);
  }

  function redirectToLogin(returnTo: DashboardPage): void {
    currentPage = 'login';
    actionRequest = null;
    connectionState = 'idle';
    const target = loginRedirectTarget(returnTo);
    if (currentPathname() + currentSearch() !== target) replacePath(target);
  }

  function leaveDocs(): void {
    const destination = signedInDestination();
    if (destination) {
      navigateTo(destination);
      return;
    }
    currentPage = 'login';
    pushPath(pagePaths.login);
  }

  function navigateToDocs(page: DocsPage): void {
    const path = pagePaths[page];
    if (shouldPushPath(currentPathname(), path)) pushPath(path);
    currentPage = page;
    actionRequest = null;
    connectionState = 'idle';
  }

  function navigateTo(page: DashboardPageRoute, updatePath = true): void {
    if (!getAdminAccessToken()) {
      redirectToLogin(loginReturnPage(page, isApiKeyDetailRoute(page)));
      return;
    }
    const path = dashboardPathFor(page);
    if (updatePath && currentPathname() !== path) pushPath(path);
    currentPage = page;
    actionRequest = null;
    connectionState = 'idle';
  }

  function requestCreate(page: DashboardPage): void {
    if (!getAdminAccessToken()) {
      redirectToLogin(page);
      return;
    }
    const path = pagePaths[page];
    if (shouldPushPath(currentPathname(), path)) pushPath(path);
    currentPage = page;
    connectionState = 'idle';
    actionRequest = { id: ++nextActionId, page };
  }

  function refreshCurrentPage(): void { actionRequest = null; connectionState = 'idle'; refreshKey += 1; }

  function reloadDashboard(): void { reloadPage(); }

  function dismissOAuthNotice(): void { providerOAuthNotice = ''; }

  function onLogin(result: AdminLoginResult, enteredPassword: string): void {
    setAdminAccessToken(result.access_token, result.access_expires_in_seconds);
    if (result.must_change_password) {
      mustChangePassword = true;
      currentPassword = enteredPassword;
      currentPage = 'login';
      if (currentPathname() !== pagePaths.login) replacePath(pagePaths.login);
      return;
    }
    mustChangePassword = false;
    currentPassword = '';
    authVersion += 1;
    navigateTo(pageAfterLogin(currentSearch()));
  }

  function onKeyPortalLogin(session: KeyPortalSession): void { keyPortalSession = session; keyPortalActive = true; currentPage = 'login'; }

  async function signOutOfKeyPortal(): Promise<void> {
    try {
      await keyPortalApi.logout();
    } catch {
    }
    keyPortalActive = false;
    keyPortalSession = null;
  }

  function onPasswordChanged(result: AdminAccessResult): void {
    setAdminAccessToken(result.access_token, result.access_expires_in_seconds);
    mustChangePassword = false;
    currentPassword = '';
    authVersion += 1;
    navigateTo(pageAfterLogin(currentSearch()));
  }

  function handleAuthenticationReset(): void {
    notifyAdminLogout();
    mustChangePassword = false;
    currentPassword = '';
    redirectToLogin('settings');
  }

  async function signOut(): Promise<void> {
    await authApi.adminLogout();
    mustChangePassword = false;
    currentPassword = '';
    redirectToLogin('overview');
  }

  function mount(): () => void {
    locale = applyLocale(getStoredLocale());
    themePreference = getStoredThemePreference();
    theme = applyThemePreference(themePreference);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = (e: MediaQueryListEvent): void => {
      if (themePreference === 'system') {
        theme = applyThemePreference('system', e.matches ? 'dark' : 'light');
      }
    };
    const handleThemeStorage = (e: StorageEvent): void => {
      if (e.key !== 'exoroute.theme' && e.key !== null) return;
      themePreference = isThemePreference(e.newValue) ? e.newValue : 'system';
      theme = applyThemePreference(themePreference);
    };
    mediaQuery.addEventListener('change', handleSystemThemeChange);
    window.addEventListener('storage', handleThemeStorage);

    const syncWithLocation = (): void => {
      syncLocationEffects({
        isChecking: () => authBootstrap === 'checking',
        setCurrentPage: (page) => { currentPage = page; },
        resetTransient: () => { actionRequest = null; connectionState = 'idle'; },
        signedInDestination: () => signedInDestinationFrom(currentSearch(), Boolean(getAdminAccessToken()), mustChangePassword),
        navigateTo: (page, updatePath) => navigateTo(page, updatePath),
        redirectToLogin: (page) => redirectToLogin(page),
        hasAccessToken: () => Boolean(getAdminAccessToken()),
        currentPathname: () => currentPathname(),
        currentSearch: () => currentSearch(),
      });
    };

    const handleAuthRequired = (): void => {
      setAdminAccessToken('');
      mustChangePassword = false;
      currentPassword = '';
      if (dashboardPage(currentPage)) redirectToLogin(isApiKeyDetailRoute(currentPage) ? 'api-keys' : (currentPage as DashboardPage));
      else currentPage = 'login';
    };

    const handlePasswordChangeRequired = (): void => {
      mustChangePassword = true;
      currentPassword = '';
      if (dashboardPage(currentPage)) redirectToLogin(isApiKeyDetailRoute(currentPage) ? 'api-keys' : (currentPage as DashboardPage));
      else currentPage = 'login';
    };

    window.addEventListener('popstate', syncWithLocation);
    window.addEventListener('exoroute:auth-required', handleAuthRequired);
    window.addEventListener('exoroute:password-change-required', handlePasswordChangeRequired);
    const bootstrap = startAuthBootstrap({
      setAuthBootstrap: (value) => { authBootstrap = value; },
      setSessionCheckStatus: (value) => { sessionCheckStatus = value; },
      getSessionRetryAfterSeconds: () => sessionRetryAfterSeconds,
      setSessionRetryAfterSeconds: (value) => { sessionRetryAfterSeconds = value; },
      setMustChangePassword: (value) => { mustChangePassword = value; },
      setCurrentPassword: (value) => { currentPassword = value; },
      incrementAuthVersion: () => { authVersion += 1; },
      setKeyPortalSession: (session, active) => { keyPortalSession = session; keyPortalActive = active; },
      syncWithLocation,
      currentPathname: () => currentPathname(),
    });
    retryAuthBootstrap = () => bootstrap.retry(true);
    return () => {
      bootstrap.dispose();
      mediaQuery.removeEventListener('change', handleSystemThemeChange);
      window.removeEventListener('storage', handleThemeStorage);
      window.removeEventListener('popstate', syncWithLocation);
      window.removeEventListener('exoroute:auth-required', handleAuthRequired);
      window.removeEventListener('exoroute:password-change-required', handlePasswordChangeRequired);
    };
  }

  return {
    mount,
    dismissOAuthNotice,
    handleConnectionChange,
    handleProviderCountChange,
    handleAuthenticationReset,
    leaveDocs,
    navigateTo,
    navigateToDocs,
    onKeyPortalLogin,
    onLogin,
    onPasswordChanged,
    refreshCurrentPage,
    reloadDashboard,
    requestCreate,
    signOut,
    signOutOfKeyPortal,
    updateGatewayAddress,
    changeLocale,
    changeTheme,
    changeThemePreference,
    changeDensity,
    toggleTheme,
    dashboardPage,
    signedInDestination,
    redirectToLogin,
    tr,
    get preferences() { return preferences; },
    get gateway() { return gateway; },
    get pageTitle() { return pageTitle; },
    get useDashboardShell() { return useDashboardShell; },
    get locale() { return locale; }, set locale(value: typeof locale) { locale = value; },
    get themePreference() { return themePreference; }, set themePreference(value: typeof themePreference) { themePreference = value; },
    get theme() { return theme; }, set theme(value: typeof theme) { theme = value; },
    get currentPage() { return currentPage; }, set currentPage(value: typeof currentPage) { currentPage = value; },
    get authBootstrap() { return authBootstrap; }, set authBootstrap(value: typeof authBootstrap) { authBootstrap = value; },
    get sessionCheckStatus() { return sessionCheckStatus; }, set sessionCheckStatus(value: typeof sessionCheckStatus) { sessionCheckStatus = value; },
    get sessionRetryAfterSeconds() { return sessionRetryAfterSeconds; }, set sessionRetryAfterSeconds(value: typeof sessionRetryAfterSeconds) { sessionRetryAfterSeconds = value; },
    get retryAuthBootstrap() { return retryAuthBootstrap; }, set retryAuthBootstrap(value: typeof retryAuthBootstrap) { retryAuthBootstrap = value; },
    get mustChangePassword() { return mustChangePassword; }, set mustChangePassword(value: typeof mustChangePassword) { mustChangePassword = value; },
    get keyPortalActive() { return keyPortalActive; }, set keyPortalActive(value: typeof keyPortalActive) { keyPortalActive = value; },
    get keyPortalSession() { return keyPortalSession; }, set keyPortalSession(value: typeof keyPortalSession) { keyPortalSession = value; },
    get currentPassword() { return currentPassword; }, set currentPassword(value: typeof currentPassword) { currentPassword = value; },
    get connectionState() { return connectionState; }, set connectionState(value: typeof connectionState) { connectionState = value; },
    get gatewayAddress() { return gatewayAddress; }, set gatewayAddress(value: typeof gatewayAddress) { gatewayAddress = value; },
    get providerCount() { return providerCount; }, set providerCount(value: typeof providerCount) { providerCount = value; },
    get refreshKey() { return refreshKey; }, set refreshKey(value: typeof refreshKey) { refreshKey = value; },
    get actionRequest() { return actionRequest; }, set actionRequest(value: typeof actionRequest) { actionRequest = value; },
    get activeFeature() { return activeFeature; }, set activeFeature(value: typeof activeFeature) { activeFeature = value; },
    get activeFeaturePage() { return activeFeaturePage; }, set activeFeaturePage(value: typeof activeFeaturePage) { activeFeaturePage = value; },
    get activeFeatureRefreshKey() { return activeFeatureRefreshKey; }, set activeFeatureRefreshKey(value: typeof activeFeatureRefreshKey) { activeFeatureRefreshKey = value; },
    get featureLoadError() { return featureLoadError; }, set featureLoadError(value: typeof featureLoadError) { featureLoadError = value; },
    get authVersion() { return authVersion; }, set authVersion(value: typeof authVersion) { authVersion = value; },
    get providerOAuthNotice() { return providerOAuthNotice; }, set providerOAuthNotice(value: typeof providerOAuthNotice) { providerOAuthNotice = value; },
    get providerOAuthNoticeTone() { return providerOAuthNoticeTone; }, set providerOAuthNoticeTone(value: typeof providerOAuthNoticeTone) { providerOAuthNoticeTone = value; },
  };
}

export type AppStore = ReturnType<typeof createAppStore>;
