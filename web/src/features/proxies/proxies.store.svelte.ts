import { proxyApi } from '../../lib/api/proxies';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { Provider } from '../../lib/types';
import type { GatewayProxy, ProxyEndpoint, ProxyProviderOption } from '../../lib/types/proxies';
import { blankProxy, normalizeProxyDraft } from './proxy.state';

export function createProxiesStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  let generation = 0;
  let proxies = $state<GatewayProxy[]>([]);
    const enabledCount = $derived(proxies.filter((proxy) => proxy.enabled).length);
    const endpointCount = $derived(proxies.reduce((total, proxy) => total + proxy.endpoints.length, 0));
    const providerCount = $derived(proxies.reduce((total, proxy) => total + proxy.provider_count, 0));
    let options = $state<ProxyProviderOption[]>([]);
    let optionsError = $state('');
    let optionsQuery = $state('');
    let optionsLoading = $state(false);
    let optionsLoaded = $state(false);
    let loading = $state(true);
    let saving = $state(false);
    let error = $state('');
    let query = $state('');
    let statusFilter = $state('all');
    let optionCursor = $state<string | null>(null);
    let editDialog = $state(false);
    let deleteDialog = $state(false);
    let draft = $state<Omit<GatewayProxy, 'id' | 'created_at' | 'updated_at' | 'provider_count'>>(blankProxy());
    let editingId = $state<string | null>(null);
    let deleting = $state<GatewayProxy | null>(null);
    let deleteBusy = $state(false);
    let checkingId = $state<string | null>(null);

    const filtered = $derived.by(() => {
      const q = query.trim().toLowerCase();
      return proxies.filter((proxy) =>
        (statusFilter === 'all' || (statusFilter === 'enabled' ? proxy.enabled : !proxy.enabled)) && (!q || proxy.name.toLowerCase().includes(q)
          || proxy.endpoints.some((endpoint) => `${endpoint.url ?? ''} ${endpoint.ref_proxy_id ?? ''} ${endpoint.label ?? ''}`.toLowerCase().includes(q))),
      );
    });

    async function load(): Promise<void> {
      loading = true;
      error = '';
      try {
        proxies = await proxyApi.proxies();
      } catch (cause) {
        error = localizedError(cause, 'Could not load proxies.', tr);
        loading = false;
        return;
      }
      try {
        await loadMoreProxyOptions('');
      } finally {
        loading = false;
      }
    }

    async function loadMoreProxyOptions(search = ''): Promise<void> {
      optionsLoading = true;
      try {
        const page = await proxyApi.proxyOptions({ q: search || undefined, cursor: search ? undefined : (optionCursor ?? undefined) });
        options = search
          ? page.proxies
          : [...options, ...page.proxies.filter((item) => !options.some((existing) => existing.id === item.id))];
        optionCursor = page.next_cursor ?? null;
        optionsQuery = search;
        optionsError = '';
        optionsLoaded = true;
      } catch (cause) {
        optionsError = localizedError(cause, 'Could not load proxy options.', tr);
      } finally {
        optionsLoading = false;
      }
    }

    function openCreate(): void {
      editingId = null;
      draft = blankProxy();
      editDialog = true;
    }

    function openEdit(proxy: GatewayProxy): void {
      editingId = proxy.id;
      draft = {
        name: proxy.name,
        strategy: proxy.strategy,
        enabled: proxy.enabled,
        endpoints: proxy.endpoints.map((endpoint) => ({ ...endpoint, secret: null })),
      };
      editDialog = true;
    }

    function addEndpoint(): void {
      if (draft.endpoints.length >= 64) return;
      draft.endpoints = [...draft.endpoints, { endpoint_id: crypto.randomUUID(), url: '', priority: draft.endpoints.length, enabled: true }];
    }

    function removeEndpoint(index: number): void {
      draft.endpoints = draft.endpoints.filter((_, current) => current !== index)
        .map((endpoint, priority) => ({ ...endpoint, priority }));
    }

    function moveEndpoint(index: number, direction: -1 | 1): void {
      const next = index + direction;
      if (next < 0 || next >= draft.endpoints.length) return;
      const endpoints = [...draft.endpoints];
      [endpoints[index], endpoints[next]] = [endpoints[next], endpoints[index]];
      draft.endpoints = endpoints.map((endpoint, priority) => ({ ...endpoint, priority }));
    }

    async function save(): Promise<void> {
      if (saving) return;
      const name = draft.name.trim();
      if (!name) { showDashboardToast(translate('Proxy name is required.')); return; }
      const endpoints = draft.endpoints.map((endpoint, priority) => ({ ...normalizeProxyDraft(endpoint), priority }));
      const hasInvalid = endpoints.some((endpoint) => !endpoint.ref_proxy_id && !endpoint.url);
      if (!endpoints.length || hasInvalid) {
        showDashboardToast(translate('Add at least one proxy URL or embedded proxy.'));
        return;
      }
      saving = true;
      try {
        const payload = { ...draft, name, endpoints };
        if (editingId) await proxyApi.updateProxy(editingId, payload);
        else await proxyApi.createProxy(payload);
        editDialog = false;
        await load();
        showDashboardToast(translate('Proxy saved.'));
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not save proxy.', tr));
      } finally {
        saving = false;
      }
    }

    function askDelete(proxy: GatewayProxy): void { deleting = proxy; deleteDialog = true; }

    function cancelDelete(): void { deleteDialog = false; deleting = null; }

    async function confirmDelete(): Promise<void> {
      if (!deleting || deleteBusy) return;
      deleteBusy = true;
      try {
        await proxyApi.deleteProxy(deleting.id);
        deleteDialog = false;
        deleting = null;
        await load();
        showDashboardToast(translate('Proxy deleted.'));
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not delete proxy.', tr));
      } finally {
        deleteBusy = false;
      }
    }

    async function runCheck(proxy: GatewayProxy): Promise<void> {
      if (checkingId !== null) return;
      checkingId = proxy.id;
      try {
        const response = await proxyApi.checkProxy(proxy.id);
        proxies = proxies.map((item) => item.id === proxy.id
          ? { ...item, last_check: { checked_at: response.checked_at, live_count: response.live_count, die_count: response.die_count } }
          : item);
      } catch (cause) {
        showDashboardToast(localizedError(cause, 'Could not check proxy.', tr));
      } finally {
        checkingId = null;
      }
    }

    async function onBulkImported(created: number): Promise<void> {
      await load();
      showDashboardToast(translate('Created {count} proxies.', { count: created }));
    }

  function mount() { void load(); return () => dispose(); }
  function dispose() { generation += 1; }
  return { mount, dispose, load, loadMoreProxyOptions, openCreate, openEdit, askDelete, cancelDelete, confirmDelete, runCheck, onBulkImported, addEndpoint, removeEndpoint, moveEndpoint, save, blankProxy, normalizeProxyDraft, get proxies() { return proxies; }, set proxies(value: typeof proxies) { proxies = value; }, get options() { return options; }, set options(value: typeof options) { options = value; }, get optionsError() { return optionsError; }, set optionsError(value: typeof optionsError) { optionsError = value; }, get optionsQuery() { return optionsQuery; }, set optionsQuery(value: typeof optionsQuery) { optionsQuery = value; }, get optionsLoading() { return optionsLoading; }, set optionsLoading(value: typeof optionsLoading) { optionsLoading = value; }, get optionsLoaded() { return optionsLoaded; }, set optionsLoaded(value: typeof optionsLoaded) { optionsLoaded = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get saving() { return saving; }, set saving(value: typeof saving) { saving = value; }, get error() { return error; }, set error(value: typeof error) { error = value; }, get query() { return query; }, set query(value: typeof query) { query = value; }, get statusFilter() { return statusFilter; }, set statusFilter(value: typeof statusFilter) { statusFilter = value; }, get optionCursor() { return optionCursor; }, set optionCursor(value: typeof optionCursor) { optionCursor = value; }, get editDialog() { return editDialog; }, set editDialog(value: typeof editDialog) { editDialog = value; }, get deleteDialog() { return deleteDialog; }, set deleteDialog(value: typeof deleteDialog) { deleteDialog = value; }, get draft() { return draft; }, set draft(value: typeof draft) { draft = value; }, get editingId() { return editingId; }, set editingId(value: typeof editingId) { editingId = value; }, get deleting() { return deleting; }, set deleting(value: typeof deleting) { deleting = value; }, get deleteBusy() { return deleteBusy; }, set deleteBusy(value: typeof deleteBusy) { deleteBusy = value; }, get checkingId() { return checkingId; }, set checkingId(value: typeof checkingId) { checkingId = value; }, get enabledCount() { return enabledCount; }, get endpointCount() { return endpointCount; }, get providerCount() { return providerCount; }, get filtered() { return filtered; } };
}

export type ProxiesStore = ReturnType<typeof createProxiesStore>;
