

import { isDocsPage, pagePaths, type DashboardPage, type DashboardPageRoute, type Page } from './lib/navigation/navigation';
import { pageTitle as registryPageTitle } from './app/feature-registry';
import { detailRoutePrefix } from './lib/navigation/app-router';

export function isDashboardPage(page: Page | DashboardPageRoute): page is DashboardPageRoute {
  return page !== 'login' && !isDocsPage(page as Page);
}

export function loginRedirectTarget(returnTo: DashboardPage): string {
  return pagePaths.login + '?next=' + encodeURIComponent(pagePaths[returnTo]);
}

export function pageTitleFor(currentPage: Page | DashboardPageRoute, mustChangePassword: boolean, translate: (key: string) => string): string {
  if (mustChangePassword && currentPage === "login") return translate("Set a new admin password");
  const prefix = detailRoutePrefix(currentPage);
  if (prefix === 'api-key-detail') return translate('Key details');
  if (prefix === 'provider-detail') return translate('Provider details');
  return translate(registryPageTitle(currentPage as DashboardPageRoute));
}

export function shouldPushPath(current: string, target: string): boolean {
  return current !== target;
}

export function loginReturnPage(page: DashboardPageRoute, isApiKeyDetail: boolean): DashboardPage {
  return isApiKeyDetail ? 'api-keys' : String(page).startsWith('provider-detail') ? 'providers' : (page as DashboardPage);
}
