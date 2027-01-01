import SelectOptions from '../../components/ui/SelectOptions';
import { For, onCleanup, onMount, Show } from 'solid-js';
import { Eye, FlaskConical, Power, Trash2 } from 'lucide-solid';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation';
import { labelProtocol } from '../../lib/labels';
import type { Provider } from '../../lib/types';
import { buttonClass, dangerIconClass } from '../../components/ui/button-classes';
import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, presetCategory, type ProviderCatalogEntry, type ProviderSort } from './providers.catalog';
import { createProvidersStore, type ConnectionState } from './providers.store';
import ProviderAvatarSolid from './ProviderAvatar';
import ProviderCreateDialogSolid from './ProviderCreateDialog';
import ProviderPresetSetupDialogSolid from './ProviderPresetSetupDialog';
import ProviderDialogsSolid from './ProviderDialogs';
import '../../styles/dialog.css';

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
const viewButton = (active: boolean) => `h-7.5 px-2 text-xs ${active ? 'bg-solid text-[var(--solid-ink)]' : 'bg-transparent text-muted hover:text-ink'}`;
const chipClass = 'inline-flex items-center gap-1 rounded-[6px] border border-rule bg-surface-2 px-[7px] py-0.5 text-micro whitespace-nowrap text-ink-2';
const badgeBase = 'inline-flex items-center gap-[5px] rounded-[999px] border px-2 py-0.5 text-micro font-medium leading-[1.55] whitespace-nowrap';
const statusDotBase = "inline-flex items-center gap-[5px] whitespace-nowrap text-[12px] text-inherit before:content-[''] before:size-[7px] before:shrink-0 before:rounded-[50%]";
const codeBase = 'inline-block min-w-9 font-[family-name:var(--mono)] text-[13px] font-medium';
const inputClass = 'w-full min-w-0 h-[34px] px-2.5 py-0 rounded-[8px] border border-rule bg-surface text-ink [outline:0] [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
const bannerFail = 'flex items-start gap-2.5 rounded-[9px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[13px] py-[11px] text-[12.5px] leading-[1.5] text-fail [&_strong]:font-semibold';

function statusOf(provider: Provider, tr: Translate): { label: string; badge: string; dot: string } {
  if (!provider.enabled) return { label: tr('Paused'), badge: `${badgeBase} border-rule bg-surface-2 text-ink-3`, dot: `${statusDotBase} before:bg-[color:var(--off)]` };
  if ((provider.invalid_api_key_count ?? 0) > 0) return { label: tr('Invalid'), badge: `${badgeBase} border-[color-mix(in_srgb,var(--fail)_30%,var(--rule))] bg-fail-bg text-fail`, dot: `${statusDotBase} before:bg-fail` };
  return { label: tr('Enabled'), badge: `${badgeBase} border-[color-mix(in_srgb,var(--ok)_28%,var(--rule))] bg-ok-bg text-ok`, dot: `${statusDotBase} before:bg-ok` };
}

function errorClass(rate: number): string {
  return rate >= 3 ? `${codeBase} text-fail` : rate >= 1 ? `${codeBase} text-warn` : `${codeBase} text-ok`;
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
  const status = () => provider() ? statusOf(provider()!, props.tr) : null;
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

function MobileProviderCard(props: { entry: ProviderCatalogEntry; store: ReturnType<typeof createProvidersStore>; tr: Translate }) {
  const provider = () => props.entry.provider;
  const status = () => provider() ? statusOf(provider()!, props.tr) : null;
  const name = () => provider()?.name ?? props.entry.preset.name;
  const id = () => provider()?.id ?? props.entry.preset.adapter_id;
  return (
    <li class="min-w-0 overflow-hidden rounded-xl border border-rule bg-surface p-3">
      <div class="grid min-w-0 gap-2.5">
        <div class="flex min-w-0 items-center gap-2.5">
          <ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? props.entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? props.entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${props.entry.preset.id}`} size="card" />
          <div class="min-w-0 flex-1"><strong class="block truncate text-body font-semibold">{name()}</strong><span class="block truncate font-mono text-micro text-muted">{id()} · {props.tr(CATEGORY_LABEL_KEYS[presetCategory(props.entry.preset)])}</span></div>
          <Show when={status()}>{(item) => <span class={`${item().badge} shrink-0`}>{item().label}</span>}</Show>
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <span class={chipClass}>{labelProtocol(String(provider()?.preferred_protocol ?? props.entry.preset.default_preferred_protocol), props.tr)}</span>
          <Show when={provider()}>{(item) => <><span class={chipClass}>{props.store.fmtKeys(item())}{(item().invalid_api_key_count ?? 0) > 0 ? ` · ${item().invalid_api_key_count} ${props.tr('Invalid')}` : ''}</span><span class={chipClass}>{item().model_count ?? 0} {props.tr('models')}</span></>}</Show>
        </div>
        <ProviderActions entry={props.entry} store={props.store} tr={props.tr} />
      </div>
    </li>
  );
}

export default function DashboardProvidersPageSolid(props: DashboardProvidersPageSolidProps) {
  const store = createProvidersStore(() => props.tr, props.onConnectionChange, props.onProviderCountChange, (id) => props.onNavigate?.(`provider-detail:${id}`));
  onMount(store.mount);
  onCleanup(store.dispose);

  const categoryLabel = (entry: ProviderCatalogEntry) => props.tr(CATEGORY_LABEL_KEYS[presetCategory(entry.preset)]);

  return (
    <div class="grid min-w-0 content-start gap-9 max-[720px]:gap-6.5">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div><h1 class="m-0 text-[28px] font-semibold tracking-[-0.02em]">{props.tr('Providers')}</h1><p class="mt-1.5 text-sm text-muted">{props.tr('Manage upstream AI providers, credentials, and synced models.')}</p></div>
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
            <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="m-0 text-base font-semibold">{props.tr('Providers')}</h2><p class="mt-1 text-xs text-muted">{store.providers.length} {props.tr('Providers')} · {store.enabledCount} {props.tr('Enabled')} · {store.totalKeys} {props.tr('Credentials')}</p></div><button class={`${buttonClass('default', 'sm')} translate-y-2 max-[720px]:translate-y-0`} type="button" onClick={() => void store.load()}>{props.tr('Refresh current page')}</button></div>
            <div class="mt-4 flex min-w-0 flex-wrap items-end gap-2.5 max-[720px]:mt-2">
              <label class="grid min-w-55 flex-[1_1_240px] gap-1.5"><span class="sr-only">{props.tr('Search providers')}</span><input class={inputClass} type="search" placeholder={props.tr('Search providers...')} value={store.search} onInput={(event) => { store.search = event.currentTarget.value; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Providers')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Providers') }} value={store.categoryFilter} items={[{ value: 'all', label: props.tr('All') }, ...CATEGORY_ORDER.map((category) => ({ value: category, label: props.tr(CATEGORY_LABEL_KEYS[category]) }))]} onValueChange={(next) => { store.categoryFilter = next; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Status')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Filter by status') }} value={store.statusFilter} items={[{ value: 'all', label: props.tr('All statuses') }, { value: 'enabled', label: props.tr('Enabled') }, { value: 'disabled', label: props.tr('Disabled') }]} onValueChange={(next) => { store.statusFilter = next; }} /></label>
              <label class="grid min-w-37.5 flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Sort by')}</span><SelectOptions class="w-full" display={{ ariaLabel: props.tr('Sort by') }} value={store.sortBy} items={[{ value: 'priority', label: props.tr('Priority') }, { value: 'name', label: props.tr('Name A–Z') }, { value: 'requests', label: props.tr('Requests') }, { value: 'latency', label: props.tr('Latency') }]} onValueChange={(next) => { store.sortBy = next as ProviderSort; }} /></label>
              <div class="ml-auto inline-flex max-w-full overflow-hidden rounded-lg border border-rule bg-surface" role="group" aria-label={props.tr('Card view')}>
                <button class={viewButton(store.viewMode === 'cards')} type="button" aria-pressed={store.viewMode === 'cards'} onClick={() => { store.viewMode = 'cards'; }}>{props.tr('Card view')}</button>
                <button class={viewButton(store.viewMode === 'table')} type="button" aria-pressed={store.viewMode === 'table'} onClick={() => { store.viewMode = 'table'; }}>{props.tr('Table view')}</button>
              </div>
            </div>

            <Show when={store.filteredProviders.length > 0} fallback={<div class="grid justify-items-start gap-1.5 py-5 text-sm"><strong>{props.tr('No providers match the current filters.')}</strong><p class="m-0 text-xs text-muted">{props.tr('Try a different search, or clear the filter.')}</p><button class={buttonClass('default', 'sm')} type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button></div>}>
              <Show when={store.viewMode === 'table'} fallback={<>
                <div class="hidden grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3 min-[721px]:grid">
                  <For each={store.filteredProviders}>{(entry) => <ProviderCardContent entry={entry} store={store} tr={props.tr} />}</For>
                </div>
                <ul class="hidden min-w-0 gap-2 p-0 max-[720px]:grid" aria-label={props.tr('Providers')}>
                  <For each={store.filteredProviders}>{(entry) => <MobileProviderCard entry={entry} store={store} tr={props.tr} />}</For>
                </ul>
              </>}>
                <div class="hidden overflow-x-auto min-[721px]:block"><table class="w-full border-collapse text-xs leading-[1.55]">
                  <thead><tr class="border-b border-rule text-left text-muted"><th class="px-2 py-2">{props.tr('Provider')}</th><th class="px-2 py-2">{props.tr('Status')}</th><th class="px-2 py-2 text-right">{props.tr('Credentials')}</th><th class="px-2 py-2 text-right">{props.tr('Models')}</th><th class="px-2 py-2 text-right">{props.tr('Requests')}</th><th class="px-2 py-2 text-right">{props.tr('Latency')}</th><th class="px-2 py-2 text-right">{props.tr('Error rate')}</th><th class="px-2 py-2 text-right">{props.tr('Actions')}</th></tr></thead>
                  <tbody><For each={store.filteredProviders}>{(entry) => {
                    const provider = () => entry.provider;
                    const status = () => provider() ? statusOf(provider()!, props.tr) : null;
                    const metric = () => provider() ? store.metricMap.get(provider()!.id) : undefined;
                    const name = () => provider()?.name ?? entry.preset.name;
                    const id = () => provider()?.id ?? entry.preset.adapter_id;
                    return <tr class={`h-16.5 border-b border-rule align-middle last:border-0 hover:bg-hover ${provider() ? 'cursor-pointer' : ''}`} data-clickable={provider() ? 'true' : undefined} tabIndex={provider() ? 0 : undefined} onClick={(event) => { if (provider() && !(event.target instanceof Element && event.target.closest('button'))) store.openDetail(provider()!); }} onKeyDown={(event) => { if (provider() && event.target === event.currentTarget && event.key === 'Enter') store.openDetail(provider()!); }}>
                      <td class="px-2 py-2.5"><div class="flex min-w-0 items-center gap-2.5"><ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${entry.preset.id}`} size="table" /><div class="min-w-0"><strong class="block font-semibold">{name()}</strong><span class="block truncate font-mono text-micro text-muted">{id()} · {categoryLabel(entry)}</span></div></div></td>
                      <td class="px-2 py-2.5"><Show when={status()} fallback="—">{(item) => <span class={item().badge}>{item().label}</span>}</Show></td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{provider()?.api_key_count ?? 0}<Show when={(provider()?.invalid_api_key_count ?? 0) > 0}><span class="text-fail"> ({provider()?.invalid_api_key_count})</span></Show></td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{provider()?.model_count ?? 0}</td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{formatCount(metric()?.requests ?? 0, props.locale)}</td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{metric()?.latency ? `${formatCount(Math.round(metric()!.latency), props.locale)} ms` : '—'}</td>
                      <td class="px-2 py-2.5 text-right">{metric() && metric()!.requests > 0 ? <span class={errorClass(metric()!.errorRate)}>{metric()!.errorRate}%</span> : <span class="text-muted">—</span>}</td>
                      <td class="px-2 py-2.5"><div class="flex justify-end"><ProviderActions entry={entry} store={store} tr={props.tr} /></div></td>
                    </tr>;
                  }}</For></tbody>
                </table></div>
              </Show>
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
