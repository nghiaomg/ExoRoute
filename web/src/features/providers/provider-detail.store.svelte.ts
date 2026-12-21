import { untrack } from 'svelte';
import { comboApi, providerApi, statisticsApi } from '../../lib/api';
import { scrollToTop } from '../../lib/browser';
import type { Translate } from '../../lib/format';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
import { resolveAuthPanel } from './auth-panel.registry';

export type ProviderHealthState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; stats: ProviderBreakdown | null; partial: boolean };

export function createProviderDetailStore(getTr: () => Translate, getProvider: () => Provider, onProviderChanged: () => void, onProviderUpdated: (provider: Provider) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
    let configDialogOpen = $state(false);
    let keysRefresh = $state(0);
    let lastProvider: Provider | null = null;
    let combos = $state<GatewayCombo[]>([]);
    let health = $state<ProviderHealthState>({ status: 'loading' });
    let healthRequest: AbortController | undefined;
    let mounted = false;
    const providerStats = $derived(health.status === 'ready' ? health.stats : null);

    const isOAuthProvider = $derived(provider()?.capabilities?.oauth_accounts === true);
    const isFreebuff = $derived(provider()?.id === 'freebuff' || provider()?.adapter_id === 'freebuff');
    const authPanel = $derived(resolveAuthPanel(provider()?.capabilities?.auth_panel));
    const isOpencode = $derived.by(() => {
      const id = provider()?.id?.toLowerCase();
      const adapterId = provider()?.adapter_id?.toLowerCase();
      return id === 'opencode-go' || id === 'opencode_go' || id === 'opencode-zen' || id === 'opencode_zen'
        || adapterId === 'opencode_go' || adapterId === 'opencode_zen' || adapterId === 'opencode-go' || adapterId === 'opencode-zen';
    });
    const showModelRouting = $derived(provider()?.capabilities?.model_protocol_routing === true && !isOpencode);

    async function loadHealth(): Promise<void> {
      healthRequest?.abort();
      const controller = new AbortController();
      healthRequest = controller;
      const providerId = provider().id;
      health = { status: 'loading' };
      try {
        const statistics = await statisticsApi.statistics('1d', controller.signal);
        if (controller.signal.aborted) return;
        health = {
          status: 'ready',
          stats: statistics.providers.rows.find((row) => row.provider === providerId) ?? null,
          partial: !statistics.complete || !statistics.aggregation_current
            || statistics.history_truncated || statistics.providers.truncated
            || statistics.logged_requests < statistics.total_requests,
        };
      } catch {
        if (!controller.signal.aborted) health = { status: 'error' };
      }
    }

    async function toggleProvider(enabled: boolean): Promise<void> {
      await providerApi.updateProvider(provider().id, { enabled });
      onProviderUpdated({ ...provider(), enabled });
      onProviderChanged();
    }
    function handleProviderChanged(): void {
      keysRefresh += 1;
      onProviderChanged();
    }
  function syncProvider(): void {
    const next = provider();
    if (lastProvider && next !== lastProvider) {
      untrack(() => { keysRefresh += 1; });
      if (mounted && next.id !== lastProvider.id) void loadHealth();
    }
    lastProvider = next;
  }

  function mount(): void {
    scrollToTop('instant');
    syncProvider();
    mounted = true;
    void loadHealth();
    void comboApi.combos().then((items) => {
      if (mounted) combos = items;
    }).catch(() => {});
  }

  function dispose(): void {
    mounted = false;
    healthRequest?.abort();
  }

  return {
    mount, dispose, syncProvider, loadHealth, toggleProvider, handleProviderChanged,
    get configDialogOpen() { return configDialogOpen; },
    set configDialogOpen(value: boolean) { configDialogOpen = value; },
    get keysRefresh() { return keysRefresh; },
    get combos() { return combos; },
    get health() { return health; },
    get providerStats() { return providerStats; },
    get isOAuthProvider() { return isOAuthProvider; },
    get isFreebuff() { return isFreebuff; },
    get authPanel() { return authPanel; },
    get isOpencode() { return isOpencode; },
    get showModelRouting() { return showModelRouting; },
  };
}

export type ProviderDetailStore = ReturnType<typeof createProviderDetailStore>;
