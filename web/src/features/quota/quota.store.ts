import { createMemo } from 'solid-js';
import { createMutable } from 'solid-js/store';
import { providerApi, quotaApi } from '../../lib/api';
import { showDashboardErrorToast, showDashboardToast } from '../../lib/ui/dashboard-ui';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { createQuotaPresenter } from './quota.presenter';
import { historySeries, type QuotaHistorySeries } from './quota.history';
import type { Provider, ProviderUsageAccount, ProviderUsageQuota } from '../../lib/types';

export interface AccountQuotaView {
  account: ProviderUsageAccount;
  quotas: ProviderUsageQuota[];
  maxUsed: number | null;
  needsAttention: boolean;
}

export interface ProviderQuotaView {
  provider: Provider;
  accounts: ProviderUsageAccount[];
  quotas: ProviderUsageQuota[];
  plan: string;
  maxUsed: number | null;
  hasData: boolean;
  usageIncomplete: boolean;
  error: string;
  accountViews: AccountQuotaView[];
  attentionCount: number;
  expanded: boolean;
  keysLoaded: boolean;
  loadMoreBusy: boolean;
  nextCursor?: string | null;
}

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createQuotaStore(getTr: () => Translate, getLocale: () => Locale, onConnectionChange: (value: ConnectionState) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const locale: Locale = getLocale();
const presenter = createQuotaPresenter(translate, locale);
const { hasFreshQuotaData, isLocal, exposesUsage, providerIcon, providerCardLogo, displayAccountName, remainingRingStyle, remainingPercent, quotaTone, quotaBarStyle, quotaValue, formatAmount, resetLabel, statusClass, accountQuotas, accountStatusLabel, accountStatusTone, checkedLabel, accountSummary, toAccountViews } = presenter;

  const state = createMutable({
    views: [] as ProviderQuotaView[],
    loading: true,
    refreshing: false,
    errorMessage: '',
    searchQuery: '',
    detailOpen: false,
    detailView: null as ProviderQuotaView | null,
    detailAccount: null as AccountQuotaView | null,
    history: [] as QuotaHistorySeries[],
    historyStatus: 'idle' as 'idle' | 'loading' | 'loaded' | 'error',
  });
  let historyGeneration = 0;
  let generation = 0;

  const reporting = createMemo(() => state.views.filter((v) => v.hasData));
  const quotaCapableProviders = createMemo(() => state.views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0,
  ));
  const allQuotaProvidersFresh = createMemo(
    () => quotaCapableProviders().length > 0 && quotaCapableProviders().every(hasFreshQuotaData),
  );
  const incompleteQuotaProviders = createMemo(() => quotaCapableProviders().filter((view) => view.usageIncomplete));
  const boardViews = createMemo(() => state.views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0,
  ));
  const avgUtil = createMemo(() => {
    const values = reporting().flatMap((v) => v.quotas.map((q) => q.used_percent)).filter((n) => Number.isFinite(n));
    if (!values.length) return null;
    return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  });
  const nearLimit = createMemo(() => reporting().filter((v) => v.maxUsed !== null && v.maxUsed >= 80));
  const attentionAccounts = createMemo(
    () => state.views.flatMap((v) => v.accountViews.filter((a) => a.needsAttention)),
  );
  const totalAccounts = createMemo(() => state.views.reduce((sum, v) => sum + v.accounts.length, 0));
  const missingQuotaProviders = createMemo(() => state.views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0 && !view.hasData,
  ));
  const missingKeys = createMemo(() => state.views.filter((v) => v.provider.enabled && !(v.provider.api_key_count ?? 0)));
  const localProviders = createMemo(() => state.views.filter((v) => isLocal(v.provider)));
  const normalizedQuery = createMemo(() => state.searchQuery.trim().toLowerCase());

  function accountsForSearch(view: ProviderQuotaView): AccountQuotaView[] {
    const query = normalizedQuery();
    if (!query || view.provider.name.toLowerCase().includes(query)) return view.accountViews;
    return view.accountViews.filter(({ account }) => account.name.toLowerCase().includes(query));
  }

  const visibleViews = createMemo(() => boardViews().filter((view) => {
    const query = normalizedQuery();
    return !query || view.provider.name.toLowerCase().includes(query) || accountsForSearch(view).length > 0;
  }));

  async function fetchAllAccounts(provider: Provider, cursor?: string): Promise<{ accounts: ProviderUsageAccount[]; nextCursor: string | null }> {
    const usage = await quotaApi.providerUsage(provider.id, cursor);
    return { accounts: usage.accounts ?? [], nextCursor: usage.next_cursor ?? null };
  }

  async function load(): Promise<void> {
    const gen = ++generation;
    state.loading = true;
    state.errorMessage = '';
    onConnectionChange('loading');
    try {
      const providerRows = await providerApi.providers();
      if (gen !== generation) return;
      const results = await Promise.all(providerRows.map(async (provider) => {
        const base: ProviderQuotaView = {
          provider,
          accounts: [],
          quotas: [],
          plan: '',
          maxUsed: null,
          hasData: false,
          usageIncomplete: false,
          error: '',
          accountViews: [],
          attentionCount: 0,
          expanded: false,
          keysLoaded: false,
          loadMoreBusy: false,
        };
        if (!exposesUsage(provider)) return base;
        try {
          const { accounts, nextCursor } = await fetchAllAccounts(provider);
          const quotas = accounts.flatMap(accountQuotas);
          const maxUsed = quotas.length ? Math.max(...quotas.map((q) => q.used_percent)) : null;
          const accountViews = toAccountViews(accounts);
          return {
            ...base,
            accounts,
            quotas,
            plan: accounts.map((a) => a.snapshot?.plan).find(Boolean) ?? '',
            maxUsed,
            hasData: quotas.length > 0,
            usageIncomplete: !!nextCursor || (accounts.length > 0 && accounts.some((account) => account.status !== 'fresh')),
            accountViews,
            attentionCount: accountViews.filter((a) => a.needsAttention).length,
            expanded: accounts.length <= 1,
            keysLoaded: true,
            nextCursor,
          } as ProviderQuotaView & { nextCursor?: string | null };
        } catch (error) {
          return { ...base, error: error instanceof Error ? error.message : translate('unavailable') };
        }
      }));
      if (gen !== generation) return;
      state.views = results;
      onConnectionChange('loaded');
    } catch (error) {
      if (gen !== generation) return;
      state.errorMessage = error instanceof Error ? error.message : translate('Could not load quota data.');
      onConnectionChange('error');
    } finally {
      if (gen === generation) state.loading = false;
    }
  }

  async function refresh(): Promise<void> {
    if (state.refreshing) return;
    state.refreshing = true;
    showDashboardToast(translate('Refreshing quota…'));
    try {
      const targets = state.views.filter((v) => exposesUsage(v.provider) && (v.hasData || v.provider.api_key_count));
      const outcomes = await Promise.all(targets.map((v) =>
        quotaApi.refreshProviderUsage(v.provider.id).then(() => null, () => v.provider.id),
      ));
      await load();
      const failed = new Set<string>(outcomes.filter((id): id is string => id !== null));
      for (const view of state.views) {
        if (view.error) failed.add(view.provider.id);
      }
      if (failed.size > 0) {
        showDashboardErrorToast(translate('{count} providers could not be refreshed.', { count: failed.size }));
      } else {
        showDashboardToast(translate('Quota refreshed'));
      }
    } finally {
      state.refreshing = false;
    }
  }

  async function refreshAccount(view: ProviderQuotaView, account: AccountQuotaView): Promise<void> {
    const keyId = account.account.key_id;
    if (!keyId) return;
    try {
      const result = await quotaApi.refreshProviderKeyUsage(view.provider.id, keyId);
      const merged = toAccountViews(
        view.accounts.map((a) => (a.key_id === keyId ? result.account : a)),
      );
      view.accounts = view.accounts.map((a) => (a.key_id === keyId ? result.account : a));
      view.accountViews = merged;
      view.quotas = view.accounts.flatMap(accountQuotas);
      view.maxUsed = view.quotas.length ? Math.max(...view.quotas.map((q) => q.used_percent)) : null;
      view.hasData = view.quotas.length > 0;
      view.attentionCount = merged.filter((a) => a.needsAttention).length;
      state.views = [...state.views];
      showDashboardToast(translate('Quota refreshed'));
    } catch {
      showDashboardToast(translate('unavailable'));
    }
  }

  async function loadMoreAccounts(view: ProviderQuotaView): Promise<void> {
    const cursor = view.nextCursor;
    if (!cursor || view.loadMoreBusy) return;
    view.loadMoreBusy = true;
    try {
      const { accounts, nextCursor } = await fetchAllAccounts(view.provider, cursor);
      view.accounts = [...view.accounts, ...accounts];
      view.accountViews = toAccountViews(view.accounts);
      view.quotas = view.accounts.flatMap(accountQuotas);
      view.maxUsed = view.quotas.length ? Math.max(...view.quotas.map((q) => q.used_percent)) : null;
      view.hasData = view.quotas.length > 0;
      view.attentionCount = view.accountViews.filter((a) => a.needsAttention).length;
      view.nextCursor = nextCursor;
      view.usageIncomplete = !!nextCursor || view.accounts.some((a) => a.status !== 'fresh');
      state.views = [...state.views];
    } catch {
      showDashboardToast(translate('unavailable'));
    } finally {
      view.loadMoreBusy = false;
    }
  }

  function openDetail(view: ProviderQuotaView, account: AccountQuotaView | null = null): void {
    state.detailView = view;
    state.detailAccount = account;
    state.detailOpen = true;
    void loadHistory(view.provider.id, account?.account.key_id);
  }

  async function loadHistory(providerId: string, keyId: string | null | undefined): Promise<void> {
    const gen = ++historyGeneration;
    state.history = [];
    if (!keyId) {
      state.historyStatus = 'idle';
      return;
    }
    state.historyStatus = 'loading';
    try {
      const result = await quotaApi.providerKeyQuotaHistory(providerId, keyId, 7 * 24);
      if (gen !== historyGeneration) return;
      state.history = historySeries(result.points);
      state.historyStatus = 'loaded';
    } catch {
      if (gen === historyGeneration) state.historyStatus = 'error';
    }
  }

  function worstQuota(view: ProviderQuotaView): ProviderUsageQuota | null {
    if (!view.quotas.length) return null;
    return view.quotas.reduce((best, q) => (q.used_percent > best.used_percent ? q : best), view.quotas[0]);
  }

  function scrollToCard(providerId: string): void {
    document.getElementById(`quota-card-${providerId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function mount() { void load(); return () => { generation += 1; }; }
  function toggleExpanded(view: ProviderQuotaView): void { view.expanded = !view.expanded; state.views = [...state.views]; }
  function setAllExpanded(expanded: boolean): void {
    for (const view of visibleViews()) {
      if (view.accounts.length > 1) view.expanded = expanded;
    }
  }
  function dispose() { generation += 1; }
  return {
    mount, dispose, load, refresh, refreshAccount, loadMoreAccounts, openDetail, toggleExpanded, setAllExpanded,
    accountsForSearch, hasFreshQuotaData, isLocal, exposesUsage, providerIcon, providerCardLogo, displayAccountName,
    remainingRingStyle, remainingPercent, quotaTone, quotaBarStyle, quotaValue, formatAmount, resetLabel,
    statusClass, accountStatusLabel, accountStatusTone, checkedLabel, accountSummary, worstQuota, scrollToCard,
    get views() { return state.views; }, set views(value: ProviderQuotaView[]) { state.views = value; },
    get loading() { return state.loading; }, set loading(value: boolean) { state.loading = value; },
    get refreshing() { return state.refreshing; }, set refreshing(value: boolean) { state.refreshing = value; },
    get errorMessage() { return state.errorMessage; }, set errorMessage(value: string) { state.errorMessage = value; },
    get searchQuery() { return state.searchQuery; }, set searchQuery(value: string) { state.searchQuery = value; },
    get detailOpen() { return state.detailOpen; }, set detailOpen(value: boolean) { state.detailOpen = value; },
    get detailView() { return state.detailView; }, set detailView(value: ProviderQuotaView | null) { state.detailView = value; },
    get detailAccount() { return state.detailAccount; }, set detailAccount(value: AccountQuotaView | null) { state.detailAccount = value; },
    get history() { return state.history; }, get historyStatus() { return state.historyStatus; },
    get reporting() { return reporting(); }, get quotaCapableProviders() { return quotaCapableProviders(); },
    get allQuotaProvidersFresh() { return allQuotaProvidersFresh(); }, get incompleteQuotaProviders() { return incompleteQuotaProviders(); },
    get boardViews() { return boardViews(); }, get avgUtil() { return avgUtil(); }, get nearLimit() { return nearLimit(); },
    get attentionAccounts() { return attentionAccounts(); }, get totalAccounts() { return totalAccounts(); },
    get missingQuotaProviders() { return missingQuotaProviders(); }, get missingKeys() { return missingKeys(); },
    get localProviders() { return localProviders(); }, get visibleViews() { return visibleViews(); },
  };
}

export type QuotaStore = ReturnType<typeof createQuotaStore>;
