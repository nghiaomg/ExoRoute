export type DashboardPage = 'overview' | 'providers' | 'provider-detail' | 'combos' | 'proxies' | 'quota' | 'requests' | 'api-keys' | 'api-key-detail' | 'settings' | 'chat' | 'help';
export type DashboardPageRoute = DashboardPage | `api-key-detail:${string}` | `provider-detail:${string}`;
export type DocsPage = 'docs' | 'docs-overview' | 'docs-quickstart' | 'docs-integrations' | 'docs-reference';
export type Page = 'login' | 'not-found' | DashboardPage | DocsPage;
export interface FeatureActionRequest { id: number; page: DashboardPage }

type RouteKind = 'login' | 'dashboard' | 'docs' | 'other';
interface RouteDeclaration { page: Page; path: string; kind: RouteKind }

const ROUTES: ReadonlyArray<RouteDeclaration> = [
  { page: 'login', path: '/login', kind: 'login' },
  { page: 'overview', path: '/overview', kind: 'dashboard' },
  { page: 'providers', path: '/providers', kind: 'dashboard' },
  { page: 'provider-detail', path: '/providers/:id', kind: 'dashboard' },
  { page: 'combos', path: '/combos', kind: 'dashboard' },
  { page: 'proxies', path: '/proxies', kind: 'dashboard' },
  { page: 'quota', path: '/quota', kind: 'dashboard' },
  { page: 'requests', path: '/requests', kind: 'dashboard' },
  { page: 'api-keys', path: '/api-keys', kind: 'dashboard' },
  { page: 'api-key-detail', path: '/api-keys/:id', kind: 'dashboard' },
  { page: 'settings', path: '/settings', kind: 'dashboard' },
  { page: 'chat', path: '/chat', kind: 'dashboard' },
  { page: 'help', path: '/help', kind: 'dashboard' },
  { page: 'docs', path: '/docs', kind: 'docs' },
  { page: 'docs-overview', path: '/docs/overview', kind: 'docs' },
  { page: 'docs-quickstart', path: '/docs/quickstart', kind: 'docs' },
  { page: 'docs-integrations', path: '/docs/integrations', kind: 'docs' },
  { page: 'docs-reference', path: '/docs/reference', kind: 'docs' },
  { page: 'not-found', path: '/404', kind: 'other' },
];

export const pagePaths: Record<Page, string> = Object.fromEntries(ROUTES.map((r) => [r.page, r.path])) as Record<Page, string>;
export const docsPages: ReadonlyArray<DocsPage> = ROUTES.filter((r) => r.kind === 'docs').map((r) => r.page) as DocsPage[];
export const dashboardPages: ReadonlyArray<DashboardPage> = ROUTES.filter((r) => r.kind === 'dashboard').map((r) => r.page) as DashboardPage[];

const LEGACY_PATH_ALIASES: Readonly<Record<string, Page>> = {
  '/routes': 'combos',
  '/docs/api-reference': 'docs-reference',
};

const DETAIL_PATHS: ReadonlyArray<{ base: string; route: 'api-key-detail' | 'provider-detail' }> = [
  { base: pagePaths['api-keys'], route: 'api-key-detail' },
  { base: pagePaths.providers, route: 'provider-detail' },
];

export function isDocsPage(page: Page): page is DocsPage {
  return docsPages.includes(page as DocsPage);
}

export function pageFromPath(pathname: string): Page | DashboardPageRoute {
  const normalizedPath = pathname === '/' ? pagePaths.overview : pathname.replace(/\/+$/, '');
  const alias = LEGACY_PATH_ALIASES[normalizedPath];
  if (alias) return alias;
  for (const { base, route } of DETAIL_PATHS) {
    const id = normalizedPath.startsWith(`${base}/`) ? normalizedPath.slice(base.length + 1) : null;
    if (id && !id.includes('/')) return `${route}:${id}`;
  }
  return ROUTES.find((r) => r.path === normalizedPath)?.page ?? 'not-found';
}

export function pageAfterLogin(search: string): DashboardPageRoute {
  const nextPath = new URLSearchParams(search).get('next');
  if (!nextPath || !nextPath.startsWith('/') || nextPath.startsWith('//')) return 'overview';
  const resolved = pageFromPath(nextPath);
  return dashboardPages.includes(resolved as DashboardPage) || resolved.startsWith('api-key-detail:') || resolved.startsWith('provider-detail:') ? (resolved as DashboardPageRoute) : 'overview';
}
