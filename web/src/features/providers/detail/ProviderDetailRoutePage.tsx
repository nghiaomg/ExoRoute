import { Show } from 'solid-js';
import { buttonClass } from '../../../components/ui/button-classes';
import ProviderDetailsPageSolid from './ProviderDetailsPage';
import { createProviderDetailRoutePageStore, type ProviderDetailRoutePageSolidProps } from './provider-detail-route-page.store';

export default function ProviderDetailRoutePageSolid(props: ProviderDetailRoutePageSolidProps) {
  const {
    provider,
    combos,
    health,
    loading,
    loadError,
    load,
    updateProvider,
  } = createProviderDetailRoutePageStore(props);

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
