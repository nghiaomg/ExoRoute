import { For, onCleanup, onMount, Show } from 'solid-js';
import type { Component as SvelteComponent } from 'svelte';
import { Eye, Pencil } from 'lucide-solid';
import LegacySvelteHost from '../../components/legacy/LegacySvelteHost';
import ApiKeyDetailPage from './ApiKeyDetailPage.svelte';
import type { DashboardPageRoute } from '../../lib/navigation';
import type { Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import type { GatewayApiKey } from '../../lib/types';
import { formatCount, formatCostMicroUsd } from '../../lib/format';
import { formatUtcTimestamp } from '../../lib/format-utc';
import { isStale } from './api-keys.data';
import { createApiKeysStore } from './api-keys.store';
import ApiKeyActionDialog from './ApiKeyActionDialog';
import ApiKeyFormDialog from './ApiKeyFormDialog';
import ApiKeyRowMenu from './ApiKeyRowMenu';
import ApiKeySecretDialog from './ApiKeySecretDialog';

export interface DashboardApiKeysPageProps {
  tr: Translate;
  locale: Locale;
  page?: DashboardPageRoute;
  onNavigate: (page: DashboardPageRoute) => void;
}

const button = 'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--rule)] bg-surface px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-55';
const iconButton = 'grid size-[30px] place-items-center rounded-lg border border-[var(--rule)] bg-surface text-muted hover:bg-surface-sunken';
const cell = 'border-b border-[var(--rule)] px-2.5 py-2.5 align-middle';
const headCell = 'border-b border-[var(--rule-strong)] px-2.5 py-2 text-left text-[11px] font-medium text-muted';

export default function DashboardApiKeysPage(props: DashboardApiKeysPageProps) {
  const store = createApiKeysStore(() => props.tr, () => props.locale, () => props.page ?? 'api-keys', props.onNavigate);
  onMount(() => { onCleanup(store.mount()); });

  const statusOf = (key: GatewayApiKey): { label: string; className: string } => {
    if (store.isExpired(key)) return { label: props.tr('Expired'), className: 'border-fail/30 bg-fail/10 text-fail' };
    if (!key.enabled) return { label: props.tr('Paused'), className: 'border-[var(--rule)] bg-surface-sunken text-muted' };
    return { label: props.tr('Active'), className: 'border-ok/30 bg-ok/10 text-ok' };
  };
  const budgetOf = (key: GatewayApiKey): { pct: number | null; className: string } => {
    if (key.max_cost_micro_usd == null) return { pct: null, className: '' };
    const pct = key.max_cost_micro_usd > 0 ? ((key.spent_cost_micro_usd ?? 0) / key.max_cost_micro_usd) * 100 : 100;
    return { pct: Math.min(100, Math.max(0, pct)), className: pct >= 95 ? 'bg-fail' : pct >= 80 ? 'bg-warn' : 'bg-ok' };
  };
  const scopeChips = (key: GatewayApiKey): string[] => {
    const providers = key.allowed_provider_ids ?? [];
    const models = key.allowed_models ?? [];
    if (!providers.length && !models.length) return [props.tr('All')];
    return [providers.length ? `${providers.length} ${props.tr('Providers')}` : props.tr('All providers'), models.length ? `${models.length} ${props.tr('models')}` : props.tr('All models')];
  };
  const expiryText = (key: GatewayApiKey): string => key.expires_at ? formatUtcTimestamp(key.expires_at, props.locale) ?? key.expires_at : props.tr('Never used');
  const copyPrefix = (key: GatewayApiKey) => void store.copyValue(key.id.slice(0, 12), props.tr('API key'));
  const detailProps = () => ({
    apiKey: store.detailKey,
    keyId: store.detailRouteId ?? '',
    loading: store.loading,
    error: store.error,
    tr: props.tr,
    locale: props.locale,
    actions: {
      onBack: () => props.onNavigate('api-keys'),
      onEdit: store.openEdit,
      onToggle: store.toggleEnabled,
      onNavigate: props.onNavigate,
      onRetry: () => void store.load(),
    },
  });

  return <div class="grid min-w-0 gap-[32px]">
    <Show when={store.detailRouteId} fallback={<>
      <header class="flex min-w-0 flex-wrap items-end justify-between gap-6">
        <div class="min-w-0"><h1 class="m-0 text-[26px] font-semibold tracking-[-0.02em] text-ink">{props.tr('API keys')}</h1><p class="mt-1.5 max-w-[72ch] text-[15px] text-muted">{props.tr('Client credentials for the gateway. Secrets are shown once at creation.')}</p></div>
        <button class={`${button} border-transparent bg-ink! text-surface! hover:opacity-90`} type="button" onClick={store.openCreate}>{props.tr('New API key')}</button>
      </header>
      <Show when={store.error} fallback={<>
        <dl class="grid min-w-0 grid-cols-2 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface min-[1100px]:grid-cols-4">
          <div class="min-w-0 border-b border-e border-[var(--rule)] p-[24px_20px] min-[1100px]:border-b-0"><dt class="text-[13px] text-muted">{props.tr('Total API keys')}</dt><dd class="mt-2 text-[26px] font-semibold tracking-tight text-ink">{formatCount(store.keys.length, props.locale)}</dd><p class="mt-1.5 text-[13px] text-muted">{store.activeCount} {props.tr('Active')} · {store.pausedCount} {props.tr('Paused')} · {store.expiredCount} {props.tr('Expired')}</p></div>
          <div class="min-w-0 border-b border-[var(--rule)] p-[24px_20px] min-[1100px]:border-b-0 min-[1100px]:border-e"><dt class="text-[13px] text-muted">{props.tr('Requests recorded')}</dt><dd class="mt-2 text-[26px] font-semibold tracking-tight text-ink">{formatCount(store.recordedRequests, props.locale)}</dd><p class="mt-1.5 text-[13px] text-muted">{props.tr('All keys')}</p></div>
          <div class="min-w-0 border-e border-[var(--rule)] p-[24px_20px] min-[1100px]:border-e"><dt class="text-[13px] text-muted">{props.tr('Spend this month')}</dt><dd class="mt-2 text-[26px] font-semibold tracking-tight text-ink">{formatCostMicroUsd(store.monthlySpend, props.locale)}</dd><p class="mt-1.5 text-[13px] text-muted">{store.limitedBudget ? `${props.tr('Cost')} ${formatCostMicroUsd(store.limitedBudget, props.locale)}` : props.tr('No limit')}</p></div>
          <div class="min-w-0 p-[24px_20px]"><dt class="text-[13px] text-muted">{props.tr('Unlimited budget')}</dt><dd class="mt-2 text-[26px] font-semibold tracking-tight text-ink">{store.unlimitedKeys}</dd><p class="mt-1.5 text-[13px] text-muted">{store.keys.length - store.unlimitedKeys} {props.tr('Keys')}</p></div>
        </dl>
        <section class="grid min-w-0 gap-4" aria-labelledby="api-keys-list-title">
          <div class="flex flex-wrap items-end justify-between gap-2"><div><h2 class="m-0 text-base font-semibold text-ink" id="api-keys-list-title">{props.tr('API keys')}</h2><p class="mt-0.5 text-xs text-muted">{store.visibleKeys.length} {props.tr('API keys')}</p></div></div>
          <div class="flex min-w-0 flex-col items-stretch gap-2.5 min-[480px]:flex-row min-[480px]:items-end">
            <label class="w-full min-w-0 min-[480px]:min-w-[220px] min-[480px]:flex-1"><span class="sr-only">{props.tr('Search API keys')}</span><input class="box-border! h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-accent-text" type="search" placeholder={props.tr('Search keys…')} value={store.searchQuery} onInput={(event) => { store.searchQuery = event.currentTarget.value; }} /></label>
            <label class="w-full min-w-0 min-[480px]:min-w-[170px] min-[480px]:flex-[0_1_180px]"><span class="sr-only">{props.tr('Filter keys')}</span><select class="box-border! h-[var(--control-height)] w-full rounded-[var(--radius-control)] border border-[var(--rule)] bg-surface px-3.5 text-xs text-ink" value={store.statusFilter} aria-label={props.tr('Filter keys')} onChange={(event) => { store.statusFilter = event.currentTarget.value as typeof store.statusFilter; }}>
              <option value="all">{props.tr('All statuses')}</option><option value="active">{props.tr('Active')}</option><option value="paused">{props.tr('Paused keys')}</option><option value="expired">{props.tr('Expired')}</option>
            </select></label>
            <Show when={store.searchQuery.trim() || store.statusFilter !== 'all' || store.scopeFilter !== 'all'}><button class={`${button} h-[var(--control-height)]`} type="button" onClick={store.clearFilters}>{props.tr('Clear filters')}</button></Show>
          </div>
          <div class="hidden min-w-0 overflow-x-auto min-[721px]:block" aria-live="polite">
            <table class="w-full min-w-[1080px] border-collapse text-xs">
              <thead><tr><th class={headCell} scope="col">{props.tr('Key name')}</th><th class={headCell} scope="col">{props.tr('Status')}</th><th class={headCell} scope="col">{props.tr('Access scope')}</th><th class={`${headCell} text-right`} scope="col">{props.tr('RPM')}</th><th class={headCell} scope="col">{props.tr('Monthly budget')}</th><th class={headCell} scope="col">{props.tr('Expires')}</th><th class={`${headCell} text-right`} scope="col">{props.tr('Requests')}</th><th class={headCell} scope="col">{props.tr('Last used')}</th><th class={`${headCell} text-right`} scope="col">{props.tr('Actions')}</th></tr></thead>
              <tbody>
                <For each={store.visibleKeys}>{(key) => {
                  const status = () => statusOf(key);
                  const budget = () => budgetOf(key);
                  const metrics = () => store.metrics[key.id];
                  return <tr class="group cursor-pointer hover:bg-surface-sunken/60 focus-within:bg-surface-sunken/60" data-clickable onClick={() => props.onNavigate(`api-key-detail:${key.id}`)} tabindex="0" onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); props.onNavigate(`api-key-detail:${key.id}`); } }}>
                    <td class={`${cell} min-w-40`}><div class="grid min-w-0 gap-0.5"><strong><button type="button" class="max-w-full overflow-hidden text-ellipsis border-0 bg-transparent p-0 text-left text-xs font-semibold text-ink underline-offset-2 hover:underline" onClick={(event) => { event.stopPropagation(); store.openEdit(key); }}>{key.name}</button></strong><span class="overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] text-muted">{key.id.slice(0, 8)}…</span></div></td>
                    <td class={cell}><span class={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${status().className}`}>{status().label}</span><Show when={isStale(key)}> <span class="inline-flex rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[11px] text-warn">{props.tr('Stale')}</span></Show></td>
                    <td class={cell}><div class="flex flex-wrap gap-1">{scopeChips(key).map((chip) => <span class="inline-flex rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{chip}</span>)}</div></td>
                    <td class={`${cell} text-right tabular-nums`}>{key.rpm ?? '—'}</td>
                    <td class={cell}><div class="grid min-w-[120px] gap-1">{budget().pct === null ? <><span>{props.tr('No limit')}</span><span class="font-mono text-[11px] text-muted">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, props.locale)}</span></> : <><div class="flex items-center justify-between gap-2 text-[11px]"><strong>{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, props.locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, props.locale)}</strong><span class={budget().pct! >= 95 ? 'text-fail' : budget().pct! >= 80 ? 'text-warn' : 'text-ok'}>{Math.round(budget().pct!)}%</span></div><div class="h-1.5 overflow-hidden rounded-full bg-surface-sunken"><i class={`block h-full rounded-full ${budget().className}`} style={{ width: `${budget().pct}%` }} /></div></>}</div></td>
                    <td class={`${cell} whitespace-nowrap text-[11px] ${store.isExpired(key) ? 'text-fail' : 'text-ink'}`}>{expiryText(key)}</td>
                    <td class={`${cell} text-right tabular-nums`}>{metrics()?.loaded ? formatCount(metrics()!.requests, props.locale) : '—'}<Show when={metrics()?.loaded && metrics()!.failures > 0}><div class="text-[11px] text-muted">{formatCount(metrics()!.failures, props.locale)} {props.tr('Failed requests')}</div></Show></td>
                    <td class={`${cell} whitespace-nowrap text-[11px] text-muted`}>{store.idleText(key)}</td>
                    <td class={cell}><div class="flex items-center justify-end gap-1">
                      <button class={iconButton} type="button" title={props.tr('Details')} aria-label={props.tr('Details')} onClick={(event) => { event.stopPropagation(); props.onNavigate(`api-key-detail:${key.id}`); }}><Eye size={15} aria-hidden="true" /></button>
                      <button class={iconButton} type="button" title={props.tr('Edit')} aria-label={props.tr('Edit')} onClick={(event) => { event.stopPropagation(); store.openEdit(key); }}><Pencil size={15} aria-hidden="true" /></button>
                      <ApiKeyRowMenu tr={props.tr} apiKey={key} open={store.menuKey === key.id} onToggle={() => void store.toggleEnabled(key)} onToggleMenu={() => store.toggleMenu(key.id)} onClose={store.closeMenu} onRegenerate={() => { store.closeMenu(); store.openRotate(key); }} onCopyPrefix={() => { store.closeMenu(); copyPrefix(key); }} onRevoke={() => { store.closeMenu(); store.askConfirm(key, 'disable'); }} onDelete={() => { store.closeMenu(); store.askConfirm(key, 'delete'); }} />
                    </div></td>
                  </tr>;
                }}</For>
                <Show when={store.visibleKeys.length === 0}><tr><td colSpan="9" class="px-3 py-8 text-center text-xs text-muted">{store.keys.length ? props.tr('No keys match the current filters.') : props.tr('No keys yet')}</td></tr></Show>
              </tbody>
            </table>
          </div>
          <ul class="grid min-w-0 gap-2 px-1 min-[721px]:hidden" aria-label={props.tr('API keys')}>
            <For each={store.visibleKeys}>{(key) => {
              const status = () => statusOf(key);
              const budget = () => budgetOf(key);
              const metrics = () => store.metrics[key.id];
              return <li class="min-w-0 overflow-hidden rounded-xl border border-[var(--rule)] bg-surface">
                <button class="flex w-full min-w-0 flex-col gap-1.5 p-3 text-left transition-colors active:bg-surface-sunken" type="button" onClick={() => props.onNavigate(`api-key-detail:${key.id}`)}>
                  <span class="flex min-w-0 items-center justify-between gap-2"><strong class="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[13px] font-semibold text-ink">{key.name}</strong><span class={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${status().className}`}>{status().label}</span></span>
                  <span class="flex min-w-0 flex-wrap items-center gap-1.5">{scopeChips(key).map((chip) => <span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{chip}</span>)}<Show when={key.rpm != null}><span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">RPM {key.rpm}</span></Show><span class="rounded-md border border-[var(--rule)] bg-surface-sunken px-1.5 py-0.5 text-[11px] text-muted">{metrics()?.loaded ? formatCount(metrics()!.requests, props.locale) : '—'} {props.tr('Requests')}</span></span>
                  <span class="flex min-w-0 items-center justify-between gap-2 text-[11px] text-muted"><span class="overflow-hidden text-ellipsis whitespace-nowrap">{expiryText(key)}</span><span class="overflow-hidden text-ellipsis whitespace-nowrap">{store.idleText(key)}</span></span>
                  <Show when={budget().pct !== null}><span class="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"><i class={`block h-full rounded-full ${budget().className}`} style={{ width: `${budget().pct}%` }} /></span></Show>
                </button>
              </li>;
            }}</For>
            <Show when={store.visibleKeys.length === 0}><li class="rounded-xl border border-[var(--rule)] bg-surface p-4 text-center text-[13px] text-muted">{store.keys.length ? props.tr('No keys match the current filters.') : props.tr('No keys yet')}</li></Show>
          </ul>
        </section>
      </>}>
        <div class="flex items-center justify-between gap-3 rounded-xl border border-fail/30 bg-fail/10 p-3 text-sm text-fail" role="alert"><span>{store.error}</span><button class={button} type="button" onClick={() => void store.load()}>{props.tr('Retry')}</button></div>
      </Show>
    </>}>
      <LegacySvelteHost component={ApiKeyDetailPage as unknown as SvelteComponent<Record<string, unknown>>} componentProps={detailProps()} />
    </Show>

    <ApiKeyFormDialog tr={props.tr} open={() => store.keyDialogOpen} editing={false} name={() => store.newName} setName={(value) => { store.newName = value; }} enabled={() => true} setEnabled={() => {}} budget={() => store.newBudget} setBudget={(value) => { store.newBudget = value; }} rpm={() => store.newRpm} setRpm={(value) => { store.newRpm = value; }} expiresAt={() => store.newExpiresAt} setExpiresAt={(value) => { store.newExpiresAt = value; }} providers={() => store.providerOptions} selectedProviderIds={() => store.newProviders} setSelectedProviderIds={(value) => { store.newProviders = value; }} modelRules={() => store.newModels} setModelRules={(value) => { store.newModels = value; }} busy={() => store.busy} error={() => store.error} onSubmit={(event) => void store.submitCreate(event)} onClose={() => { store.keyDialogOpen = false; }} />
    <ApiKeySecretDialog tr={props.tr} open={store.secretDialogOpen} name={store.createdKey?.name ?? ''} secret={store.createdKey?.key ?? ''} onClose={store.closeSecret} onCopy={() => void store.copyValue(store.createdKey?.key ?? '', props.tr('API key'))} />
    <ApiKeyFormDialog tr={props.tr} open={() => store.editDialogOpen} editing={true} name={() => store.editName} setName={(value) => { store.editName = value; }} enabled={() => store.editEnabled} setEnabled={(value) => { store.editEnabled = value; }} budget={() => store.editBudget} setBudget={(value) => { store.editBudget = value; }} rpm={() => store.editRpm} setRpm={(value) => { store.editRpm = value; }} expiresAt={() => store.editExpiresAt} setExpiresAt={(value) => { store.editExpiresAt = value; }} providers={() => store.providerOptions} selectedProviderIds={() => store.editProviders} setSelectedProviderIds={(value) => { store.editProviders = value; }} modelRules={() => store.editModels} setModelRules={(value) => { store.editModels = value; }} busy={() => store.busy} error={() => store.error} onSubmit={(event) => void store.submitEdit(event)} onClose={() => { store.editDialogOpen = false; }} />
    <ApiKeyActionDialog tr={props.tr} open={() => store.rotateDialogOpen} title={() => props.tr('Rotate API key?')} description={() => props.tr('Rotate this key from the keys table to replace its secret without changing its id or scope.')} actionLabel={() => props.tr('Rotate key')} busy={() => store.busy} onConfirm={() => void store.runRotate()} onClose={() => { store.rotateDialogOpen = false; }} />
    <ApiKeyActionDialog tr={props.tr} open={() => store.confirmDialogOpen} title={() => props.tr(store.confirmMode === 'delete' ? 'Delete API key?' : 'Disable API key?')} description={() => store.confirmTarget ? (store.confirmMode === 'delete' ? props.tr('Permanently delete "{name}"? This cannot be undone.', { name: store.confirmTarget.name }) : props.tr('Requests using "{name}" will start failing immediately.', { name: store.confirmTarget.name })) : ''} actionLabel={() => props.tr(store.confirmMode === 'delete' ? 'Delete permanently' : 'Disable key')} danger={store.confirmMode === 'delete'} busy={() => store.busy} onConfirm={() => void store.runConfirm()} onClose={() => { store.confirmDialogOpen = false; }} />
  </div>;
}
