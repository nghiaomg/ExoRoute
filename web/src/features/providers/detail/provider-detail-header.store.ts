import { createMemo, createSignal, onCleanup } from 'solid-js';
import { modelTestApi, providerApi } from '../../../lib/api';
import { copyText } from '../../../lib/browser/clipboard';
import { localizedError } from '../../../lib/errors';
import type { Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import type { GatewayCombo, Provider, ProviderBreakdown } from '../../../lib/types';

export interface ProviderDetailHeaderSolidProps {
  provider: Provider;
  tr: Translate;
  locale: Locale;
  combos: GatewayCombo[];
  stats: ProviderBreakdown | null;
  onBack: () => void;
  onToggle: (enabled: boolean) => Promise<void>;
  onEdit: () => void;
  onManageKeys: () => void;
  onManageAccounts?: () => void;
  onDelete: () => void;
  onNavigateToCombo: (id: string) => void;
}

export function createProviderDetailHeaderStore(props: ProviderDetailHeaderSolidProps) {
  const [testing, setTesting] = createSignal(false);
  const [toggling, setToggling] = createSignal(false);
  const [copiedUrl, setCopiedUrl] = createSignal(false);
  const [testResult, setTestResult] = createSignal<'ok' | 'fail' | null>(null);
  const [testDetail, setTestDetail] = createSignal('');
  const isOAuth = createMemo(() => props.provider.capabilities?.oauth_accounts === true);
  const dependentCombos = createMemo(() => props.combos.filter((combo) => combo.targets.some((target) => target.provider_id === props.provider.id)));
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { if (copyTimer) clearTimeout(copyTimer); });

  async function copyBaseUrl(): Promise<void> {
    if (!(await copyText(props.provider.base_url))) return;
    setCopiedUrl(true);
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => setCopiedUrl(false), 2000);
  }

  async function testConnection(): Promise<void> {
    if (testing() || toggling()) return;
    setTesting(true);
    setTestResult(null);
    setTestDetail('');
    try {
      const catalog = await providerApi.providerModels(props.provider.id, { limit: 1 });
      const model = catalog.models[0];
      if (!model) {
        setTestResult('fail');
        setTestDetail(props.tr('No saved models for this provider. Import a list or add a model ID manually.'));
        return;
      }
      const response = await modelTestApi.testModels([{ provider_id: props.provider.id, model }]);
      const result = response.results[0];
      setTestResult(result?.test_passed ? 'ok' : 'fail');
      setTestDetail(result
        ? `${props.tr(result.test_passed ? 'Test passed' : 'Test failed')} · ${result.latency_ms} ms${result.message ? ` · ${result.message}` : ''}`
        : props.tr('No test result was returned for this model.'));
    } catch (error) {
      setTestResult('fail');
      setTestDetail(localizedError(error, 'Connection failed', props.tr));
    } finally {
      setTesting(false);
    }
  }

  async function toggleEnabled(): Promise<void> {
    if (toggling() || testing()) return;
    setToggling(true);
    try { await props.onToggle(!props.provider.enabled); } finally { setToggling(false); }
  }

  return {
    testing,
    toggling,
    copiedUrl,
    testResult,
    testDetail,
    isOAuth,
    dependentCombos,
    copyBaseUrl,
    testConnection,
    toggleEnabled,
  };
}
