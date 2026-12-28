import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { proxyApi } from '../../lib/api/proxies';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayProxy, ProxyEndpoint, ProxyProviderOption } from '../../lib/types/proxies';
import { blankProxy, normalizeProxyDraft } from './proxy.state';

type ProxyDraft = Omit<GatewayProxy, 'id' | 'created_at' | 'updated_at' | 'provider_count'>;

export function createProxiesStore(getTr: () => Translate) {
  const tr: Translate = (key, vars) => getTr()(key, vars);
  const state = createMutable({
    proxies: [] as GatewayProxy[],
    options: [] as ProxyProviderOption[],
    optionsError: '',
    optionsQuery: '',
    optionsLoading: false,
    optionsLoaded: false,
    loading: true,
    saving: false,
    error: '',
    query: '',
    statusFilter: 'all',
    optionCursor: null as string | null,
    editDialog: false,
    deleteDialog: false,
    draft: blankProxy(),
    editingId: null as string | null,
    deleting: null as GatewayProxy | null,
    deleteBusy: false,
    checkingId: null as string | null,
  });
  let active = true;

  const enabledCount = createMemo(() => state.proxies.filter((proxy) => proxy.enabled).length);
  const endpointCount = createMemo(() => state.proxies.reduce((total, proxy) => total + proxy.endpoints.length, 0));
  const providerCount = createMemo(() => state.proxies.reduce((total, proxy) => total + proxy.provider_count, 0));
  const filtered = createMemo(() => {
    const query = state.query.trim().toLowerCase();
    return state.proxies.filter((proxy) =>
      (state.statusFilter === 'all' || (state.statusFilter === 'enabled' ? proxy.enabled : !proxy.enabled)) &&
      (!query || proxy.name.toLowerCase().includes(query) || proxy.endpoints.some((endpoint) =>
        `${endpoint.url ?? ''} ${endpoint.ref_proxy_id ?? ''} ${endpoint.label ?? ''}`.toLowerCase().includes(query))),
    );
  });

  async function load(): Promise<void> {
    state.loading = true;
    state.error = '';
    try {
      state.proxies = await proxyApi.proxies();
    } catch (cause) {
      if (active) state.error = localizedError(cause, 'Could not load proxies.', tr);
      state.loading = false;
      return;
    }
    try {
      await loadMoreProxyOptions('');
    } finally {
      state.loading = false;
    }
  }

  async function loadMoreProxyOptions(search = ''): Promise<void> {
    state.optionsLoading = true;
    try {
      const page = await proxyApi.proxyOptions({ q: search || undefined, cursor: search ? undefined : (state.optionCursor ?? undefined) });
      if (!active) return;
      state.options = search
        ? page.proxies
        : [...state.options, ...page.proxies.filter((item) => !state.options.some((existing) => existing.id === item.id))];
      state.optionCursor = page.next_cursor ?? null;
      state.optionsQuery = search;
      state.optionsError = '';
      state.optionsLoaded = true;
    } catch (cause) {
      if (active) state.optionsError = localizedError(cause, 'Could not load proxy options.', tr);
    } finally {
      state.optionsLoading = false;
    }
  }

  function openCreate(): void {
    state.editingId = null;
    state.draft = blankProxy();
    state.editDialog = true;
  }

  function openEdit(proxy: GatewayProxy): void {
    state.editingId = proxy.id;
    state.draft = {
      name: proxy.name,
      strategy: proxy.strategy,
      enabled: proxy.enabled,
      endpoints: proxy.endpoints.map((endpoint) => ({ ...endpoint, secret: null })),
    };
    state.editDialog = true;
  }

  function addEndpoint(): void {
    if (state.draft.endpoints.length >= 64) return;
    state.draft.endpoints = [...state.draft.endpoints, { endpoint_id: crypto.randomUUID(), url: '', priority: state.draft.endpoints.length, enabled: true }];
  }

  function removeEndpoint(index: number): void {
    state.draft.endpoints = state.draft.endpoints.filter((_, current) => current !== index)
      .map((endpoint, priority) => ({ ...endpoint, priority }));
  }

  function moveEndpoint(index: number, direction: -1 | 1): void {
    const next = index + direction;
    if (next < 0 || next >= state.draft.endpoints.length) return;
    const endpoints = [...state.draft.endpoints];
    [endpoints[index], endpoints[next]] = [endpoints[next], endpoints[index]];
    state.draft.endpoints = endpoints.map((endpoint, priority) => ({ ...endpoint, priority }));
  }

  async function save(): Promise<void> {
    if (state.saving) return;
    const name = state.draft.name.trim();
    if (!name) { showDashboardToast(tr('Proxy name is required.')); return; }
    const endpoints = state.draft.endpoints.map((endpoint, priority) => ({ ...normalizeProxyDraft(endpoint), priority }));
    if (!endpoints.length || endpoints.some((endpoint) => !endpoint.ref_proxy_id && !endpoint.url)) {
      showDashboardToast(tr('Add at least one proxy URL or embedded proxy.'));
      return;
    }
    state.saving = true;
    try {
      const payload: ProxyDraft = { ...state.draft, name, endpoints };
      if (state.editingId) await proxyApi.updateProxy(state.editingId, payload);
      else await proxyApi.createProxy(payload);
      state.editDialog = false;
      await load();
      showDashboardToast(tr('Proxy saved.'));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not save proxy.', tr));
    } finally {
      state.saving = false;
    }
  }

  function askDelete(proxy: GatewayProxy): void { state.deleting = proxy; state.deleteDialog = true; }
  function cancelDelete(): void { state.deleteDialog = false; state.deleting = null; }

  async function confirmDelete(): Promise<void> {
    if (!state.deleting || state.deleteBusy) return;
    state.deleteBusy = true;
    try {
      await proxyApi.deleteProxy(state.deleting.id);
      state.deleteDialog = false;
      state.deleting = null;
      await load();
      showDashboardToast(tr('Proxy deleted.'));
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not delete proxy.', tr));
    } finally {
      state.deleteBusy = false;
    }
  }

  async function runCheck(proxy: GatewayProxy): Promise<void> {
    if (state.checkingId !== null) return;
    state.checkingId = proxy.id;
    try {
      const response = await proxyApi.checkProxy(proxy.id);
      state.proxies = state.proxies.map((item) => item.id === proxy.id
        ? { ...item, last_check: { checked_at: response.checked_at, live_count: response.live_count, die_count: response.die_count } }
        : item);
    } catch (cause) {
      showDashboardToast(localizedError(cause, 'Could not check proxy.', tr));
    } finally {
      state.checkingId = null;
    }
  }

  async function onBulkImported(created: number): Promise<void> {
    await load();
    showDashboardToast(tr('Created {count} proxies.', { count: created }));
  }

  function dispose(): void { active = false; }
  function mount() { active = true; void load(); return dispose; }

  return {
    mount, dispose, load, loadMoreProxyOptions, openCreate, openEdit, askDelete, cancelDelete, confirmDelete,
    runCheck, onBulkImported, addEndpoint, removeEndpoint, moveEndpoint, save, blankProxy, normalizeProxyDraft,
    get proxies() { return state.proxies; }, get options() { return state.options; },
    get optionsError() { return state.optionsError; }, get optionsQuery() { return state.optionsQuery; },
    get optionsLoading() { return state.optionsLoading; }, get optionsLoaded() { return state.optionsLoaded; },
    get loading() { return state.loading; }, get saving() { return state.saving; }, get error() { return state.error; },
    get query() { return state.query; }, set query(value: string) { state.query = value; },
    get statusFilter() { return state.statusFilter; }, set statusFilter(value: string) { state.statusFilter = value; },
    get optionCursor() { return state.optionCursor; }, get editDialog() { return state.editDialog; }, set editDialog(value: boolean) { state.editDialog = value; },
    get deleteDialog() { return state.deleteDialog; }, set deleteDialog(value: boolean) { state.deleteDialog = value; },
    get draft() { return state.draft; }, set draft(value: ProxyDraft) { state.draft = value; },
    get editingId() { return state.editingId; }, get deleting() { return state.deleting; },
    get deleteBusy() { return state.deleteBusy; }, get checkingId() { return state.checkingId; },
    get enabledCount() { return enabledCount(); }, get endpointCount() { return endpointCount(); },
    get providerCount() { return providerCount(); }, get filtered() { return filtered(); },
  };
}

export type ProxiesStore = ReturnType<typeof createProxiesStore>;
