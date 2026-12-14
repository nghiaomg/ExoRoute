import { modelTestApi, providerApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import { copyText } from '../../lib/clipboard';
import type { Translate } from '../../lib/format';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../lib/types';

export function createProviderDetailHeaderStore(getTr: () => Translate, getProvider: () => Provider, getCombos: () => GatewayCombo[], getStats: () => ProviderBreakdown | null, onToggle: (enabled: boolean) => Promise<void>) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
  const provider = (): Provider => getProvider();
  const combos = (): GatewayCombo[] => getCombos();
  const stats = (): ProviderBreakdown | null => getStats();
    let copiedUrl = $state(false); let copyTimer: ReturnType<typeof setTimeout> | undefined;
    let testing = $state(false); let testResult = $state<'ok' | 'fail' | null>(null); let testDetail = $state(''); let toggling = $state(false);
    const prefix = $derived(provider().model_prefix || provider().id);
    const dependentCombos = $derived(combos().filter((combo) => combo.targets.some((target) => target.provider_id === provider().id)));
    const successRate = $derived(stats() ? Math.round(stats()!.success_rate * 10) / 10 : null);
    async function copyBaseUrl(): Promise<void> {
      try { if (await copyText(provider().base_url)) { copiedUrl = true; showToast(); } } catch { copiedUrl = false; }
    }
    function showToast(): void { if (copyTimer) clearTimeout(copyTimer); copyTimer = setTimeout(() => (copiedUrl = false), 2000); }
    async function testConnection(): Promise<void> {
      if (testing || toggling) return; testing = true; testResult = null; testDetail = '';
      try {
        // Reuse the existing model-probe endpoint with this provider’s first saved model.
        const catalog = await providerApi.providerModels(provider().id, { limit: 1 });
        const model = catalog.models[0];
        if (!model) { testResult = 'fail'; testDetail = translate('No saved models for this provider. Import a list or add a model ID manually.'); return; }
        const response = await modelTestApi.testModels([{ provider_id: provider().id, model }]);
        const result = response.results[0];
        testResult = result?.test_passed ? 'ok' : 'fail';
        testDetail = result ? `${translate(result.test_passed ? 'Test passed' : 'Test failed')} · ${result.latency_ms} ms${result.message ? ` · ${result.message}` : ''}` : translate('No test result was returned for this model.');
      } catch (error) { testResult = 'fail'; testDetail = localizedError(error, 'Connection failed', tr); }
      finally { testing = false; }
    }
    async function toggleEnabled(): Promise<void> {
      if (toggling || testing) return; toggling = true;
      try { await onToggle(!provider().enabled); } finally { toggling = false; }
    }
  function mount() { return () => dispose(); }
  function dispose() { if (copyTimer) clearTimeout(copyTimer); }
  return { mount, dispose, copyBaseUrl, showToast, testConnection, toggleEnabled, get copiedUrl() { return copiedUrl; }, set copiedUrl(value: typeof copiedUrl) { copiedUrl = value; }, get testing() { return testing; }, set testing(value: typeof testing) { testing = value; }, get testResult() { return testResult; }, set testResult(value: typeof testResult) { testResult = value; }, get testDetail() { return testDetail; }, set testDetail(value: typeof testDetail) { testDetail = value; }, get toggling() { return toggling; }, set toggling(value: typeof toggling) { toggling = value; }, get prefix() { return prefix; }, get dependentCombos() { return dependentCombos; }, get successRate() { return successRate; } };
}

export type ProviderDetailHeaderStore = ReturnType<typeof createProviderDetailHeaderStore>;
