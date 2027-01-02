import { createEffect, createSignal, onCleanup, onMount, Show } from 'solid-js';
import { comboApi, providerApi, statisticsApi } from '../../../lib/api';
import { scrollToTop } from '../../../lib/browser/browser';
import type { Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import { detailRouteId } from '../../../lib/navigation/app-router';
import type { DashboardPageRoute } from '../../../lib/navigation/navigation';
import type { GatewayCombo, Provider } from '../../../lib/types';
import { buttonClass } from '../../../components/ui/button-classes';
import ProviderDetailsPageSolid from './ProviderDetailsPage';
import type { ProviderHealthStateSolid } from './ProviderHealthCard';

export interface ProviderDetailRoutePageSolidProps {
  tr: Translate;
  locale: Locale;
  page: DashboardPageRoute;
  onNavigate: (page: DashboardPageRoute) => void;
}

export default function ProviderDetailRoutePageSolid(props: ProviderDetailRoutePageSolidProps) {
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

  return (
    <Show when={provider()} fallback={
      <Show when={loading()} fallback={
        <div class="grid justify-items-center gap-1.5 px-4 py-8.5 text-center text-muted" role={loadError() ? 'alert' : 'status'}>
          <strong class="text-sm text-ink">{props.tr(loadError() ? 'Could not load providers.' : 'Provider not found')}</strong>
          <p class="max-w-[46ch] text-xs leading-normal">{props.tr(loadError() ? 'Check the server, then try again.' : 'The provider in this path does not exist or was deleted.')}</p>
          <div class="mt-2 flex flex-wrap justify-center gap-2"><button class={buttonClass()} type="button" onClick={() => void load()}>{props.tr('Retry')}</button><button class={buttonClass('solid')} type="button" onClick={() => props.onNavigate('providers')}>{props.tr('Back to providers')}</button></div>
        </div>
      }>
        <div class="grid gap-px overflow-hidden rounded-[var(--radius)] border border-rule bg-line sm:grid-cols-2 xl:grid-cols-4" aria-label={props.tr('Loading')} role="status">
          {[0, 1, 2, 3].map((index) => <div class="min-w-0 bg-surface px-5 py-4.5" data-skeleton={index}><dt class="text-body text-muted">{props.tr('Loading')}</dt><dd class="mt-1.5 metric-value">—</dd></div>)}
        </div>
      </Show>
    }>
        {(liveProvider) => <ProviderDetailsPageSolid
          provider={liveProvider()}
          health={health()}
          combos={combos()}
          tr={props.tr}
          locale={props.locale}
          onBack={() => props.onNavigate('providers')}
          onProviderChanged={() => void load(liveProvider().id)}
          onProviderUpdated={updateProvider}
          onNavigateToCombo={() => props.onNavigate('combos')}
        />}
      </Show>
  );
}
