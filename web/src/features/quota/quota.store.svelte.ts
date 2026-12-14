import { providerApi, quotaApi } from '../../lib/api';
import { showDashboardToast } from '../../lib/dashboard-ui';
import { formatCount, formatDate, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { createQuotaPresenter } from './quota.presenter';
import { providerLogo } from '../providers/provider-logo';
import type { Provider, ProviderUsageAccount, ProviderUsageQuota } from '../../lib/types';

/** One credential's usage row: the account/key the quota belongs to. */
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
}

export type ConnectionState = 'idle' | 'loading' | 'loaded' | 'error';

export function createQuotaStore(getTr: () => Translate, getLocale: () => Locale, onConnectionChange: (value: ConnectionState) => void, onProviderCountChange?: (count: number) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const locale: Locale = getLocale();
const presenter = createQuotaPresenter(translate, locale);
const { hasFreshQuotaData, isLocal, exposesUsage, providerIcon, providerCardLogo, remainingPercent, quotaTone, quotaBarStyle, quotaValue, formatAmount, resetLabel, statusClass, accountQuotas, accountNeedsAttention, accountStatusLabel, accountStatusTone, checkedLabel, accountSummary, toAccountViews } = presenter;

  let views = $state<ProviderQuotaView[]>([]);
  let loading = $state(true);
  let refreshing = $state(false);
  let errorMessage = $state('');
  let generation = 0;
  let searchQuery = $state('');

  let detailOpen = $state(false);
  let detailView = $state<ProviderQuotaView | null>(null);
  let detailAccount = $state<AccountQuotaView | null>(null);

  const reporting = $derived(views.filter((v) => v.hasData));
  const quotaCapableProviders = $derived(views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0,
  ));
  const allQuotaProvidersFresh = $derived(
    quotaCapableProviders.length > 0 && quotaCapableProviders.every(hasFreshQuotaData),
  );
  const incompleteQuotaProviders = $derived(quotaCapableProviders.filter((view) => view.usageIncomplete));
  const boardViews = $derived(views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0 && view.hasData,
  ));
  const avgUtil = $derived.by(() => {
    const values = reporting.flatMap((v) => v.quotas.map((q) => q.used_percent)).filter((n) => Number.isFinite(n));
    if (!values.length) return null;
    return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  });
  const nearLimit = $derived(reporting.filter((v) => v.maxUsed !== null && v.maxUsed >= 80));
  const attentionAccounts = $derived(
    views.flatMap((v) => v.accountViews.filter((a) => a.needsAttention)),
  );
  const totalAccounts = $derived(views.reduce((sum, v) => sum + v.accounts.length, 0));
  const missingQuotaProviders = $derived(views.filter((view) =>
    exposesUsage(view.provider) && (view.provider.api_key_count ?? 0) > 0 && !view.hasData,
  ));
  const missingKeys = $derived(views.filter((v) => v.provider.enabled && !(v.provider.api_key_count ?? 0)));
  const localProviders = $derived(views.filter((v) => isLocal(v.provider)));
  const nearLimitTrend = $derived.by(() => {
    if (nearLimit.length) return translate('{name} · {percent}% remaining', { name: nearLimit[0].provider.name, percent: remainingPercent(nearLimit[0].maxUsed ?? 0) });
    if (attentionAccounts.length) return translate('{count} accounts need attention', { count: attentionAccounts.length });
    if (missingQuotaProviders.length || incompleteQuotaProviders.length) return translate('No quota data reported');
    if (allQuotaProvidersFresh) return translate('All providers healthy');
    return translate('No configured provider reports usage data.');
  });
  const visibleViews = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return boardViews;
    return boardViews.filter((view) =>
      view.provider.name.toLowerCase().includes(q)
      || view.accountViews.some((a) => a.account.name.toLowerCase().includes(q)),
    );
  });


  let fetchAllAccounts = async function fetchAllAccounts(provider: Provider, cursor?: string): Promise<{ accounts: ProviderUsageAccount[]; nextCursor: string | null }> {
    const usage = await quotaApi.providerUsage(provider.id, cursor);
    return { accounts: usage.accounts ?? [], nextCursor: usage.next_cursor ?? null };
  }

  let load = async function load(): Promise<void> {
    const gen = ++generation;
    loading = true;
    errorMessage = '';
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
      views = results;
      onConnectionChange('loaded');
    } catch (error) {
      if (gen !== generation) return;
      errorMessage = error instanceof Error ? error.message : translate('Could not load quota data.');
      onConnectionChange('error');
    } finally {
      if (gen === generation) loading = false;
    }
  }

  let refresh = async function refresh(): Promise<void> {
    if (refreshing) return;
    refreshing = true;
    showDashboardToast(translate('Refreshing quota…'));
    try {
      await Promise.all(views.filter((v) => exposesUsage(v.provider) && (v.hasData || v.provider.api_key_count)).map((v) =>
        quotaApi.refreshProviderUsage(v.provider.id).catch(() => null),
      ));
      await load();
      showDashboardToast(translate('Quota refreshed'));
    } finally {
      refreshing = false;
    }
  }

  let refreshAccount = async function refreshAccount(view: ProviderQuotaView, account: AccountQuotaView): Promise<void> {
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
      views = [...views];
      showDashboardToast(translate('Quota refreshed'));
    } catch {
      showDashboardToast(translate('unavailable'));
    }
  }

  let loadMoreAccounts = async function loadMoreAccounts(view: ProviderQuotaView): Promise<void> {
    const cursor = (view as ProviderQuotaView & { nextCursor?: string | null }).nextCursor;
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
      (view as ProviderQuotaView & { nextCursor?: string | null }).nextCursor = nextCursor;
      view.usageIncomplete = !!nextCursor || view.accounts.some((a) => a.status !== 'fresh');
      views = [...views];
    } catch {
      showDashboardToast(translate('unavailable'));
    } finally {
      view.loadMoreBusy = false;
    }
  }

  let openDetail = function openDetail(view: ProviderQuotaView, account: AccountQuotaView | null = null): void {
    detailView = view;
    detailAccount = account;
    detailOpen = true;
  }

  /** Provider-level worst quota (kept for the card header summary). */
  let worstQuota = function worstQuota(view: ProviderQuotaView): ProviderUsageQuota | null {
    if (!view.quotas.length) return null;
    return view.quotas.reduce((best, q) => (q.used_percent > best.used_percent ? q : best), view.quotas[0]);
  }

  let scrollToCard = function scrollToCard(providerId: string) {
    document.getElementById(`quota-card-${providerId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function mount() { void load(); return () => { generation += 1; }; }
  function toggleExpanded(view: ProviderQuotaView): void { view.expanded = !view.expanded; views = [...views]; }
  function dispose() { generation += 1; }
  return { mount, dispose, load, refresh, refreshAccount, loadMoreAccounts, openDetail, toggleExpanded, hasFreshQuotaData, isLocal, exposesUsage, providerIcon, providerCardLogo, remainingPercent, quotaTone, quotaBarStyle, quotaValue, formatAmount, resetLabel, statusClass, accountStatusLabel, accountStatusTone, checkedLabel, accountSummary, worstQuota, scrollToCard, get views() { return views; }, set views(value: typeof views) { views = value; }, get loading() { return loading; }, set loading(value: typeof loading) { loading = value; }, get refreshing() { return refreshing; }, set refreshing(value: typeof refreshing) { refreshing = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get searchQuery() { return searchQuery; }, set searchQuery(value: typeof searchQuery) { searchQuery = value; }, get detailOpen() { return detailOpen; }, set detailOpen(value: typeof detailOpen) { detailOpen = value; }, get detailView() { return detailView; }, set detailView(value: typeof detailView) { detailView = value; }, get detailAccount() { return detailAccount; }, set detailAccount(value: typeof detailAccount) { detailAccount = value; }, get reporting() { return reporting; }, get quotaCapableProviders() { return quotaCapableProviders; }, get allQuotaProvidersFresh() { return allQuotaProvidersFresh; }, get incompleteQuotaProviders() { return incompleteQuotaProviders; }, get boardViews() { return boardViews; }, get avgUtil() { return avgUtil; }, get nearLimit() { return nearLimit; }, get attentionAccounts() { return attentionAccounts; }, get totalAccounts() { return totalAccounts; }, get missingQuotaProviders() { return missingQuotaProviders; }, get missingKeys() { return missingKeys; }, get localProviders() { return localProviders; }, get nearLimitTrend() { return nearLimitTrend; }, get visibleViews() { return visibleViews; } };
}

export type QuotaStore = ReturnType<typeof createQuotaStore>;
