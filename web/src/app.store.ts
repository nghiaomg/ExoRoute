import type { Component } from 'svelte';
import { createEffect } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { authApi } from './lib/api/auth';
import { getAdminAccessToken, notifyAdminLogout, setAdminAccessToken, type AdminAccessResult, type AdminLoginResult } from './lib/api';
import { keyPortalApi, type KeyPortalSession } from './lib/api/keyPortal';
import { applyLocale, applyThemePreferenceAndStore, dashboardPathFor, defaultGatewayAddress, gatewayAddressFrom, isApiKeyDetailRoute, toggledTheme } from './lib/app-router';
import { syncWithLocation as syncLocationEffects, signedInDestinationFrom, startAuthBootstrap } from './features/auth/auth-bootstrap';
import { isDashboardPage, loginRedirectTarget, loginReturnPage, pageTitleFor, shouldPushPath } from './app.routing';
import { featureComponentLoader, pageUsesShell } from './app/feature-registry';
import { getStoredLocale, t, type Locale } from './lib/i18n';
import { storageGet, storageSet } from './lib/storage';
import { reloadPage } from './lib/browser';
import { currentPathname, currentSearch, pushPath, replacePath } from './lib/router';
import { isDocsPage, pageAfterLogin, pagePaths, type DashboardPage, type DashboardPageRoute, type DocsPage, type FeatureActionRequest, type Page } from './lib/navigation';
import type { Translate } from './lib/format';
import { applyThemePreference, getStoredThemePreference, isThemePreference, resolveTheme, themeScheme, type ThemeId, type ThemePreference } from './lib/theme';

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createAppStore() {
  const state = createMutable({
    locale: 'en' as Locale,
    density: (storageGet('exoroute-density') === 'compact' ? 'compact' : 'comfortable') as 'comfortable' | 'compact',
    themePreference: 'system' as ThemePreference,
    theme: 'light' as ThemeId,
    currentPage: 'login' as Page | DashboardPageRoute,
    authBootstrap: (typeof window === 'undefined' ? 'ready' : 'checking') as 'checking' | 'ready' | 'unavailable',
    sessionCheckStatus: null as 'checking' | 'rate_limited' | 'unavailable' | null,
    sessionRetryAfterSeconds: 0,
    retryAuthBootstrap: async () => {},
    mustChangePassword: false,
    keyPortalActive: false,
    keyPortalSession: null as KeyPortalSession | null,
    currentPassword: '',
    connectionState: 'idle' as ConnectionState,
    gatewayAddress: defaultGatewayAddress(),
    providerCount: 0,
    refreshKey: 0,
    nextActionId: 0,
    actionRequest: null as FeatureActionRequest | null,
    activeFeature: null as Component<Record<string, unknown>> | null,
    activeFeaturePage: null as DashboardPageRoute | null,
    activeFeatureRefreshKey: -1,
    featureLoadError: null as DashboardPageRoute | null,
    authVersion: 0,
    providerOAuthNotice: '',
    providerOAuthNoticeTone: 'info' as 'info' | 'success' | 'error',
  });

  if (typeof document !== 'undefined') document.documentElement.dataset.density = state.density;
  const storedThemePreference = typeof window !== 'undefined' ? getStoredThemePreference() : 'system';
  state.themePreference = storedThemePreference;
  state.theme = resolveTheme(storedThemePreference);
  const tr: Translate = (key, vars) => t(state.locale, key, vars);

  createEffect(() => {
    if (state.authBootstrap !== 'checking' && dashboardPage(state.currentPage) && (state.activeFeaturePage !== state.currentPage || state.activeFeatureRefreshKey !== state.refreshKey)) {
      state.activeFeaturePage = null;
      state.activeFeature = null;
      state.featureLoadError = null;
      state.activeFeatureRefreshKey = state.refreshKey;
      void loadFeatureComponent(state.currentPage as DashboardPageRoute);
    }
  });

  async function loadFeatureComponent(page: DashboardPageRoute): Promise<void> {
    const requestedPage = page;
    const requestedRefreshKey = state.refreshKey;
    try {
      const module = await featureComponentLoader(requestedPage)();
      if (state.currentPage !== requestedPage || state.refreshKey !== requestedRefreshKey) return;
      state.activeFeature = module.default as unknown as import('svelte').Component<Record<string, unknown>>;
      state.activeFeaturePage = requestedPage;
      state.activeFeatureRefreshKey = requestedRefreshKey;
    } catch {
      if (state.currentPage !== requestedPage || state.refreshKey !== requestedRefreshKey) return;
      state.activeFeature = null;
      state.activeFeaturePage = null;
      state.featureLoadError = requestedPage;
    }
  }

  function handleConnectionChange(next: ConnectionState): void { state.connectionState = next; }
  function handleProviderCountChange(count: number): void { state.providerCount = count; }

  function toggleTheme(): void { changeTheme(toggledTheme(state.theme)); }

  function changeTheme(next: ThemeId): void { changeThemePreference(next); }

  function changeThemePreference(next: ThemePreference): void {
    state.themePreference = next;
    state.theme = applyThemePreferenceAndStore(next);
  }

  function changeDensity(next: 'comfortable' | 'compact'): void {
    state.density = next;
    storageSet('exoroute-density', next);
    if (typeof document !== 'undefined') document.documentElement.dataset.density = next;
  }

  function changeLocale(nextLocale: Locale): void {
    state.locale = nextLocale;
    applyLocale(nextLocale);
  }

  function updateGatewayAddress(hostValue: unknown, portValue: unknown): void {
    state.gatewayAddress = gatewayAddressFrom(hostValue, portValue);
  }

  function dashboardPage(page: Page | DashboardPageRoute): page is DashboardPageRoute { return isDashboardPage(page); }

  function signedInDestination(): DashboardPageRoute | null {
    return signedInDestinationFrom(currentSearch(), Boolean(getAdminAccessToken()), state.mustChangePassword);
  }

  function redirectToLogin(returnTo: DashboardPage): void {
    state.currentPage = 'login';
    state.actionRequest = null;
    state.connectionState = 'idle';
    const target = loginRedirectTarget(returnTo);
    if (currentPathname() + currentSearch() !== target) replacePath(target);
  }

  function leaveDocs(): void {
    const destination = signedInDestination();
    if (destination) {
      navigateTo(destination);
      return;
    }
    state.currentPage = 'login';
    pushPath(pagePaths.login);
  }

  function navigateToDocs(page: DocsPage): void {
    const path = pagePaths[page];
    if (shouldPushPath(currentPathname(), path)) pushPath(path);
    state.currentPage = page;
    state.actionRequest = null;
    state.connectionState = 'idle';
  }

  function navigateTo(page: DashboardPageRoute, updatePath = true): void {
    if (!getAdminAccessToken()) {
      redirectToLogin(loginReturnPage(page, isApiKeyDetailRoute(page)));
      return;
    }
    const path = dashboardPathFor(page);
    if (updatePath && currentPathname() !== path) pushPath(path);
    state.currentPage = page;
    state.actionRequest = null;
    state.connectionState = 'idle';
  }

  function requestCreate(page: DashboardPage): void {
    if (!getAdminAccessToken()) {
      redirectToLogin(page);
      return;
    }
    const path = pagePaths[page];
    if (shouldPushPath(currentPathname(), path)) pushPath(path);
    state.currentPage = page;
    state.connectionState = 'idle';
    state.actionRequest = { id: ++state.nextActionId, page };
  }

  function refreshCurrentPage(): void { state.actionRequest = null; state.connectionState = 'idle'; state.refreshKey += 1; }

  function reloadDashboard(): void { reloadPage(); }

  function dismissOAuthNotice(): void { state.providerOAuthNotice = ''; }

  function onLogin(result: AdminLoginResult, enteredPassword: string): void {
    setAdminAccessToken(result.access_token, result.access_expires_in_seconds);
    if (result.must_change_password) {
      state.mustChangePassword = true;
      state.currentPassword = enteredPassword;
      state.currentPage = 'login';
      if (currentPathname() !== pagePaths.login) replacePath(pagePaths.login);
      return;
    }
    state.mustChangePassword = false;
    state.currentPassword = '';
    state.authVersion += 1;
    navigateTo(pageAfterLogin(currentSearch()));
  }

  function onKeyPortalLogin(session: KeyPortalSession): void { state.keyPortalSession = session; state.keyPortalActive = true; state.currentPage = 'login'; }

  async function signOutOfKeyPortal(): Promise<void> {
    try {
      await keyPortalApi.logout();
    } catch {
    }
    state.keyPortalActive = false;
    state.keyPortalSession = null;
  }

  function onPasswordChanged(result: AdminAccessResult): void {
    setAdminAccessToken(result.access_token, result.access_expires_in_seconds);
    state.mustChangePassword = false;
    state.currentPassword = '';
    state.authVersion += 1;
    navigateTo(pageAfterLogin(currentSearch()));
  }

  function handleAuthenticationReset(): void {
    notifyAdminLogout();
    state.mustChangePassword = false;
    state.currentPassword = '';
    redirectToLogin('settings');
  }

  async function signOut(): Promise<void> {
    await authApi.adminLogout();
    state.mustChangePassword = false;
    state.currentPassword = '';
    redirectToLogin('overview');
  }

  function mount(): () => void {
    state.locale = applyLocale(getStoredLocale());
    state.themePreference = getStoredThemePreference();
    state.theme = applyThemePreference(state.themePreference);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = (e: MediaQueryListEvent): void => {
      if (state.themePreference === 'system') {
        state.theme = applyThemePreference('system', e.matches ? 'dark' : 'light');
      }
    };
    const handleThemeStorage = (e: StorageEvent): void => {
      if (e.key !== 'exoroute.theme' && e.key !== null) return;
      state.themePreference = isThemePreference(e.newValue) ? e.newValue : 'system';
      state.theme = applyThemePreference(state.themePreference);
    };
    mediaQuery.addEventListener('change', handleSystemThemeChange);
    window.addEventListener('storage', handleThemeStorage);

    const syncWithLocation = (): void => {
      syncLocationEffects({
        isChecking: () => state.authBootstrap === 'checking',
        setCurrentPage: (page) => { state.currentPage = page; },
        resetTransient: () => { state.actionRequest = null; state.connectionState = 'idle'; },
        signedInDestination: () => signedInDestinationFrom(currentSearch(), Boolean(getAdminAccessToken()), state.mustChangePassword),
        navigateTo: (page, updatePath) => navigateTo(page, updatePath),
        redirectToLogin: (page) => redirectToLogin(page),
        hasAccessToken: () => Boolean(getAdminAccessToken()),
        currentPathname: () => currentPathname(),
        currentSearch: () => currentSearch(),
      });
    };

    const handleAuthRequired = (): void => {
      setAdminAccessToken('');
      state.mustChangePassword = false;
      state.currentPassword = '';
      if (dashboardPage(state.currentPage)) redirectToLogin(isApiKeyDetailRoute(state.currentPage) ? 'api-keys' : (state.currentPage as DashboardPage));
      else state.currentPage = 'login';
    };

    const handlePasswordChangeRequired = (): void => {
      state.mustChangePassword = true;
      state.currentPassword = '';
      if (dashboardPage(state.currentPage)) redirectToLogin(isApiKeyDetailRoute(state.currentPage) ? 'api-keys' : (state.currentPage as DashboardPage));
      else state.currentPage = 'login';
    };

    window.addEventListener('popstate', syncWithLocation);
    window.addEventListener('exoroute:auth-required', handleAuthRequired);
    window.addEventListener('exoroute:password-change-required', handlePasswordChangeRequired);
    const bootstrap = startAuthBootstrap({
      setAuthBootstrap: (value) => { state.authBootstrap = value; },
      setSessionCheckStatus: (value) => { state.sessionCheckStatus = value; },
      getSessionRetryAfterSeconds: () => state.sessionRetryAfterSeconds,
      setSessionRetryAfterSeconds: (value) => { state.sessionRetryAfterSeconds = value; },
      setMustChangePassword: (value) => { state.mustChangePassword = value; },
      setCurrentPassword: (value) => { state.currentPassword = value; },
      incrementAuthVersion: () => { state.authVersion += 1; },
      setKeyPortalSession: (session, active) => { state.keyPortalSession = session; state.keyPortalActive = active; },
      syncWithLocation,
      currentPathname: () => currentPathname(),
    });
    state.retryAuthBootstrap = () => bootstrap.retry(true);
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
    get preferences() { return { locale: state.locale, theme: state.theme, themePreference: state.themePreference, density: state.density, scheme: themeScheme(state.theme), setLocale: changeLocale, toggleTheme, setTheme: changeTheme, setThemePreference: changeThemePreference, setDensity: changeDensity }; },
    get gateway() { return { state: state.connectionState, address: state.gatewayAddress }; },
    get pageTitle() { return pageTitleFor(state.currentPage, state.mustChangePassword, (key) => tr(key)); },
    get useDashboardShell() { return dashboardPage(state.currentPage) && pageUsesShell(state.currentPage as DashboardPageRoute); },
    get locale() { return state.locale; },
    set locale(value: typeof state.locale) { state.locale = value; },
    get density() { return state.density; },
    set density(value: typeof state.density) { state.density = value; },
    get themePreference() { return state.themePreference; },
    set themePreference(value: typeof state.themePreference) { state.themePreference = value; },
    get theme() { return state.theme; },
    set theme(value: typeof state.theme) { state.theme = value; },
    get currentPage() { return state.currentPage; },
    set currentPage(value: typeof state.currentPage) { state.currentPage = value; },
    get authBootstrap() { return state.authBootstrap; },
    set authBootstrap(value: typeof state.authBootstrap) { state.authBootstrap = value; },
    get sessionCheckStatus() { return state.sessionCheckStatus; },
    set sessionCheckStatus(value: typeof state.sessionCheckStatus) { state.sessionCheckStatus = value; },
    get sessionRetryAfterSeconds() { return state.sessionRetryAfterSeconds; },
    set sessionRetryAfterSeconds(value: typeof state.sessionRetryAfterSeconds) { state.sessionRetryAfterSeconds = value; },
    get retryAuthBootstrap() { return state.retryAuthBootstrap; },
    set retryAuthBootstrap(value: typeof state.retryAuthBootstrap) { state.retryAuthBootstrap = value; },
    get mustChangePassword() { return state.mustChangePassword; },
    set mustChangePassword(value: typeof state.mustChangePassword) { state.mustChangePassword = value; },
    get keyPortalActive() { return state.keyPortalActive; },
    set keyPortalActive(value: typeof state.keyPortalActive) { state.keyPortalActive = value; },
    get keyPortalSession() { return state.keyPortalSession; },
    set keyPortalSession(value: typeof state.keyPortalSession) { state.keyPortalSession = value; },
    get currentPassword() { return state.currentPassword; },
    set currentPassword(value: typeof state.currentPassword) { state.currentPassword = value; },
    get connectionState() { return state.connectionState; },
    set connectionState(value: typeof state.connectionState) { state.connectionState = value; },
    get gatewayAddress() { return state.gatewayAddress; },
    set gatewayAddress(value: typeof state.gatewayAddress) { state.gatewayAddress = value; },
    get providerCount() { return state.providerCount; },
    set providerCount(value: typeof state.providerCount) { state.providerCount = value; },
    get refreshKey() { return state.refreshKey; },
    set refreshKey(value: typeof state.refreshKey) { state.refreshKey = value; },
    get nextActionId() { return state.nextActionId; },
    set nextActionId(value: typeof state.nextActionId) { state.nextActionId = value; },
    get actionRequest() { return state.actionRequest; },
    set actionRequest(value: typeof state.actionRequest) { state.actionRequest = value; },
    get activeFeature() { return state.activeFeature; },
    set activeFeature(value: typeof state.activeFeature) { state.activeFeature = value; },
    get activeFeaturePage() { return state.activeFeaturePage; },
    set activeFeaturePage(value: typeof state.activeFeaturePage) { state.activeFeaturePage = value; },
    get activeFeatureRefreshKey() { return state.activeFeatureRefreshKey; },
    set activeFeatureRefreshKey(value: typeof state.activeFeatureRefreshKey) { state.activeFeatureRefreshKey = value; },
    get featureLoadError() { return state.featureLoadError; },
    set featureLoadError(value: typeof state.featureLoadError) { state.featureLoadError = value; },
    get authVersion() { return state.authVersion; },
    set authVersion(value: typeof state.authVersion) { state.authVersion = value; },
    get providerOAuthNotice() { return state.providerOAuthNotice; },
    set providerOAuthNotice(value: typeof state.providerOAuthNotice) { state.providerOAuthNotice = value; },
    get providerOAuthNoticeTone() { return state.providerOAuthNoticeTone; },
    set providerOAuthNoticeTone(value: typeof state.providerOAuthNoticeTone) { state.providerOAuthNoticeTone = value; },
  };
}

export type AppStore = ReturnType<typeof createAppStore>;
