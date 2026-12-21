<script lang="ts">
  import { Eye, Pencil } from '@lucide/svelte';
  import { onDestroy, onMount } from 'svelte';
  import { formatCount, formatCostMicroUsd } from '../../lib/format';
  import { formatUtcTimestamp } from '../../lib/format-utc';
  import type { DashboardPageRoute } from '../../lib/navigation';
  import type { Locale } from '../../lib/i18n';
  import type { Translate } from '../../lib/format';
  import type { GatewayApiKey } from '../../lib/types';
  import MobileRecordList from '../../components/ui/MobileRecordList.svelte';
  import ApiKeyDetailPage from './ApiKeyDetailPage.svelte';
  import ApiKeyFormDialog from './ApiKeyFormDialog.svelte';
  import ApiKeyRowMenu from './ApiKeyRowMenu.svelte';
  import ApiKeySecretDialog from './ApiKeySecretDialog.svelte';
  import { isStale } from './api-keys.data';
  import { createApiKeysStore } from './api-keys.store.svelte';
  import '../../styles/feature-fixes.css';

  interface Props { tr: Translate; locale: Locale; page?: DashboardPageRoute; onNavigate: (page: DashboardPageRoute) => void }
  let { tr, locale, page = 'api-keys', onNavigate }: Props = $props();
  const store = createApiKeysStore(() => tr, () => locale, () => page, (next) => onNavigate(next));
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });

  function statusOf(key: GatewayApiKey): { label: string; badge: string } {
    if (store.isExpired(key)) return { label: tr('Expired'), badge: 'badge--fail' };
    if (!key.enabled) return { label: tr('Paused'), badge: '' };
    return { label: tr('Active'), badge: 'badge--ok' };
  }
  function budgetOf(key: GatewayApiKey): { pct: number | null; tone: string } {
    const limit = key.max_cost_micro_usd;
    if (limit == null) return { pct: null, tone: '' };
    const pct = limit > 0 ? ((key.spent_cost_micro_usd ?? 0) / limit) * 100 : 100;
    return { pct: Math.min(100, Math.max(0, pct)), tone: pct >= 95 ? 'is-fail' : pct >= 80 ? 'is-warn' : 'is-ok' };
  }
  function scopeChips(key: GatewayApiKey): string[] {
    const providers = key.allowed_provider_ids ?? [];
    const models = key.allowed_models ?? [];
    if (!providers.length && !models.length) return [tr('All')];
    return [
      providers.length ? `${providers.length} ${tr('Providers')}` : tr('All providers'),
      models.length ? `${models.length} ${tr('models')}` : tr('All models'),
    ];
  }
  function expiryText(key: GatewayApiKey): string {
    return key.expires_at ? formatUtcTimestamp(key.expires_at, locale) ?? key.expires_at : tr('Never used');
  }
  function copyPrefix(key: GatewayApiKey): void { void store.copyValue(key.id.slice(0, 12), tr('API key')); }
</script>

{#snippet keyCard(key: GatewayApiKey)}
  {@const status = statusOf(key)}
  {@const budget = budgetOf(key)}
  {@const metrics = store.metrics[key.id]}
  <span class="flex min-w-0 items-center justify-between gap-2">
    <strong class="truncate text-[13px] font-semibold">{key.name}</strong>
    <span class="badge {status.badge}">{status.label}</span>
  </span>
  <span class="flex min-w-0 flex-wrap items-center gap-1.5">
    {#each scopeChips(key) as chip (chip)}<span class="chip">{chip}</span>{/each}
    {#if key.rpm != null}<span class="chip">RPM {key.rpm}</span>{/if}
    <span class="chip">{metrics?.loaded ? formatCount(metrics.requests, locale) : '—'} {tr('Requests')}</span>
  </span>
  <span class="flex min-w-0 items-center justify-between gap-2 text-[11px] text-muted">
    <span class="truncate">{expiryText(key)}</span>
    <span class="truncate">{store.idleText(key)}</span>
  </span>
  {#if budget.pct !== null}<span class="progress"><i class={budget.tone} style="width:{budget.pct}%"></i></span>{/if}
{/snippet}

{#if store.detailRouteId}
  <ApiKeyDetailPage apiKey={store.detailKey} keyId={store.detailRouteId} loading={store.loading} error={store.error} {tr} {locale} actions={{ onBack: () => onNavigate('api-keys'), onEdit: store.openEdit, onToggle: store.toggleEnabled, onNavigate, onRetry: () => store.load() }} />
{:else}
  <div class="page-head"><div><h1>{tr('API keys')}</h1><p class="lede">{tr('Client credentials for the gateway. Secrets are shown once at creation.')}</p></div><div class="actions"><button class="btn btn--solid" type="button" onclick={store.openCreate}>{tr('New API key')}</button></div></div>
  {#if store.error}
    <div class="banner banner--fail" role="alert"><div class="banner-body"><p>{store.error}</p></div><button class="btn btn--sm" type="button" onclick={() => store.load()}>{tr('Retry')}</button></div>
  {:else}
    <dl class="metrics">
      <div class="metric"><dt>{tr('Total API keys')}</dt><dd>{formatCount(store.keys.length, locale)}</dd><p class="sub">{store.activeCount} {tr('Active')} · {store.pausedCount} {tr('Paused')} · {store.expiredCount} {tr('Expired')}</p></div>
      <div class="metric"><dt>{tr('Requests recorded')}</dt><dd>{formatCount(store.recordedRequests, locale)}</dd><p class="sub">{tr('All keys')}</p></div>
      <div class="metric"><dt>{tr('Spend this month')}</dt><dd>{formatCostMicroUsd(store.monthlySpend, locale)}</dd><p class="sub">{store.limitedBudget ? `${tr('Cost')} ${formatCostMicroUsd(store.limitedBudget, locale)}` : tr('No limit')}</p></div>
      <div class="metric"><dt>{tr('Unlimited budget')}</dt><dd>{store.unlimitedKeys}</dd><p class="sub">{store.keys.length - store.unlimitedKeys} {tr('Keys')}</p></div>
    </dl>
    <section class="panel">
      <div class="sec-head"><div><h2>{tr('API keys')}</h2><p>{store.visibleKeys.length} {tr('API keys')}</p></div></div>
      <div class="filters">
        <label class="field field--inline" style="flex:1 1 260px"><span class="sr-only">{tr('Search API keys')}</span><input class="input" type="search" placeholder={tr('Search keys…')} bind:value={store.searchQuery} /></label>
        <label class="field field--inline" style="flex:0 1 180px">
          <span class="sr-only">{tr('Filter keys')}</span>
          <select class="select" bind:value={store.statusFilter} aria-label={tr('Filter keys')}>
            <option value="all">{tr('All statuses')}</option><option value="active">{tr('Active')}</option><option value="paused">{tr('Paused keys')}</option><option value="expired">{tr('Expired')}</option>
          </select>
        </label>
        <button class="btn btn--sm btn--ghost" type="button" style="align-self:flex-end" hidden={!store.searchQuery.trim() && store.statusFilter === 'all' && store.scopeFilter === 'all'} onclick={store.clearFilters}>{tr('Clear filters')}</button>
      </div>
      <div class="table-wrap max-[720px]:hidden" aria-live="polite">
        <table class="key-table"><thead><tr>
          <th scope="col">{tr('Key name')}</th><th scope="col">{tr('Status')}</th><th scope="col">{tr('Access scope')}</th><th scope="col" class="num">{tr('RPM')}</th><th scope="col">{tr('Monthly budget')}</th><th scope="col">{tr('Expires')}</th><th scope="col" class="num">{tr('Requests')}</th><th scope="col">{tr('Last used')}</th><th scope="col" class="num">{tr('Actions')}</th>
        </tr></thead><tbody>
          {#each store.visibleKeys as key (key.id)}
            {@const status = statusOf(key)}
            {@const budget = budgetOf(key)}
            {@const metrics = store.metrics[key.id]}
            <tr data-clickable onclick={() => onNavigate(`api-key-detail:${key.id}`)} tabindex="0" onkeydown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onNavigate(`api-key-detail:${key.id}`); } }}>
              <td><div class="key-name-cell"><strong><button type="button" class="text-link" onclick={() => store.openEdit(key)}>{key.name}</button></strong><span class="mono">{key.id.slice(0, 8)}…</span></div></td>
              <td><span class="badge {status.badge}">{status.label}</span>{#if isStale(key)} <span class="badge badge--warn">{tr('Stale')}</span>{/if}</td>
              <td><div class="pill-row">{#each scopeChips(key) as chip (chip)}<span class="chip">{chip}</span>{/each}</div></td>
              <td class="num">{key.rpm ?? '—'}</td>
              <td>
                <div class="budget-cell">
                  {#if budget.pct === null}
                    <div class="budget-top"><span>{tr('No limit')}</span></div><span class="small muted mono">{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)}</span>
                  {:else}
                    <div class="budget-top"><strong>{formatCostMicroUsd(key.spent_cost_micro_usd ?? 0, locale)} / {formatCostMicroUsd(key.max_cost_micro_usd, locale)}</strong><span class:text-fail={budget.pct >= 95} class:text-warn={budget.pct >= 80 && budget.pct < 95}>{Math.round(budget.pct)}%</span></div>
                    <div class="progress"><i class={budget.tone} style="width:{budget.pct}%"></i></div>
                  {/if}
                </div>
              </td>
              <td class="small nowrap" class:text-fail={store.isExpired(key)}>{expiryText(key)}</td>
              <td class="num">{metrics?.loaded ? formatCount(metrics.requests, locale) : '—'}{#if metrics?.loaded && metrics.failures > 0}<div class="small muted">{formatCount(metrics.failures, locale)} {tr('Failed requests')}</div>{/if}</td>
              <td class="small muted nowrap">{store.idleText(key)}</td>
              <td><div class="row-actions">
                <button class="btn btn--sm btn--icon" type="button" title={tr('Details')} aria-label={tr('Details')} onclick={(e) => { e.stopPropagation(); onNavigate(`api-key-detail:${key.id}`); }}><Eye size={16} aria-hidden="true" /></button>
                <button class="btn btn--sm btn--icon" type="button" title={tr('Edit')} aria-label={tr('Edit')} onclick={(e) => { e.stopPropagation(); store.openEdit(key); }}><Pencil size={16} aria-hidden="true" /></button>
                <ApiKeyRowMenu {tr} apiKey={key} open={store.menuKey === key.id} onToggle={() => store.toggleEnabled(key)} onToggleMenu={() => store.toggleMenu(key.id)} onClose={store.closeMenu} onRegenerate={() => { store.closeMenu(); store.openRotate(key); }} onCopyPrefix={() => { store.closeMenu(); copyPrefix(key); }} onRevoke={() => { store.closeMenu(); store.askConfirm(key, 'disable'); }} onDelete={() => { store.closeMenu(); store.askConfirm(key, 'delete'); }} />
              </div></td>
            </tr>
          {:else}<tr><td colspan="9" class="empty">{store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')}</td></tr>{/each}
        </tbody></table>
      </div>
      <div class="px-1 min-[721px]:hidden">
        <MobileRecordList items={store.visibleKeys} itemKey={(key) => key.id} label={tr('API keys')} onOpen={(key) => onNavigate(`api-key-detail:${key.id}`)} emptyText={store.keys.length ? tr('No keys match the current filters.') : tr('No keys yet')} content={keyCard} />
      </div>
    </section>
  {/if}
{/if}

<ApiKeyFormDialog tr={tr} open={store.keyDialogOpen} editing={false} bind:name={store.newName} enabled={true} bind:budget={store.newBudget} bind:expiresAt={store.newExpiresAt} bind:rpm={store.newRpm} providers={store.providerOptions} bind:selectedProviderIds={store.newProviders} bind:modelRules={store.newModels} busy={store.busy} error={store.error} onSubmit={store.submitCreate} onClose={() => (store.keyDialogOpen = false)} />
<ApiKeySecretDialog tr={tr} open={store.secretDialogOpen} name={store.createdKey?.name ?? ''} secret={store.createdKey?.key ?? ''} onClose={store.closeSecret} onCopy={() => void store.copyValue(store.createdKey?.key ?? '', tr('API key'))} />
<ApiKeyFormDialog tr={tr} open={store.editDialogOpen} editing={true} bind:name={store.editName} bind:enabled={store.editEnabled} bind:budget={store.editBudget} bind:expiresAt={store.editExpiresAt} bind:rpm={store.editRpm} providers={store.providerOptions} bind:selectedProviderIds={store.editProviders} bind:modelRules={store.editModels} busy={store.busy} error={store.error} onSubmit={store.submitEdit} onClose={() => (store.editDialogOpen = false)} />

<dialog class="modal" open={store.rotateDialogOpen} onclose={() => (store.rotateDialogOpen = false)}><div class="modal-head"><div><h2>{tr('Rotate API key?')}</h2><p>{tr('Rotate this key from the keys table to replace its secret without changing its id or scope.')}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.rotateDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--solid" type="button" onclick={() => void store.runRotate()} disabled={store.busy}>{tr('Rotate key')}</button></div></dialog>

<dialog class="modal" open={store.confirmDialogOpen} onclose={() => (store.confirmDialogOpen = false)}><div class="modal-head"><div><h2>{store.confirmMode === 'delete' ? tr('Delete API key?') : tr('Disable API key?')}</h2><p>{store.confirmTarget ? (store.confirmMode === 'delete' ? tr('Permanently delete "{name}"? This cannot be undone.', { name: store.confirmTarget.name }) : tr('Requests using "{name}" will start failing immediately.', { name: store.confirmTarget.name })) : ''}</p></div></div><div class="modal-actions"><button class="btn" type="button" onclick={() => (store.confirmDialogOpen = false)}>{tr('Cancel')}</button><button class="btn btn--danger" type="button" onclick={store.runConfirm} disabled={store.busy}>{store.confirmMode === 'delete' ? tr('Delete permanently') : tr('Disable key')}</button></div></dialog>
