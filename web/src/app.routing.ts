//! Pure routing predicates for the root app store. Moved out of
//! app.store.svelte.ts; reactive navigation state stays in the store.

import { isDocsPage, pagePaths, type DashboardPage, type DashboardPageRoute, type Page } from './lib/navigation';
import { pageTitle as registryPageTitle } from './lib/feature-registry';
import { isApiKeyDetailRoute } from './lib/app-router';

export function isDashboardPage(page: Page | DashboardPageRoute): page is DashboardPageRoute {
  return page !== 'login' && !isDocsPage(page as Page);
}

export function loginRedirectTarget(returnTo: DashboardPage): string {
  return pagePaths.login + '?next=' + encodeURIComponent(pagePaths[returnTo]);
}

export function pageTitleFor(currentPage: Page | DashboardPageRoute, mustChangePassword: boolean, translate: (key: string) => string): string {
  if (mustChangePassword && currentPage === "login") return translate("Set a new admin password");
  if (isApiKeyDetailRoute(currentPage)) return translate("Key details");
  return translate(registryPageTitle(currentPage as DashboardPageRoute));
}

export function shouldPushPath(current: string, target: string): boolean {
  return current !== target;
}

export function loginReturnPage(page: DashboardPageRoute, isApiKeyDetail: boolean): DashboardPage {
  return isApiKeyDetail ? "api-keys" : (page as DashboardPage);
}
