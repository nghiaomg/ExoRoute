import { pageAfterLogin, pageFromPath, pagePaths, isDocsPage, type DashboardPage, type DashboardPageRoute, type Page } from '../../lib/navigation';
import { dashboardPathFor, isApiKeyDetailRoute } from '../../lib/app-router';

export interface AuthBootstrapEffects {
  isChecking: () => boolean;
  setCurrentPage: (page: Page | DashboardPageRoute) => void;
  resetTransient: () => void;
  signedInDestination: () => DashboardPageRoute | null;
  navigateTo: (page: DashboardPageRoute, updatePath?: boolean) => void;
  redirectToLogin: (returnTo: DashboardPage) => void;
  hasAccessToken: () => boolean;
  currentPathname: () => string;
  currentSearch: () => string;
}

/**
 * Syncs the current page with `window.location` after the auth bootstrap:
 * docs pages render publicly, login redirects signed-in users onward, and
 * dashboard pages require an access token (otherwise redirect to login).
 */
export function syncWithLocation(effects: AuthBootstrapEffects): void {
  if (effects.isChecking()) return;
  const page = pageFromPath(effects.currentPathname());
  if (isDocsPage(page as Page)) {
    effects.setCurrentPage(page);
    effects.resetTransient();
    return;
  }
  if (page === 'login') {
    const destination = effects.signedInDestination();
    if (destination) {
      const destinationPath = dashboardPathFor(destination);
      if (effects.currentPathname() !== destinationPath) window.history.replaceState(null, '', destinationPath);
      effects.navigateTo(destination, false);
      return;
    }
    effects.setCurrentPage('login');
    effects.resetTransient();
    if (effects.currentPathname() !== pagePaths.login) {
      window.history.replaceState(null, '', `${pagePaths.login}${effects.currentSearch()}`);
    }
    return;
  }
  if (!effects.hasAccessToken()) {
    effects.redirectToLogin(isApiKeyDetailRoute(page) ? 'api-keys' : (page as DashboardPage));
    return;
  }
  if (effects.currentPathname() !== dashboardPathFor(page as DashboardPageRoute) || window.location.hash) {
    window.history.replaceState(null, '', dashboardPathFor(page as DashboardPageRoute));
  }
  effects.setCurrentPage(page);
  effects.resetTransient();
}

export function signedInDestinationFrom(search: string, hasToken: boolean, mustChangePassword: boolean): DashboardPageRoute | null {
  return hasToken && !mustChangePassword ? pageAfterLogin(search) : null;
}

import { createSessionRetryCountdown, restoreSessionOnce } from '../../lib/auth-flow';
import { keyPortalApi, type KeyPortalSession } from '../../lib/api/keyPortal';

export interface AuthInitEffects {
  setAuthBootstrap: (value: 'checking' | 'ready' | 'unavailable') => void;
  setSessionCheckStatus: (value: 'checking' | 'rate_limited' | 'unavailable' | null) => void;
  getSessionRetryAfterSeconds: () => number;
  setSessionRetryAfterSeconds: (value: number) => void;
  setMustChangePassword: (value: boolean) => void;
  setCurrentPassword: (value: string) => void;
  incrementAuthVersion: () => void;
  setKeyPortalSession: (value: KeyPortalSession | null, active: boolean) => void;
  syncWithLocation: () => void;
  currentPathname: () => string;
}

/** Runs the initial session restore (plus optional key-portal probe) once, applying outcomes through effects. Returns a retry function and a dispose function. */
export function startAuthBootstrap(effects: AuthInitEffects): { retry: (manual?: boolean) => Promise<void>; dispose: () => void } {
  let disposed = false;
  const countdown = createSessionRetryCountdown((seconds) => { effects.setSessionRetryAfterSeconds(seconds); });
  const initialize = async (manualRetry = false): Promise<void> => {
    if (manualRetry && effects.getSessionRetryAfterSeconds() > 0) return;
    if (manualRetry) effects.setSessionCheckStatus('checking'); else effects.setAuthBootstrap('checking');
    const outcome = await restoreSessionOnce();
    if (disposed) return;
    if (outcome.kind === 'unavailable') {
      effects.setAuthBootstrap('unavailable');
      effects.setSessionCheckStatus(outcome.checkStatus);
      countdown.start(outcome.retryAfterSeconds);
      effects.setMustChangePassword(false);
      effects.setCurrentPassword('');
      effects.syncWithLocation();
      return;
    }
    countdown.stop();
    effects.setSessionRetryAfterSeconds(0);
    effects.setSessionCheckStatus(null);
    effects.setMustChangePassword(outcome.mustChangePassword);
    effects.setCurrentPassword('');
    if (!outcome.authenticated) {
      try {
        const portalSession = await keyPortalApi.session();
        if (!disposed && portalSession) effects.setKeyPortalSession(portalSession, true);
      } catch {
        effects.setKeyPortalSession(null, false);
      }
    }
    effects.setAuthBootstrap('ready');
    if (outcome.authenticated && !outcome.mustChangePassword) effects.incrementAuthVersion();
    if (outcome.mustChangePassword && effects.currentPathname() !== pagePaths.login) {
      window.history.replaceState(null, '', pagePaths.login);
    }
    effects.syncWithLocation();
  };
  void initialize();
  return { retry: (manual?: boolean) => initialize(manual ?? false), dispose: () => { disposed = true; countdown.stop(); } };
}
