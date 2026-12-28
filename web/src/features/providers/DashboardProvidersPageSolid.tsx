import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { Eye, FlaskConical, Power, Trash2 } from 'lucide-solid';
import { formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import type { DashboardPageRoute } from '../../lib/navigation';
import { labelProtocol } from '../../lib/labels';
import type { Provider } from '../../lib/types';
import { CATEGORY_LABEL_KEYS, CATEGORY_ORDER, presetCategory, type ProviderCatalogEntry, type ProviderSort } from './providers.catalog';
import { createProvidersStore, type ConnectionState } from './providers.store';
import ProviderAvatarSolid from './ProviderAvatarSolid';
import ProviderCreateDialogSolid from './ProviderCreateDialogSolid';
import ProviderPresetSetupDialogSolid from './ProviderPresetSetupDialogSolid';
import ProviderDialogsSolid from './ProviderDialogsSolid';
import '../../styles/dialog.css';

export interface DashboardProvidersPageSolidProps {
  tr: Translate;
  locale: Locale;
  onConnectionChange: (state: ConnectionState) => void;
  onProviderCountChange: (count: number) => void;
  onNavigate?: (page: DashboardPageRoute) => void;
}

function statusOf(provider: Provider, tr: Translate): { label: string; badge: string; dot: string } {
  if (!provider.enabled) return { label: tr('Paused'), badge: 'badge--off', dot: '' };
  if ((provider.invalid_api_key_count ?? 0) > 0) return { label: tr('Invalid'), badge: 'badge--fail', dot: 'status--fail' };
  return { label: tr('Enabled'), badge: 'badge--ok', dot: 'status--ok' };
}

function errorClass(rate: number): string {
  return rate >= 3 ? 'code--fail' : rate >= 1 ? 'code--warn' : 'code--ok';
}

const iconButton = 'grid size-[30px] shrink-0 place-items-center rounded-[8px] border border-[var(--rule)] bg-surface text-ink-2 transition-colors hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]';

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
      <Show when={provider()?.adapter_id === 'generic'}><button class={`${iconButton} text-[var(--fail)] hover:bg-[var(--fail)]/10 hover:text-[var(--fail)]`} type="button" aria-label={props.tr('Delete')} title={props.tr('Delete')} onClick={() => props.store.openDelete(provider()!)}><Trash2 size={16} aria-hidden="true" /></button></Show>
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
    <article class={`grid min-w-0 content-start gap-3 rounded-[10px] border border-[var(--rule)] bg-surface p-4 ${props.className ?? ''}`}>
      <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div class="flex min-w-0 items-center gap-2">
          <ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? props.entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? props.entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${props.entry.preset.id}`} size="card" />
          <div class="min-w-0"><h3 class="m-0 truncate text-[13px] font-semibold">{name()}</h3><p class="m-0 truncate font-mono text-[11px] text-muted">{id()} · {category()}</p></div>
        </div>
        <Show when={status()}>{(item) => <span class={`badge ${item().badge}`}><span class={`status ${item().dot}`} style={{ color: 'inherit' }} />{item().label}</span>}</Show>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-1.5">
        <span class="chip">{protocol()}</span>
        <Show when={provider()}>{(item) => <><span class="chip">{props.store.fmtKeys(item())}{(item().invalid_api_key_count ?? 0) > 0 ? ` · ${item().invalid_api_key_count} ${props.tr('Invalid')}` : ''}</span><span class="chip">{item().model_count ?? 0} {props.tr('models')}</span></>}</Show>
      </div>
      <div class="border-t border-[var(--rule)] pt-2.5"><ProviderActions entry={props.entry} store={props.store} tr={props.tr} /></div>
    </article>
  );
}

function MobileProviderCard(props: { entry: ProviderCatalogEntry; store: ReturnType<typeof createProvidersStore>; tr: Translate }) {
  const provider = () => props.entry.provider;
  const status = () => provider() ? statusOf(provider()!, props.tr) : null;
  const name = () => provider()?.name ?? props.entry.preset.name;
  const id = () => provider()?.id ?? props.entry.preset.adapter_id;
  return (
    <li class="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface p-3">
      <div class="grid min-w-0 gap-2.5">
        <div class="flex min-w-0 items-center gap-2.5">
          <ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? props.entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? props.entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${props.entry.preset.id}`} size="card" />
          <div class="min-w-0 flex-1"><strong class="block truncate text-[13px] font-semibold">{name()}</strong><span class="block truncate font-mono text-[11px] text-muted">{id()} · {props.tr(CATEGORY_LABEL_KEYS[presetCategory(props.entry.preset)])}</span></div>
          <Show when={status()}>{(item) => <span class={`badge shrink-0 ${item().badge}`}>{item().label}</span>}</Show>
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-1.5">
          <span class="chip">{labelProtocol(String(provider()?.preferred_protocol ?? props.entry.preset.default_preferred_protocol), props.tr)}</span>
          <Show when={provider()}>{(item) => <><span class="chip">{props.store.fmtKeys(item())}{(item().invalid_api_key_count ?? 0) > 0 ? ` · ${item().invalid_api_key_count} ${props.tr('Invalid')}` : ''}</span><span class="chip">{item().model_count ?? 0} {props.tr('models')}</span></>}</Show>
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
    <div class="grid min-w-0 content-start gap-[37px] max-[720px]:gap-[26px]">
      <header class="flex flex-wrap items-end justify-between gap-[16px]">
        <div><h1 class="m-0 text-[28px] font-semibold tracking-[-0.02em]">{props.tr('Providers')}</h1><p class="mt-1.5 text-sm text-muted">{props.tr('Manage upstream AI providers, credentials, and synced models.')}</p></div>
            <div class="flex flex-wrap gap-[8px]">
          <button class="btn" type="button" onClick={() => void store.runAllTests()} disabled={store.testRunning}>{props.tr('Test all')}</button>
          <button class="btn" type="button" disabled={store.reloadingPresets} onClick={() => void store.handleReloadProviderPresets()}>{store.reloadingPresets ? props.tr('Reloading…') : props.tr('Reload YAML')}</button>
          <button class="btn btn--solid" type="button" onClick={store.openCustomProvider}>{props.tr('Add a custom provider')}</button>
        </div>
      </header>

      <Show when={store.errorMessage}>{(message) => <div class="banner banner--fail" role="alert"><div class="banner-body"><strong>{props.tr('Could not load providers')}</strong><p>{message()}</p></div><button class="btn btn--sm" type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>}</Show>
      <Show when={!store.errorMessage && store.loading}>
        <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius)] border border-[var(--rule)] bg-[var(--rule)] min-[760px]:grid-cols-4" aria-label={props.tr('Loading')}>{[0, 1, 2, 3].map((index) => <div class="min-h-28 min-w-0 bg-surface px-4 py-4 sm:px-5" data-skeleton={index}><dt class="text-[13px] text-muted">{props.tr('Loading')}</dt><dd class="mt-1.5 text-[26px]">—</dd></div>)}</dl>
      </Show>
      <Show when={!store.errorMessage && !store.loading}>
        <>
          <dl class="box-border grid min-h-[131px] grid-cols-2 gap-px overflow-hidden rounded-[var(--radius)] border border-[var(--rule)] bg-[var(--rule)] min-[760px]:grid-cols-4">
            <div class="box-border min-h-[129px] min-w-0 bg-surface px-4 py-5 sm:px-5"><dt class="text-[13px] text-muted">{props.tr('Total Providers')}</dt><dd class="mt-2 text-[26px] font-semibold tabular-nums">{store.providers.length}</dd><p class="mt-2 text-[13px] text-muted">{store.enabledCount} {props.tr('Enabled')} · {store.invalidKeys} {props.tr('Invalid')}</p></div>
            <div class="box-border min-h-[129px] min-w-0 bg-surface px-4 py-5 sm:px-5"><dt class="text-[13px] text-muted">{props.tr('Credentials')}</dt><dd class="mt-2 text-[26px] font-semibold tabular-nums">{store.totalKeys}</dd><p class="mt-2 text-[13px] text-muted">{store.invalidKeys} {props.tr('Invalid')} · {store.providers.length - store.enabledCount} {props.tr('Disabled')}</p></div>
            <div class="box-border min-h-[129px] min-w-0 bg-surface px-4 py-5 sm:px-5"><dt class="text-[13px] text-muted">{props.tr('Synced Models')}</dt><dd class="mt-2 text-[26px] font-semibold tabular-nums">{store.enabledModels}<small class="ml-1 text-[15px] font-medium text-muted">/ {store.totalModels}</small></dd><p class="mt-2 text-[13px] text-muted">{props.tr('Enabled')} · {props.tr('Providers')}</p></div>
            <div class="box-border min-h-[129px] min-w-0 bg-surface px-4 py-5 sm:px-5"><dt class="text-[13px] text-muted">{props.tr('Requests')}</dt><dd class="mt-2 text-[26px] font-semibold tabular-nums">{formatCount(store.totalRequests, props.locale)}</dd><p class="mt-2 text-[13px] text-muted">{props.tr('Error rate')} {store.errorRate}%</p></div>
          </dl>

          <section class="mt-[3px] grid min-w-0 content-start gap-[10px]">
            <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="m-0 text-base font-semibold">{props.tr('Providers')}</h2><p class="mt-1 text-xs text-muted">{store.providers.length} {props.tr('Providers')} · {store.enabledCount} {props.tr('Enabled')} · {store.totalKeys} {props.tr('Credentials')}</p></div><button class="btn btn--sm translate-y-2 max-[720px]:translate-y-0" type="button" onClick={() => void store.load()}>{props.tr('Refresh current page')}</button></div>
            <div class="mt-[15px] flex min-w-0 flex-wrap items-end gap-[10px] max-[720px]:mt-[8px]">
              <label class="grid min-w-[220px] flex-[1_1_240px] gap-1.5"><span class="sr-only">{props.tr('Search providers')}</span><input class="input" type="search" placeholder={props.tr('Search providers...')} value={store.search} onInput={(event) => { store.search = event.currentTarget.value; }} /></label>
              <label class="grid min-w-[150px] flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Providers')}</span><select class="select" value={store.categoryFilter} aria-label={props.tr('Providers')} onChange={(event) => { store.categoryFilter = event.currentTarget.value; }}><option value="all">{props.tr('All')}</option><For each={CATEGORY_ORDER}>{(category) => <option value={category}>{props.tr(CATEGORY_LABEL_KEYS[category])}</option>}</For></select></label>
              <label class="grid min-w-[150px] flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Status')}</span><select class="select" value={store.statusFilter} aria-label={props.tr('Filter by status')} onChange={(event) => { store.statusFilter = event.currentTarget.value; }}><option value="all">{props.tr('All statuses')}</option><option value="enabled">{props.tr('Enabled')}</option><option value="disabled">{props.tr('Disabled')}</option></select></label>
              <label class="grid min-w-[150px] flex-[0_1_170px] gap-1.5"><span class="sr-only">{props.tr('Sort by')}</span><select class="select" value={store.sortBy} aria-label={props.tr('Sort by')} onChange={(event) => { store.sortBy = event.currentTarget.value as ProviderSort; }}><option value="priority">{props.tr('Priority')}</option><option value="name">{props.tr('Name A–Z')}</option><option value="requests">{props.tr('Requests')}</option><option value="latency">{props.tr('Latency')}</option></select></label>
              <div class="ml-auto inline-flex max-w-full overflow-hidden rounded-lg border border-[var(--rule)] bg-surface" role="group" aria-label={props.tr('Card view')}>
                <button class={`h-[30px] px-2 text-xs ${store.viewMode === 'cards' ? 'bg-[var(--solid)] text-white' : 'text-muted hover:text-ink'}`} style={{ color: store.viewMode === 'cards' ? 'white' : undefined }} type="button" aria-pressed={store.viewMode === 'cards'} onClick={() => { store.viewMode = 'cards'; }}>{props.tr('Card view')}</button>
                <button class={`h-[30px] px-2 text-xs ${store.viewMode === 'table' ? 'bg-[var(--solid)] text-white' : 'text-muted hover:text-ink'}`} style={{ color: store.viewMode === 'table' ? 'white' : undefined }} type="button" aria-pressed={store.viewMode === 'table'} onClick={() => { store.viewMode = 'table'; }}>{props.tr('Table view')}</button>
              </div>
            </div>

            <Show when={store.filteredProviders.length > 0} fallback={<div class="grid justify-items-start gap-1.5 py-5 text-sm"><strong>{props.tr('No providers match the current filters.')}</strong><p class="m-0 text-xs text-muted">{props.tr('Try a different search, or clear the filter.')}</p><button class="btn btn--sm" type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button></div>}>
              <Show when={store.viewMode === 'table'} fallback={<>
                <div class="hidden grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3 min-[721px]:grid">
                  <For each={store.filteredProviders}>{(entry) => <ProviderCardContent entry={entry} store={store} tr={props.tr} />}</For>
                </div>
                <ul class="hidden min-w-0 gap-2 p-0 max-[720px]:grid" aria-label={props.tr('Providers')}>
                  <For each={store.filteredProviders}>{(entry) => <MobileProviderCard entry={entry} store={store} tr={props.tr} />}</For>
                </ul>
              </>}>
                <div class="hidden overflow-x-auto min-[721px]:block"><table class="w-full border-collapse text-xs leading-[1.55]">
                  <thead><tr class="border-b border-[var(--rule)] text-left text-muted"><th class="px-2 py-2">{props.tr('Provider')}</th><th class="px-2 py-2">{props.tr('Status')}</th><th class="px-2 py-2 text-right">{props.tr('Credentials')}</th><th class="px-2 py-2 text-right">{props.tr('Models')}</th><th class="px-2 py-2 text-right">{props.tr('Requests')}</th><th class="px-2 py-2 text-right">{props.tr('Latency')}</th><th class="px-2 py-2 text-right">{props.tr('Error rate')}</th><th class="px-2 py-2 text-right">{props.tr('Actions')}</th></tr></thead>
                  <tbody><For each={store.filteredProviders}>{(entry) => {
                    const provider = () => entry.provider;
                    const status = () => provider() ? statusOf(provider()!, props.tr) : null;
                    const metric = () => provider() ? store.metricMap.get(provider()!.id) : undefined;
                    const name = () => provider()?.name ?? entry.preset.name;
                    const id = () => provider()?.id ?? entry.preset.adapter_id;
                    return <tr class={`h-[66px] border-b border-[var(--rule)] align-middle last:border-0 hover:bg-hover ${provider() ? 'cursor-pointer' : ''}`} data-clickable={provider() ? 'true' : undefined} tabIndex={provider() ? 0 : undefined} onClick={(event) => { if (provider() && !(event.target instanceof Element && event.target.closest('button'))) store.openDetail(provider()!); }} onKeyDown={(event) => { if (provider() && event.target === event.currentTarget && event.key === 'Enter') store.openDetail(provider()!); }}>
                      <td class="px-2 py-2.5"><div class="flex min-w-0 items-center gap-2.5"><ProviderAvatarSolid name={name()} logoUrl={provider()?.logo_url ?? entry.preset.default_logo_url} adapterId={provider()?.adapter_id ?? entry.preset.adapter_id} providerId={provider()?.id ?? `preset:${entry.preset.id}`} size="table" /><div class="min-w-0"><strong class="block font-semibold">{name()}</strong><span class="block truncate font-mono text-[11px] text-muted">{id()} · {categoryLabel(entry)}</span></div></div></td>
                      <td class="px-2 py-2.5"><Show when={status()} fallback="—">{(item) => <span class={`badge ${item().badge}`}>{item().label}</span>}</Show></td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{provider()?.api_key_count ?? 0}<Show when={(provider()?.invalid_api_key_count ?? 0) > 0}><span class="text-[var(--fail)]"> ({provider()?.invalid_api_key_count})</span></Show></td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{provider()?.model_count ?? 0}</td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{formatCount(metric()?.requests ?? 0, props.locale)}</td>
                      <td class="px-2 py-2.5 text-right tabular-nums">{metric()?.latency ? `${formatCount(Math.round(metric()!.latency), props.locale)} ms` : '—'}</td>
                      <td class="px-2 py-2.5 text-right"><span class={`code ${errorClass(metric()?.errorRate ?? 0)}`}>{metric()?.errorRate ?? 0}%</span></td>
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
