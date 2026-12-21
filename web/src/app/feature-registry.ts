import type { DashboardPage, DashboardPageRoute } from '../lib/navigation';

import type { Component } from 'svelte';

export type FeatureLoader = () => Promise<{ default: Component<Record<string, unknown>> }>;

function asFeatureLoader(loader: () => Promise<unknown>): FeatureLoader {
  return loader as FeatureLoader;
}

interface PageEntry {
  route: DashboardPageRoute;
  title: string;
  loader: () => Promise<unknown>;
  shell: boolean;
}

const pageEntries: ReadonlyArray<PageEntry> = [
  { route: 'overview', title: 'Overview', loader: () => import('../features/overview/DashboardOverviewPage.svelte'), shell: true },
  { route: 'providers', title: 'Providers', loader: () => import('../features/providers/DashboardProvidersPage.svelte'), shell: true },
  { route: 'provider-detail', title: 'Provider details', loader: () => import('../features/providers/ProviderDetailRoutePage.svelte'), shell: true },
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

const DETAIL_PREFIXES = ['api-key-detail', 'provider-detail'] as const;

export function canonicalRoute(route: DashboardPageRoute): DashboardPageRoute {
  const text = String(route);
  const prefix = DETAIL_PREFIXES.find((item) => text === item || text.startsWith(`${item}:`) || text.startsWith(`${item}/`));
  return (prefix ?? route) as DashboardPageRoute;
}

const loadersByRoute = new Map<DashboardPageRoute, FeatureLoader>(
  pageEntries.map((entry) => [entry.route, asFeatureLoader(entry.loader)]),
);

export function pageTitle(route: DashboardPageRoute): string {
  const canonical = canonicalRoute(route);
  return pageEntries.find((entry) => entry.route === canonical)?.title ?? 'ExoRoute';
}

export function pageUsesShell(route: DashboardPageRoute): boolean {
  const canonical = canonicalRoute(route);
  return pageEntries.some((entry) => entry.route === canonical && entry.shell);
}

export function featureComponentLoader(page: DashboardPageRoute): FeatureLoader {
  const loader = loadersByRoute.get(canonicalRoute(page));
  if (!loader) throw new Error(`Unknown dashboard route: ${page}`);
  return loader;
}
