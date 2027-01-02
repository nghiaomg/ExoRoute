import { createEffect, createSignal, onCleanup, onMount } from 'solid-js';
import { comboApi, providerApi, statisticsApi } from '../../../lib/api';
import { scrollToTop } from '../../../lib/browser/browser';
import type { Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import { detailRouteId } from '../../../lib/navigation/app-router';
import type { DashboardPageRoute } from '../../../lib/navigation/navigation';
import type { GatewayCombo, Provider } from '../../../lib/types';
import type { ProviderHealthStateSolid } from './ProviderHealthCard';

export interface ProviderDetailRoutePageSolidProps {
  tr: Translate;
  locale: Locale;
  page: DashboardPageRoute;
  onNavigate: (page: DashboardPageRoute) => void;
}

export function createProviderDetailRoutePageStore(props: ProviderDetailRoutePageSolidProps) {
  const [provider, setProvider] = createSignal<Provider | null>(null);
  const [combos, setCombos] = createSignal<GatewayCombo[]>([]);
  const [health, setHealth] = createSignal<ProviderHealthStateSolid>({ status: 'loading' });
  const [loading, setLoading] = createSignal(true);
  const [loadError, setLoadError] = createSignal(false);
  let request: AbortController | undefined;
  let generation = 0;
  let loadedId = '';

  onMount(() => scrollToTop('instant'));
  onCleanup(() => { generation += 1; request?.abort(); });

  createEffect(() => {
    const providerId = detailRouteId(props.page, 'provider-detail');
    void load(providerId);
  });

  async function load(providerId = detailRouteId(props.page, 'provider-detail')): Promise<void> {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const current = ++generation;
    setLoading(true);
    setLoadError(false);
    if (loadedId !== providerId) {
      loadedId = providerId;
      setProvider(null);
      setCombos([]);
      setHealth({ status: 'loading' });
    }
    try {
      const providers = await providerApi.providers(controller.signal);
      if (controller.signal.aborted || current !== generation) return;
      setProvider(providers.find((item) => item.id === providerId) ?? null);
      setLoading(false);
    } catch {
      if (!controller.signal.aborted && current === generation) {
        setLoadError(true);
        setLoading(false);
      }
    }

    void comboApi.combos().then((items) => {
      if (!controller.signal.aborted && current === generation) setCombos(items);
    }).catch(() => {});
    try {
      const statistics = await statisticsApi.statistics('1d', controller.signal);
      if (controller.signal.aborted || current !== generation) return;
      const stats = statistics.providers.rows.find((row) => row.provider === providerId) ?? null;
      const partial = !statistics.complete || !statistics.aggregation_current
        || statistics.history_truncated || statistics.providers.truncated
        || statistics.logged_requests < statistics.total_requests;
      setHealth({ status: 'ready', stats, partial });
    } catch {
      if (!controller.signal.aborted && current === generation) setHealth({ status: 'error' });
    }
  }

  function updateProvider(updated: Provider): void {
    setProvider(updated);
  }

  return {
    provider,
    combos,
    health,
    loading,
    loadError,
    load,
    updateProvider,
  };
}
