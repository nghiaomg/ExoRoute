import SelectOptions from '../../components/ui/SelectOptions';
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Eye, FlaskConical, Power, Trash2 } from 'lucide-solid';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation/navigation';
import { labelProtocol } from '../../lib/format/labels';
import { errorRateTone } from '../../lib/format/failure-rate';
import { providerStatus, providerStatusLabel, type ProviderStatusTone } from '../../lib/catalog/provider-status';
import type { Provider } from '../../lib/types';
import { buttonClass, dangerIconClass } from '../../components/ui/button-classes';
import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, presetCategory, type ProviderCatalogEntry, type ProviderMetric, type ProviderSort } from './providers.catalog';
import { createProvidersStore, type ConnectionState } from './providers.store';
import ProviderAvatarSolid from './detail/ProviderAvatar';
import ProviderCreateDialogSolid from './dialogs/ProviderCreateDialog';
import ProviderPresetSetupDialogSolid from './dialogs/ProviderPresetSetupDialog';
import ProviderDialogsSolid from './dialogs/ProviderDialogs';
import '../../styles/dialog.css';
import './providers.css';

export interface DashboardProvidersPageSolidProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
  onProviderCountChange: (count: number) => void;
  onNavigate?: (page: DashboardPageRoute) => void;
}

const statGrid = 'grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius)] border border-rule bg-rule min-[760px]:grid-cols-4';
const statTile = 'box-border min-h-32 min-w-0 bg-surface px-4 py-5 sm:px-5';
const statLabel = 'text-body text-muted';
const statValue = 'metric-value mt-2';
const statNote = 'mt-2 text-body text-muted';
const iconButton = 'grid size-7.5 shrink-0 place-items-center rounded-sm border border-rule bg-surface text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]';
const chipClass = 'inline-flex items-center gap-1 rounded-[6px] border border-rule bg-surface-2 px-[7px] py-0.5 text-micro whitespace-nowrap text-ink-2';
const badgeBase = 'inline-flex items-center gap-[5px] rounded-[999px] border px-2 py-0.5 text-micro font-medium leading-[1.55] whitespace-nowrap';
const statusDotBase = "inline-flex items-center gap-[5px] whitespace-nowrap text-[12px] text-inherit before:content-[''] before:size-[7px] before:shrink-0 before:rounded-[50%]";
const codeBase = 'inline-block min-w-9 font-[family-name:var(--mono)] text-[13px] font-medium';
const inputClass = 'w-full min-w-0 h-[34px] px-2.5 py-0 rounded-[8px] border border-rule bg-surface text-ink [outline:0] [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
const bannerFail = 'flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail [&_strong]:font-semibold';

const TONE_BADGE: Record<ProviderStatusTone, string> = {
  off: `${badgeBase} border-rule bg-surface-2 text-ink-3`,
  fail: `${badgeBase} border-[color-mix(in_srgb,var(--fail)_30%,var(--rule))] bg-fail-bg text-fail`,
  warn: `${badgeBase} border-[color-mix(in_srgb,var(--warn)_30%,var(--rule))] bg-warn/10 text-warn`,
  muted: `${badgeBase} border-rule bg-surface-2 text-muted`,
  ok: `${badgeBase} border-[color-mix(in_srgb,var(--ok)_28%,var(--rule))] bg-ok-bg text-ok`,
};
const TONE_DOT: Record<ProviderStatusTone, string> = {
  off: `${statusDotBase} before:bg-[color:var(--off)]`,
  fail: `${statusDotBase} before:bg-fail`,
  warn: `${statusDotBase} before:bg-warn`,
  muted: `${statusDotBase} before:bg-ink-3`,
  ok: `${statusDotBase} before:bg-ok`,
};
const TONE_RANK: Record<ProviderStatusTone, number> = { fail: 0, warn: 1, muted: 2, ok: 3, off: 4 };

function toneOf(provider: Provider, metric?: ProviderMetric): ProviderStatusTone {
  return providerStatus({
    enabled: provider.enabled,
    auth_type: provider.auth_type,
    api_key_count: provider.api_key_count,
    invalid_api_key_count: provider.invalid_api_key_count,
    requests: metric?.requests,
    failures: metric?.failures,
  }).tone;
}

function statusOf(provider: Provider, tr: Translate, metric?: ProviderMetric): { label: string; badge: string; dot: string; reason: string | null } {
  const status = providerStatus({
    enabled: provider.enabled,
    auth_type: provider.auth_type,
    api_key_count: provider.api_key_count,
    invalid_api_key_count: provider.invalid_api_key_count,
    requests: metric?.requests,
    failures: metric?.failures,
  });
  const reason = status.key === 'erroring' && metric
    ? tr('{failures} of {total} requests failed ({rate})', { failures: metric.failures, total: metric.requests, rate: `${metric.errorRate}%` })
    : status.key === 'unavailable' ? tr('Add a key to start sending requests') : null;
  return { label: providerStatusLabel(status, tr), badge: TONE_BADGE[status.tone], dot: TONE_DOT[status.tone], reason };
}

function errorClass(metric: ProviderMetric): string {
  const tone = errorRateTone(metric.failures, metric.requests);
  return `${codeBase} ${tone === 'fail' ? 'text-fail' : tone === 'warn' ? 'text-warn' : 'text-ok'}`;
}

function ProviderActions(props: { entry: ProviderCatalogEntry; store: ReturnType<typeof createProvidersStore>; tr: Translate }) {
  const provider = () => props.entry.provider;
  const pending = () => !provider() && props.store.creatingPresetId !== null;
  const needsEndpoint = () => !provider() && !props.entry.preset.default_base_url?.trim();
  const toggleLabel = () => props.tr(provider()?.enabled === false ? 'Enable' : 'Pause');
  return (
    <div class="flex flex-wrap items-center gap-1">
      <button class={iconButton} type="button" aria-label={props.tr('Details')} title={props.tr('Details')} disabled={pending()} onClick={() => void props.store.runEntryAction(props.entry, 'details')}><Eye size={16} aria-hidden="true" /></button>
      <button class={iconButton} type="button" aria-label={props.tr('Test')} title={props.tr('Test')} disabled={pending() || needsEndpoint()} onClick={() => void props.store.runEntryAction(props.entry, 'test')}><FlaskConical size={16} aria-hidden="true" /></button>
      <button class={iconButton} type="button" aria-label={toggleLabel()} title={toggleLabel()} disabled={pending() || needsEndpoint()} onClick={() => void props.store.runEntryAction(props.entry, 'toggle')}><Power size={16} aria-hidden="true" /></button>
      <Show when={provider()?.adapter_id === 'generic'}><button class={dangerIconClass(iconButton, { staticDanger: true })} type="button" aria-label={props.tr('Delete')} title={props.tr('Delete')} onClick={() => props.store.openDelete(provider()!)}><Trash2 size={16} aria-hidden="true" /></button></Show>
    </div>
  );
}

function ProviderCardContent(props: { entry: ProviderCatalogEntry; store: ReturnType<typeof createProvidersStore>; tr: Translate; className?: string }) {
  const provider = () => props.entry.provider;
  const name = () => provider()?.name ?? props.entry.preset.name;
  const id = () => provider()?.id ?? props.entry.preset.adapter_id;
  const status = () => provider() ? statusOf(provider()!, props.tr, props.store.metricMap.get(provider()!.id)) : null;
  const category = () => props.tr(CATEGORY_LABEL_KEYS[presetCategory(props.entry.preset)]);
  const protocol = () => labelProtocol(String(provider()?.preferred_protocol ?? props.entry.preset.default_preferred_protocol), props.tr);
  return (
    <article class={`grid min-w-0 content-start gap-3 rounded-[var(--radius)] border border-rule bg-surface p-4 ${props.className ?? ''}`}>
      <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2">
          <ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? props.entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? props.entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${props.entry.preset.id}`} size="card" />
          <div class="min-w-0"><h3 class="m-0 truncate text-body font-semibold">{name()}</h3><p class="m-0 truncate font-mono text-micro text-muted">{id()} · {category()}</p></div>
        </div>
        <Show when={status()}>{(item) => <span class={item().badge}><span class={item().dot} />{item().label}</span>}</Show>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <span class={chipClass}>{protocol()}</span>
        <Show when={provider()}>{(item) => <><span class={chipClass}>{props.store.fmtKeys(item())}{(item().invalid_api_key_count ?? 0) > 0 ? ` · ${item().invalid_api_key_count} ${props.tr('Invalid')}` : ''}</span><span class={chipClass}>{item().model_count ?? 0} {props.tr('models')}</span></>}</Show>
      </div>
      <div class="border-t border-rule pt-2.5"><ProviderActions entry={props.entry} store={props.store} tr={props.tr} /></div>
    </article>
  );
}

export default function DashboardProvidersPageSolid(props: DashboardProvidersPageSolidProps) {
  const store = createProvidersStore(() => props.tr, props.onConnectionChange, props.onProviderCountChange, (id) => props.onNavigate?.(`provider-detail:${id}`));
  onMount(store.mount);
  onCleanup(store.dispose);

  const categoryLabel = (entry: ProviderCatalogEntry) => props.tr(CATEGORY_LABEL_KEYS[presetCategory(entry.preset)]);
  const [catalogChoice, setCatalogChoice] = createSignal<boolean | null>(null);
  const catalogOpen = () => catalogChoice() ?? store.providers.length === 0;
  const configured = createMemo(() => {
    const rows = store.filteredProviders.filter((entry) => entry.provider);
    if (store.sortBy !== 'priority') return rows;
    return [...rows].sort((a, b) => TONE_RANK[toneOf(a.provider!, store.metricMap.get(a.provider!.id))] - TONE_RANK[toneOf(b.provider!, store.metricMap.get(b.provider!.id))]);
  });
  const catalog = createMemo(() => store.filteredProviders.filter((entry) => !entry.provider));
  const filtersActive = () => store.search !== '' || store.statusFilter !== 'all' || store.categoryFilter !== 'all';

  return (
    <div class="grid min-w-0 content-start gap-9 max-[720px]:gap-6.5">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div><h1 class="m-0 text-[26px] font-semibold tracking-[-0.02em]">{props.tr('Providers')}</h1><p class="mt-1.5 text-sm text-muted">{props.tr('Manage upstream AI providers, credentials, and synced models.')}</p></div>
        <div class="flex flex-wrap gap-2">
          <button class={buttonClass()} type="button" onClick={() => void store.runAllTests()} disabled={store.testRunning}>{props.tr('Test all')}</button>
          <button class={buttonClass()} type="button" disabled={store.reloadingPresets} onClick={() => void store.handleReloadProviderPresets()}>{store.reloadingPresets ? props.tr('Reloading…') : props.tr('Reload YAML')}</button>
          <button class={buttonClass('solid')} type="button" onClick={store.openCustomProvider}>{props.tr('Add a custom provider')}</button>
        </div>
      </header>

      <Show when={store.errorMessage}>{(message) => <div class={bannerFail} role="alert"><div class="min-w-0 [&_p]:opacity-90"><strong>{props.tr('Could not load providers')}</strong><p>{message()}</p></div><button class={buttonClass('default', 'sm')} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>}</Show>
      <Show when={!store.errorMessage && store.loading}>
        <dl class={statGrid} aria-label={props.tr('Loading')}>{[0, 1, 2, 3].map((index) => <div class="min-h-28 min-w-0 bg-surface px-4 py-4 sm:px-5" data-skeleton={index}><dt class={statLabel}>{props.tr('Loading')}</dt><dd class="mt-1.5 metric-value">—</dd></div>)}</dl>
      </Show>
      <Show when={!store.errorMessage && !store.loading}>
        <>
          <dl class={`box-border min-h-33 ${statGrid}`}>
            <div class={statTile}><dt class={statLabel}>{props.tr('Total Providers')}</dt><dd class={statValue}>{store.providers.length}</dd><p class={statNote}>{store.enabledCount} {props.tr('Enabled')} · {store.invalidKeys} {props.tr('Invalid')}</p></div>
            <div class={statTile}><dt class={statLabel}>{props.tr('Credentials')}</dt><dd class={statValue}>{store.totalKeys}</dd><p class={statNote}>{store.invalidKeys} {props.tr('Invalid')} · {store.providers.length - store.enabledCount} {props.tr('Disabled')}</p></div>
            <div class={statTile}><dt class={statLabel}>{props.tr('Synced Models')}</dt><dd class={statValue}>{store.enabledModels}<small class="ml-1 text-base font-medium text-muted">/ {store.totalModels}</small></dd><p class={statNote}>{props.tr('Enabled')} · {props.tr('Providers')}</p></div>
            <div class={statTile}><dt class={statLabel}>{props.tr('Requests')}</dt><dd class={statValue}>{formatCount(store.totalRequests, props.locale)}</dd><p class={statNote}>{props.tr('Error rate')} {store.errorRate}%</p></div>
          </dl>

          <section class="mt-1 grid min-w-0 content-start gap-2.5">
            <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="m-0 text-base font-semibold">{props.tr('Configured providers')}</h2><p class="mt-1 text-xs text-muted">{store.providers.length} {props.tr('Providers')} · {store.enabledCount} {props.tr('Enabled')} · {store.totalKeys} {props.tr('Credentials')}</p></div><button class={`${buttonClass('default', 'sm')} translate-y-2 max-[720px]:translate-y-0`} type="button" onClick={() => void store.load()}>{props.tr('Refresh current page')}</button></div>
            <div class="mt-4 flex min-w-0 flex-wrap items-end gap-2.5 max-[720px]:mt-2">
              <label class="grid min-w-55 flex-[1_1_240px] gap-1.5"><span class="sr-only">{props.tr('Search providers')}</span><input class={inputClass} type="search" placeholder={props.tr('Search providers...')} value={store.search} onInput={(event) => { store.search = event.currentTarget.value; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Providers')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Providers') }} value={store.categoryFilter} items={[{ value: 'all', label: props.tr('All') }, ...CATEGORY_ORDER.map((category) => ({ value: category, label: props.tr(CATEGORY_LABEL_KEYS[category]) }))]} onValueChange={(next) => { store.categoryFilter = next; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Status')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by status') }} value={store.statusFilter} items={[{ value: 'all', label: props.tr('All statuses') }, { value: 'enabled', label: props.tr('Enabled') }, { value: 'disabled', label: props.tr('Disabled') }]} onValueChange={(next) => { store.statusFilter = next; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Sort by')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Sort by') }} value={store.sortBy} items={[{ value: 'priority', label: props.tr('Priority') }, { value: 'name', label: props.tr('Name A–Z') }, { value: 'requests', label: props.tr('Requests') }, { value: 'latency', label: props.tr('Latency') }]} onValueChange={(next) => { store.sortBy = next as ProviderSort; }} /></label>
              <button class={`${buttonClass('default', 'sm')} ml-auto`} type="button" aria-expanded={catalogOpen()} onClick={() => setCatalogChoice(!catalogOpen())}>{props.tr(catalogOpen() ? 'Hide catalog' : 'Browse catalog')}</button>
            </div>

            <Show when={configured().length > 0} fallback={<div class="grid justify-items-start gap-1.5 py-5 text-sm">
              <Show when={filtersActive()} fallback={<><strong>{props.tr('Add a provider from the catalog to start.')}</strong></>}>
                <strong>{props.tr('No providers match the current filters.')}</strong>
                <p class="m-0 text-xs text-muted">{props.tr('Try a different search, or clear the filter.')}</p>
                <button class={buttonClass('default', 'sm')} type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button>
              </Show>
            </div>}>
              <div class="overflow-x-auto" data-providers><table class="providers-table w-full border-collapse text-xs leading-[1.55]">
                <thead><tr class="border-b border-rule text-left text-muted"><th class="px-2 py-2">{props.tr('Provider')}</th><th class="px-2 py-2">{props.tr('Status')}</th><th class="px-2 py-2 text-right">{props.tr('Credentials')}</th><th class="px-2 py-2 text-right">{props.tr('Models')}</th><th class="px-2 py-2 text-right">{props.tr('Requests')}</th><th class="px-2 py-2 text-right">{props.tr('Latency')}</th><th class="px-2 py-2 text-right">{props.tr('Error rate')}</th><th class="px-2 py-2 text-right">{props.tr('Actions')}</th></tr></thead>
                <tbody><For each={configured()}>{(entry) => {
                  const provider = () => entry.provider!;
                  const metric = () => store.metricMap.get(provider().id);
                  const status = () => statusOf(provider(), props.tr, metric());
                  return <tr class="h-16.5 cursor-pointer border-b border-rule align-middle last:border-0 hover:bg-hover" data-clickable="true" tabIndex={0} onClick={(event) => { if (!(event.target instanceof Element && event.target.closest('button'))) store.openDetail(provider()); }} onKeyDown={(event) => { if (event.target === event.currentTarget && event.key === 'Enter') store.openDetail(provider()); }}>
                    <td data-label={props.tr('Provider')} class="px-2 py-2.5"><div class="flex min-w-0 items-center gap-2.5"><ProviderAvatarSolid name={provider().name} logoUrl={provider().logo_url} adapterId={provider().adapter_id} providerId={provider().id} size="table" /><div class="min-w-0"><strong class="block font-semibold">{provider().name}</strong><span class="block truncate font-mono text-micro text-muted">{provider().id} · {categoryLabel(entry)}</span></div></div></td>
                    <td data-label={props.tr('Status')} class="px-2 py-2.5"><span class={status().badge}><span class={status().dot} />{status().label}</span><Show when={status().reason}>{(reason) => <span class="mt-1 block text-micro text-muted">{reason()}</span>}</Show></td>
                    <td data-label={props.tr('Credentials')} class="px-2 py-2.5 text-right tabular-nums">{provider().api_key_count ?? 0}<Show when={(provider().invalid_api_key_count ?? 0) > 0}><span class="text-fail"> ({provider().invalid_api_key_count} {props.tr('Invalid')})</span></Show></td>
                    <td data-label={props.tr('Models')} class="px-2 py-2.5 text-right tabular-nums">{provider().model_count ?? 0}</td>
                    <td data-label={props.tr('Requests')} class="px-2 py-2.5 text-right tabular-nums">{formatCount(metric()?.requests ?? 0, props.locale)}</td>
                    <td data-label={props.tr('Latency')} class="px-2 py-2.5 text-right tabular-nums">{metric()?.latency ? `${formatCount(Math.round(metric()!.latency), props.locale)} ms` : '—'}</td>
                    <td data-label={props.tr('Error rate')} class="px-2 py-2.5 text-right">{metric() && metric()!.requests > 0 ? <span class={errorClass(metric()!)}>{metric()!.errorRate}%</span> : <span class="text-muted">—</span>}</td>
                    <td data-label={props.tr('Actions')} class="px-2 py-2.5"><div class="flex justify-end"><ProviderActions entry={entry} store={store} tr={props.tr} /></div></td>
                  </tr>;
                }}</For></tbody>
              </table></div>
            </Show>

            <Show when={catalogOpen()}>
              <section class="mt-4 grid min-w-0 content-start gap-2.5" aria-label={props.tr('Browse catalog')}>
                <h2 class="m-0 text-base font-semibold">{props.tr('Browse catalog')}</h2>
                <div class="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3">
                  <For each={catalog()}>{(entry) => <ProviderCardContent entry={entry} store={store} tr={props.tr} />}</For>
                </div>
              </section>
            </Show>
          </section>
        </>
      </Show>

      <ProviderCreateDialogSolid getOpen={() => store.createDialogOpen} getPresets={() => store.presets} tr={props.tr} onClose={() => { store.createDialogOpen = false; }} onSaved={(id) => { store.createDialogOpen = false; void store.finishProviderSetup(id); }} />
      <ProviderPresetSetupDialogSolid getOpen={() => store.setupDialogOpen} getPreset={() => store.setupPreset} tr={props.tr} onClose={store.closePresetSetup} onCreated={(id) => { store.closePresetSetup(); void store.finishProviderSetup(id); }} />
      <ProviderDialogsSolid store={store} tr={props.tr} />
    </div>
  );
}
