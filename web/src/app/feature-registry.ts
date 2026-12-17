import type { DashboardPage, DashboardPageRoute } from '../lib/navigation';

import type { Component } from 'svelte';

// Page props are declared per feature component (each Props interface in
// features/*) and passed explicitly per route in App.svelte; there is no
// shared superset interface to drift. The loader contract below is the
// single erased boundary the app store loads through.

export type FeatureLoader = () => Promise<{ default: Component<Record<string, unknown>> }>;

/** Casts a lazy page module to the registry loader contract at this single boundary. */
function asFeatureLoader(loader: () => Promise<unknown>): FeatureLoader {
  return loader as FeatureLoader;
}

interface PageEntry {
  route: DashboardPageRoute;
  title: string;
  loader: () => Promise<unknown>;
  shell: boolean;
}

/**
 * Single declaration table for dashboard pages. Keep every loader a literal
 * dynamic import so the bundler can still emit one chunk per page.
 * `api-key-detail` (and its parameterized variants) share the api-keys shell.
 */
const pageEntries: ReadonlyArray<PageEntry> = [
  { route: 'overview', title: 'Overview', loader: () => import('../features/overview/DashboardOverviewPage.svelte'), shell: true },
  { route: 'providers', title: 'Providers', loader: () => import('../features/providers/DashboardProvidersPage.svelte'), shell: true },
  { route: 'combos', title: 'Combos', loader: () => import('../features/combos/DashboardCombosPage.svelte'), shell: true },
  { route: 'proxies', title: 'Proxies', loader: () => import('../features/proxies/DashboardProxiesPage.svelte'), shell: true },
  { route: 'quota', title: 'Quota', loader: () => import('../features/quota/DashboardQuotaPage.svelte'), shell: true },
  { route: 'requests', title: 'Requests', loader: () => import('../features/requests/DashboardRequestsPage.svelte'), shell: true },
  { route: 'api-keys', title: 'Gateway API keys', loader: () => import('../features/api-keys/DashboardApiKeysPage.svelte'), shell: true },
  { route: 'api-key-detail', title: 'Key details', loader: () => import('../features/api-keys/DashboardApiKeysPage.svelte'), shell: true },
  { route: 'settings', title: 'Settings', loader: () => import('../features/settings/DashboardSettingsPage.svelte'), shell: true },
  { route: 'chat', title: 'Chat', loader: () => import('../features/chat/DashboardChatPage.svelte'), shell: true },
  { route: 'help', title: 'Help Center', loader: () => import('../features/help/DashboardHelpPage.svelte'), shell: true },
];

const API_KEY_DETAIL_PREFIX = 'api-key-detail';

/** Canonical route key: parameterized detail routes (`api-key-detail:<id>`, legacy `api-key-detail/<id>`) collapse to `api-key-detail`. */
export function canonicalRoute(route: DashboardPageRoute): DashboardPageRoute {
  return route.startsWith(API_KEY_DETAIL_PREFIX) ? 'api-key-detail' : route;
}

const loadersByRoute = new Map<DashboardPageRoute, FeatureLoader>(
  pageEntries.map((entry) => [entry.route, asFeatureLoader(entry.loader)]),
);

/** Title for a dashboard route; parameterized detail routes use the detail title. */
export function pageTitle(route: DashboardPageRoute): string {
  const canonical = canonicalRoute(route);
  return pageEntries.find((entry) => entry.route === canonical)?.title ?? 'ExoRoute';
}

/** Whether a route renders inside the dashboard shell. */
export function pageUsesShell(route: DashboardPageRoute): boolean {
  const canonical = canonicalRoute(route);
  return pageEntries.some((entry) => entry.route === canonical && entry.shell);
}

/** Lazy loader for one dashboard page's feature bundle. Throws for unknown routes instead of silently substituting another page. */
export function featureComponentLoader(page: DashboardPageRoute): FeatureLoader {
  const loader = loadersByRoute.get(canonicalRoute(page));
  if (!loader) throw new Error(`Unknown dashboard route: ${page}`);
  return loader;
}
