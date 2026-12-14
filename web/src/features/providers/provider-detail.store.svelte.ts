import { comboApi, providerApi, statisticsApi } from '../../lib/api';
import { scrollToTop } from '../../lib/browser';
import type { Translate } from '../../lib/format';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';
import { resolveAuthPanel } from './auth-panel.registry';

export function createProviderDetailStore(getTr: () => Translate, getProvider: () => Provider, onProviderChanged: () => void, onProviderUpdated: (provider: Provider) => void) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
    let configDialogOpen = $state(false);
    let accountRefresh = $state(0);
    let keysRefresh = $state(0);
    let lastProvider = $state<Provider | null>(null);
    let combos = $state<GatewayCombo[]>([]);
    let providerStats = $state<ProviderBreakdown | null>(null);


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


    async function loadContext(): Promise<void> {
      try {
        const [comboList, statistics] = await Promise.all([comboApi.combos().catch(() => []), statisticsApi.statistics('1d').catch(() => null)]);
        combos = comboList;
        providerStats = statistics?.providers.rows.find((row) => row.provider === provider().id) ?? null;
      } catch { /* telemetry is optional on this page */ }
    }
    async function toggleProvider(enabled: boolean): Promise<void> {
      await providerApi.updateProvider(provider().id, { enabled });
      onProviderUpdated({ ...provider(), enabled });
      onProviderChanged();
    }
    function handleAuthConnected(): void {
      accountRefresh += 1;
      keysRefresh += 1;
      onProviderChanged();
    }

    function handleProviderChanged(): void {
      keysRefresh += 1;
      onProviderChanged();
    }
  function syncProvider(): void { if (lastProvider !== null && provider() !== lastProvider) keysRefresh += 1; lastProvider = provider(); }
  function mount() { scrollToTop('instant'); syncProvider(); void loadContext(); return () => dispose(); }
  function dispose() {}
  return { mount, dispose, syncProvider, loadContext, toggleProvider, handleAuthConnected, handleProviderChanged, get configDialogOpen() { return configDialogOpen; }, set configDialogOpen(value: typeof configDialogOpen) { configDialogOpen = value; }, get accountRefresh() { return accountRefresh; }, set accountRefresh(value: typeof accountRefresh) { accountRefresh = value; }, get keysRefresh() { return keysRefresh; }, set keysRefresh(value: typeof keysRefresh) { keysRefresh = value; }, get combos() { return combos; }, set combos(value: typeof combos) { combos = value; }, get providerStats() { return providerStats; }, set providerStats(value: typeof providerStats) { providerStats = value; }, get isOAuthProvider() { return isOAuthProvider; }, get isFreebuff() { return isFreebuff; }, get authPanel() { return authPanel; }, get isOpencode() { return isOpencode; }, get showModelRouting() { return showModelRouting; } };
}

export type ProviderDetailStore = ReturnType<typeof createProviderDetailStore>;
